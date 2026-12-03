/**
 * anchors.js — helpers for calibration anchors.
 *
 * An anchor couples a KNOWN 3D point on the object (metres, app world) with a 2D position on the
 * beamer image (projector pixels) that the user drags onto the physical feature.
 *
 *  {
 *    id:       'c1' | 'v123' | 'm1'   (box corner / model vertex / manual XYZ point)
 *    label:    '1'                    number shown next to the crosshair
 *    name:     'boven-voor-links'     human readable
 *    source:   'box' | 'vertex' | 'manual'
 *    vertexIndex?: number             for source 'vertex'
 *    position: [x, y, z]              metres, app world (Y-up)
 *    placed:   boolean                true once the user positioned it → used by the solver
 *    uv:       [u, v] | null          projector pixels (continuous, pixel centres at .5)
 *    hidden:   boolean                not shown / not used (e.g. a corner the beamer cannot see)
 *  }
 */

import { boxCorners } from '../model/boxModel.js';

/** Builds the 8 box-corner anchors, keeping placement state of anchors with the same id. */
export function boxAnchors(box, previous = []) {
  const prev = new Map(previous.map((a) => [a.id, a]));
  return boxCorners(box).map((c) => {
    const old = prev.get(c.key);
    return {
      id: c.key,
      label: c.label,
      name: c.name,
      source: 'box',
      position: c.position,
      placed: old ? !!old.placed : false,
      uv: old && old.uv ? old.uv.slice() : null,
      hidden: old ? !!old.hidden : false,
    };
  });
}

/** Anchors that take part in the solve. */
export function activeAnchors(anchors) {
  return anchors.filter((a) => a.placed && a.uv && !a.hidden);
}

/** Next free label number. */
export function nextLabel(anchors) {
  const used = anchors.map((a) => parseInt(a.label, 10)).filter(Number.isFinite);
  return String(used.length ? Math.max(...used) + 1 : 1);
}

/** Snaps a continuous coordinate to the centre of the projector pixel it falls in. */
export function snapToPixelCenter(v) {
  return Math.floor(v) + 0.5;
}

/** Keeps a uv position inside the projector image (pixel centres). */
export function clampUv([u, v], width, height) {
  return [Math.min(Math.max(u, 0.5), width - 0.5), Math.min(Math.max(v, 0.5), height - 0.5)];
}

/** Re-labels anchors 1..n in list order (after deletions). */
export function relabel(anchors) {
  anchors.forEach((a, i) => {
    a.label = String(i + 1);
  });
  return anchors;
}
