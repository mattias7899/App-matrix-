/**
 * warp.js — the shape of a 2D surface: maps surface coordinates (u, v) ∈ [0,1]² to projector
 * pixels, for corner-pinned quads and mesh-warp grids alike.
 *
 * A surface has cols × rows control points (row-major; a quad is 2 × 2). Point (r, c) belongs to
 * u = c / (cols − 1), v = r / (rows − 1): (0,0) is the top-left of the picture.
 *
 *   'perspective' mode (normal case)
 *       H = homography of the four OUTER corners (homography.js). Every control point P is taken
 *       back through H⁻¹ to its pre-image q in the unit square, the q's are interpolated
 *       (Catmull-Rom spline, or bilinear) to a smooth field g(u, v), and
 *           S(u, v) = H( g(u, v) ).
 *       For a quad g is the identity, so S is exactly the homography. For a grid whose inner
 *       points sit where perspective puts them, g is the identity too (both interpolations
 *       reproduce linear functions) — so adding grid points never bends a flat picture. Dragging
 *       inner points bends it smoothly (columns, domes, slightly warped walls).
 *
 *   'flat' mode (fallback)
 *       A non-convex outer quad (or a point dragged beyond the horizon) is not the perspective
 *       image of any rectangle. Then the pixel positions themselves are interpolated (no
 *       perspective) and the surface is flagged, so the user can see what is wrong.
 *
 * The renderer draws S as a mesh whose vertices carry the homogeneous coordinate w; the GPU's
 * perspective-correct interpolation then reproduces the homography between the vertices too, so
 * even a single quad (two triangles) is mapped without the diagonal kink of affine texturing.
 */

import { squareToQuad, invert3, applyHomogeneous, quadShape } from './homography.js';

const MIN_W = 1e-4; // relative: the far side may be at most 10 000× compressed

/** Corners in drawing order: top-left, top-right, bottom-right, bottom-left. */
export function surfaceCorners(s) {
  const { cols, rows, points } = s;
  return [points[0], points[cols - 1], points[rows * cols - 1], points[(rows - 1) * cols]];
}

/** Indices of the corner points in `points`, in drawing order. */
export function cornerIndices(s) {
  const { cols, rows } = s;
  return [0, cols - 1, rows * cols - 1, (rows - 1) * cols];
}

export const isQuad = (s) => s.cols === 2 && s.rows === 2;

/** Catmull-Rom weights at t ∈ [0,1] for the samples at −1, 0, 1, 2. */
function crWeights(t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [0.5 * (-t3 + 2 * t2 - t), 0.5 * (3 * t3 - 5 * t2 + 2), 0.5 * (-3 * t3 + 4 * t2 + t), 0.5 * (t3 - t2)];
}

/**
 * Grid with one ring of ghost samples, linearly extrapolated (p₋₁ = 2p₀ − p₁), so the spline
 * keeps linear precision up to the border.
 */
function extendGrid(Q, cols, rows) {
  const ec = cols + 2;
  const er = rows + 2;
  const E = new Array(ec * er);
  const ext = (a, b) => [2 * a[0] - b[0], 2 * a[1] - b[1]];
  const get = (c, r) => Q[r * cols + c];
  const col = (c, r) => {
    if (c < 0) return ext(get(0, r), get(1, r));
    if (c >= cols) return ext(get(cols - 1, r), get(cols - 2, r));
    return get(c, r);
  };
  for (let r = -1; r <= rows; r++) {
    for (let c = -1; c <= cols; c++) {
      let p;
      if (r < 0) p = ext(col(c, 0), col(c, 1));
      else if (r >= rows) p = ext(col(c, rows - 1), col(c, rows - 2));
      else p = col(c, r);
      E[(r + 1) * ec + (c + 1)] = p;
    }
  }
  return E;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Cell index and local parameter for s ∈ [0,1] on n samples. */
function cell(s, n) {
  const x = s * (n - 1);
  const i = clamp(Math.floor(x), 0, n - 2);
  return [i, x - i];
}

function makeSampler(Q, cols, rows, smooth) {
  if (!smooth || (cols === 2 && rows === 2)) {
    return (u, v) => {
      const [i, tu] = cell(u, cols);
      const [j, tv] = cell(v, rows);
      const p00 = Q[j * cols + i];
      const p10 = Q[j * cols + i + 1];
      const p01 = Q[(j + 1) * cols + i];
      const p11 = Q[(j + 1) * cols + i + 1];
      const a = (1 - tu) * (1 - tv);
      const b = tu * (1 - tv);
      const c = (1 - tu) * tv;
      const d = tu * tv;
      return [a * p00[0] + b * p10[0] + c * p01[0] + d * p11[0], a * p00[1] + b * p10[1] + c * p01[1] + d * p11[1]];
    };
  }
  const E = extendGrid(Q, cols, rows);
  const ec = cols + 2;
  return (u, v) => {
    const [i, tu] = cell(u, cols);
    const [j, tv] = cell(v, rows);
    const wu = crWeights(tu);
    const wv = crWeights(tv);
    let x = 0;
    let y = 0;
    for (let b = 0; b < 4; b++) {
      const row = (j + b) * ec + i; // (j − 1 + b) + 1 ghost offset
      for (let a = 0; a < 4; a++) {
        const p = E[row + a];
        const w = wu[a] * wv[b];
        x += w * p[0];
        y += w * p[1];
      }
    }
    return [x, y];
  };
}

/**
 * Builds the warp of a surface.
 * @param {{cols:number, rows:number, points:number[][], interpolation?:'smooth'|'linear'}} s
 * @returns {{
 *   mode: 'perspective'|'flat',
 *   convex: boolean,          outer quad is convex (else the surface is flagged in the UI)
 *   straight: boolean,        a perspective quad: edges and diagonals are straight lines
 *   H: number[]|null,
 *   mapH: (u:number, v:number) => number[],   homogeneous [X·w, Y·w, w], w > 0
 *   map: (u:number, v:number) => number[],    projector pixels [X, Y]
 * }}
 */
export function createWarp(s) {
  const { cols, rows, points } = s;
  const smooth = s.interpolation !== 'linear';
  const corners = surfaceCorners(s);
  const shape = quadShape(corners);
  let H = shape.convex ? squareToQuad(...corners) : null;
  let Q = null;

  if (H) {
    // normalise so that the largest corner w is 1 (w is affine in (u, v): extremes at corners)
    const wc = [H[8], H[6] + H[8], H[6] + H[7] + H[8], H[7] + H[8]];
    const wmax = Math.max(...wc);
    if (wc.every((w) => w > MIN_W * wmax)) {
      H = H.map((x) => x / wmax);
      const Hinv = invert3(H);
      if (Hinv) {
        Q = [];
        const cornerIdx = new Map(cornerIndices(s).map((idx, k) => [idx, [[0, 0], [1, 0], [1, 1], [0, 1]][k]]));
        for (let k = 0; k < points.length; k++) {
          if (cornerIdx.has(k)) {
            Q.push(cornerIdx.get(k).slice()); // exact, no round-off at the corners
            continue;
          }
          const [a, b, w] = applyHomogeneous(Hinv, points[k][0], points[k][1]);
          if (!(w > 0)) {
            Q = null; // point beyond the horizon of the corner perspective
            break;
          }
          Q.push([a / w, b / w]);
        }
      }
    }
  }

  let mode = 'flat';
  let sample = makeSampler(points, cols, rows, smooth);
  if (Q) {
    const g = makeSampler(Q, cols, rows, smooth);
    // the interpolated field must stay in front of the horizon everywhere (spline overshoot)
    const n = 6;
    let ok = true;
    for (let j = 0; j <= (rows - 1) * n && ok; j++) {
      for (let i = 0; i <= (cols - 1) * n && ok; i++) {
        const [gx, gy] = g(i / ((cols - 1) * n), j / ((rows - 1) * n));
        if (!(H[6] * gx + H[7] * gy + H[8] > MIN_W)) ok = false;
      }
    }
    if (ok) {
      mode = 'perspective';
      sample = g;
    }
  }

  const mapH =
    mode === 'perspective'
      ? (u, v) => {
          const [gx, gy] = sample(u, v);
          return applyHomogeneous(H, gx, gy);
        }
      : (u, v) => {
          const [x, y] = sample(u, v);
          return [x, y, 1];
        };
  return {
    mode,
    convex: shape.convex,
    straight: mode === 'perspective' && cols === 2 && rows === 2,
    H: mode === 'perspective' ? H : null,
    mapH,
    map(u, v) {
      const [a, b, w] = mapH(u, v);
      return [a / w, b / w];
    },
  };
}

/* ------------------------------------------------------------------ meshes and lines */

/**
 * Triangle mesh of a surface for the GPU: homogeneous positions (X·w, Y·w, w) in projector
 * pixels, texture coordinates (u, v) and triangle indices.
 * A perspective quad needs only its 4 corners (exact); everything else is subdivided so that
 * one segment spans about `segmentPx` pixels (min 4, max 32 per grid cell).
 */
export function tessellate(warp, s, { segmentPx = 12 } = {}) {
  let segU = 1;
  let segV = 1;
  if (!warp.straight) {
    const xs = s.points.map((p) => p[0]);
    const ys = s.points.map((p) => p[1]);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1);
    const perCell = clamp(Math.ceil(size / Math.max(s.cols - 1, s.rows - 1) / segmentPx), 4, 32);
    segU = (s.cols - 1) * perCell;
    segV = (s.rows - 1) * perCell;
  }
  const nu = segU + 1;
  const nv = segV + 1;
  const positions = new Float32Array(nu * nv * 3);
  const uvs = new Float32Array(nu * nv * 2);
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const k = j * nu + i;
      const u = i / segU;
      const v = j / segV;
      const h = warp.mapH(u, v);
      positions[3 * k] = h[0];
      positions[3 * k + 1] = h[1];
      positions[3 * k + 2] = h[2];
      uvs[2 * k] = u;
      uvs[2 * k + 1] = v;
    }
  }
  const IndexArray = nu * nv > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(segU * segV * 6);
  let n = 0;
  for (let j = 0; j < segV; j++) {
    for (let i = 0; i < segU; i++) {
      const a = j * nu + i;
      const b = a + 1;
      const c = a + nu;
      const d = c + 1;
      indices[n++] = a;
      indices[n++] = b;
      indices[n++] = d;
      indices[n++] = a;
      indices[n++] = d;
      indices[n++] = c;
    }
  }
  return { positions, uvs, indices, segU, segV };
}

/** Points along the curve (u, v) = f(t), t ∈ [0,1]; straight perspective quads need only the ends. */
function curve(warp, f, samples) {
  const n = warp.straight ? 1 : samples;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const [u, v] = f(i / n);
    out.push(warp.map(u, v));
  }
  return out;
}

/** Closed outline (projector pixels): top edge, right edge, bottom edge, left edge. */
export function outlinePolygon(warp, s, samplesPerCell = 12) {
  const nu = (s.cols - 1) * samplesPerCell;
  const nv = (s.rows - 1) * samplesPerCell;
  const top = curve(warp, (t) => [t, 0], nu);
  const right = curve(warp, (t) => [1, t], nv);
  const bottom = curve(warp, (t) => [1 - t, 1], nu);
  const left = curve(warp, (t) => [0, 1 - t], nv);
  return [...top.slice(0, -1), ...right.slice(0, -1), ...bottom.slice(0, -1), ...left.slice(0, -1)];
}

/** The two diagonals of the picture, (0,0)→(1,1) and (1,0)→(0,1), as polylines. */
export function diagonals(warp, samples = 48) {
  return [curve(warp, (t) => [t, t], samples), curve(warp, (t) => [1 - t, t], samples)];
}

/** Inner grid lines (through the control points) as polylines. */
export function gridLines(warp, s, samplesPerCell = 12) {
  const lines = [];
  for (let r = 1; r < s.rows - 1; r++) lines.push(curve(warp, (t) => [t, r / (s.rows - 1)], (s.cols - 1) * samplesPerCell));
  for (let c = 1; c < s.cols - 1; c++) lines.push(curve(warp, (t) => [c / (s.cols - 1), t], (s.rows - 1) * samplesPerCell));
  return lines;
}

/** Even-odd point-in-polygon test. */
export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ------------------------------------------------------------------ editing helpers */

/** Centre of the projector pixel a coordinate falls in. */
export const snapPx = (v) => Math.floor(v) + 0.5;

/**
 * Re-samples a surface on a new cols × rows grid without changing its shape: the corners are
 * kept exactly, the new points are taken from the current warp (snapped to pixel centres).
 */
export function resampleSurface(s, cols, rows) {
  const warp = createWarp(s);
  const corners = surfaceCorners(s);
  const points = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isCorner = (r === 0 || r === rows - 1) && (c === 0 || c === cols - 1);
      if (isCorner) {
        const k = r === 0 ? (c === 0 ? 0 : 1) : c === 0 ? 3 : 2;
        points.push(corners[k].slice());
      } else {
        const [x, y] = warp.map(c / (cols - 1), r / (rows - 1));
        points.push([snapPx(x), snapPx(y)]);
      }
    }
  }
  return { ...s, cols, rows, points };
}

/** Removes all bending: every inner point back to where the corner perspective puts it. */
export function flattenSurface(s) {
  const corners = surfaceCorners(s);
  const quad = { ...s, cols: 2, rows: 2, points: [corners[0], corners[1], corners[3], corners[2]] };
  return resampleSurface(quad, s.cols, s.rows);
}

/* ------------------------------------------------------------------ cache */

const cache = new Map();
const CACHE_SIZE = 128;

/**
 * createWarp() with a small cache keyed on the geometry, so the renderer, the overlay and the
 * mouse hit tests share one warp per surface shape (documents are immutable snapshots, so the
 * same shape arrives in a new object after every unrelated change).
 */
export function warpOf(s) {
  const key = `${s.cols}|${s.rows}|${s.interpolation}|${s.points.join(';')}`;
  let w = cache.get(key);
  if (w) {
    cache.delete(key); // refresh LRU position
  } else {
    w = createWarp(s);
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value);
  }
  cache.set(key, w);
  return w;
}
