/**
 * rotation.js — rotation representations used by the calibration engine.
 *
 * The engine uses OpenCV's conventions throughout:
 *  - a rotation vector (Rodrigues vector) `rvec = θ·k` (axis k, angle θ in radians),
 *  - the world→camera transform `x_cam = R · X_world + t`.
 *
 * These pure-JS versions mirror `cv.Rodrigues` so that the maths can run (and be unit-tested)
 * without OpenCV, and so that the Levenberg–Marquardt optimiser can update rotations cheaply.
 */

import { mat3 } from './linalg.js';

/** Rodrigues vector → 3×3 rotation matrix (flat, row-major). */
export function rodriguesToMatrix(r) {
  const theta = Math.hypot(r[0], r[1], r[2]);
  if (theta < 1e-12) {
    // First-order expansion I + [r]× (exact enough for |r| < 1e-12).
    return [1, -r[2], r[1], r[2], 1, -r[0], -r[1], r[0], 1];
  }
  const kx = r[0] / theta;
  const ky = r[1] / theta;
  const kz = r[2] / theta;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const v = 1 - c;
  return [
    c + kx * kx * v, kx * ky * v - kz * s, kx * kz * v + ky * s,
    ky * kx * v + kz * s, c + ky * ky * v, ky * kz * v - kx * s,
    kz * kx * v - ky * s, kz * ky * v + kx * s, c + kz * kz * v,
  ];
}

/** 3×3 rotation matrix → unit quaternion [w, x, y, z] with w ≥ 0 (Shepperd's method). */
export function matrixToQuaternion(R) {
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = R;
  const trace = m00 + m11 + m22;
  let w;
  let x;
  let y;
  let z;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    w = 0.25 * s;
    x = (m21 - m12) / s;
    y = (m02 - m20) / s;
    z = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }
  const n = Math.hypot(w, x, y, z);
  const sign = w < 0 ? -1 : 1;
  return [(sign * w) / n, (sign * x) / n, (sign * y) / n, (sign * z) / n];
}

/** Unit quaternion [w, x, y, z] → 3×3 rotation matrix (flat, row-major). */
export function quaternionToMatrix(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  const w = q[0] / n;
  const x = q[1] / n;
  const y = q[2] / n;
  const z = q[3] / n;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
}

/** 3×3 rotation matrix → Rodrigues vector (robust near 0 and π). */
export function matrixToRodrigues(R) {
  const q = matrixToQuaternion(R);
  const sinHalf = Math.hypot(q[1], q[2], q[3]);
  if (sinHalf < 1e-12) return [2 * q[1], 2 * q[2], 2 * q[3]];
  const angle = 2 * Math.atan2(sinHalf, q[0]);
  const k = angle / sinHalf;
  return [q[1] * k, q[2] * k, q[3] * k];
}

/** Projects an almost-orthonormal matrix back onto SO(3) (via the quaternion round trip). */
export function orthonormalize(R) {
  return quaternionToMatrix(matrixToQuaternion(R));
}

/**
 * Builds the OpenCV world→camera rotation/translation for a camera at `eye` looking at
 * `target`, with `up` as the approximate world-up direction.
 * OpenCV camera axes: +x right, +y down, +z forward (viewing direction).
 */
export function lookAtOpenCV(eye, target, up = [0, 1, 0]) {
  const forward = normalize3(sub3(target, eye)); // camera +z
  let right = cross3(forward, up); // camera +x  (forward × up points to the right)
  if (Math.hypot(...right) < 1e-9) right = cross3(forward, [0, 0, 1]);
  right = normalize3(right);
  const down = cross3(forward, right); // camera +y (completes a right-handed frame)
  // Rows of R are the camera axes expressed in world coordinates.
  const R = [...right, ...down, ...forward];
  const t = mat3.mulVec(R, eye).map((v) => -v);
  return { R, t };
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross3(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize3(a) {
  const n = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / n, a[1] / n, a[2] / n];
}
