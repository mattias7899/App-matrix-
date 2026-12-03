/**
 * main.js — application bootstrap.
 *
 *   UI (panel, floating panel, mouse/keyboard) ──actions──▶ store (doc + ui, undo/redo)
 *                                                             │ subscribe
 *            ┌────────────────────────────────────────────────┼──────────────────────────┐
 *            ▼                                                ▼                          ▼
 *   CalibrationService (OpenCV.js)              frame loop (1× per animation frame)   autosave
 *   re-solves when anchors change and           Three.js wireframe + 2D anchor        (localStorage,
 *   writes camera + solution into the doc       overlay + panels                      debounced)
 *
 * Module map:  calibration/ = maths (OpenCV bridge, solver)   render/ = Three.js + overlay
 *              export/ = Blender script generator              ui/ = panels, input, beamer mode
 *              model/ = box + OBJ/GLB models                   storage/ = save / load
 */

import { createStore } from './core/store.js';
import { createDefaultDoc, createDefaultUi, APP_VERSION } from './core/defaults.js';
import { activeAnchors } from './core/anchors.js';
import { readAutosave, writeAutosave, savedCalibrationInfo } from './storage/persistence.js';
import { ModelRuntime } from './model/modelRuntime.js';
import { SceneRenderer } from './render/sceneRenderer.js';
import { AnchorOverlay } from './render/overlay.js';
import { CalibrationService } from './calibration/calibrationService.js';
import { OpenCvBridge } from './calibration/opencvBridge.js';
import { loadOpenCV } from './calibration/opencvLoader.js';
import { projectPoints, describeCamera } from './calibration/pinhole.js';
import { MIN_POINTS_POSE } from './calibration/solver.js';
import { createActions } from './ui/actions.js';
import { Interaction } from './ui/interaction.js';
import { BeamerMode } from './ui/beamerMode.js';
import { Panel } from './ui/panel.js';
import { FloatingPanel } from './ui/floatingPanel.js';
import { initToasts, toast } from './ui/toast.js';

const $ = (id) => document.getElementById(id);
const AUTOSAVE_DELAY_MS = 400;
const IDLE_CURSOR_MS = 2500;
const WINDOW_PADDING_CSS = 20;

function boot() {
  initToasts($('toasts'));

  /* ------------------------------------------------------------------ state */
  const restored = readAutosave();
  const ui = createDefaultUi();
  const saved = savedCalibrationInfo();
  ui.savedAt = saved ? saved.savedAt : null;
  const store = createStore({ doc: restored ? restored.doc : createDefaultDoc(), ui });

  /* ------------------------------------------------------------------ modules */
  const runtime = new ModelRuntime();
  const renderer = new SceneRenderer($('gl'));
  const overlay = new AnchorOverlay($('overlay'));
  const service = new CalibrationService(store);
  const actions = createActions({ store, runtime, service, toast });
  const beamer = new BeamerMode({ store, actions, toast });
  const panel = new Panel({ store, actions, beamer, runtime, service, toast });
  const floating = new FloatingPanel({ store, actions, beamer });

  /** Anchor id → [u, v, depth] with the current camera (cached per document version). */
  let projCache = { doc: null, map: new Map() };
  const getProjected = () => {
    const doc = store.doc;
    if (projCache.doc !== doc) {
      const pts = projectPoints(doc.camera, doc.anchors.map((a) => a.position));
      projCache = { doc, map: new Map(doc.anchors.map((a, i) => [a.id, pts[i]])) };
    }
    return projCache.map;
  };

  new Interaction({
    surface: $('overlay'),
    store,
    actions,
    getProjected,
    renderer,
    runtime,
    toggleBeamer: () => beamer.toggle(),
  });

  /* ------------------------------------------------------------------ layout */
  // The frame (WebGL + overlay canvases) has the aspect ratio of the beamer. In Beamer Mode it
  // maps 1:1 onto screen pixels whenever the screen resolution equals the beamer resolution.
  const frame = $('frame');
  const stage = $('stage');
  let layoutKey = '';
  function layout() {
    const { doc, ui: u } = store;
    const dpr = window.devicePixelRatio || 1;
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const { width: W, height: H } = doc.projector;
    const key = `${sw}:${sh}:${dpr}:${W}:${H}:${u.beamer}`;
    if (key === layoutKey || sw < 2 || sh < 2) return;
    layoutKey = key;
    const pad = u.beamer ? 0 : WINDOW_PADDING_CSS;
    const fit = Math.min(((sw - 2 * pad) * dpr) / W, ((sh - 2 * pad) * dpr) / H); // device px per projector px
    let devW;
    let devH;
    if (u.beamer && fit > 0.985 && fit < 1.015) {
      devW = W; // exact 1:1 — one projector pixel is one screen pixel
      devH = H;
    } else {
      devW = Math.max(1, Math.floor(W * fit));
      devH = Math.max(1, Math.floor(H * fit));
    }
    const cssW = devW / dpr;
    const cssH = devH / dpr;
    const left = Math.round(((sw - cssW) / 2) * dpr) / dpr; // on the device-pixel grid
    const top = Math.round(((sh - cssH) / 2) * dpr) / dpr;
    // In Beamer Mode a frame that is a few pixels too large is pinned to the top-left corner,
    // so projector pixel (x, y) stays screen pixel (x, y).
    frame.style.left = `${u.beamer ? Math.max(0, left) : left}px`;
    frame.style.top = `${u.beamer ? Math.max(0, top) : top}px`;
    frame.style.width = `${cssW}px`;
    frame.style.height = `${cssH}px`;
    renderer.setSize(devW, devH, devW / W);
    overlay.setSize(cssW, cssH, dpr);
  }

  /* ------------------------------------------------------------------ frame loop */
  let frameRequested = false;
  let lastDisplay = '';
  function requestFrame() {
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(drawFrame);
  }

  function drawFrame() {
    frameRequested = false;
    const { doc, ui: u } = store;
    const body = document.body.classList;
    body.toggle('beamer', !!u.beamer);
    body.toggle('ui-hidden', !!u.uiHidden);
    if (!u.beamer) body.remove('idle');
    layout();

    if (runtime.sync(doc.model)) renderer.setMesh(runtime.current);
    const display = JSON.stringify(doc.display);
    if (display !== lastDisplay) {
      lastDisplay = display;
      renderer.setDisplay(doc.display);
    }
    renderer.setCamera(doc.camera, doc.projector.width, doc.projector.height);
    renderer.flush();
    overlay.draw({ doc, ui: u, projected: getProjected(), hud: hudLines(doc, u), hint: hintText(u) });
    panel.render(store);
    floating.render(store);
  }

  let autosaveTimer = 0;
  store.subscribe((state, changes) => {
    if (changes.doc) {
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => writeAutosave(store.doc), AUTOSAVE_DELAY_MS);
    }
    requestFrame();
  });
  const flushAutosave = () => {
    clearTimeout(autosaveTimer);
    writeAutosave(store.doc);
  };
  window.addEventListener('pagehide', flushAutosave);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushAutosave());

  new ResizeObserver(requestFrame).observe(stage);
  window.addEventListener('resize', requestFrame);
  (function watchPixelRatio() {
    // devicePixelRatio changes when the window moves to a screen with other scaling
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener('change', () => {
      requestFrame();
      watchPixelRatio();
    }, { once: true });
  })();

  // Beamer Mode: hide the mouse cursor after a moment without movement (it would be projected).
  let idleTimer = 0;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    if (store.ui.beamer) idleTimer = setTimeout(() => document.body.classList.add('idle'), IDLE_CURSOR_MS);
  };
  window.addEventListener('pointermove', wake, { passive: true });
  window.addEventListener('pointerdown', wake, { passive: true });

  /* ------------------------------------------------------------------ OpenCV.js */
  let lastPct = -1;
  loadOpenCV({
    onProgress: (p) => {
      if (p.phase === 'download') {
        const frac = p.total ? Math.min(1, p.loaded / p.total) : 0;
        const pct = Math.floor(frac * 100);
        if (pct === lastPct && p.total) return;
        lastPct = pct;
        const text = p.total
          ? `OpenCV.js downloaden… ${pct}%`
          : `OpenCV.js downloaden…${p.loaded ? ` ${(p.loaded / 1048576).toFixed(1)} MB` : ''}`;
        store.updateUi({ cv: { status: 'loading', progress: frac * 0.9, message: text, version: null } });
      } else if (p.phase === 'init') {
        store.updateUi({ cv: { status: 'loading', progress: 0.95, message: 'OpenCV.js initialiseren (WebAssembly)…', version: null } });
      }
    },
  })
    .then((cv) => {
      const info = typeof cv.getBuildInformation === 'function' ? cv.getBuildInformation() : '';
      const m = /OpenCV\s+(\d+\.\d+\.\d+)/.exec(info);
      const version = m ? m[1] : '';
      service.setBridge(new OpenCvBridge(cv));
      store.updateUi({ cv: { status: 'ready', progress: 1, message: `OpenCV.js ${version} gereed — solvePnP actief`, version } });
    })
    .catch((err) => {
      console.error(err);
      store.updateUi({ cv: { status: 'error', progress: 0, message: err.message, version: null } });
      toast('OpenCV.js kon niet geladen worden — kalibreren is niet mogelijk. Gebruik de standalone build of controleer de internetverbinding.', {
        kind: 'error',
        timeout: 12000,
      });
    });

  /* ------------------------------------------------------------------ uploaded model (IndexedDB) */
  runtime
    .restore()
    .then((ok) => {
      const { model } = store.doc;
      if (model.kind === 'custom') {
        if (!ok) {
          toast(`Het model “${model.custom ? model.custom.name : ''}” uit de vorige sessie staat niet meer in deze browser. Upload het opnieuw (ankers blijven behouden).`, {
            kind: 'warn',
            timeout: 12000,
            action: { label: 'Doos gebruiken', onClick: () => actions.useBox() },
          });
        } else if (model.custom && runtime.file && runtime.file.name !== model.custom.name) {
          toast(`Let op: het opgeslagen model is “${runtime.file.name}”, de kalibratie verwijst naar “${model.custom.name}”.`, { kind: 'warn', timeout: 9000 });
        }
      }
      requestFrame();
    })
    .catch((err) => {
      console.warn('[model] restore failed', err);
      requestFrame();
    });

  /* ------------------------------------------------------------------ start */
  if (restored) {
    toast(`Vorige sessie hersteld (${new Date(restored.savedAt).toLocaleString('nl-NL')}).`, {
      action: {
        label: 'Nieuw beginnen',
        onClick: () => {
          store.replaceDoc(createDefaultDoc());
          store.updateUi({ selectedId: null });
        },
      },
    });
  } else {
    toast('Stel de beamer-resolutie en de maten van je object in, druk F voor Beamer Mode en sleep de genummerde ankers naar de echte hoeken.', { timeout: 9000 });
  }
  window.addEventListener('error', (e) => toast(`Fout: ${e.message}`, { kind: 'error', timeout: 8000 }));
  window.addEventListener('unhandledrejection', (e) => toast(`Fout: ${e.reason && e.reason.message ? e.reason.message : e.reason}`, { kind: 'error', timeout: 8000 }));

  requestFrame();
  // Small debugging / automation hook (used by the end-to-end test).
  window.pmc = { version: APP_VERSION, store, actions, runtime, service, renderer, beamer };
}

/** Status lines in the top-left corner of the projection (hidden when the interface is hidden in Beamer Mode). */
function hudLines(doc, ui) {
  if (ui.beamer && ui.uiHidden) return [];
  const { width: W, height: H } = doc.projector;
  const lines = [];
  if (ui.cv.status === 'loading') lines.push(ui.cv.message);
  if (ui.cv.status === 'error') lines.push('OpenCV.js niet geladen — kalibreren niet mogelijk');
  const active = activeAnchors(doc.anchors).length;
  const visible = doc.anchors.filter((a) => !a.hidden).length;
  const sol = doc.solution;
  if (sol) {
    const info = describeCamera(doc.camera, W, H);
    lines.push(`${active}/${visible} ankers · RMS ${sol.rms.toFixed(2)} px · max ${sol.maxError.toFixed(2)} px${sol.mode === 'pose' ? ' · alleen pose' : ''}`);
    lines.push(
      `f ${doc.camera.fx.toFixed(0)} px · FOV ${info.hfovDeg.toFixed(1)}° × ${info.vfovDeg.toFixed(1)}° · shift ${(info.shiftX * 100).toFixed(1)} / ${(info.shiftY * 100).toFixed(1)} %`,
    );
  } else if (active < MIN_POINTS_POSE) {
    lines.push(`${active}/${visible} ankers geplaatst — sleep nog ${MIN_POINTS_POSE - active} anker(s) naar de echte hoeken`);
  } else {
    lines.push(`${active}/${visible} ankers geplaatst`);
  }
  lines.push(`${W} × ${H} px${ui.beamer ? ' · H = paneel' : ' · F = Beamer Mode · H = interface verbergen'}`);
  return lines;
}

function hintText(ui) {
  if (ui.navMode) return 'Camera-modus: sleep = draaien · Shift/rechts-sleep = schuiven · scroll = zoomen · V = klaar';
  if (ui.pickMode) return 'Ankers kiezen: klik op een hoekpunt van het model · P = klaar';
  return null;
}

boot();
