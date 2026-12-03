/**
 * cameraNav.js — manual camera navigation (rough pre-alignment before placing anchors).
 * Operates on OpenCV-convention camera states and leaves the intrinsics untouched.
 *
 *   orbit : rotate the camera around `target` (yaw about world Y, pitch about the camera x-axis)
 *   pan   : move the camera parallel to the image plane
 *   dolly : move towards / away from the target
 */

import { mat3 } from './linalg.js';
import { rodriguesToMatrix, matrixToRodrigues } from './rotation.js';

function pose(cam) {
  const R = rodriguesToMatrix(cam.rvec);
  const C = mat3.mulVec(mat3.transpose(R), cam.tvec).map((v) => -v);
  return { R, C };
}

function withPose(cam, R, C) {
  const t = mat3.mulVec(R, C).map((v) => -v);
  return { ...cam, rvec: matrixToRodrigues(R), tvec: t };
}

/** Rotates the camera rigidly by world rotation Q about point T. */
function rotateAbout(cam, Q, T) {
  const { R, C } = pose(cam);
  const rel = [C[0] - T[0], C[1] - T[1], C[2] - T[2]];
  const Cn = mat3.mulVec(Q, rel).map((v, i) => v + T[i]);
  const Rn = mat3.mul(R, mat3.transpose(Q));
  return withPose(cam, Rn, Cn);
}

/** @param {number} yaw radians about world +Y   @param {number} pitch radians about camera x */
export function orbit(cam, target, yaw, pitch) {
  let out = rotateAbout(cam, rodriguesToMatrix([0, yaw, 0]), target);
  const { R } = pose(out);
  const right = [R[0], R[1], R[2]];
  out = rotateAbout(out, rodriguesToMatrix(right.map((v) => v * pitch)), target);
  return out;
}

/** Moves the camera by (dx, dy) in image directions (metres). */
export function pan(cam, dx, dy) {
  const { R, C } = pose(cam);
  const right = [R[0], R[1], R[2]];
  const down = [R[3], R[4], R[5]];
  const Cn = C.map((v, i) => v - right[i] * dx - down[i] * dy);
  return withPose(cam, R, Cn);
}

/** Scales the camera-target distance by `factor` (< 1 = closer). */
export function dolly(cam, target, factor) {
  const { R, C } = pose(cam);
  const Cn = C.map((v, i) => target[i] + (v - target[i]) * factor);
  return withPose(cam, R, Cn);
}

export function distanceTo(cam, target) {
  const { C } = pose(cam);
  return Math.hypot(C[0] - target[0], C[1] - target[1], C[2] - target[2]);
}
