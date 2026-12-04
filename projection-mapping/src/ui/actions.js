/**
 * actions.js — every user intent as one function. Mouse, keyboard, side panel and floating
 * panel all call these, so behaviour (and undo history) is identical whichever input is used.
 */

import { boxAnchors, activeAnchors, clampUv, snapToPixelCenter, nextLabel } from '../core/anchors.js';
import { defaultCamera, projectPoints, rescaleCamera } from '../calibration/pinhole.js';
import { suggestCornerVertices } from '../model/modelLoader.js';
import { generateBlenderScript, blenderScriptFileName } from '../export/blenderExport.js';
import { fileNameOf } from '../storage/projects.js';
import {
  saveCalibration,
  loadCalibration,
  serializeCalibration,
  parseCalibrationJson,
  downloadText,
} from '../storage/persistence.js';

const snapUv = (uv, w, h) => clampUv([snapToPixelCenter(uv[0]), snapToPixelCenter(uv[1])], w, h);

/**
 * @param {object} deps
 * @param {ReturnType<import('../core/store.js').createStore>} deps.store
 * @param {import('../model/modelRuntime.js').ModelRuntime} deps.runtime
 * @param {import('../calibration/calibrationService.js').CalibrationService} deps.service
 * @param {(msg:string, opts?:object)=>void} deps.toast
 * @param {{getMapperDoc:()=>object, applyMapperDoc:(doc:object)=>void}} [deps.project]
 *        access to the 2D mapping, which travels in the same JSON project file
 */
export function createActions({ store, runtime, service, toast, project = null }) {
  const find = (d, id) => d.anchors.find((a) => a.id === id);

  /** Projected position of an anchor with the current camera: [u, v, depth]. */
  function predicted(id) {
    const a = find(store.doc, id);
    if (!a) return null;
    return projectPoints(store.doc.camera, [a.position])[0];
  }

  function visibleAnchors() {
    return store.doc.anchors.filter((a) => !a.hidden);
  }

  /** Resets the camera to the default view when nothing is placed yet. */
  function maybeResetCamera(d, mesh) {
    if (!mesh) return;
    if (!activeAnchors(d.anchors).length) {
      d.camera = defaultCamera(mesh.bounds, d.projector.width, d.projector.height);
      d.solution = null;
    }
  }

  const actions = {
    predicted,

    /* -------------------------------------------------------------- selection */
    select(id) {
      if (store.ui.selectedId !== id) store.updateUi({ selectedId: id });
    },
    selectRelative(step) {
      const list = visibleAnchors();
      if (!list.length) return;
      const i = list.findIndex((a) => a.id === store.ui.selectedId);
      const next = list[(i + step + list.length * 2) % list.length] || list[0];
      actions.select(i < 0 ? list[step > 0 ? 0 : list.length - 1].id : next.id);
    },
    selectByLabel(label) {
      const a = store.doc.anchors.find((x) => x.label === String(label) && !x.hidden);
      if (a) actions.select(a.id);
    },

    /* -------------------------------------------------------------- anchor placement */
    beginDrag(id) {
      store.checkpoint();
      store.updateUi({ dragging: true, selectedId: id });
    },
    dragTo(id, uv) {
      const { width, height } = store.doc.projector;
      const pos = snapUv(uv, width, height);
      const a = find(store.doc, id);
      if (a && a.placed && a.uv && a.uv[0] === pos[0] && a.uv[1] === pos[1]) return;
      store.updateDoc(
        (d) => {
          const x = find(d, id);
          x.uv = pos;
          x.placed = true;
        },
        { history: 'none', reason: 'drag' },
      );
    },
    endDrag() {
      store.updateUi({ dragging: false });
    },
    nudge(id, du, dv) {
      const a = find(store.doc, id);
      if (!a || a.hidden) return;
      const start = a.placed && a.uv ? a.uv : predicted(id);
      if (!start || (!a.placed && start[2] <= 0)) return;
      const { width, height } = store.doc.projector;
      const base = a.placed ? start : [snapToPixelCenter(start[0]), snapToPixelCenter(start[1])];
      store.updateDoc(
        (d) => {
          const x = find(d, id);
          x.uv = clampUv([base[0] + du, base[1] + dv], width, height);
          x.placed = true;
        },
        { history: `nudge:${id}`, reason: 'nudge' },
      );
    },
    /** Accepts the predicted position of an unplaced anchor as its placement. */
    placeAtPrediction(id) {
      const a = find(store.doc, id);
      const p = predicted(id);
      if (!a || a.placed || !p || p[2] <= 0) return;
      const { width, height } = store.doc.projector;
      store.updateDoc((d) => {
        const x = find(d, id);
        x.uv = snapUv(p, width, height);
        x.placed = true;
      });
    },
    unplace(id) {
      if (!find(store.doc, id)?.placed) return;
      store.updateDoc((d) => {
        const x = find(d, id);
        x.placed = false;
        x.uv = null;
      });
    },
    unplaceAll() {
      if (!store.doc.anchors.some((a) => a.placed)) return;
      store.updateDoc((d) => {
        d.anchors.forEach((a) => {
          a.placed = false;
          a.uv = null;
        });
        d.solution = null;
      });
      toast('Alle ankers losgelaten (Ctrl+Z maakt ongedaan).');
    },
    toggleHidden(id) {
      store.updateDoc((d) => {
        const x = find(d, id);
        x.hidden = !x.hidden;
      });
    },
    deleteAnchor(id) {
      const a = find(store.doc, id);
      if (!a || a.source === 'box') return;
      store.updateDoc((d) => {
        d.anchors = d.anchors.filter((x) => x.id !== id);
      });
      if (store.ui.selectedId === id) actions.select(null);
    },

    /* -------------------------------------------------------------- adding anchors */
    addVertexAnchor(vertexIndex, name) {
      const mesh = runtime.current;
      if (!mesh || !mesh.vertices[vertexIndex]) return;
      const existing = store.doc.anchors.find((a) => a.source === 'vertex' && a.vertexIndex === vertexIndex);
      if (existing) {
        actions.select(existing.id);
        return;
      }
      const id = `v${vertexIndex}`;
      store.updateDoc((d) => {
        d.anchors.push({
          id,
          label: nextLabel(d.anchors),
          name: name || `hoekpunt ${vertexIndex}`,
          source: 'vertex',
          vertexIndex,
          position: mesh.vertices[vertexIndex].slice(),
          placed: false,
          uv: null,
          hidden: false,
        });
      });
      actions.select(id);
    },
    addManualAnchor(positionM, name) {
      if (!positionM.every(Number.isFinite)) {
        toast('Vul geldige X, Y en Z in.', { kind: 'warn' });
        return;
      }
      let n = 1;
      while (store.doc.anchors.some((a) => a.id === `m${n}`)) n++;
      const id = `m${n}`;
      store.updateDoc((d) => {
        d.anchors.push({ id, label: nextLabel(d.anchors), name: name || `punt ${n}`, source: 'manual', position: positionM, placed: false, uv: null, hidden: false });
      });
      actions.select(id);
    },
    suggestModelAnchors() {
      const mesh = runtime.current;
      if (!mesh || mesh.kind !== 'custom') return;
      const picks = suggestCornerVertices(mesh.vertices, mesh.bounds);
      store.updateDoc((d) => {
        const keep = d.anchors.filter((a) => a.source !== 'vertex' || a.placed);
        for (const p of picks) {
          if (keep.some((a) => a.source === 'vertex' && a.vertexIndex === p.index)) continue;
          keep.push({ id: `v${p.index}`, label: '', name: p.name, source: 'vertex', vertexIndex: p.index, position: mesh.vertices[p.index].slice(), placed: false, uv: null, hidden: false });
        }
        keep.forEach((a, i) => (a.label = String(i + 1)));
        d.anchors = keep;
      });
      toast(`${picks.length} ankerpunten voorgesteld op de uiterste hoeken van het model.`);
    },

    /* -------------------------------------------------------------- projector & model */
    setProjector(width, height) {
      const w = Math.round(width);
      const h = Math.round(height);
      if (!(w >= 16 && h >= 16 && w <= 16384 && h <= 16384)) return;
      const { width: ow, height: oh } = store.doc.projector;
      if (w === ow && h === oh) return;
      store.updateDoc((d) => {
        const sx = w / ow;
        const sy = h / oh;
        d.anchors.forEach((a) => {
          if (a.uv) a.uv = clampUv([snapToPixelCenter(a.uv[0] * sx), snapToPixelCenter(a.uv[1] * sy)], w, h);
        });
        d.camera = rescaleCamera(d.camera, ow, oh, w, h);
        d.projector = { width: w, height: h };
        d.solution = null;
      });
      toast(`Beamer-resolutie: ${w} × ${h} px (ankers en 2D-vlakken meegeschaald).`);
    },
    setBox(patch) {
      const box = { ...store.doc.model.box, ...patch };
      if (![box.width, box.height, box.depth].every((v) => Number.isFinite(v) && v > 0)) return;
      const mesh = runtime.meshFor({ kind: 'box', box });
      store.updateDoc(
        (d) => {
          d.model.box = box;
          if (d.model.kind === 'box') {
            d.anchors = boxAnchors(box, d.anchors).concat(d.anchors.filter((a) => a.source === 'manual'));
            maybeResetCamera(d, mesh);
          }
        },
        { history: 'box-size' },
      );
    },
    useBox() {
      if (store.doc.model.kind === 'box') return;
      const mesh = runtime.meshFor({ kind: 'box', box: store.doc.model.box });
      store.updateDoc((d) => {
        d.model.kind = 'box';
        d.anchors = boxAnchors(d.model.box);
        d.camera = defaultCamera(mesh.bounds, d.projector.width, d.projector.height);
        d.solution = null;
      });
      store.updateUi({ pickMode: false, selectedId: null });
    },
    useCustom() {
      if (store.doc.model.kind === 'custom') return;
      if (!runtime.hasCustom || !store.doc.model.custom) {
        toast('Upload eerst een .obj of .glb model.', { kind: 'warn' });
        return;
      }
      actions.applyCustomModel(store.doc.model.custom, { suggest: true });
    },
    /** Loads a File/Blob from an <input type=file>. */
    async loadModelFile(file) {
      store.updateUi({ modelBusy: true });
      try {
        const data = await file.arrayBuffer();
        await runtime.loadFile({ name: file.name, data });
        const prev = store.doc.model.custom;
        if (store.doc.model.kind === 'custom' && prev && prev.name === file.name) {
          // The same model again (e.g. browser storage was cleared): keep anchors and settings.
          const same = runtime.meshFor({ kind: 'custom', custom: prev });
          if (same && same.vertices.length === prev.vertexCount) {
            store.updateDoc((d) => {
              d.anchors.forEach((a) => {
                if (a.source === 'vertex' && same.vertices[a.vertexIndex]) a.position = same.vertices[a.vertexIndex].slice();
              });
            });
            toast(`Model ${file.name} opnieuw geladen — ankers en kalibratie blijven behouden.`, { kind: 'ok' });
            return;
          }
        }
        const format = file.name.toLowerCase().split('.').pop();
        const settings = { name: file.name, format, unit: 'm', upAxis: 'y', recenter: false };
        const mesh = actions.applyCustomModel(settings, { suggest: true });
        const size = mesh ? mesh.bounds.max.map((v, i) => ((v - mesh.bounds.min[i]) * 100).toFixed(1)) : [];
        toast(`Model geladen: ${file.name} — ${size.join(' × ')} cm. Controleer de eenheid.`);
      } catch (err) {
        console.error(err);
        toast(err.message || String(err), { kind: 'error', timeout: 8000 });
      } finally {
        store.updateUi({ modelBusy: false });
      }
    },
    applyCustomModel(settings, { suggest = false } = {}) {
      const model = { kind: 'custom', box: store.doc.model.box, custom: settings };
      const mesh = runtime.meshFor(model);
      if (!mesh) return null;
      const picks = suggest ? suggestCornerVertices(mesh.vertices, mesh.bounds) : [];
      store.updateDoc((d) => {
        d.model.kind = 'custom';
        d.model.custom = { ...settings, vertexCount: mesh.vertices.length, faceCount: mesh.faces.length };
        d.anchors = picks.map((p, i) => ({
          id: `v${p.index}`,
          label: String(i + 1),
          name: p.name,
          source: 'vertex',
          vertexIndex: p.index,
          position: mesh.vertices[p.index].slice(),
          placed: false,
          uv: null,
          hidden: false,
        }));
        d.camera = defaultCamera(mesh.bounds, d.projector.width, d.projector.height);
        d.solution = null;
      });
      store.updateUi({ selectedId: null });
      return mesh;
    },
    /** Unit / up-axis / re-centre changes: anchor 3D positions follow their vertices. */
    setModelSettings(patch) {
      const cur = store.doc.model.custom;
      if (!cur) return;
      const settings = { ...cur, ...patch };
      const mesh = runtime.meshFor({ kind: 'custom', custom: settings });
      if (!mesh) return;
      store.updateDoc((d) => {
        d.model.custom = settings;
        d.anchors.forEach((a) => {
          if (a.source === 'vertex' && mesh.vertices[a.vertexIndex]) a.position = mesh.vertices[a.vertexIndex].slice();
        });
        maybeResetCamera(d, mesh);
      });
    },

    /* -------------------------------------------------------------- solver, display, export settings */
    setSolver(patch) {
      store.updateDoc((d) => Object.assign(d.solver, patch), { history: 'solver' });
    },
    setDisplay(patch) {
      store.updateDoc((d) => Object.assign(d.display, patch), { history: `display:${Object.keys(patch).join(',')}` });
    },
    setExport(patch) {
      store.updateDoc((d) => Object.assign(d.export, patch), { history: 'export' });
    },
    solveNow() {
      if (!service.ready) {
        toast('OpenCV.js is nog niet geladen.', { kind: 'warn' });
        return;
      }
      const res = service.solveNow('full');
      if (res && res.ok) toast(`Kalibratie berekend: RMS ${res.rms.toFixed(2)} px (${res.stats.ms.toFixed(0)} ms).`);
    },
    resetCamera() {
      const mesh = runtime.current;
      if (!mesh) return;
      store.updateDoc((d) => {
        d.camera = defaultCamera(mesh.bounds, d.projector.width, d.projector.height);
        d.solution = null;
      });
    },
    setCamera(camera, historyKey = 'camera-nav') {
      store.updateDoc((d) => {
        d.camera = camera;
      }, { history: historyKey });
    },
    toggleNavMode(force) {
      const on = typeof force === 'boolean' ? force : !store.ui.navMode;
      store.updateUi({ navMode: on, pickMode: on ? false : store.ui.pickMode });
      if (!on && store.doc.solver.autoSolve && activeAnchors(store.doc.anchors).length >= 4) service.schedule('full');
    },
    togglePickMode(force) {
      if (store.doc.model.kind !== 'custom') {
        toast('Ankers kiezen werkt bij een eigen model; bij een doos zijn de 8 hoeken al ankers.', { kind: 'warn' });
        return;
      }
      const on = typeof force === 'boolean' ? force : !store.ui.pickMode;
      store.updateUi({ pickMode: on, navMode: on ? false : store.ui.navMode });
    },
    toggleUi() {
      store.updateUi({ uiHidden: !store.ui.uiHidden });
    },

    /* -------------------------------------------------------------- history */
    undo() {
      if (!store.undo()) toast('Niets om ongedaan te maken.');
    },
    redo() {
      if (!store.redo()) toast('Niets om opnieuw te doen.');
    },

    /* -------------------------------------------------------------- persistence */
    saveLocal() {
      try {
        const savedAt = saveCalibration(store.doc);
        store.updateUi({ savedAt });
        toast('Kalibratie opgeslagen in deze browser (localStorage).', { kind: 'ok' });
      } catch (err) {
        toast(`Opslaan mislukt: ${err.message}`, { kind: 'error' });
      }
    },
    async loadLocal() {
      const saved = loadCalibration();
      if (!saved) {
        toast('Er is nog geen opgeslagen kalibratie.', { kind: 'warn' });
        return;
      }
      if (saved.doc.model.kind === 'custom' && !runtime.hasCustom) {
        try {
          await runtime.restore();
        } catch {
          /* handled below */
        }
        if (!runtime.hasCustom) toast('Het 3D-model van deze kalibratie is niet meer beschikbaar — upload het opnieuw.', { kind: 'warn' });
      }
      store.replaceDoc(saved.doc);
      store.updateUi({ selectedId: null });
      toast(`Kalibratie geladen (opgeslagen ${new Date(saved.savedAt).toLocaleString('nl-NL')}).`, { kind: 'ok' });
    },
    /** Project file: the 3D calibration and the 2D mapping together. */
    downloadJson() {
      const mapper = project ? project.getMapperDoc() : null;
      const name = project && project.getName ? project.getName() : null;
      const json = serializeCalibration(store.doc, store.doc.model.kind === 'custom' ? runtime.file : null, mapper, name ? { name } : null);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      downloadText(name ? fileNameOf(`${name} ${stamp}`) : `projection-mapping_${stamp}.json`, json);
    },
    async importJson(file) {
      try {
        const { doc, modelFile, mapper } = parseCalibrationJson(await file.text());
        if (modelFile) await runtime.loadFile(modelFile);
        const parts = [];
        if (doc) {
          if (doc.model.kind === 'custom' && !runtime.hasCustom) {
            toast('Dit bestand verwijst naar een 3D-model dat niet is meegeleverd — upload het model opnieuw.', { kind: 'warn' });
          }
          store.replaceDoc(doc);
          store.updateUi({ selectedId: null });
          parts.push('3D-kalibratie');
        }
        if (mapper && project) {
          project.applyMapperDoc(mapper);
          parts.push(`2D-mapping (${mapper.surfaces.length} ${mapper.surfaces.length === 1 ? 'vlak' : 'vlakken'})`);
        }
        toast(`${parts.join(' + ')} geïmporteerd uit ${file.name}.`, { kind: 'ok' });
      } catch (err) {
        toast(err.message || String(err), { kind: 'error' });
      }
    },
    exportBlender() {
      const doc = store.doc;
      const mesh = runtime.current;
      if (!mesh) {
        toast('Geen 3D-object geladen.', { kind: 'error' });
        return;
      }
      if (!doc.solution) {
        const ok = window.confirm('Er is nog geen kalibratie berekend (plaats minimaal 4–6 ankers).\nToch exporteren met de huidige camera?');
        if (!ok) return;
      } else if (service.isStale(doc)) {
        toast('Let op: de ankers zijn gewijzigd na de laatste berekening.', { kind: 'warn' });
      }
      const pred = projectPoints(doc.camera, doc.anchors.map((a) => a.position));
      const script = generateBlenderScript({
        camera: doc.camera,
        projector: doc.projector,
        mesh: { kind: mesh.kind, vertices: mesh.vertices, faces: mesh.faces },
        anchors: doc.anchors
          .filter((a) => !a.hidden)
          .map((a) => {
            const i = doc.anchors.indexOf(a);
            return { label: a.label, name: a.name, position: a.position, predicted: pred[i][2] > 0 ? [pred[i][0], pred[i][1]] : null, placed: a.placed ? a.uv : null };
          }),
        calibration: doc.solution
          ? { rms: doc.solution.rms, maxError: doc.solution.maxError, mode: doc.solution.mode, anchorsUsed: doc.solution.count }
          : { mode: 'none', anchorsUsed: 0 },
        options: doc.export,
      });
      downloadText(blenderScriptFileName(), script, 'text/x-python');
      toast('Blender-script gedownload. Open het in Blender ▸ Scripting ▸ Run Script.', { kind: 'ok' });
    },
  };
  return actions;
}
