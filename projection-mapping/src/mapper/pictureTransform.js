/**
 * pictureTransform.js — how a surface shows its picture: crop, mirror and quarter turns.
 *
 * Surface coordinates (u, v) ∈ [0,1]² (u → right, v → down; (0,0) = top-left of the surface)
 * are mapped to picture coordinates (a, b) ∈ [0,1]² (b → down) by the affine map
 *
 *     M = C · R · F        F: mirror   R: quarter turn   C: crop
 *
 * uvMatrix(s) = T · M additionally flips b to t = 1 − b: texture coordinates with the origin at
 * the bottom-left, as WebGL / Three.js (flipY) and Blender's UV maps use them.
 *
 * layerTransform() turns M into the transform of a picture layer inside a content composition of
 * cw × ch pixels (After Effects): anchor at the centre of the picture, position, scale and a
 * rotation in steps of 90°.
 */

export const ROTATIONS = Object.freeze({
  0: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  90: [0, 1, 0, -1, 0, 1, 0, 0, 1], // content = (v, 1 − u): picture turned a quarter clockwise
  180: [-1, 0, 1, 0, -1, 1, 0, 0, 1],
  270: [0, -1, 1, 1, 0, 0, 0, 0, 1],
});

/** Picture settings of a surface that shows its picture unchanged (status pictures). */
export const PLAIN_PICTURE = Object.freeze({ flipX: false, flipY: false, rotation: 0, crop: Object.freeze([0, 0, 1, 1]) });

export function mul3(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
}

/** M: surface (u, v), v down → picture (a, b), b down. Row-major 3×3, affine. */
export function pictureMatrix(s) {
  const F = [s.flipX ? -1 : 1, 0, s.flipX ? 1 : 0, 0, s.flipY ? -1 : 1, s.flipY ? 1 : 0, 0, 0, 1];
  const R = ROTATIONS[s.rotation] || ROTATIONS[0];
  const [cx, cy, cw, ch] = s.crop;
  const C = [cw, 0, cx, 0, ch, cy, 0, 0, 1];
  return mul3(C, mul3(R, F));
}

/**
 * Surface uv (u → right, v → down) to texture coordinates (s → right, t → up; Three.js uploads
 * images, canvases and videos with flipY): undo the mirror, undo the rotation, crop, flip t.
 */
export function uvMatrix(s) {
  const T = [1, 0, 0, 0, -1, 1, 0, 0, 1];
  return mul3(T, pictureMatrix(s));
}

/** Inverse of an affine 3×3 (last row 0 0 1). */
function invertAffine(m) {
  const det = m[0] * m[4] - m[1] * m[3];
  const a = m[4] / det;
  const b = -m[1] / det;
  const c = -m[3] / det;
  const d = m[0] / det;
  return [a, b, -(a * m[2] + b * m[5]), c, d, -(c * m[2] + d * m[5]), 0, 0, 1];
}

/**
 * Transform of a picture layer (iw × ih pixels, anchor point at its centre) inside a content
 * composition of cw × ch pixels, such that the composition shows exactly what the surface shows:
 *
 *     content = position + Rot(rotation) · diag(scaleX, scaleY) · (picture − anchor)
 *
 * with Rot clockwise in a y-down image (After Effects' convention) and
 * scaleX = factor[0] / iw, scaleY = factor[1] / ih (fractions; × 100 for percent). The picture
 * size is left open, so the script can use the size of the file as After Effects reads it.
 * @returns {{rotation:number, position:number[], factor:number[]}}
 */
export function layerTransform(s, cw, ch) {
  const Minv = invertAffine(pictureMatrix(s));
  // linear part of content(picture) = diag(cw, ch) · M⁻¹ · diag(1/iw, 1/ih) = A · diag(1/iw, 1/ih)
  const A = [cw * Minv[0], cw * Minv[1], ch * Minv[3], ch * Minv[4]];
  let best = null;
  for (const rotation of [0, 90, 180, 270]) {
    const r = (rotation * Math.PI) / 180;
    const c = Math.round(Math.cos(r));
    const sn = Math.round(Math.sin(r));
    // Rot(−θ) · A must be diagonal
    const d00 = c * A[0] + sn * A[2];
    const d01 = c * A[1] + sn * A[3];
    const d10 = -sn * A[0] + c * A[2];
    const d11 = -sn * A[1] + c * A[3];
    const scale = Math.abs(d00) + Math.abs(d11);
    if (Math.abs(d01) + Math.abs(d10) > 1e-9 * scale) continue;
    const positives = (d00 > 0) + (d11 > 0); // prefer no negative scale (mirror) when possible
    if (!best || positives > best.positives) best = { rotation, factor: [d00, d11], positives };
  }
  const centre = [Minv[0] * 0.5 + Minv[1] * 0.5 + Minv[2], Minv[3] * 0.5 + Minv[4] * 0.5 + Minv[5]];
  return { rotation: best.rotation, position: [centre[0] * cw, centre[1] * ch], factor: best.factor };
}
