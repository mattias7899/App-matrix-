/**
 * main.js — application bootstrap.
 *
 * Two tools share one stage, one beamer window and the same keys for Beamer Mode (F) and
 * "hide everything" (H); the tabs at the top of the panels switch between them:
 *
 *   2D Video Mapper        mstore (2D document + its UI, own undo history)
 *                          corner-pinning / mesh-warping of quads and grids, images, videos
 *   3D Blender Calibrator  store  (3D document + the app UI: mode, beamer, H — own undo history)
 *                          anchors → OpenCV solvePnP → Blender export
 *
 *   UI (panels, mouse/keyboard) ──actions──▶ store / mstore ──subscribe──▶ frame loop + autosave
 *
 *   frame loop (≤ 1× per animation frame): the active mode's WebGL view + editing overlay +
 *   panels; while a video plays (or an animated test pattern is shown) the 2D picture is
 *   redrawn every frame, the rest only when something changed.
 *
 * Around both tools: named projects (ui/projectsUi.js, everything is saved into the current
 * project), a step-by-step tutorial with welcome and help windows (ui/helpUi.js, help/) and the
 * alignment aids: focus chart, blackout, test pattern everywhere, solo (ui/aidsUi.js).
 *
 * Module map:  calibration/ = maths (OpenCV bridge, solver)   render/ = Three.js views + overlays
 *              mapper/ = 2D surfaces, homography, warp, media  ui/ = panels, input, beamer mode
 *              export/ = Blender script generator              storage/ = save / load, projects
 *              model/ = box + OBJ/GLB models                   help/ = tutorial steps, help texts
 */

import { createStore } from './core/store.js';
import { createDefaultDoc, createDefaultUi, APP_VERSION } from './core/defaults.js';
import { activeAnchors } from './core/anchors.js';
import {
  readAutosave,
  writeAutosave,
  savedCalibrationInfo,
  readMapperAutosave,
  writeMapperAutosave,
  readMode,
  writeMode,
  storedMediaIds,
} from './storage/persistence.js';
import { collectGarbage } from './storage/mediaStore.js';
import { createDefaultMapperDoc, rescaleMapperDoc, surfaceKind } from './mapper/surfaces.js';
import { warpOf } from './mapper/warp.js';
import { viewDoc, aidsSummary } from './mapper/aids.js';
import { MediaLibrary } from './mapper/mediaLibrary.js';
import { MapperRenderer } from './render/mapperRenderer.js';
import { InteractiveEngine } from './interactive/engine.js';
import { SensorHub } from './interactive/sensors/hub.js';
import { SensorDialog } from './ui/sensorDialog.js';
import { SketchEditor } from './ui/sketchEditor.js';
import { SketchHost } from './interactive/sketchHost.js';
import { MapperOverlay } from './render/mapperOverlay.js';
import { createMapperActions, createMapperUi } from './ui/mapperActions.js';
import { MapperInteraction } from './ui/mapperInteraction.js';
import { MapperPanel } from './ui/mapperPanel.js';
import { createMapperExport } from './ui/mapperExport.js';
import { createAppActions } from './ui/appActions.js';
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
import { AidsUi } from './ui/aidsUi.js';
import { ProjectsUi } from './ui/projectsUi.js';
import { HelpUi } from './ui/helpUi.js';

const $ = (id) => document.getElementById(id);
const AUTOSAVE_DELAY_MS = 400;
const IDLE_CURSOR_MS = 2500;
const WINDOW_PADDING_CSS = 20;

function boot() {
  initToasts($('toasts'));

  /* ------------------------------------------------------------------ state */
  const restored = readAutosave();
  const restoredMap = readMapperAutosave();
  const ui = createDefaultUi();
  const saved = savedCalibrationInfo();
  ui.savedAt = saved ? saved.savedAt : null;
  // last used mode; on a first visit the 2D mapper, unless this browser already has a 3D calibration
  ui.mode = readMode() || (restored && !restoredMap ? '3d' : '2d');
  writeMode(ui.mode);
  const store = createStore({ doc: restored ? restored.doc : createDefaultDoc(), ui });

  // 2D video mapper: its own document and undo history. Its pixel space always follows the
  // beamer resolution of the 3D document (the one resolution setting both tools share).
  const mdoc = restoredMap ? restoredMap.doc : createDefaultMapperDoc(store.doc.projector);
  rescaleMapperDoc(mdoc, store.doc.projector.width, store.doc.projector.height);
  const mui = createMapperUi();
  mui.selectedId = mdoc.surfaces.length ? mdoc.surfaces[mdoc.surfaces.length - 1].id : null; // handles visible right away
  const mstore = createStore({ doc: mdoc, ui: mui });

  /* ------------------------------------------------------------------ modules */
  const runtime = new ModelRuntime();
  const media = new MediaLibrary({ onChange: () => requestFrame(), onNotice: (msg, kind) => toast(msg, { kind: kind || 'info', timeout: 8000 }) });
  const renderer = new SceneRenderer($('gl'));
  // interactive content: sensors (webcam, depth camera, microphone) and the running apps
  const sensorHub = new SensorHub();
  const createCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const engine = new InteractiveEngine({ createCanvas, sensors: sensorHub, sketchHost: (w, h) => new SketchHost(w, h) });
  const mapperRenderer = new MapperRenderer($('gl2d'), media, engine);
  const overlay = new AnchorOverlay($('overlay'));
  const mapperOverlay = new MapperOverlay($('overlay'));
  const service = new CalibrationService(store);
  // the JSON project file carries both documents; the 3D actions reach the 2D one through this
  const project = {
    getMapperDoc: () => mstore.doc,
    applyMapperDoc: (doc) => mapper.applyDoc(doc),
  };
  const actions = createActions({ store, runtime, service, toast, project });
  const mapper = createMapperActions({ mstore, media, toast, getProjector: () => store.doc.projector });
  const app = createAppActions({ store, mstore, actions, mapper, media });
  const beamer = new BeamerMode({ store, actions, toast });
  const panel = new Panel({ store, actions, beamer, runtime, service, toast, app });
  const floating = new FloatingPanel({ store, actions, beamer });
  const exporter = createMapperExport({ mstore, renderer: mapperRenderer, media, toast });
  const mapperPanel = new MapperPanel({ store, mstore, mapper, actions, app, media, beamer, exporter, engine, hub: sensorHub });
  /** Starts the sensors the visible interactive surfaces use, stops the others. */
  const syncSensors = () => sensorHub.apply(mstore.doc.sensors, store.ui.mode === '2d' ? engine.wants() : {});
  const sensorDialog = new SensorDialog({ mstore, mapper, hub: sensorHub, syncSensors, toast, frame: $('frame') });
  mapperPanel.sensorDialog = sensorDialog;
  const sketchEditor = new SketchEditor({ mstore, mapper, hub: sensorHub, toast });
  mapperPanel.interactive.openEditor = () => sketchEditor.open();
  sensorHub.onChange(() => requestFrame());
  const aids = new AidsUi({ store, mstore, app, mapper, canvas: $('aid') });
  const projects = new ProjectsUi({ store, mstore, app, runtime, renderer, mapperRenderer, toast, requestFrame });
  project.getName = () => projects.info().name; // project files are named after the project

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

  const help = new HelpUi({ store, mstore, app, mapper, actions, beamer, exporter, projects, getProjected, requestFrame, toast });

  // Mouse and keyboard: each handler only acts in its own mode.
  new Interaction({
    surface: $('overlay'),
    store,
    actions,
    getProjected,
    renderer,
    runtime,
    toggleBeamer: () => beamer.toggle(),
    toggleBlackout: () => app.toggleBlackout(),
  });
  new MapperInteraction({
    surface: $('overlay'),
    appStore: store,
    mstore,
    actions: mapper,
    toggleUi: () => app.toggleUi(),
    toggleBeamer: () => beamer.toggle(),
    toggleBlackout: () => app.toggleBlackout(),
    playPointer: (kind, x, y, id) => engine.pointer(kind, x, y, id),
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
    mapperRenderer.setSize(devW, devH);
    aids.setSize(devW, devH);
    overlay.setSize(cssW, cssH, dpr);
    mapperOverlay.dpr = dpr;
  }

  /* ------------------------------------------------------------------ frame loop */
  let frameRequested = false;
  let stateChanged = true; // false: an animation-only frame (video / animated pattern)
  let lastDisplay = '';
  /** Full redraw (state changed). */
  function requestFrame() {
    stateChanged = true;
    scheduleFrame();
  }
  function scheduleFrame() {
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(drawFrame);
  }

  function drawFrame(time) {
    frameRequested = false;
    const full = stateChanged;
    stateChanged = false;
    const { doc, ui: u } = store;
    const is2d = u.mode === '2d';
    if (full) {
      const body = document.body.classList;
      body.toggle('beamer', !!u.beamer);
      body.toggle('ui-hidden', !!u.uiHidden);
      body.toggle('mode-2d', is2d);
      body.toggle('mode-3d', !is2d);
      if (!u.beamer) body.remove('idle');
      layout();
    }

    if (is2d) {
      // T / S change what is projected, not the mapping (mapper/aids.js)
      if (full) {
        mapperRenderer.sync(viewDoc(mstore.doc, mstore.ui));
        syncSensors();
      }
      mapperRenderer.render(time);
      // play mode (I): only the pictures, like H, but the panels stay
      const overlayUi = mstore.ui.play ? { ...u, uiHidden: true } : u;
      if (full) mapperOverlay.draw({ doc: mstore.doc, mui: mstore.ui, ui: overlayUi, hud: mapperHudLines(mstore.doc, mstore.ui, overlayUi, media) });
      // moving pictures: keep drawing every frame (only the WebGL view, not the panels)
      if (mapperRenderer.needsAnimation()) scheduleFrame();
    } else if (full) {
      syncSensors(); // the sensors rest outside the 2D mapper
      if (runtime.sync(doc.model)) renderer.setMesh(runtime.current);
      const display = JSON.stringify(doc.display);
      if (display !== lastDisplay) {
        lastDisplay = display;
        renderer.setDisplay(doc.display);
      }
      renderer.setCamera(doc.camera, doc.projector.width, doc.projector.height);
      renderer.flush();
      overlay.draw({ doc, ui: u, projected: getProjected(), hud: hudLines(doc, u), hint: hintText(u) });
    }
    if (full) {
      panel.render(store);
      floating.render(store);
      mapperPanel.render();
      aids.render();
      projects.render();
      help.render();
    }
  }

  // The 2D points live in projector pixels: when the beamer resolution changes (or an undo /
  // import brings another one back) the mapping is re-expressed in the current resolution.
  let projectorSyncQueued = false;
  function syncProjector() {
    if (projectorSyncQueued) return;
    projectorSyncQueued = true;
    queueMicrotask(() => {
      projectorSyncQueued = false;
      const { width, height } = store.doc.projector;
      const p = mstore.doc.projector;
      if (p.width !== width || p.height !== height) {
        mstore.updateDoc((d) => rescaleMapperDoc(d, width, height), { history: 'none', reason: 'projector' });
      }
    });
  }

  let autosaveTimer = 0;
  store.subscribe((state, changes) => {
    if (changes.doc) {
      clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => writeAutosave(store.doc), AUTOSAVE_DELAY_MS);
      syncProjector();
    }
    requestFrame();
  });
  let mapperAutosaveTimer = 0;
  let mediaKey = '';
  mstore.subscribe((state, changes) => {
    if (changes.doc) {
      clearTimeout(mapperAutosaveTimer);
      mapperAutosaveTimer = setTimeout(() => writeMapperAutosave(mstore.doc), AUTOSAVE_DELAY_MS);
      syncProjector();
      const key = mstore.doc.media.map((m) => `${m.id}:${m.muted ? 1 : 0}`).join('|');
      if (key !== mediaKey) {
        mediaKey = key;
        media.sync(mstore.doc.media);
      }
    }
    requestFrame();
  });
  const flushAutosave = () => {
    clearTimeout(autosaveTimer);
    writeAutosave(store.doc);
    clearTimeout(mapperAutosaveTimer);
    writeMapperAutosave(mstore.doc);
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
      // only the 3D calibrator needs OpenCV (its panel and status line show the error as well)
      if (store.ui.mode === '3d') {
        toast('OpenCV.js kon niet geladen worden — kalibreren is niet mogelijk. Gebruik de standalone build of controleer de internetverbinding.', {
          kind: 'error',
          timeout: 12000,
        });
      }
    });

  /* ------------------------------------------------------------------ uploaded model (IndexedDB) */
  runtime
    .restore()
    .then((ok) => {
      const { model } = store.doc;
      if (model.kind === 'custom' && store.ui.mode === '3d') {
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

  /* ------------------------------------------------------------------ 2D media */
  media.setActive(store.ui.mode === '2d');
  mediaKey = mstore.doc.media.map((m) => `${m.id}:${m.muted ? 1 : 0}`).join('|');
  media.sync(mstore.doc.media);
  // Files that no stored mapping refers to any more are removed from IndexedDB (after a grace
  // period, so a file of a mapping that is still in another tab's undo history survives).
  collectGarbage(new Set([...storedMediaIds(), ...projects.mediaIds(), ...mstore.doc.media.map((m) => m.id)])).catch(() => {});

  /* ------------------------------------------------------------------ start */
  const when = (iso) => new Date(iso).toLocaleString('nl-NL');
  // the welcome window and the tutorial explain all this themselves
  const tips = help.showStartTips();
  const named = projects.info().named ? ` “${projects.info().name}”` : '';
  if (!tips) {
    /* no start tips */
  } else if (store.ui.mode === '2d') {
    if (restoredMap) {
      toast(`Vorige 2D-mapping${named} hersteld (${when(restoredMap.savedAt)}).`, {
        action: { label: 'Nieuw beginnen', onClick: () => mapper.reset() },
      });
    } else {
      toast('2D Video Mapper: sleep de hoeken van het vlak naar je object, voeg vlakken toe met “Add Quad” / “Add 3x3 Grid” en upload een video of afbeelding. F = Beamer Mode, H = alles verbergen.', { timeout: 10000 });
    }
  } else if (restored) {
    toast(`Vorige sessie${named} hersteld (${when(restored.savedAt)}).`, {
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
  help.maybeWelcome();
  // Small debugging / automation hook (used by the end-to-end test).
  window.pmc = {
    version: APP_VERSION,
    store,
    actions,
    runtime,
    service,
    renderer,
    beamer,
    app,
    aids,
    help,
    projects,
    mapper: { store: mstore, actions: mapper, media, renderer: mapperRenderer, exporter },
    interactive: { engine, hub: sensorHub, dialog: sensorDialog, editor: sketchEditor },
  };
}

/** 2D mapper status lines (top-left); hidden with the rest of the interface (H). */
function mapperHudLines(doc, mui, ui, media) {
  if (ui.uiHidden) return [];
  const { width: W, height: H } = doc.projector;
  const n = doc.surfaces.length;
  const st = media.status();
  const lines = [`2D · ${n} ${n === 1 ? 'vlak' : 'vlakken'}${st.videos ? ` · ${st.videos} ${st.videos === 1 ? 'video' : "video's"} ${st.playing ? '▶' : '⏸'}` : ''}`];
  const s = doc.surfaces.find((x) => x.id === mui.selectedId);
  if (s) {
    const p = mui.selectedPoint;
    const where = p === null || p === undefined ? 'heel vlak' : `punt ${p + 1}: ${Math.floor(s.points[p][0])}, ${Math.floor(s.points[p][1])} px`;
    lines.push(`${s.name} · ${surfaceKind(s)} · ${where}${s.locked ? ' · vergrendeld' : ''}`);
  }
  const bad = doc.surfaces.filter((x) => x.visible && !warpOf(x).convex);
  if (bad.length) lines.push(`⚠ ${bad.map((x) => x.name).join(', ')}: hoeken niet convex — geen perspectief`);
  if (mui.busy) lines.push(mui.busy);
  const aids = aidsSummary(doc, mui);
  if (aids) lines.push(`${aids} — wat geprojecteerd wordt, niet de mapping`);
  if (ui.blackout) lines.push('■ Blackout: beeld zwart — B = terug');
  lines.push(`${W} × ${H} px${ui.beamer ? ' · H = alles verbergen' : ' · F = Beamer Mode · H = interface en hendels verbergen'}`);
  return lines;
}

/** Status lines in the top-left corner of the projection (hidden with the interface: H). */
function hudLines(doc, ui) {
  if (ui.uiHidden) return [];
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
  if (ui.blackout) lines.push('■ Blackout: beeld zwart — B = terug');
  lines.push(`${W} × ${H} px${ui.beamer ? ' · H = alles verbergen' : ' · F = Beamer Mode · H = interface en ankers verbergen'}`);
  return lines;
}

function hintText(ui) {
  if (ui.uiHidden) return null;
  if (ui.navMode) return 'Camera-modus: sleep = draaien · Shift/rechts-sleep = schuiven · scroll = zoomen · V = klaar';
  if (ui.pickMode) return 'Ankers kiezen: klik op een hoekpunt van het model · P = klaar';
  return null;
}

boot();
