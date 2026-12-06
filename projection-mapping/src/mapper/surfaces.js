/**
 * surfaces.js — the 2D video-mapper document and the pure operations on it.
 *
 *  {
 *    schema: 'projection-mapping-2d', version: 1,
 *    projector: { width, height },      pixel space of all points (follows the beamer resolution)
 *    surfaces: [ Surface ],             drawing order: first = bottom layer, last = on top
 *    media:    [ Media ],               uploaded files used by the surfaces (blobs in IndexedDB)
 *    display:  { … }                    outlines, diagonal cross, labels, snapping …
 *    sensors:  { camera, depth, sound } webcam / depth camera / microphone settings
 *    sketches: [{ id, name, code }]     the user's own p5.js sketches (interactive/sketches.js)
 *  }
 *
 *  Surface {
 *    id: 's1', name: 'Vlak 1',
 *    cols, rows: 2…12                   control points per row / column (a quad is 2 × 2)
 *    points: [[x, y], …]                row-major, projector pixels (pixel centres at .5)
 *    interpolation: 'smooth'|'linear'   mesh-warp interpolation between grid points
 *    source: 'pattern'|'color'|'media'|'interactive'  what is shown; the other settings are kept:
 *    pattern: 'grid', color: '#ffffff', mediaId: 'm…' | null
 *    app: 'water'                       interactive content (interactive/catalog.js)
 *    appParams: { water: {…}, … }       its settings, per app (switching back keeps them)
 *    inputs: { pointer, camera, depth, sound }   what the interactive content reacts to
 *    sketchId: 'k1' | null              the p5.js sketch shown (app 'p5')
 *    opacity 0…1, feather 0…0.5 (soft edge, fraction of the surface)
 *    crop: [x, y, w, h]                 part of the picture that is shown (fractions)
 *    flipX, flipY, rotation 0|90|180|270
 *    visible, locked
 *    mask                             a black "mask": covers whatever lies below it (source is
 *                                     always the colour #000000, so every export draws it black)
 *  }
 *
 *  Media { id, name, kind: 'image'|'video', mime, size, width, height, duration, muted }
 */

import { snapPx, resampleSurface } from './warp.js';
import { APP_IDS, DEFAULT_APP, DEFAULT_INPUTS, normalizeInputs, findApp } from '../interactive/catalog.js';
import { normalizeParams } from '../interactive/params.js';
import { defaultSensors, normalizeSensors } from '../interactive/sensorsModel.js';
import { normalizeSketches } from '../interactive/sketches.js';

export const MAPPER_SCHEMA = 'projection-mapping-2d';
export const MAPPER_VERSION = 1;
export const MAX_GRID = 12;

export const PATTERNS = Object.freeze([
  { id: 'grid', name: 'Uitlijnraster' },
  { id: 'checker', name: 'Dambord' },
  { id: 'bars', name: 'Kleurbalken' },
  { id: 'gradient', name: 'Kleurverloop' },
  { id: 'motion', name: 'Bewegend testbeeld', animated: true },
]);

export const DEFAULT_MAPPER_DISPLAY = Object.freeze({
  showOutlines: true, // thin outline of every surface (the selected one is always outlined)
  showDiagonals: true, // diagonal cross on the selected surface
  showGridLines: true, // inner grid lines of the selected surface
  showLabels: true, // surface names and point numbers
  showHud: true,
  snap: true, // dragged points snap onto points of other surfaces and the image corners
  outlineColor: '#00e5ff',
  selectedColor: '#ffd400',
});

const num = (v, fallback, min = -Infinity, max = Infinity) =>
  Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : fallback;
const oneOf = (v, options, fallback) => (options.includes(v) ? v : fallback);
const hex = (v, f) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : f);
const text = (v, f, max = 60) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : f);

/* ------------------------------------------------------------------ creation */

export function createDefaultMapperDoc(projector = { width: 1920, height: 1080 }) {
  const doc = {
    schema: MAPPER_SCHEMA,
    version: MAPPER_VERSION,
    projector: { width: projector.width, height: projector.height },
    surfaces: [],
    media: [],
    display: { ...DEFAULT_MAPPER_DISPLAY },
    sensors: defaultSensors(),
    sketches: [],
  };
  doc.surfaces.push(makeSurface(doc));
  return doc;
}

export function nextSurfaceId(doc) {
  let n = 1;
  while (doc.surfaces.some((s) => s.id === `s${n}`)) n++;
  return `s${n}`;
}

function nextSurfaceName(doc) {
  let n = doc.surfaces.filter((s) => !s.mask).length + 1;
  while (doc.surfaces.some((s) => s.name === `Vlak ${n}`)) n++;
  return `Vlak ${n}`;
}

function nextMaskName(doc) {
  let n = doc.surfaces.filter((s) => s.mask).length + 1;
  while (doc.surfaces.some((s) => s.name === `Masker ${n}`)) n++;
  return `Masker ${n}`;
}

export const MASK_COLOR = '#000000';

/** Default rectangle for a new surface: 4:3, 40 % of the image height, cascaded around the centre. */
export function defaultRect(doc) {
  const { width: W, height: H } = doc.projector;
  const h = Math.max(8, Math.round(H * 0.4));
  const w = Math.max(8, Math.round((h * 4) / 3));
  const step = Math.round(Math.min(W, H) * 0.04);
  const k = (doc.surfaces.length % 6) - 2.5;
  const x0 = Math.round((W - w) / 2 + k * step);
  const y0 = Math.round((H - h) / 2 + k * step);
  return [x0, y0, x0 + w, y0 + h];
}

/**
 * A new flat surface over a rectangle [x0, y0, x1, y1] (projector pixels).
 * @param {object} doc
 * @param {{cols?:number, rows?:number, rect?:number[], name?:string}} [o]
 */
export function makeSurface(doc, { cols = 2, rows = 2, rect = defaultRect(doc), name } = {}) {
  const [x0, y0, x1, y1] = rect;
  const points = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) points.push([snapPx(x0 + ((x1 - x0) * c) / (cols - 1)), snapPx(y0 + ((y1 - y0) * r) / (rows - 1))]);
  }
  return {
    id: nextSurfaceId(doc),
    name: name || nextSurfaceName(doc),
    cols,
    rows,
    points,
    interpolation: 'smooth',
    source: 'pattern',
    pattern: 'grid',
    color: '#ffffff',
    mediaId: null,
    app: DEFAULT_APP,
    appParams: {},
    inputs: { ...DEFAULT_INPUTS },
    sketchId: null,
    opacity: 1,
    feather: 0,
    crop: [0, 0, 1, 1],
    flipX: false,
    flipY: false,
    rotation: 0,
    visible: true,
    locked: false,
    mask: false,
  };
}

/**
 * A new mask: a black quad (a beamer shows black as "no light") that covers whatever lies below
 * it. Added on top of all other surfaces by the caller.
 */
export function makeMask(doc, o = {}) {
  return { ...makeSurface(doc, { name: nextMaskName(doc), ...o }), source: 'color', color: MASK_COLOR, mask: true };
}

/** Turns a surface into a mask or back into a normal surface (showing the alignment grid). */
export function setMask(s, on) {
  if (on) Object.assign(s, { mask: true, source: 'color', color: MASK_COLOR });
  else Object.assign(s, { mask: false, source: 'pattern', pattern: 'grid', color: '#ffffff' });
  return s;
}

/* ------------------------------------------------------------------ editing (on a draft) */

export const findSurface = (doc, id) => doc.surfaces.find((s) => s.id === id) || null;

/** Copy of a surface, slightly offset, placed directly above the original. */
export function duplicateSurface(doc, id) {
  const i = doc.surfaces.findIndex((s) => s.id === id);
  if (i < 0) return null;
  const src = doc.surfaces[i];
  const off = Math.round(Math.min(doc.projector.width, doc.projector.height) * 0.03);
  const copy = {
    ...JSON.parse(JSON.stringify(src)),
    id: nextSurfaceId(doc),
    name: `${src.name} (kopie)`.slice(0, 60),
    points: src.points.map(([x, y]) => [x + off, y + off]),
    locked: false,
  };
  doc.surfaces.splice(i + 1, 0, copy);
  return copy;
}

/** Moves a surface one layer up (delta +1, drawn later = on top) or down (−1). */
export function moveLayer(doc, id, delta) {
  const i = doc.surfaces.findIndex((s) => s.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= doc.surfaces.length) return false;
  const [s] = doc.surfaces.splice(i, 1);
  doc.surfaces.splice(j, 0, s);
  return true;
}

export function removeSurface(doc, id) {
  const before = doc.surfaces.length;
  doc.surfaces = doc.surfaces.filter((s) => s.id !== id);
  pruneMedia(doc);
  return doc.surfaces.length !== before;
}

/** Drops media entries that no surface refers to any more (the file itself stays in IndexedDB). */
export function pruneMedia(doc) {
  const used = new Set(doc.surfaces.map((s) => s.mediaId).filter(Boolean));
  doc.media = doc.media.filter((m) => used.has(m.id));
}

/** Changes the grid density while keeping the shape (see warp.resampleSurface). */
export function setGridSize(s, cols, rows) {
  const c = Math.round(num(cols, s.cols, 2, MAX_GRID));
  const r = Math.round(num(rows, s.rows, 2, MAX_GRID));
  if (c === s.cols && r === s.rows) return s;
  return resampleSurface(s, c, r);
}

/**
 * Re-expresses all points in a new projector resolution (the physical picture stays the same).
 * Points on a pixel centre stay on a pixel centre, points on a pixel corner stay on a corner.
 */
export function rescaleMapperDoc(doc, width, height) {
  const { width: ow, height: oh } = doc.projector;
  if (ow === width && oh === height) return false;
  const scale = (v, f) => {
    const x = v * f;
    const frac = v - Math.floor(v);
    if (Math.abs(frac - 0.5) < 1e-6) return snapPx(x);
    if (frac < 1e-6 || frac > 1 - 1e-6) return Math.round(x);
    return x;
  };
  for (const s of doc.surfaces) s.points = s.points.map(([x, y]) => [scale(x, width / ow), scale(y, height / oh)]);
  doc.projector = { width, height };
  return true;
}

/* ------------------------------------------------------------------ validation */

/**
 * Validates and completes a mapper document from localStorage or a JSON file. Unknown fields
 * are dropped, invalid surfaces skipped, missing values take their defaults.
 * @throws {Error} when the input is not a 2D mapping at all
 */
export function normalizeMapperDoc(raw) {
  if (!raw || typeof raw !== 'object' || raw.schema !== MAPPER_SCHEMA || !Array.isArray(raw.surfaces)) {
    throw new Error('Geen geldig 2D-mappingbestand.');
  }
  const pr = raw.projector || {};
  const W = Math.round(num(pr.width, 1920, 16, 16384));
  const H = Math.round(num(pr.height, 1080, 16, 16384));
  const doc = { schema: MAPPER_SCHEMA, version: MAPPER_VERSION, projector: { width: W, height: H }, surfaces: [], media: [], display: {}, sensors: normalizeSensors(raw.sensors), sketches: normalizeSketches(raw.sketches) };

  const media = Array.isArray(raw.media) ? raw.media : [];
  const mediaIds = new Set();
  for (const m of media) {
    if (!m || typeof m.id !== 'string' || !m.id || mediaIds.has(m.id)) continue;
    mediaIds.add(m.id);
    doc.media.push({
      id: m.id.slice(0, 80),
      name: text(m.name, 'media', 200),
      kind: oneOf(m.kind, ['image', 'video'], 'image'),
      mime: typeof m.mime === 'string' ? m.mime.slice(0, 80) : '',
      size: num(m.size, 0, 0),
      width: num(m.width, 0, 0),
      height: num(m.height, 0, 0),
      duration: num(m.duration, 0, 0),
      muted: m.muted !== false,
    });
  }

  const ids = new Set();
  for (const s of raw.surfaces) {
    if (!s || typeof s !== 'object') continue;
    const cols = Math.round(num(s.cols, 0));
    const rows = Math.round(num(s.rows, 0));
    if (cols < 2 || rows < 2 || cols > MAX_GRID || rows > MAX_GRID) continue;
    if (!Array.isArray(s.points) || s.points.length !== cols * rows) continue;
    const points = s.points.map((p) => (Array.isArray(p) && p.length === 2 ? [num(p[0], NaN, -2 * W, 3 * W), num(p[1], NaN, -2 * H, 3 * H)] : [NaN, NaN]));
    if (!points.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) continue;
    let id = typeof s.id === 'string' && /^[\w-]{1,40}$/.test(s.id) ? s.id : '';
    if (!id || ids.has(id)) id = nextSurfaceId({ surfaces: [...ids].map((x) => ({ id: x })) });
    ids.add(id);
    const crop = Array.isArray(s.crop) && s.crop.length === 4 ? s.crop.map((v) => num(v, 0, 0, 1)) : [0, 0, 1, 1];
    crop[2] = Math.max(0.01, Math.min(crop[2], 1 - crop[0]));
    crop[3] = Math.max(0.01, Math.min(crop[3], 1 - crop[1]));
    const mask = !!s.mask;
    const mediaId = !mask && typeof s.mediaId === 'string' && mediaIds.has(s.mediaId) ? s.mediaId : null;
    let source = mask ? 'color' : oneOf(s.source, ['pattern', 'color', 'media', 'interactive'], 'pattern');
    if (source === 'media' && !mediaId) source = 'pattern';
    doc.surfaces.push({
      id,
      name: text(s.name, `Vlak ${doc.surfaces.length + 1}`),
      cols,
      rows,
      points,
      interpolation: oneOf(s.interpolation, ['smooth', 'linear'], 'smooth'),
      source,
      pattern: oneOf(s.pattern, PATTERNS.map((p) => p.id), 'grid'),
      color: mask ? MASK_COLOR : hex(s.color, '#ffffff'),
      mediaId,
      app: oneOf(s.app, APP_IDS, DEFAULT_APP),
      appParams: cleanAppParams(s.appParams),
      inputs: normalizeInputs(s.inputs),
      sketchId: typeof s.sketchId === 'string' && doc.sketches.some((k) => k.id === s.sketchId) ? s.sketchId : null,
      opacity: num(s.opacity, 1, 0, 1),
      feather: num(s.feather, 0, 0, 0.5),
      crop,
      flipX: !!s.flipX,
      flipY: !!s.flipY,
      rotation: oneOf(Number(s.rotation), [0, 90, 180, 270], 0),
      visible: s.visible !== false,
      locked: !!s.locked,
      mask,
    });
  }
  pruneMedia(doc);

  const d = raw.display || {};
  doc.display = {
    showOutlines: d.showOutlines !== false,
    showDiagonals: d.showDiagonals !== false,
    showGridLines: d.showGridLines !== false,
    showLabels: d.showLabels !== false,
    showHud: d.showHud !== false,
    snap: d.snap !== false,
    outlineColor: hex(d.outlineColor, DEFAULT_MAPPER_DISPLAY.outlineColor),
    selectedColor: hex(d.selectedColor, DEFAULT_MAPPER_DISPLAY.selectedColor),
  };
  return doc;
}

/** Stored settings per app: only known apps, each checked against its schema. */
function cleanAppParams(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of APP_IDS) if (raw[id] && typeof raw[id] === 'object') out[id] = normalizeParams(findApp(id).params, raw[id]);
  return out;
}

/** Short type description: "Quad", "Raster 3 × 3", "Masker" or "Masker 3 × 3". */
export function surfaceKind(s) {
  const quad = s.cols === 2 && s.rows === 2;
  if (s.mask) return quad ? 'Masker' : `Masker ${s.cols} × ${s.rows}`;
  return quad ? 'Quad' : `Raster ${s.cols} × ${s.rows}`;
}
