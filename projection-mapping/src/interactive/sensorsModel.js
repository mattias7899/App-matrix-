/**
 * sensorsModel.js — sensor settings stored with the mapping (doc.sensors).
 *
 *  camera  { deviceId, corners: [[x,y]×4] | null, mode: 'motion'|'presence', sensitivity 0…1 }
 *  depth   { url: 'ws://127.0.0.1:8765', corners | null, minMm, maxMm }
 *  sound   { deviceId, sensitivity 0…1 }
 *
 * corners: where the corners of the beamer image (top-left, top-right, bottom-right,
 * bottom-left) appear in the sensor picture, as fractions 0…1. null = the whole picture.
 */

export const DEFAULT_SENSORS = Object.freeze({
  camera: Object.freeze({ deviceId: '', corners: null, mode: 'motion', sensitivity: 0.5 }),
  depth: Object.freeze({ url: 'ws://127.0.0.1:8765', corners: null, minMm: 60, maxMm: 1500 }),
  sound: Object.freeze({ deviceId: '', sensitivity: 0.5 }),
});

const num = (v, f, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : f);
const str = (v, f, max = 300) => (typeof v === 'string' ? v.slice(0, max) : f);

export function normalizeCorners(c) {
  if (!Array.isArray(c) || c.length !== 4) return null;
  const out = c.map((p) => (Array.isArray(p) && p.length === 2 ? [num(p[0], NaN, -1, 2), num(p[1], NaN, -1, 2)] : [NaN, NaN]));
  return out.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) ? out : null;
}

export function normalizeSensors(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const c = r.camera || {};
  const d = r.depth || {};
  const s = r.sound || {};
  const url = str(d.url, DEFAULT_SENSORS.depth.url);
  const minMm = Math.round(num(d.minMm, DEFAULT_SENSORS.depth.minMm, 10, 3000));
  return {
    camera: {
      deviceId: str(c.deviceId, ''),
      corners: normalizeCorners(c.corners),
      mode: c.mode === 'presence' ? 'presence' : 'motion',
      sensitivity: num(c.sensitivity, 0.5, 0, 1),
    },
    depth: {
      url: /^wss?:\/\/[^\s]+$/i.test(url) ? url : DEFAULT_SENSORS.depth.url,
      corners: normalizeCorners(d.corners),
      minMm,
      maxMm: Math.round(num(d.maxMm, DEFAULT_SENSORS.depth.maxMm, minMm + 10, 8000)),
    },
    sound: { deviceId: str(s.deviceId, ''), sensitivity: num(s.sensitivity, 0.5, 0, 1) },
  };
}

export const defaultSensors = () => normalizeSensors({});
