/**
 * params.js — settings of interactive content, described once and shown as controls.
 *
 * Every app lists its settings as a small schema; the panel builds sliders, colour pickers and
 * dropdowns from it (ui/interactivePanel.js) and stored values are checked against it here, so a
 * project file can never feed an app a value it does not expect.
 *
 *   { id, label, type: 'range',  min, max, step, value, unit? }
 *   { id, label, type: 'select', options: [[value, label], …], value }
 *   { id, label, type: 'color',  value: '#rrggbb' }
 *   { id, label, type: 'text',   value: '', max: 4000, rows?, placeholder?, hint? }   (several lines)
 */

const isHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** Default values of a schema: { id: value }. */
export function defaultParams(schema) {
  const out = {};
  for (const p of schema) out[p.id] = p.value;
  return out;
}

/** Checks one value against its parameter; returns the fixed value. */
export function cleanParam(p, v) {
  if (p.type === 'range') {
    const n = Number(v);
    if (!Number.isFinite(n)) return p.value;
    const step = p.step || 1;
    const snapped = Math.round((Math.min(p.max, Math.max(p.min, n)) - p.min) / step) * step + p.min;
    return Number(snapped.toFixed(6));
  }
  if (p.type === 'select') return p.options.some(([o]) => o === v) ? v : p.value;
  if (p.type === 'color') return isHex(v) ? v.toLowerCase() : p.value;
  if (p.type === 'text') return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, p.max || 4000) : p.value;
  return p.value;
}

/** Complete, checked parameter set: unknown keys dropped, missing ones get their default. */
export function normalizeParams(schema, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const p of schema) out[p.id] = p.id in src ? cleanParam(p, src[p.id]) : p.value;
  return out;
}

/** Text for a value next to its slider: "12 s", "70 %". */
export function formatParam(p, v) {
  if (p.type !== 'range') return '';
  if (p.unit === '%') return `${Math.round(v * 100)} %`;
  return `${Number.isInteger(p.step || 1) ? Math.round(v) : v}${p.unit ? ` ${p.unit}` : ''}`;
}
