/**
 * panel.js — the side panel.
 *
 * Two responsibilities, kept apart:
 *   bind()    every control calls exactly one action (see actions.js) — no state is changed here;
 *   render()  reflects the current state in the controls, the anchor list and the results.
 * render() is called (at most once per animation frame) after every state change; it only
 * touches the DOM where something actually changed, so it is cheap enough to run while dragging.
 */

import { SHORTCUTS } from './interaction.js';
import { activeAnchors } from '../core/anchors.js';
import { describeCamera } from '../calibration/pinhole.js';
import { MIN_POINTS_POSE, MIN_POINTS_INTRINSICS } from '../calibration/solver.js';
import { blenderCameraFromOpenCV } from '../export/cameraConversion.js';
import { savedCalibrationInfo } from '../storage/persistence.js';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;

export const WARNING_TEXT = {
  coplanar:
    'Alle geplaatste ankers liggen in één vlak: brandpunt (FOV) en lens shift zijn dan niet te bepalen. Plaats ook ankers op een ander vlak (bijv. de bovenkant of een zijkant).',
  'pose-only': `Minder dan ${MIN_POINTS_INTRINSICS} ankers: alleen positie en rotatie zijn berekend, met een aangenomen brandpunt. Plaats ${MIN_POINTS_INTRINSICS}+ ankers op meerdere vlakken om ook de FOV te schatten.`,
  'high-error':
    'Grote afwijking (> 3 px). Staat elk anker op de juiste hoek? Kloppen de afmetingen van het object? Is de beamer-resolutie juist?',
  'weak-focal':
    'Het brandpunt is onzeker (> 5 %). Gebruik ankers die meer diepte hebben of verder uit elkaar liggen, of kies "Vast: bekende throw ratio".',
  'extreme-shift':
    'Ongebruikelijk grote lens shift — controleer de ankers, of kies bij "Lens shift" de optie Verticaal of Geen.',
};

/** Colour class for a reprojection error in pixels. */
export function errorClass(px) {
  if (!Number.isFinite(px)) return '';
  return px <= 1 ? 'good' : px <= 3 ? 'mid' : 'bad';
}

const fmt = (v, digits = 1) => (Number.isFinite(v) ? v.toFixed(digits) : '–');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Sets an input's value unless the user is editing it right now. */
function setValue(el, value) {
  if (!el || document.activeElement === el) return;
  const v = String(value);
  if (el.value !== v) el.value = v;
}

function setChecked(el, value) {
  if (el && el.checked !== !!value) el.checked = !!value;
}

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function setHtml(el, html) {
  if (el && el.__html !== html) {
    el.innerHTML = html;
    el.__html = html;
  }
}

export class Panel {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions
   * @param {import('./beamerMode.js').BeamerMode} deps.beamer
   * @param {import('../model/modelRuntime.js').ModelRuntime} deps.runtime
   * @param {import('../calibration/calibrationService.js').CalibrationService} deps.service
   * @param {Function} deps.toast
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.objectTab = null; // 'box' | 'custom' — which object fields are shown
    this.anchorIds = '';
    this.rows = new Map();
    this.presets = new Set([...$('proj-preset').options].map((o) => o.value));
    this.bind();
    this.renderShortcuts();
  }

  /* ================================================================== bindings */

  bind() {
    const { actions, store, beamer } = this;
    const on = (id, event, fn) => $(id).addEventListener(event, fn);
    const num = (id) => parseFloat($(id).value);

    // history
    on('btn-undo', 'click', () => actions.undo());
    on('btn-redo', 'click', () => actions.redo());

    // 1. beamer
    on('proj-preset', 'change', (e) => {
      const v = e.target.value;
      if (v === 'custom') {
        $('proj-w').focus();
        return;
      }
      const [w, h] = v.split('x').map(Number);
      actions.setProjector(w, h);
    });
    const commitProjector = () => {
      const w = num('proj-w');
      const h = num('proj-h');
      if (Number.isFinite(w) && Number.isFinite(h)) actions.setProjector(w, h);
    };
    on('proj-w', 'change', commitProjector);
    on('proj-h', 'change', commitProjector);
    on('proj-detect', 'click', () => {
      const { width, height } = beamer.currentScreenPixels();
      if (width === store.doc.projector.width && height === store.doc.projector.height) {
        this.toast(`Dit scherm is ${width} × ${height} px — dat is al ingesteld.`);
      } else {
        actions.setProjector(width, height);
      }
    });
    if (beamer.multiScreenSupported) {
      $('screens-block').hidden = false;
      on('screens-find', 'click', async () => {
        try {
          const screens = await beamer.detectScreens();
          const sel = $('screen-select');
          sel.innerHTML = '<option value="">Huidig scherm</option>';
          for (const s of screens) {
            const o = document.createElement('option');
            o.value = String(s.index);
            o.textContent = `${s.label} — ${s.width} × ${s.height}${s.isPrimary ? ' (primair)' : ''}`;
            if (beamer.selectedScreen === s.screen) o.selected = true;
            sel.appendChild(o);
          }
          const chosen = screens.find((s) => s.screen === beamer.selectedScreen);
          this.toast(`${screens.length} scherm(en) gevonden${chosen ? ` — doel: ${chosen.label}` : ''}.`);
          if (chosen) actions.setProjector(chosen.width, chosen.height);
        } catch (err) {
          this.toast(`Schermen opvragen mislukt: ${err.message}`, { kind: 'error' });
        }
      });
      on('screen-select', 'change', (e) => {
        const s = beamer.selectScreen(e.target.value);
        if (s) actions.setProjector(s.width, s.height);
      });
    }
    on('btn-beamer', 'click', () => beamer.toggle());

    // 2. object
    on('kind-box', 'click', () => {
      this.objectTab = 'box';
      actions.useBox();
      this.render(store);
    });
    on('kind-custom', 'click', () => {
      this.objectTab = 'custom';
      if (this.runtime.hasCustom && store.doc.model.custom) actions.useCustom();
      this.render(store);
    });
    for (const [id, key] of [
      ['box-w', 'width'],
      ['box-h', 'height'],
      ['box-d', 'depth'],
    ]) {
      on(id, 'change', () => {
        const v = num(id);
        if (Number.isFinite(v) && v > 0) actions.setBox({ [key]: v });
        else this.render(store);
      });
    }
    on('model-file', 'change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) await actions.loadModelFile(file);
    });
    on('model-unit', 'change', (e) => actions.setModelSettings({ unit: e.target.value }));
    on('model-up', 'change', (e) => actions.setModelSettings({ upAxis: e.target.value }));
    on('model-recenter', 'change', (e) => actions.setModelSettings({ recenter: e.target.checked }));
    on('model-pick', 'click', () => actions.togglePickMode());
    on('model-suggest', 'click', () => actions.suggestModelAnchors());

    // 3. anchors
    on('anchor-list', 'click', (e) => {
      const row = e.target.closest('li[data-id]');
      if (!row) return;
      const id = row.dataset.id;
      const btn = e.target.closest('button[data-act]');
      if (!btn) {
        actions.select(store.ui.selectedId === id ? null : id);
        return;
      }
      const a = store.doc.anchors.find((x) => x.id === id);
      if (!a) return;
      if (btn.dataset.act === 'place') {
        if (a.placed) actions.unplace(id);
        else actions.placeAtPrediction(id);
        actions.select(id);
      } else if (btn.dataset.act === 'hide') {
        actions.toggleHidden(id);
      } else if (btn.dataset.act === 'delete') {
        actions.deleteAnchor(id);
      }
    });
    on('anchors-unplace-all', 'click', () => actions.unplaceAll());
    on('camera-reset', 'click', () => actions.resetCamera());
    on('nav-toggle', 'click', () => actions.toggleNavMode());
    on('man-add', 'click', () => {
      const p = [num('man-x'), num('man-y'), num('man-z')].map((v) => v / 100);
      actions.addManualAnchor(p, $('man-name').value.trim());
      $('man-name').value = '';
    });

    // 4. calibration
    on('solver-focal', 'change', (e) => {
      const patch = { focalMode: e.target.value };
      // Switching to a fixed lens: start from the current estimate (the user can type the spec).
      if (e.target.value === 'fixed' && store.doc.solution && store.doc.solution.mode === 'full') {
        patch.throwRatio = Math.round((store.doc.camera.fx / store.doc.projector.width) * 1000) / 1000;
      }
      actions.setSolver(patch);
    });
    on('solver-throw', 'change', () => {
      const v = num('solver-throw');
      if (Number.isFinite(v) && v >= 0.05 && v <= 50) actions.setSolver({ throwRatio: v });
      else this.render(store);
    });
    on('solver-pp', 'change', (e) => actions.setSolver({ principalPoint: e.target.value }));
    on('solver-method', 'change', (e) => actions.setSolver({ pnpMethod: e.target.value }));
    on('solver-auto', 'change', (e) => actions.setSolver({ autoSolve: e.target.checked }));
    on('btn-solve', 'click', () => actions.solveNow());

    // 5. display
    on('disp-line-color', 'input', (e) => actions.setDisplay({ lineColor: e.target.value }));
    on('disp-line-width', 'input', (e) => actions.setDisplay({ lineWidth: parseFloat(e.target.value) }));
    on('disp-anchor-color', 'input', (e) => actions.setDisplay({ anchorColor: e.target.value }));
    on('disp-cross', 'input', (e) => actions.setDisplay({ crosshairSize: parseFloat(e.target.value) }));
    on('disp-label', 'input', (e) => actions.setDisplay({ labelSize: parseFloat(e.target.value) }));
    on('disp-faces', 'change', (e) => actions.setDisplay({ faces: e.target.value }));
    on('disp-brightness', 'input', (e) => actions.setDisplay({ faceBrightness: parseFloat(e.target.value) }));
    on('disp-wireframe', 'change', (e) => actions.setDisplay({ wireframe: e.target.value }));
    for (const [id, key] of [
      ['disp-hidden', 'hiddenLines'],
      ['disp-labels', 'showLabels'],
      ['disp-unplaced', 'showUnplaced'],
      ['disp-residuals', 'showResiduals'],
      ['disp-hud', 'showHud'],
      ['disp-frame', 'showFrame'],
    ]) {
      on(id, 'change', (e) => actions.setDisplay({ [key]: e.target.checked }));
    }

    // 6. save & export
    on('btn-save', 'click', () => actions.saveLocal());
    on('btn-load', 'click', () => actions.loadLocal());
    on('btn-download', 'click', () => actions.downloadJson());
    on('import-file', 'change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) await actions.importJson(file);
    });
    on('exp-sensor', 'change', () => {
      const v = num('exp-sensor');
      if (Number.isFinite(v) && v >= 1 && v <= 100) actions.setExport({ sensorWidth: v });
      else this.render(store);
    });
    on('exp-obj', 'change', (e) => actions.setExport({ objectName: e.target.value.trim() || 'PM_Object' }));
    on('exp-cam', 'change', (e) => actions.setExport({ cameraName: e.target.value.trim() || 'PM_Beamer' }));
    on('exp-clear', 'change', (e) => actions.setExport({ clearScene: e.target.checked }));
    on('exp-units', 'change', (e) => actions.setExport({ setMetricUnits: e.target.checked }));
    on('exp-join', 'change', (e) => actions.setExport({ joinTriangles: e.target.checked }));
    on('btn-export', 'click', () => actions.exportBlender());

    // Give keyboard focus back to the projection after using a control, so the arrow keys move
    // the selected anchor again instead of changing a dropdown or slider by accident.
    const panelEl = $('panel');
    panelEl.addEventListener('change', (e) => {
      const t = e.target;
      if (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && ['range', 'checkbox', 'color'].includes(t.type))) t.blur();
    });
    panelEl.addEventListener('focusin', (e) => {
      if (e.target.tagName === 'INPUT') e.target.dataset.orig = e.target.value;
    });
    panelEl.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t.tagName === 'INPUT' && ['number', 'text'].includes(t.type) && (e.key === 'Enter' || e.key === 'Escape')) {
        if (e.key === 'Escape' && t.dataset.orig !== undefined) t.value = t.dataset.orig; // discard the edit
        t.blur(); // Enter: blurring commits the value through the 'change' event
        e.stopPropagation();
      }
    });

    // The explicit save slot can also change in another tab.
    window.addEventListener('storage', () => {
      const info = savedCalibrationInfo();
      store.updateUi({ savedAt: info ? info.savedAt : null });
    });
  }

  renderShortcuts() {
    $('shortcuts').innerHTML = SHORTCUTS.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
  }

  /* ================================================================== render */

  /** @param {{doc:object, ui:object}} state */
  render(state) {
    const { doc, ui } = state;
    this.renderHeader(doc, ui);
    this.renderProjector(doc, ui);
    this.renderObject(doc, ui);
    this.renderAnchors(doc, ui);
    this.renderSolver(doc, ui);
    this.renderDisplay(doc);
    this.renderExport(doc, ui);
  }

  renderHeader(doc, ui) {
    $('btn-undo').disabled = !this.store.canUndo();
    $('btn-redo').disabled = !this.store.canRedo();
    const el = $('cv-status');
    const cls = `cv-status ${ui.cv.status}`;
    if (el.className !== cls) el.className = cls;
    setText($('cv-text'), ui.cv.message || '');
    const pct = `${Math.round((ui.cv.progress || 0) * 100)}%`;
    if ($('cv-bar').style.width !== pct) $('cv-bar').style.width = pct;
  }

  renderProjector(doc, ui) {
    const { width, height } = doc.projector;
    const key = `${width}x${height}`;
    const preset = $('proj-preset');
    if (document.activeElement !== preset) preset.value = this.presets.has(key) ? key : 'custom';
    setValue($('proj-w'), width);
    setValue($('proj-h'), height);
    const btn = $('btn-beamer');
    setText(btn, ui.beamer ? '⛶ Verlaat Beamer Mode (F / Esc)' : '⛶ Toggle Fullscreen (Beamer Mode)');
    btn.classList.toggle('active', ui.beamer);
  }

  renderObject(doc, ui) {
    // Follow the document when its model kind changes (undo, load …).
    if (this.lastKind !== doc.model.kind) {
      this.objectTab = doc.model.kind;
      this.lastKind = doc.model.kind;
    }
    const tab = this.objectTab || doc.model.kind;
    $('kind-box').classList.toggle('active', tab === 'box');
    $('kind-custom').classList.toggle('active', tab === 'custom');
    $('box-fields').hidden = tab !== 'box';
    $('custom-fields').hidden = tab !== 'custom';

    const { box } = doc.model;
    setValue($('box-w'), box.width);
    setValue($('box-h'), box.height);
    setValue($('box-d'), box.depth);

    const custom = doc.model.custom;
    const active = doc.model.kind === 'custom';
    for (const id of ['model-unit', 'model-up', 'model-recenter', 'model-pick', 'model-suggest']) {
      $(id).disabled = !active || !custom || ui.modelBusy;
    }
    if (custom) {
      setValue($('model-unit'), custom.unit);
      setValue($('model-up'), custom.upAxis);
      setChecked($('model-recenter'), custom.recenter);
    }
    $('model-pick').classList.toggle('active', !!ui.pickMode);

    let info = '';
    if (ui.modelBusy) {
      info = 'Model laden en analyseren…';
    } else if (custom) {
      const mesh = active ? this.runtime.current : null;
      if (active && !mesh) {
        info = `<b>${esc(custom.name)}</b> is niet geladen in deze browser — upload het bestand opnieuw.`;
      } else {
        const size = mesh
          ? mesh.bounds.max.map((v, i) => ((v - mesh.bounds.min[i]) * 100).toFixed(1)).join(' × ') + ' cm'
          : '';
        const counts = mesh
          ? `${mesh.vertices.length} hoekpunten · ${mesh.faces.length} driehoeken · ${mesh.edges.length} randen`
          : `${custom.vertexCount} hoekpunten`;
        info = `<b>${esc(custom.name)}</b>${size ? ` — ${size}` : ''}<br>${counts}${active ? '' : '<br>Klik op “Eigen model” om het te gebruiken.'}`;
      }
    } else {
      info = 'Nog geen model geüpload. OBJ en GLB (glTF binary) worden ondersteund.';
    }
    setHtml($('model-info'), info);
  }

  renderAnchors(doc, ui) {
    const list = $('anchor-list');
    const ids = doc.anchors.map((a) => a.id).join('|');
    if (ids !== this.anchorIds) {
      this.anchorIds = ids;
      this.rows.clear();
      list.innerHTML = '';
      for (const a of doc.anchors) {
        const li = document.createElement('li');
        li.className = 'anchor';
        li.dataset.id = a.id;
        li.innerHTML =
          '<span class="badge"></span><span class="name"><span class="nm"></span><small></small></span>' +
          '<span class="state"></span><span class="acts">' +
          '<button type="button" data-act="place"></button>' +
          '<button type="button" data-act="hide" title="Verbergen: niet tonen en niet gebruiken (bijv. een hoek die de beamer niet ziet)">⊘</button>' +
          (a.source !== 'box' ? '<button type="button" data-act="delete" title="Anker verwijderen">✕</button>' : '') +
          '</span>';
        list.appendChild(li);
        this.rows.set(a.id, {
          li,
          badge: li.querySelector('.badge'),
          nm: li.querySelector('.nm'),
          pos: li.querySelector('small'),
          state: li.querySelector('.state'),
          place: li.querySelector('[data-act="place"]'),
          hide: li.querySelector('[data-act="hide"]'),
        });
      }
    }
    const errors = doc.solution && doc.solution.errors ? doc.solution.errors : {};
    for (const a of doc.anchors) {
      const r = this.rows.get(a.id);
      if (!r) continue;
      const cls = `anchor${a.placed ? ' placed' : ''}${a.id === ui.selectedId ? ' selected' : ''}${a.hidden ? ' is-hidden' : ''}`;
      if (r.li.className !== cls) r.li.className = cls;
      setText(r.badge, a.label);
      setText(r.nm, a.name || `anker ${a.label}`);
      setText(r.pos, a.position.map((v) => (v * 100).toFixed(1)).join(', ') + ' cm');
      let state;
      if (a.hidden) state = '<span>verborgen</span>';
      else if (!a.placed) state = '<span>niet geplaatst</span>';
      else {
        const err = errors[a.id];
        state = `${Math.floor(a.uv[0])}, ${Math.floor(a.uv[1])}${Number.isFinite(err) ? ` · <span class="${errorClass(err)}">${err.toFixed(1)} px</span>` : ''}`;
      }
      setHtml(r.state, state);
      setText(r.place, a.placed ? '⟲' : '◎');
      r.place.title = a.placed ? 'Loslaten (Delete)' : 'Voorspelde positie als plaatsing accepteren (Enter)';
      r.place.disabled = !!a.hidden;
      r.hide.classList.toggle('on', !!a.hidden);
    }

    // selected row stays in view (keyboard selection with Tab / 1–9)
    if (ui.selectedId !== this.lastSelected) {
      this.lastSelected = ui.selectedId;
      const r = this.rows.get(ui.selectedId);
      if (r) r.li.scrollIntoView({ block: 'nearest' });
    }

    const visible = doc.anchors.filter((a) => !a.hidden).length;
    const active = activeAnchors(doc.anchors).length;
    let summary = `<b>${active}</b> van ${visible} ankers geplaatst`;
    if (active < MIN_POINTS_POSE) summary += ` — nog ${MIN_POINTS_POSE - active} nodig voor een eerste oplossing`;
    else if (active < MIN_POINTS_INTRINSICS) summary += ` — ${MIN_POINTS_INTRINSICS}+ nodig om ook FOV/lens shift te schatten`;
    setHtml($('anchor-summary'), summary);

    $('nav-toggle').classList.toggle('active', !!ui.navMode);
    setText($('nav-toggle'), ui.navMode ? 'Camera vrij: AAN (V)' : 'Camera vrij (V)');
    $('anchors-unplace-all').disabled = !doc.anchors.some((a) => a.placed);
  }

  renderSolver(doc, ui) {
    const s = doc.solver;
    setValue($('solver-focal'), s.focalMode);
    setValue($('solver-throw'), s.throwRatio);
    $('throw-field').hidden = s.focalMode !== 'fixed';
    setValue($('solver-pp'), s.principalPoint);
    setValue($('solver-method'), s.pnpMethod);
    setChecked($('solver-auto'), s.autoSolve);
    $('btn-solve').disabled = ui.cv.status !== 'ready';
    setText($('btn-solve'), ui.cv.status === 'ready' ? 'Bereken kalibratie (R)' : 'Wachten op OpenCV.js…');

    const st = $('solve-status');
    const status = ui.solveStatus;
    const stCls = `solve-status ${status ? status.kind : ''}`;
    if (st.className !== stCls) st.className = stCls;
    setText(st, status ? status.text : '');

    setHtml($('results'), this.resultsHtml(doc));
  }

  resultsHtml(doc) {
    const sol = doc.solution;
    const { width: W, height: H } = doc.projector;
    const cam = doc.camera;
    const info = describeCamera(cam, W, H);
    const bl = blenderCameraFromOpenCV(cam, W, H, doc.export.sensorWidth);
    const stale = sol && this.service.isStale(doc);

    let pill;
    if (!sol) pill = '<span class="pill">Nog niet berekend — startcamera</span>';
    else if (stale) pill = '<span class="pill warn">Verouderd — ankers gewijzigd</span>';
    else if (sol.rms > 3) pill = '<span class="pill bad">Grote afwijking</span>';
    else if (sol.mode === 'full') pill = '<span class="pill ok">Volledige kalibratie (pose + lens)</span>';
    else pill = '<span class="pill warn">Alleen positie/rotatie</span>';

    const rows = [];
    if (sol) {
      rows.push(
        ['RMS-fout', `<span class="${errorClass(sol.rms)}">${fmt(sol.rms, 2)} px</span> <span style="color:var(--dim)">(max ${fmt(sol.maxError, 2)} px)</span>`, 'big'],
        ['Ankers gebruikt', `${sol.count}`],
      );
    }
    const sf = sol && sol.stdDev && Number.isFinite(sol.stdDev.f) ? ` ± ${fmt(sol.stdDev.f, 1)}` : '';
    rows.push(
      ['sep', 'Lens'],
      ['Brandpunt', `${fmt(cam.fx, 1)} px${sf}`],
      ['FOV', `H ${fmt(info.hfovDeg, 2)}° · V ${fmt(info.vfovDeg, 2)}°`],
      ['Throw ratio', fmt(info.throwRatio, 3)],
      ['Lens shift', `X ${fmt(info.shiftX * 100, 1)} % · Y ${fmt(info.shiftY * 100, 1)} %`],
      ['Hoofdpunt', `cx ${fmt(cam.cx, 1)} · cy ${fmt(cam.cy, 1)} px`],
      ['sep', 'Beamer in Blender (Z-up, m)'],
      ['Locatie', bl.location.map((v) => fmt(v, 4)).join(', ')],
      ['Rotatie XYZ', bl.rotationEulerXYZ.map((v) => `${fmt(v * DEG, 2)}°`).join(', ')],
      ['Afstand', `${fmt(info.distance, 3)} m tot de oorsprong`],
      ['Focal length', `${fmt(bl.lens, 2)} mm (sensor ${fmt(bl.sensorWidth, 1)} mm)`],
      ['Shift X / Y', `${fmt(bl.shiftX, 4)} / ${fmt(bl.shiftY, 4)}`],
      ['sep', 'OpenCV'],
      ['rvec', cam.rvec.map((v) => fmt(v, 5)).join(', ')],
      ['tvec (m)', cam.tvec.map((v) => fmt(v, 4)).join(', ')],
    );
    if (sol) rows.push(['Solver', `${esc(sol.poseSource || '')} · ${fmt(sol.ms, 0)} ms`]);

    const dl = rows
      .map(([k, v, cls]) => (k === 'sep' ? `<div class="sep">${v}</div>` : `<dt>${k}</dt><dd${cls ? ` class="${cls}"` : ''}>${v}</dd>`))
      .join('');
    const warnings = sol && !stale && sol.warnings && sol.warnings.length
      ? `<ul class="warnings">${sol.warnings.map((w) => `<li>${esc(WARNING_TEXT[w] || w)}</li>`).join('')}</ul>`
      : '';
    return `${pill}<dl class="kv">${dl}</dl>${warnings}`;
  }

  renderDisplay(doc) {
    const d = doc.display;
    setValue($('disp-line-color'), d.lineColor);
    setValue($('disp-line-width'), d.lineWidth);
    setText($('disp-line-width-out'), `${d.lineWidth} px`);
    setValue($('disp-anchor-color'), d.anchorColor);
    setValue($('disp-cross'), d.crosshairSize);
    setText($('disp-cross-out'), `${d.crosshairSize} px`);
    setValue($('disp-label'), d.labelSize);
    setText($('disp-label-out'), `${d.labelSize} px`);
    setValue($('disp-faces'), d.faces);
    setValue($('disp-brightness'), d.faceBrightness);
    $('disp-brightness').disabled = d.faces === 'off';
    setValue($('disp-wireframe'), d.wireframe);
    setChecked($('disp-hidden'), d.hiddenLines);
    setChecked($('disp-labels'), d.showLabels);
    setChecked($('disp-unplaced'), d.showUnplaced);
    setChecked($('disp-residuals'), d.showResiduals);
    setChecked($('disp-hud'), d.showHud);
    setChecked($('disp-frame'), d.showFrame);
  }

  renderExport(doc, ui) {
    const e = doc.export;
    setValue($('exp-sensor'), e.sensorWidth);
    setValue($('exp-obj'), e.objectName);
    setValue($('exp-cam'), e.cameraName);
    setChecked($('exp-clear'), e.clearScene);
    setChecked($('exp-units'), e.setMetricUnits);
    setChecked($('exp-join'), e.joinTriangles);
    $('exp-join').disabled = doc.model.kind !== 'custom';
    $('btn-load').disabled = !ui.savedAt;
    setText(
      $('saved-info'),
      ui.savedAt
        ? `Opgeslagen kalibratie: ${new Date(ui.savedAt).toLocaleString('nl-NL')}. Wijzigingen worden daarnaast automatisch bewaard.`
        : 'Nog geen opgeslagen kalibratie. Wijzigingen worden wel automatisch bewaard (herladen is veilig).',
    );
  }
}
