/**
 * pinhole.js — the pinhole camera model shared by the solver, the UI and the exporters.
 *
 * A camera is described in OpenCV convention:
 *   intrinsics  K = [[fx, 0, cx], [0, fy, cy], [0, 0, 1]]   (pixels, origin = top-left corner)
 *   extrinsics  x_cam = R · X_world + t                         (R: flat 3×3, t: metres)
 * Camera axes: +x right, +y down, +z forward. Pixel coordinates are continuous: the top-left
 * corner of the image is (0, 0) and pixel (i, j) covers [i, i+1] × [j, j+1].
 */

import { mat3 } from './linalg.js';
import { rodriguesToMatrix, matrixToRodrigues, lookAtOpenCV } from './rotation.js';

/** Typical projector throw ratio (distance ÷ image width) used for the default camera. */
export const DEFAULT_THROW_RATIO = 1.5;

/**
 * @typedef {object} CameraState
 * @property {number} fx
 * @property {number} fy
 * @property {number} cx
 * @property {number} cy
 * @property {number[]} rvec  Rodrigues rotation vector (world → camera)
 * @property {number[]} tvec  translation (world → camera), metres
 */

/** Projects one world point. Returns [u, v, depth] (depth ≤ 0 means behind the camera). */
export function projectPoint(cam, R, X) {
  const xc = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + cam.tvec[0];
  const yc = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + cam.tvec[1];
  const zc = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + cam.tvec[2];
  return [(cam.fx * xc) / zc + cam.cx, (cam.fy * yc) / zc + cam.cy, zc];
}

/** Projects many world points with a CameraState. */
export function projectPoints(cam, points) {
  const R = rodriguesToMatrix(cam.rvec);
  return points.map((X) => projectPoint(cam, R, X));
}

/** Camera centre in world coordinates: C = −Rᵀ·t. */
export function cameraCenter(cam) {
  const R = rodriguesToMatrix(cam.rvec);
  return mat3.mulVec(mat3.transpose(R), cam.tvec).map((v) => -v);
}

/**
 * Human-friendly derived values for a camera of `width × height` pixels.
 * Field-of-view values are the symmetric (Blender style) angles 2·atan(size / 2f).
 */
export function describeCamera(cam, width, height) {
  const toDeg = 180 / Math.PI;
  const center = cameraCenter(cam);
  return {
    hfovDeg: 2 * Math.atan(width / (2 * cam.fx)) * toDeg,
    vfovDeg: 2 * Math.atan(height / (2 * cam.fy)) * toDeg,
    throwRatio: cam.fx / width,
    // Blender lens-shift (fraction of the image width, sensor fit = horizontal)
    shiftX: (width / 2 - cam.cx) / width,
    shiftY: (cam.cy - height / 2) / width,
    center,
    distance: Math.hypot(center[0], center[1], center[2]),
  };
}

/**
 * Default "first guess" camera: looks at the model from the front (+Z side, slightly above)
 * so the model covers roughly 45 % of the image width.
 * @param {{min:number[], max:number[]}} bounds  model bounding box (metres)
 */
export function defaultCamera(bounds, width, height, throwRatio = DEFAULT_THROW_RATIO) {
  const center = [0, 1, 2].map((i) => (bounds.min[i] + bounds.max[i]) / 2);
  const size = [0, 1, 2].map((i) => Math.max(bounds.max[i] - bounds.min[i], 1e-3));
  const extent = Math.max(size[0], size[2], size[1] * (width / height));
  const fx = throwRatio * width;
  const distance = (throwRatio * extent) / 0.45 + size[2] / 2;
  const elevation = (15 * Math.PI) / 180;
  const eye = [center[0], center[1] + distance * Math.sin(elevation), center[2] + distance * Math.cos(elevation)];
  const { R, t } = lookAtOpenCV(eye, center, [0, 1, 0]);
  return { fx, fy: fx, cx: width / 2, cy: height / 2, rvec: matrixToRodrigues(R), tvec: t };
}

/** Rescales a camera when the projector resolution changes (keeps the same physical frustum). */
export function rescaleCamera(cam, oldW, oldH, newW, newH) {
  const sx = newW / oldW;
  const sy = newH / oldH;
  return { ...cam, fx: cam.fx * sx, fy: cam.fy * sy, cx: cam.cx * sx, cy: cam.cy * sy };
}

/** True when every value of the camera is a finite number and the focal length positive. */
export function isValidCamera(cam) {
  return (
    !!cam &&
    [cam.fx, cam.fy, cam.cx, cam.cy, ...(cam.rvec || []), ...(cam.tvec || [])].every(Number.isFinite) &&
    cam.rvec.length === 3 &&
    cam.tvec.length === 3 &&
    cam.fx > 0 &&
    cam.fy > 0
  );
}
