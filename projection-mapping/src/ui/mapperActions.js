/**
 * mapperActions.js — every user intent of the 2D video mapper as one function. Mouse, keyboard,
 * side panel and floating panel all call these, so behaviour and undo history are identical
 * whichever input is used. The 2D document has its own store (and undo history), separate from
 * the 3D calibration.
 *
 * Mapper UI state (mstore.ui):
 *   selectedId     surface id | null
 *   selectedPoint  point index | null   (null = the whole surface: arrow keys move all points)
 *   hoverSurfaceId, hoverPoint, dragging, snapTarget, busy, savedAt, playing
 *   testAll, solo  alignment aids (T / S, see mapper/aids.js): change what is projected only
 *   play           play mode (I): mouse / touch on the picture goes to the interactive content
 */

import {
  makeSurface,
  makeMask,
  setMask,
  duplicateSurface,
  moveLayer,
  removeSurface,
  pruneMedia,
  findSurface,
  setGridSize,
  createDefaultMapperDoc,
  surfaceKind,
  rescaleMapperDoc,
  MAX_GRID,
} from '../mapper/surfaces.js';
import { flattenSurface, resampleSurface } from '../mapper/warp.js';
import { findApp, appParams } from '../interactive/catalog.js';
import { cleanParam } from '../interactive/params.js';
import { normalizeSensors } from '../interactive/sensorsModel.js';
import { normalizeSketches, nextSketchId, nextSketchName, exampleCode, MAX_SKETCHES, MAX_CODE } from '../interactive/sketches.js';
import { saveMapping, loadMapping } from '../storage/persistence.js';

export function createMapperUi() {
  return {
    selectedId: null,
    selectedPoint: null,
    hoverSurfaceId: null,
    hoverPoint: null,
    dragging: false,
    snapTarget: null,
    busy: null, // text while a media file is being loaded
    savedAt: null,
    playing: true,
    testAll: false, // T: the alignment grid on every surface
    solo: false, // S: only the selected surface is projected
    play: false, // I: play with the interactive content using the mouse / touch screen
  };
}

/**
 * @param {object} deps
 * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D document store
 * @param {import('../mapper/mediaLibrary.js').MediaLibrary} deps.media
 * @param {(msg:string, opts?:object)=>void} deps.toast
 * @param {()=>{width:number, height:number}} [deps.getProjector]  the beamer resolution (shared
 *        with the 3D calibrator); loaded mappings are re-expressed in it
 */
export function createMapperActions({ mstore, media, toast, getProjector = () => mstore.doc.projector }) {
  const selected = () => findSurface(mstore.doc, mstore.ui.selectedId);
  const clampPoint = ([x, y]) => {
    const { width: W, height: H } = mstore.doc.projector;
    return [Math.min(2 * W, Math.max(-W, x)), Math.min(2 * H, Math.max(-H, y))];
  };
  /** Mutates one surface of a draft document. */
  const update = (id, fn, opts) =>
    mstore.updateDoc((d) => {
      const s = findSurface(d, id);
      if (s) fn(s, d);
    }, opts);
  let lockedNoticeAt = 0;
  const lockedNotice = (s) => {
    if (Date.now() - lockedNoticeAt > 2500) toast(`“${s.name}” is vergrendeld — ontgrendel het om het te verplaatsen.`, { kind: 'warn' });
    lockedNoticeAt = Date.now();
  };
  let drag = null; // { id, changed }

  /** Selection that refers to things that no longer exist is dropped (after undo, load …). */
  function fixSelection() {
    const s = selected();
    const patch = {};
    if (!s && mstore.ui.selectedId !== null) {
      patch.selectedId = null;
      patch.selectedPoint = null;
    } else if (s && mstore.ui.selectedPoint !== null && !(mstore.ui.selectedPoint < s.points.length)) {
      patch.selectedPoint = null;
    }
    if (Object.keys(patch).length) mstore.updateUi(patch);
  }

  function add(cols, rows) {
    let id = null;
    mstore.updateDoc((d) => {
      const s = makeSurface(d, { cols, rows });
      d.surfaces.push(s);
      id = s.id;
    });
    mstore.updateUi({ selectedId: id, selectedPoint: null });
    return id;
  }

  const a = {
    fixSelection,

    /* -------------------------------------------------------------- selection */
    selectSurface(id, point = null) {
      if (mstore.ui.selectedId !== id || mstore.ui.selectedPoint !== point) mstore.updateUi({ selectedId: id, selectedPoint: point });
    },
    selectWhole() {
      if (mstore.ui.selectedPoint !== null) mstore.updateUi({ selectedPoint: null });
    },
    deselect() {
      if (mstore.ui.selectedPoint !== null) mstore.updateUi({ selectedPoint: null });
      else if (mstore.ui.selectedId !== null) mstore.updateUi({ selectedId: null });
    },
    selectRelativeSurface(step) {
      const list = mstore.doc.surfaces;
      if (!list.length) return;
      const i = list.findIndex((s) => s.id === mstore.ui.selectedId);
      const next = i < 0 ? list[step > 0 ? 0 : list.length - 1] : list[(i + step + list.length) % list.length];
      a.selectSurface(next.id, null);
    },
    selectRelativePoint(step) {
      const s = selected();
      if (!s) {
        a.selectRelativeSurface(step);
        return;
      }
      const n = s.points.length;
      const i = mstore.ui.selectedPoint;
      a.selectSurface(s.id, i === null ? (step > 0 ? 0 : n - 1) : (i + step + n) % n);
    },
    selectPointByNumber(num) {
      const s = selected();
      if (s && num >= 1 && num <= s.points.length) a.selectSurface(s.id, num - 1);
    },

    /* -------------------------------------------------------------- surfaces */
    addQuad() {
      return add(2, 2);
    },
    addGrid(cols = 3, rows = 3) {
      return add(cols, rows);
    },
    /** A black mask on top of everything (M). */
    addMask() {
      let id = null;
      mstore.updateDoc((d) => {
        const s = makeMask(d);
        d.surfaces.push(s);
        id = s.id;
      });
      mstore.updateUi({ selectedId: id, selectedPoint: null });
      return id;
    },
    duplicate() {
      const s = selected();
      if (!s) return;
      let id = null;
      mstore.updateDoc((d) => {
        id = duplicateSurface(d, s.id)?.id;
      });
      if (id) mstore.updateUi({ selectedId: id, selectedPoint: null });
    },
    remove() {
      const s = selected();
      if (!s) return;
      const i = mstore.doc.surfaces.indexOf(s);
      mstore.updateDoc((d) => removeSurface(d, s.id));
      const rest = mstore.doc.surfaces;
      mstore.updateUi({ selectedId: rest.length ? rest[Math.min(i, rest.length - 1)].id : null, selectedPoint: null });
      toast(`“${s.name}” verwijderd — Ctrl+Z maakt ongedaan.`);
    },
    bringForward() {
      const s = selected();
      if (s) mstore.updateDoc((d) => moveLayer(d, s.id, +1));
    },
    sendBackward() {
      const s = selected();
      if (s) mstore.updateDoc((d) => moveLayer(d, s.id, -1));
    },
    toggleVisible(id = mstore.ui.selectedId) {
      update(id, (s) => (s.visible = !s.visible));
    },
    toggleLocked(id = mstore.ui.selectedId) {
      update(id, (s) => (s.locked = !s.locked));
    },
    rename(name) {
      const s = selected();
      const v = String(name || '').trim().slice(0, 60);
      if (s && v && v !== s.name) update(s.id, (x) => (x.name = v));
    },

    /* -------------------------------------------------------------- shape */
    setGridSize(cols, rows) {
      const s = selected();
      if (!s) return;
      const c = Math.round(Math.min(MAX_GRID, Math.max(2, cols || s.cols)));
      const r = Math.round(Math.min(MAX_GRID, Math.max(2, rows || s.rows)));
      if (c === s.cols && r === s.rows) return;
      update(s.id, (x) => Object.assign(x, setGridSize(x, c, r)));
      mstore.updateUi({ selectedPoint: null });
    },
    /** Inner points back to the plain perspective of the corners (removes all bending). */
    flatten() {
      const s = selected();
      if (s && s.points.length > 4) update(s.id, (x) => Object.assign(x, flattenSurface(x)));
    },
    /** Corners onto the corners of the beamer image (a full-frame surface). */
    fitFrame() {
      const s = selected();
      if (!s) return;
      const { width: W, height: H } = mstore.doc.projector;
      const frame = { ...s, cols: 2, rows: 2, points: [[0, 0], [W, 0], [0, H], [W, H]] };
      update(s.id, (x) => Object.assign(x, resampleSurface(frame, x.cols, x.rows)));
    },

    /* -------------------------------------------------------------- moving points */
    beginDrag(id) {
      drag = { id, changed: false };
      mstore.updateUi({ dragging: true });
    },
    /** Point i of surface id to an absolute position (projector pixels). */
    dragPoint(id, i, pos, snapTarget = null) {
      const s = findSurface(mstore.doc, id);
      if (!s || s.locked) return;
      const p = clampPoint(pos);
      const cur = mstore.ui.snapTarget;
      const sameTarget = cur === snapTarget || (cur && snapTarget && cur[0] === snapTarget[0] && cur[1] === snapTarget[1]);
      if (!sameTarget) mstore.updateUi({ snapTarget });
      if (s.points[i][0] === p[0] && s.points[i][1] === p[1]) return;
      if (drag && !drag.changed) {
        mstore.checkpoint(); // one undo step per drag, only when something actually moved
        drag.changed = true;
      }
      update(id, (x) => (x.points[i] = p), { history: 'none', reason: 'drag' });
    },
    /** All points of a surface: their positions at the start of the drag + an offset. */
    dragSurface(id, startPoints, dx, dy) {
      const s = findSurface(mstore.doc, id);
      if (!s || s.locked) return;
      if (s.points[0][0] === startPoints[0][0] + dx && s.points[0][1] === startPoints[0][1] + dy) return;
      if (drag && !drag.changed) {
        mstore.checkpoint();
        drag.changed = true;
      }
      update(id, (x) => (x.points = startPoints.map(([px, py]) => clampPoint([px + dx, py + dy]))), { history: 'none', reason: 'drag' });
    },
    endDrag() {
      drag = null;
      mstore.updateUi({ dragging: false, snapTarget: null });
    },
    /** Arrow keys / nudge buttons: the selected point, or the whole surface when no point is selected. */
    nudge(dx, dy) {
      const s = selected();
      if (!s) return;
      if (s.locked) {
        lockedNotice(s);
        return;
      }
      const i = mstore.ui.selectedPoint;
      update(
        s.id,
        (x) => {
          if (i === null) x.points = x.points.map(([px, py]) => clampPoint([px + dx, py + dy]));
          else x.points[i] = clampPoint([x.points[i][0] + dx, x.points[i][1] + dy]);
        },
        { history: `nudge:${s.id}:${i}`, reason: 'nudge' },
      );
    },

    /* -------------------------------------------------------------- picture settings */
    /** Opacity, feather, interpolation, colour … (sliders coalesce into one undo step). */
    setProp(patch) {
      const s = selected();
      if (!s) return;
      const clean = {};
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'opacity') clean.opacity = Math.min(1, Math.max(0, Number(v)));
        else if (k === 'feather') clean.feather = Math.min(0.5, Math.max(0, Number(v)));
        else if (k === 'interpolation' && ['smooth', 'linear'].includes(v)) clean.interpolation = v;
        else if (k === 'color' && /^#[0-9a-f]{6}$/i.test(v)) clean.color = v.toLowerCase();
        else if (k === 'visible' || k === 'locked') clean[k] = !!v;
      }
      if ('mask' in patch && !!patch.mask !== !!s.mask) {
        update(s.id, (x, d) => {
          setMask(x, !!patch.mask);
          pruneMedia(d);
        });
        return;
      }
      if (s.mask) delete clean.color; // a mask stays black
      if (Object.values(clean).some((v) => typeof v === 'number' && !Number.isFinite(v))) return;
      if (!Object.keys(clean).length) return;
      update(s.id, (x) => Object.assign(x, clean), { history: `prop:${s.id}:${Object.keys(clean).join(',')}` });
    },
    /* -------------------------------------------------------------- interactive content */
    /** One setting of the selected surface's interactive content (sliders: one undo step). */
    setAppParam(id, value) {
      const s = selected();
      if (!s || s.source !== 'interactive') return;
      const app = findApp(s.app);
      const p = app && app.params.find((x) => x.id === id);
      if (!p) return;
      update(
        s.id,
        (x) => {
          const cur = appParams(x.app, x.appParams[x.app]);
          x.appParams = { ...x.appParams, [x.app]: { ...cur, [id]: cleanParam(p, value) } };
        },
        { history: `param:${s.id}:${s.app}:${id}` },
      );
    },
    /** What the selected surface's content reacts to: pointer | camera | depth | sound. */
    setInput(kind, on) {
      const s = selected();
      if (s && kind in s.inputs) update(s.id, (x) => (x.inputs = { ...x.inputs, [kind]: !!on }));
    },
    /** Sensor settings (doc.sensors), e.g. setSensors('camera', { sensitivity: 0.6 }). */
    setSensors(kind, patch, opts) {
      mstore.updateDoc((d) => {
        const cur = normalizeSensors(d.sensors);
        cur[kind] = { ...cur[kind], ...patch };
        d.sensors = normalizeSensors(cur);
      }, opts);
    },
    togglePlayMode(on = !mstore.ui.play) {
      mstore.updateUi({ play: !!on });
      toast(on ? 'Speelmodus aan: speel met de muis of het aanraakscherm op het beeld. I = terug naar bewerken.' : 'Speelmodus uit: je kunt de vlakken weer verslepen.', { timeout: 3500 });
    },

    /**
     * What the selected surface shows: 'pattern:<id>' | 'color' | 'media:<mediaId>' | 'app:<appId>'.
     */
    /* ---------------------------------------------------------- p5.js sketches */

    /** New sketch (from an example, or a copy); returns its id. Shown on the selected p5 surface. */
    addSketch({ code = exampleCode('empty'), name } = {}) {
      if ((mstore.doc.sketches || []).length >= MAX_SKETCHES) {
        toast(`Maximaal ${MAX_SKETCHES} schetsen.`, { kind: 'warn' });
        return null;
      }
      let id = null;
      mstore.updateDoc((d) => {
        d.sketches = normalizeSketches(d.sketches);
        id = nextSketchId(d.sketches);
        d.sketches.push({ id, name: (name || nextSketchName(d.sketches)).slice(0, 60), code: String(code).slice(0, MAX_CODE) });
        const s = findSurface(d, mstore.ui.selectedId);
        if (s && s.source === 'interactive' && s.app === 'p5') s.sketchId = id;
      });
      return id;
    },
    /** Changes a sketch's name or code (typing in the editor is one undo step per pause). */
    updateSketch(id, patch) {
      const k = (mstore.doc.sketches || []).find((x) => x.id === id);
      if (!k) return;
      mstore.updateDoc(
        (d) => {
          const x = d.sketches.find((y) => y.id === id);
          if (typeof patch.name === 'string') x.name = patch.name.trim().slice(0, 60) || x.name;
          if (typeof patch.code === 'string') x.code = patch.code.replace(/\r\n?/g, '\n').slice(0, MAX_CODE);
        },
        { history: `sketch:${id}:${'code' in patch ? 'code' : 'name'}` },
      );
    },
    removeSketch(id) {
      mstore.updateDoc((d) => {
        d.sketches = (d.sketches || []).filter((k) => k.id !== id);
        for (const s of d.surfaces) if (s.sketchId === id) s.sketchId = d.sketches[0] ? d.sketches[0].id : null;
      });
    },
    /** Which sketch the selected surface runs. */
    setSketch(id) {
      const s = selected();
      if (s && (mstore.doc.sketches || []).some((k) => k.id === id)) update(s.id, (x) => (x.sketchId = id));
    },

    setSource(value) {
      const s = selected();
      if (!s || !value || s.mask) return;
      const [kind, arg] = value.split(':');
      update(s.id, (x, d) => {
        if (kind === 'pattern') {
          x.source = 'pattern';
          x.pattern = arg;
        } else if (kind === 'color') {
          x.source = 'color';
        } else if (kind === 'app' && findApp(arg)) {
          const app = findApp(arg);
          if (x.source !== 'interactive' || x.app !== arg) x.inputs = { ...x.inputs, ...(app.defaultInputs || {}) };
          x.source = 'interactive';
          x.app = arg;
          if (arg === 'p5') {
            if (!d.sketches) d.sketches = [];
            if (!d.sketches.length) d.sketches.push({ id: nextSketchId(d.sketches), name: 'Bellen bij aanraking', code: exampleCode('bubbles') });
            if (!d.sketches.some((k) => k.id === x.sketchId)) x.sketchId = d.sketches[0].id;
          }
        } else if (kind === 'media' && d.media.some((m) => m.id === arg)) {
          x.source = 'media';
          x.mediaId = arg;
        }
        pruneMedia(d);
      });
    },
    flip(axis) {
      const s = selected();
      if (s) update(s.id, (x) => (axis === 'x' ? (x.flipX = !x.flipX) : (x.flipY = !x.flipY)));
    },
    rotate() {
      const s = selected();
      if (s) update(s.id, (x) => (x.rotation = (x.rotation + 90) % 360));
    },
    /** Crop in percent: {x, y, w, h} (any subset). */
    setCrop(patch) {
      const s = selected();
      if (!s) return;
      const c = s.crop.slice();
      const map = { x: 0, y: 1, w: 2, h: 3 };
      for (const [k, v] of Object.entries(patch)) if (k in map && Number.isFinite(v)) c[map[k]] = Math.min(100, Math.max(0, v)) / 100;
      c[2] = Math.max(0.01, Math.min(c[2], 1 - c[0]));
      c[3] = Math.max(0.01, Math.min(c[3], 1 - c[1]));
      update(s.id, (x) => (x.crop = c), { history: `crop:${s.id}` });
    },
    resetCrop() {
      const s = selected();
      if (s) update(s.id, (x) => (x.crop = [0, 0, 1, 1]));
    },

    /* -------------------------------------------------------------- media */
    /** Image or video from a file input onto the selected surface (a new quad when none is selected). */
    async loadMediaFile(file) {
      mstore.updateUi({ busy: `“${file.name}” laden…` });
      try {
        const meta = await media.addFile(file);
        const sel = selected();
        const id = sel && !sel.mask ? sel.id : add(2, 2);
        mstore.updateDoc((d) => {
          d.media.push(meta);
          const s = findSurface(d, id);
          s.source = 'media';
          s.mediaId = meta.id;
          s.crop = [0, 0, 1, 1];
          pruneMedia(d);
        });
        const s = findSurface(mstore.doc, id);
        const what =
          meta.kind === 'video'
            ? `Video (${meta.width} × ${meta.height}${meta.duration > 0 ? `, ${meta.duration.toFixed(1)} s` : ''}, herhalen, geluid uit)`
            : `Afbeelding (${meta.width} × ${meta.height})`;
        toast(`${what} “${file.name}” staat op ${s ? s.name : 'het vlak'}.`, { kind: 'ok' });
        return true;
      } catch (err) {
        toast(err.message || String(err), { kind: 'error', timeout: 10000 });
        return false;
      } finally {
        mstore.updateUi({ busy: null });
      }
    },
    /** Picks the file again for media that is missing in this browser (or failed). */
    async relinkMedia(file) {
      const s = selected();
      const meta = s && mstore.doc.media.find((m) => m.id === s.mediaId);
      if (!meta) return;
      mstore.updateUi({ busy: `“${file.name}” laden…` });
      try {
        const entry = await media.relink(meta.id, file, meta.kind);
        mstore.updateDoc((d) => {
          const m = d.media.find((x) => x.id === meta.id);
          Object.assign(m, { name: file.name, mime: file.type || '', size: file.size, width: entry.width, height: entry.height, duration: entry.duration });
        }, { history: 'none' });
        toast(`“${file.name}” opnieuw gekoppeld.`, { kind: 'ok' });
      } catch (err) {
        toast(err.message || String(err), { kind: 'error', timeout: 10000 });
      } finally {
        mstore.updateUi({ busy: null });
      }
    },
    /** Sound on/off for the video on the selected surface (called inside the click: autoplay rules). */
    toggleMute() {
      const s = selected();
      const meta = s && s.source === 'media' ? mstore.doc.media.find((m) => m.id === s.mediaId) : null;
      if (!meta || meta.kind !== 'video') {
        toast('Selecteer een vlak met een video.', { kind: 'warn' });
        return;
      }
      const muted = !meta.muted;
      media.setMuted(meta.id, muted);
      mstore.updateDoc((d) => {
        d.media.find((m) => m.id === meta.id).muted = muted;
      }, { history: 'none' });
    },
    togglePlay() {
      media.togglePlaying();
      mstore.updateUi({ playing: media.playing });
    },
    restartVideos() {
      media.restartAll();
    },

    /* -------------------------------------------------------------- alignment aids (not saved) */
    toggleTestAll(force) {
      const on = typeof force === 'boolean' ? force : !mstore.ui.testAll;
      if (on !== mstore.ui.testAll) mstore.updateUi({ testAll: on });
    },
    toggleSolo(force) {
      const on = typeof force === 'boolean' ? force : !mstore.ui.solo;
      if (on === mstore.ui.solo) return;
      mstore.updateUi({ solo: on });
      if (on && !selected()) toast('Solo: selecteer het vlak dat je alleen wilt zien.', { kind: 'warn' });
    },

    /* -------------------------------------------------------------- display */
    setDisplay(patch) {
      mstore.updateDoc((d) => Object.assign(d.display, patch), { history: `display:${Object.keys(patch).join(',')}` });
    },

    /* -------------------------------------------------------------- history & storage */
    undo() {
      if (!mstore.undo()) toast('Niets om ongedaan te maken.');
      fixSelection();
    },
    redo() {
      if (!mstore.redo()) toast('Niets om opnieuw te doen.');
      fixSelection();
    },
    saveLocal() {
      try {
        const savedAt = saveMapping(mstore.doc);
        mstore.updateUi({ savedAt });
        toast('2D-mapping opgeslagen in deze browser (localStorage).', { kind: 'ok' });
      } catch (err) {
        toast(`Opslaan mislukt: ${err.message}`, { kind: 'error' });
      }
    },
    loadLocal() {
      let saved;
      try {
        saved = loadMapping();
      } catch (err) {
        toast(err.message, { kind: 'error' });
        return;
      }
      if (!saved) {
        toast('Er is nog geen opgeslagen 2D-mapping.', { kind: 'warn' });
        return;
      }
      a.applyDoc(saved.doc);
      toast(`2D-mapping geladen (opgeslagen ${new Date(saved.savedAt).toLocaleString('nl-NL')}).`, { kind: 'ok' });
    },
    /** Replaces the whole 2D document (load, import) — undoable. */
    applyDoc(doc) {
      const d = JSON.parse(JSON.stringify(doc));
      const { width, height } = getProjector();
      rescaleMapperDoc(d, width, height); // saved at another beamer resolution: same physical picture
      mstore.replaceDoc(d);
      fixSelection();
    },
    reset() {
      const doc = createDefaultMapperDoc(getProjector());
      mstore.replaceDoc(doc);
      mstore.updateUi({ selectedId: doc.surfaces[0].id, selectedPoint: null });
    },
    describe(s) {
      return `${s.name} · ${surfaceKind(s)}`;
    },
  };
  return a;
}
