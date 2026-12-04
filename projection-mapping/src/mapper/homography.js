/**
 * homography.js — projective maps between the unit square and a quadrilateral (2D video mapper).
 *
 * A homography H (3×3, row-major array of 9 numbers) maps surface coordinates (u, v) ∈ [0,1]² of
 * a corner-pinned surface to projector pixels:
 *
 *     [X·w, Y·w, w]ᵀ = H · [u, v, 1]ᵀ
 *
 * This is how a flat rectangle looks under perspective: straight lines stay straight and equal
 * steps on the surface get shorter towards the far side. Splitting a quad into two triangles and
 * texturing them affinely (what a plain textured mesh does) gets this wrong — the picture kinks
 * along the diagonal. The renderer therefore hands the homogeneous coordinate w to the GPU, whose
 * perspective-correct interpolation then reproduces H exactly (see render/mapperRenderer.js).
 */

const EPS = 1e-12;

/**
 * Homography that maps the unit-square corners (0,0) (1,0) (1,1) (0,1) onto p0 p1 p2 p3
 * (Heckbert, "Fundamentals of Texture Mapping and Image Warping", 1989).
 * @param {number[]} p0  image of (0,0) — top-left of the surface
 * @param {number[]} p1  image of (1,0) — top-right
 * @param {number[]} p2  image of (1,1) — bottom-right
 * @param {number[]} p3  image of (0,1) — bottom-left
 * @returns {number[]|null}  row-major 3×3, or null when three corners are collinear
 */
export function squareToQuad(p0, p1, p2, p3) {
  const [x0, y0] = p0;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;
  const sx = x0 - x1 + x2 - x3;
  const sy = y0 - y1 + y2 - y3;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const den = dx1 * dy2 - dx2 * dy1;
  const scale = Math.max(Math.abs(dx1), Math.abs(dx2), Math.abs(dy1), Math.abs(dy2), 1);
  if (Math.abs(den) < EPS * scale * scale) return null;
  const g = (sx * dy2 - dx2 * sy) / den;
  const h = (dx1 * sy - sx * dy1) / den;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

/** H · [x, y, 1] → homogeneous [X·w, Y·w, w]. */
export function applyHomogeneous(H, x, y) {
  return [H[0] * x + H[1] * y + H[2], H[3] * x + H[4] * y + H[5], H[6] * x + H[7] * y + H[8]];
}

/** H · [x, y, 1] → Cartesian [X, Y] (assumes w ≠ 0). */
export function apply(H, x, y) {
  const [a, b, w] = applyHomogeneous(H, x, y);
  return [a / w, b / w];
}

export function invert3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-300) return null;
  const s = 1 / det;
  return [
    A * s, -(b * i - c * h) * s, (b * f - c * e) * s,
    B * s, (a * i - c * g) * s, -(a * f - c * d) * s,
    C * s, -(a * h - b * g) * s, (a * e - b * d) * s,
  ];
}

export function multiply3(A, B) {
  const out = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  }
  return out;
}

/** Homography mapping quad a (4 points) onto quad b (4 points), corners in the same order. */
export function quadToQuad(a, b) {
  const Ha = squareToQuad(...a);
  const Hb = squareToQuad(...b);
  const Hai = Ha && invert3(Ha);
  return Hai && Hb ? multiply3(Hb, Hai) : null;
}

/**
 * Shape check of a quadrilateral given in drawing order (p0 → p1 → p2 → p3 → p0).
 * Only a strictly convex, non-degenerate quad can be the perspective image of a rectangle.
 * @returns {{convex:boolean, area:number, orientation:number}}  area in px², orientation ±1
 */
export function quadShape(p) {
  let sign = 0;
  let convex = true;
  let area = 0;
  let size = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[i];
    const b = p[(i + 1) % 4];
    const c = p[(i + 2) % 4];
    size = Math.max(size, Math.hypot(b[0] - a[0], b[1] - a[1]));
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    area += a[0] * b[1] - b[0] * a[1];
    if (Math.abs(z) < 1e-9 * Math.max(size * size, 1)) convex = false;
    else if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) convex = false;
  }
  area = Math.abs(area) / 2;
  if (area < 1) convex = false; // a sliver: less than one square pixel
  return { convex, area, orientation: sign || 1 };
}
