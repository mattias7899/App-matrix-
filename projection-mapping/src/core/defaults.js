/**
 * defaults.js — default document/UI state and validation of loaded documents.
 */

import { boxAnchors } from './anchors.js';
import { boxBounds } from '../model/boxModel.js';
import { defaultCamera, isValidCamera, DEFAULT_THROW_RATIO } from '../calibration/pinhole.js';

export const APP_VERSION = '1.0.0';
export const DOC_SCHEMA = 'projection-mapping-calibration';
export const DOC_VERSION = 1;

export const DEFAULT_DISPLAY = Object.freeze({
  lineColor: '#ffffff',
  lineWidth: 2,
  anchorColor: '#00e5ff',
  selectedColor: '#ffd400',
  crosshairSize: 22, // half length, screen px
  labelSize: 16, // screen px
  showLabels: true,
  showUnplaced: true,
  showResiduals: true,
  hiddenLines: true,
  wireframe: 'edges', // 'edges' (feature edges) | 'all' (every triangle edge)
  faces: 'off', // 'off' | 'white' | 'colors'
  faceBrightness: 0.5,
  showFrame: false, // border of the projector image in beamer mode
  showHud: true,
});

export const DEFAULT_SOLVER = Object.freeze({
  focalMode: 'estimate', // 'estimate' | 'fixed'
  throwRatio: DEFAULT_THROW_RATIO, // used when focalMode = 'fixed'
  principalPoint: 'vertical', // 'center' | 'vertical' | 'free'
  pnpMethod: 'ITERATIVE', // 'ITERATIVE' | 'EPNP' | 'SQPNP'
  autoSolve: true,
});

export const DEFAULT_EXPORT = Object.freeze({
  clearScene: false,
  sensorWidth: 36,
  objectName: 'PM_Object',
  cameraName: 'PM_Beamer',
  setMetricUnits: true,
  joinTriangles: true,
});

export const DEFAULT_BOX = Object.freeze({ width: 60, height: 40, depth: 40 }); // cm

/** @param {{width:number, height:number}} [beamer]  beamer resolution (default Full HD) */
export function createDefaultDoc(beamer = { width: 1920, height: 1080 }) {
  const projector = { width: beamer.width, height: beamer.height };
  const box = { ...DEFAULT_BOX };
  return {
    schema: DOC_SCHEMA,
    version: DOC_VERSION,
    projector,
    model: { kind: 'box', box, custom: null },
    anchors: boxAnchors(box),
    solver: { ...DEFAULT_SOLVER },
    camera: defaultCamera(boxBounds(box), projector.width, projector.height),
    solution: null,
    display: { ...DEFAULT_DISPLAY },
    export: { ...DEFAULT_EXPORT },
  };
}

export function createDefaultUi() {
  return {
    mode: '2d', // '2d' = 2D Video Mapper, '3d' = 3D Blender Calibrator (see ui/appActions.js)
    selectedId: null,
    hoverId: null,
    uiHidden: false,
    beamer: false,
    cv: { status: 'loading', progress: 0, message: 'OpenCV.js laden…', version: null },
    dragging: false,
    pickMode: false,
    navMode: false,
    solveStatus: null, // { kind: 'info'|'warn'|'error', text }
    modelBusy: false,
    savedAt: null, // time stamp of the explicit save slot ("Sla kalibratie op")
    blackout: false, // B: the whole picture black (both modes, see ui/aidsUi.js)
    focusChart: false, // full-frame focus / alignment chart (both modes)
  };
}

const num = (v, fallback, min = -Infinity, max = Infinity) =>
  Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;
const oneOf = (v, options, fallback) => (options.includes(v) ? v : fallback);

/**
 * Validates and completes a document loaded from localStorage or a JSON file.
 * Unknown fields are dropped, missing ones take default values.
 * @throws {Error} when the input is not a calibration document at all
 */
export function normalizeDoc(raw) {
  if (!raw || typeof raw !== 'object' || (raw.schema && raw.schema !== DOC_SCHEMA)) {
    throw new Error('Geen geldig kalibratiebestand.');
  }
  const d = createDefaultDoc();
  const projector = raw.projector || {};
  d.projector = {
    width: Math.round(num(projector.width, 1920, 16, 16384)),
    height: Math.round(num(projector.height, 1080, 16, 16384)),
  };

  const model = raw.model || {};
  const box = model.box || {};
  d.model.box = {
    width: num(box.width, DEFAULT_BOX.width, 0.1, 100000),
    height: num(box.height, DEFAULT_BOX.height, 0.1, 100000),
    depth: num(box.depth, DEFAULT_BOX.depth, 0.1, 100000),
  };
  d.model.kind = model.kind === 'custom' && model.custom ? 'custom' : 'box';
  d.model.custom = model.custom
    ? {
        name: String(model.custom.name || 'model'),
        format: oneOf(model.custom.format, ['obj', 'glb', 'gltf'], 'obj'),
        unit: oneOf(model.custom.unit, ['m', 'cm', 'mm', 'in', 'ft'], 'm'),
        upAxis: oneOf(model.custom.upAxis, ['y', 'z'], 'y'),
        recenter: !!model.custom.recenter,
        vertexCount: num(model.custom.vertexCount, 0),
        faceCount: num(model.custom.faceCount, 0),
      }
    : null;

  if (Array.isArray(raw.anchors)) {
    d.anchors = raw.anchors
      .filter((a) => a && typeof a.id === 'string' && Array.isArray(a.position) && a.position.length === 3)
      .map((a, i) => ({
        id: a.id,
        label: String(a.label ?? i + 1),
        name: String(a.name ?? ''),
        source: oneOf(a.source, ['box', 'vertex', 'manual'], 'manual'),
        ...(Number.isInteger(a.vertexIndex) ? { vertexIndex: a.vertexIndex } : {}),
        position: a.position.map((v) => num(v, 0)),
        placed: !!a.placed && Array.isArray(a.uv),
        uv: Array.isArray(a.uv) && a.uv.length === 2 && a.uv.every(Number.isFinite) ? a.uv.slice() : null,
        hidden: !!a.hidden,
      }));
  }
  if (d.model.kind === 'box') d.anchors = boxAnchors(d.model.box, d.anchors).concat(d.anchors.filter((a) => a.source === 'manual'));

  const s = raw.solver || {};
  d.solver = {
    focalMode: oneOf(s.focalMode, ['estimate', 'fixed'], DEFAULT_SOLVER.focalMode),
    throwRatio: num(s.throwRatio, DEFAULT_SOLVER.throwRatio, 0.05, 50),
    principalPoint: oneOf(s.principalPoint, ['center', 'vertical', 'free'], DEFAULT_SOLVER.principalPoint),
    pnpMethod: oneOf(s.pnpMethod, ['ITERATIVE', 'EPNP', 'SQPNP'], DEFAULT_SOLVER.pnpMethod),
    autoSolve: s.autoSolve !== false,
  };

  if (isValidCamera(raw.camera)) {
    d.camera = {
      fx: raw.camera.fx,
      fy: raw.camera.fy,
      cx: raw.camera.cx,
      cy: raw.camera.cy,
      rvec: raw.camera.rvec.slice(),
      tvec: raw.camera.tvec.slice(),
    };
  } else {
    d.camera = defaultCamera(boxBounds(d.model.box), d.projector.width, d.projector.height);
  }
  d.solution = raw.solution && typeof raw.solution === 'object' && Number.isFinite(raw.solution.rms) ? raw.solution : null;

  const disp = raw.display || {};
  const hex = (v, f) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : f);
  d.display = {
    lineColor: hex(disp.lineColor, DEFAULT_DISPLAY.lineColor),
    lineWidth: num(disp.lineWidth, DEFAULT_DISPLAY.lineWidth, 0.5, 20),
    anchorColor: hex(disp.anchorColor, DEFAULT_DISPLAY.anchorColor),
    selectedColor: hex(disp.selectedColor, DEFAULT_DISPLAY.selectedColor),
    crosshairSize: num(disp.crosshairSize, DEFAULT_DISPLAY.crosshairSize, 4, 200),
    labelSize: num(disp.labelSize, DEFAULT_DISPLAY.labelSize, 6, 96),
    showLabels: disp.showLabels !== false,
    showUnplaced: disp.showUnplaced !== false,
    showResiduals: disp.showResiduals !== false,
    hiddenLines: disp.hiddenLines !== false,
    wireframe: oneOf(disp.wireframe, ['edges', 'all'], DEFAULT_DISPLAY.wireframe),
    faces: oneOf(disp.faces, ['off', 'white', 'colors'], DEFAULT_DISPLAY.faces),
    faceBrightness: num(disp.faceBrightness, DEFAULT_DISPLAY.faceBrightness, 0.05, 1),
    showFrame: !!disp.showFrame,
    showHud: disp.showHud !== false,
  };

  const ex = raw.export || {};
  const name = (v, f) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : f);
  d.export = {
    clearScene: !!ex.clearScene,
    sensorWidth: num(ex.sensorWidth, DEFAULT_EXPORT.sensorWidth, 1, 100),
    objectName: name(ex.objectName, DEFAULT_EXPORT.objectName),
    cameraName: name(ex.cameraName, DEFAULT_EXPORT.cameraName),
    setMetricUnits: ex.setMetricUnits !== false,
    joinTriangles: ex.joinTriangles !== false,
  };
  return d;
}
