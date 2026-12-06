/**
 * mapping.js — where things are, between the content of a surface, the beamer and the sensors.
 *
 *   content (x, y) px  ⇄  surface (u, v) ∈ [0,1]²  ⇄  projector (X, Y) px  →  sensor (sx, sy)
 *
 *   surface → projector    the surface warp (mapper/warp.js)
 *   projector → surface    surfaceUv(): inverse of the warp (a mouse click on the beamer image)
 *   projector → sensor     a homography from 4 corners: where the corners of the beamer image
 *                          appear in the camera picture (normalised 0…1)
 *
 * Interactive content is drawn in the surface's own rectangle without crop or rotation, so
 * content (x, y) = (u · w, v · h).
 *
 * The "activity" grid is what the content sees of the world: one value 0…1 per cell, where
 * someone or something is (or moves). Mouse, webcam and depth camera all write into it.
 */
import { squareToQuad, apply, invert3 } from '../mapper/homography.js';
import { clamp } from './util.js';

export const FULL_CORNERS = Object.freeze([
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
]);

/** Size of the activity grid for content of w × h px: about `cells` cells along the long side. */
export function gridSize(w, h, cells = 48) {
  if (w >= h) return { cols: cells, rows: clamp(Math.round((cells * h) / w), 4, cells) };
  return { cols: clamp(Math.round((cells * w) / h), 4, cells), rows: cells };
}

/** Activity grid over content of w × h px. */
export function makeActivity(w, h, cells = 48) {
  const { cols, rows } = gridSize(w, h, cells);
  const data = new Float32Array(cols * rows);
  const cw = w / cols;
  const ch = h / rows;
  const cell = (x, y) => {
    const c = Math.floor(x / cw);
    const r = Math.floor(y / ch);
    return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c;
  };
  const act = {
    cols,
    rows,
    data,
    any: false,
    cellW: cw,
    cellH: ch,
    /** Value at a content position (bilinear, 0 outside). */
    at(x, y) {
      if (!act.any) return 0;
      const fx = x / cw - 0.5;
      const fy = y / ch - 0.5;
      const c0 = Math.floor(fx);
      const r0 = Math.floor(fy);
      const tx = fx - c0;
      const ty = fy - r0;
      const v = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? 0 : data[r * cols + c]);
      return (v(c0, r0) * (1 - tx) + v(c0 + 1, r0) * tx) * (1 - ty) + (v(c0, r0 + 1) * (1 - tx) + v(c0 + 1, r0 + 1) * tx) * ty;
    },
    /** Highest value in the cells a circle (x, y, r) touches. */
    max(x, y, r) {
      if (!act.any) return 0;
      let m = 0;
      const c0 = Math.max(0, Math.floor((x - r) / cw));
      const c1 = Math.min(cols - 1, Math.floor((x + r) / cw));
      const r0 = Math.max(0, Math.floor((y - r) / ch));
      const r1 = Math.min(rows - 1, Math.floor((y + r) / ch));
      for (let rr = r0; rr <= r1; rr++) {
        for (let cc = c0; cc <= c1; cc++) {
          const dx = Math.max(0, Math.abs((cc + 0.5) * cw - x) - cw / 2);
          const dy = Math.max(0, Math.abs((rr + 0.5) * ch - y) - ch / 2);
          if (dx * dx + dy * dy <= r * r && data[rr * cols + cc] > m) m = data[rr * cols + cc];
        }
      }
      return m;
    },
    cell,
    /** Recomputes `any` after the data was written. */
    refresh() {
      let any = false;
      for (let i = 0; i < data.length; i++) {
        if (data[i] > 0.02) {
          any = true;
          break;
        }
      }
      act.any = any;
      return any;
    },
  };
  return act;
}

/** Soft round "brush" into a grid (mouse / touch): max with what is there. */
export function paintCircle(act, x, y, r, value = 1) {
  const { cols, rows, data, cellW: cw, cellH: ch } = act;
  const c0 = Math.max(0, Math.floor((x - r) / cw));
  const c1 = Math.min(cols - 1, Math.floor((x + r) / cw));
  const r0 = Math.max(0, Math.floor((y - r) / ch));
  const r1 = Math.min(rows - 1, Math.floor((y + r) / ch));
  for (let rr = r0; rr <= r1; rr++) {
    for (let cc = c0; cc <= c1; cc++) {
      const d = Math.hypot((cc + 0.5) * cw - x, (rr + 0.5) * ch - y) / r;
      if (d < 1) {
        const v = value * Math.min(1, (1 - d) * 2);
        const i = rr * cols + cc;
        if (v > data[i]) data[i] = v;
      }
    }
  }
}

/**
 * Projector pixel → surface (u, v), or null when the point is not on the surface.
 * Quads in perspective invert exactly; bent grids are searched on a coarse net and refined
 * with a few Newton steps.
 */
export function surfaceUv(warp, x, y, eps = 1e-6) {
  const inside = (u, v) => u >= -eps && v >= -eps && u <= 1 + eps && v <= 1 + eps;
  if (warp.straight && warp.H) {
    const Hinv = invert3(warp.H);
    if (!Hinv) return null;
    const [u, v] = apply(Hinv, x, y);
    return inside(u, v) ? [clamp(u, 0, 1), clamp(v, 0, 1)] : null;
  }
  const N = 16;
  let net = warp._net;
  if (!net) {
    net = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) net.push(warp.map(i / N, j / N));
    Object.defineProperty(warp, '_net', { value: net, enumerable: false });
  }
  const P = (i, j) => net[j * (N + 1) + i];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const tris = [
        [[i, j], [i + 1, j], [i + 1, j + 1]],
        [[i, j], [i + 1, j + 1], [i, j + 1]],
      ];
      for (const t of tris) {
        const [a, b, c] = t.map(([ii, jj]) => P(ii, jj));
        const den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        if (Math.abs(den) < 1e-12) continue;
        const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den;
        const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
        let u = (l1 * t[0][0] + l2 * t[1][0] + l3 * t[2][0]) / N;
        let v = (l1 * t[0][1] + l2 * t[1][1] + l3 * t[2][1]) / N;
        // Newton refinement on map(u, v) = (x, y)
        for (let k = 0; k < 4; k++) {
          const h = 1e-4;
          const p = warp.map(u, v);
          const pu = warp.map(u + h, v);
          const pv = warp.map(u, v + h);
          const J = [(pu[0] - p[0]) / h, (pv[0] - p[0]) / h, (pu[1] - p[1]) / h, (pv[1] - p[1]) / h];
          const det = J[0] * J[3] - J[1] * J[2];
          if (Math.abs(det) < 1e-12) break;
          const ex = x - p[0];
          const ey = y - p[1];
          u = clamp(u + (J[3] * ex - J[1] * ey) / det, 0, 1);
          v = clamp(v + (-J[2] * ex + J[0] * ey) / det, 0, 1);
        }
        return [u, v];
      }
    }
  }
  return null;
}

/** Homography: projector image (0…1 on both axes) → sensor picture (0…1), from 4 corners. */
export function sensorHomography(corners) {
  const c = Array.isArray(corners) && corners.length === 4 ? corners : FULL_CORNERS;
  return squareToQuad(c[0], c[1], c[2], c[3]);
}

/**
 * For every activity cell of a surface: the index of the sensor pixel that sees it, or −1.
 * @param {object} warp       surface warp
 * @param {{width:number,height:number}} projector
 * @param {number[]} Hps      projector (0…1) → sensor (0…1)
 * @param {number} sw, sh     sensor map size in pixels
 * @param {number} cols, rows activity grid
 * @returns {Int32Array}
 */
export function cellLookup(warp, projector, Hps, sw, sh, cols, rows) {
  const out = new Int32Array(cols * rows).fill(-1);
  if (!Hps) return out;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [X, Y] = warp.map((c + 0.5) / cols, (r + 0.5) / rows);
      const [sx, sy] = apply(Hps, X / projector.width, Y / projector.height);
      const px = Math.floor(sx * sw);
      const py = Math.floor(sy * sh);
      if (px >= 0 && py >= 0 && px < sw && py < sh) out[r * cols + c] = py * sw + px;
    }
  }
  return out;
}

/**
 * Finds the bright quadrilateral in a difference picture (white frame minus black frame): the
 * beamer image as the camera sees it. Corners = extreme points of the bright pixels along the
 * diagonals. @returns {number[][]|null}  4 corners TL TR BR BL, normalised 0…1
 */
export function findBrightQuad(diff, w, h, threshold) {
  let thr = threshold;
  if (thr === undefined) {
    let max = 0;
    for (let i = 0; i < diff.length; i++) if (diff[i] > max) max = diff[i];
    thr = max * 0.5;
  }
  let count = 0;
  const best = [
    [Infinity, null],
    [-Infinity, null],
    [-Infinity, null],
    [-Infinity, null],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (diff[y * w + x] <= thr) continue;
      // ignore isolated pixels: need at least 2 bright neighbours
      let n = 0;
      if (x > 0 && diff[y * w + x - 1] > thr) n++;
      if (x < w - 1 && diff[y * w + x + 1] > thr) n++;
      if (y > 0 && diff[(y - 1) * w + x] > thr) n++;
      if (y < h - 1 && diff[(y + 1) * w + x] > thr) n++;
      if (n < 2) continue;
      count++;
      const s = x + y;
      const d = x - y;
      if (s < best[0][0]) best[0] = [s, [x, y]];
      if (d > best[1][0]) best[1] = [d, [x, y]];
      if (s > best[2][0]) best[2] = [s, [x, y]];
      if (-d > best[3][0]) best[3] = [-d, [x, y]];
    }
  }
  if (count < (w * h) / 200 || best.some((b) => !b[1])) return null;
  return best.map(([, [x, y]]) => [(x + 0.5) / w, (y + 0.5) / h]);
}
