/**
 * exportGeometry.js — the shape of a 2D surface in a form other programs can rebuild.
 *
 *  contentSize()       pixel size of the surface's own picture (the "content"): the longest of
 *                      the warped lines across the surface, so the picture is nowhere enlarged.
 *
 *  cornerPinCells()    After Effects. The content rectangle is split into cells that are each
 *                      mapped by one homography — exactly what one Corner Pin effect does. A quad
 *                      in perspective is one exact cell. A bent grid is split until every cell is
 *                      within `tolerancePx` of the warp. The split is a tensor grid (a column split
 *                      runs through all rows and vice versa), so neighbouring cells share their
 *                      corner pins exactly: no T-junctions and no cracks between cells.
 *
 *  meshTessellation()  Blender. A regular vertex grid on the warp. A render engine interpolates
 *                      texture coordinates linearly over a screen triangle (no perspective
 *                      division under an orthographic camera), so the grid is made fine enough
 *                      that the piecewise-linear surface stays within `tolerancePx` of the warp.
 *
 * All positions are projector pixels with (0,0) at the top-left corner of the image and pixel
 * centres at .5 — the convention of the app, of After Effects compositions and of Blender renders.
 */

import { warpOf } from './warp.js';
import { squareToQuad, apply } from './homography.js';

export const MIN_CONTENT = 16;
export const MAX_CONTENT = 8192;

const clampInt = (v) => Math.min(MAX_CONTENT, Math.max(MIN_CONTENT, Math.round(v)));

/* ------------------------------------------------------------------ content size */

function polylineLength(f, n) {
  let len = 0;
  let prev = f(0);
  for (let i = 1; i <= n; i++) {
    const p = f(i / n);
    len += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    prev = p;
  }
  return len;
}

/**
 * Size of the content picture in pixels: the longest horizontal and vertical line through the
 * warped surface (edges, grid lines and quarter lines), rounded, 16…8192.
 * @returns {{width:number, height:number}}
 */
export function contentSize(s, warp = warpOf(s)) {
  const n = 32 * Math.max(s.cols - 1, s.rows - 1, 2);
  const across = (count) => {
    const t = new Set([0, 0.25, 0.5, 0.75, 1]);
    for (let i = 1; i < count; i++) t.add(i / count);
    return [...t];
  };
  let width = 0;
  for (const v of across(s.rows - 1)) width = Math.max(width, polylineLength((t) => warp.map(t, v), n));
  let height = 0;
  for (const u of across(s.cols - 1)) height = Math.max(height, polylineLength((t) => warp.map(u, t), n));
  return { width: clampInt(width), height: clampInt(height) };
}

/* ------------------------------------------------------------------ After Effects: Corner Pin cells */

const CELL_SAMPLES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];
const MAX_SPLIT = 64; // per grid column / row

/**
 * Splits the content (width × height px) into cells with one homography each.
 * @param {object} s  surface
 * @param {{warp?:object, size?:{width:number,height:number}, tolerancePx?:number, maxCells?:number}} [o]
 * @returns {{
 *   width:number, height:number,     content size
 *   xs:number[], ys:number[],         cell boundaries in content pixels (integers, 0 … width/height)
 *   nodes:number[][][],               nodes[j][i] = projector position of content point (xs[i], ys[j])
 *   cells:{col:number,row:number,x0:number,y0:number,x1:number,y1:number}[],
 *   maxError:number                   largest distance (px) between a cell's homography and the warp
 * }}
 */
export function cornerPinCells(s, { warp = warpOf(s), size = contentSize(s, warp), tolerancePx = 0.5, maxCells = 1024 } = {}) {
  const { width: cw, height: ch } = size;
  const P = (x, y) => warp.map(x / cw, y / ch);
  const cache = new Map();
  const cellError = (x0, y0, x1, y1) => {
    const key = `${x0},${y0},${x1},${y1}`;
    let e = cache.get(key);
    if (e !== undefined) return e;
    e = 0;
    const H = squareToQuad(P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1));
    if (!H) e = Infinity;
    for (let b = 0; b < CELL_SAMPLES.length && e < Infinity; b++) {
      for (let a = 0; a < CELL_SAMPLES.length; a++) {
        const q = apply(H, CELL_SAMPLES[a], CELL_SAMPLES[b]);
        const p = P(x0 + CELL_SAMPLES[a] * (x1 - x0), y0 + CELL_SAMPLES[b] * (y1 - y0));
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (!Number.isFinite(d)) {
          e = Infinity;
          break;
        }
        if (d > e) e = d;
      }
    }
    cache.set(key, e);
    return e;
  };

  const finish = (xs, ys, maxError) => {
    const cells = [];
    for (let j = 0; j + 1 < ys.length; j++) {
      for (let i = 0; i + 1 < xs.length; i++) cells.push({ col: i, row: j, x0: xs[i], y0: ys[j], x1: xs[i + 1], y1: ys[j + 1] });
    }
    return { width: cw, height: ch, xs, ys, nodes: ys.map((y) => xs.map((x) => P(x, y))), cells, maxError };
  };

  // one homography for everything: every quad in perspective, and grids that are not bent
  const whole = cellError(0, 0, cw, ch);
  if (whole <= tolerancePx) return finish([0, cw], [0, ch], whole);

  // tensor split, starting from the grid's own cells
  const nc = s.cols - 1;
  const nr = s.rows - 1;
  const kx = new Array(nc).fill(1);
  const ky = new Array(nr).fill(1);
  const spanBounds = (span, k, n, total) => {
    const out = [];
    for (let i = 0; i <= k; i++) out.push(Math.round(((span + i / k) / n) * total));
    return out;
  };
  const bounds = (k, n, total) => {
    const pos = [];
    const span = [];
    for (let c = 0; c < n; c++) {
      const b = spanBounds(c, k[c], n, total);
      for (let i = 0; i < b.length - 1; i++) {
        if (pos.length && pos[pos.length - 1] >= b[i]) continue;
        pos.push(b[i]);
        span.push(c);
      }
    }
    if (pos[pos.length - 1] < total) pos.push(total);
    return { pos, span };
  };
  const maxOver = (xb, yb) => {
    let e = 0;
    for (let j = 0; j + 1 < yb.length; j++) {
      for (let i = 0; i + 1 < xb.length; i++) {
        if (xb[i + 1] <= xb[i] || yb[j + 1] <= yb[j]) continue;
        e = Math.max(e, cellError(xb[i], yb[j], xb[i + 1], yb[j + 1]));
      }
    }
    return e;
  };

  let X = bounds(kx, nc, cw);
  let Y = bounds(ky, nr, ch);
  let maxError = Infinity;
  for (let iter = 0; iter < 4000; iter++) {
    let worst = { e: -1, i: 0, j: 0 };
    for (let j = 0; j + 1 < Y.pos.length; j++) {
      for (let i = 0; i + 1 < X.pos.length; i++) {
        const e = cellError(X.pos[i], Y.pos[j], X.pos[i + 1], Y.pos[j + 1]);
        if (e > worst.e) worst = { e, i, j };
      }
    }
    maxError = worst.e;
    if (maxError <= tolerancePx) break;
    const cellCount = (X.pos.length - 1) * (Y.pos.length - 1);
    if (cellCount + Math.max(X.pos.length, Y.pos.length) > maxCells) break;
    const c = X.span[worst.i];
    const r = Y.span[worst.j];
    // split the grid column or the grid row of the worst cell, whichever helps it most
    const ex = kx[c] < MAX_SPLIT ? maxOver(spanBounds(c, kx[c] + 1, nc, cw), spanBounds(r, ky[r], nr, ch)) : Infinity;
    const ey = ky[r] < MAX_SPLIT ? maxOver(spanBounds(c, kx[c], nc, cw), spanBounds(r, ky[r] + 1, nr, ch)) : Infinity;
    if (ex === Infinity && ey === Infinity) break;
    if (ex <= ey) kx[c]++;
    else ky[r]++;
    X = bounds(kx, nc, cw);
    Y = bounds(ky, nr, ch);
  }
  return finish(X.pos, Y.pos, maxError);
}

/* ------------------------------------------------------------------ Blender: vertex grid */

// local (tu, tv) samples per grid square: edge midpoints, the diagonal and both triangle centroids
const MESH_SAMPLES = [
  [0.5, 0],
  [1, 0.5],
  [0.5, 0.5],
  [0, 0.5],
  [0.5, 1],
  [2 / 3, 1 / 3],
  [1 / 3, 2 / 3],
  [0.25, 0.1],
  [0.9, 0.75],
];
const MESH_STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 160, 192];

/**
 * Regular (segU + 1) × (segV + 1) vertex grid on the warp; each grid square is drawn as the
 * triangles (a, b, d) and (a, d, c) with a = (i, j), b = (i+1, j), c = (i, j+1), d = (i+1, j+1).
 * @returns {{segU:number, segV:number, positions:Float64Array, maxError:number}}
 *   positions: x, y per vertex (row-major, v from top to bottom), projector pixels
 */
export function meshTessellation(s, { warp = warpOf(s), tolerancePx = 0.1, maxSegments = 192 } = {}) {
  const nc = s.cols - 1;
  const nr = s.rows - 1;
  let result = null;
  for (const per of MESH_STEPS) {
    const segU = per * nc;
    const segV = per * nr;
    if (result && (segU > maxSegments || segV > maxSegments)) break;
    const positions = new Float64Array((segU + 1) * (segV + 1) * 2);
    for (let j = 0; j <= segV; j++) {
      for (let i = 0; i <= segU; i++) {
        const p = warp.map(i / segU, j / segV);
        const k = 2 * (j * (segU + 1) + i);
        positions[k] = p[0];
        positions[k + 1] = p[1];
      }
    }
    const at = (i, j) => {
      const k = 2 * (j * (segU + 1) + i);
      return [positions[k], positions[k + 1]];
    };
    let maxError = 0;
    for (let j = 0; j < segV; j++) {
      for (let i = 0; i < segU; i++) {
        const A = at(i, j);
        const B = at(i + 1, j);
        const C = at(i, j + 1);
        const D = at(i + 1, j + 1);
        for (const [tu, tv] of MESH_SAMPLES) {
          const x = tu >= tv ? A[0] + tu * (B[0] - A[0]) + tv * (D[0] - B[0]) : A[0] + tv * (C[0] - A[0]) + tu * (D[0] - C[0]);
          const y = tu >= tv ? A[1] + tu * (B[1] - A[1]) + tv * (D[1] - B[1]) : A[1] + tv * (C[1] - A[1]) + tu * (D[1] - C[1]);
          const w = warp.map((i + tu) / segU, (j + tv) / segV);
          const d = Math.hypot(w[0] - x, w[1] - y);
          if (d > maxError) maxError = d;
        }
      }
    }
    result = { segU, segV, positions, maxError };
    if (maxError <= tolerancePx) break;
  }
  return result;
}
