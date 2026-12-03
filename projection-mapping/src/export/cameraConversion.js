/**
 * cameraConversion.js — converts the calibrated OpenCV camera into Blender terms.
 *
 * Coordinate systems involved
 *  ┌──────────────────────┬────────────────────────────────────────────────────────────┐
 *  │ App world (Three.js) │ right-handed, Y-up, metres; front of the object faces +Z   │
 *  │ Blender world        │ right-handed, Z-up, metres; front view looks along +Y      │
 *  │ OpenCV camera        │ +x right, +y DOWN, +z FORWARD (viewing direction)          │
 *  │ Blender/Three camera │ +x right, +y UP, looks along −Z                            │
 *  └──────────────────────┴────────────────────────────────────────────────────────────┘
 *
 *  World:  p_blender = A · p_app   with A = [[1,0,0],[0,0,−1],[0,1,0]]  ((x, y, z) → (x, −z, y))
 *          (the same convention as Blender's glTF importer, so a front-facing +Z face ends up
 *          facing −Y, i.e. towards Blender's "Front" view).
 *  Camera: c_blender = F · c_opencv with F = diag(1, −1, −1)
 *
 *  OpenCV pose x_cam = R·X + t  ⇒  camera centre C = −Rᵀt, camera→world rotation Rᵀ.
 *  Blender camera matrix_world = [ A·Rᵀ·F | A·C ].
 *
 *  Intrinsics (sensor fit HORIZONTAL, sensor width S mm, image W×H px):
 *     lens    = fx · S / W                       (mm)
 *     shift_x = (W/2 − cx) / W                   (fraction of the image width)
 *     shift_y = (cy − H/2) / W                   (Blender scales BOTH shifts by the width)
 */

import { mat3 } from '../calibration/linalg.js';
import { rodriguesToMatrix } from '../calibration/rotation.js';

export const APP_TO_BLENDER = [1, 0, 0, 0, 0, -1, 0, 1, 0];
export const CV_CAM_TO_BLENDER_CAM = [1, 0, 0, 0, -1, 0, 0, 0, -1];
export const DEFAULT_SENSOR_WIDTH_MM = 36;

/** App (Y-up) point → Blender (Z-up) point. */
export function appToBlender(p) {
  return [p[0], -p[2], p[1]];
}

/**
 * @param {import('../calibration/pinhole.js').CameraState} cam
 * @param {number} width   projector width in px
 * @param {number} height  projector height in px
 * @param {number} [sensorWidth=36]
 */
export function blenderCameraFromOpenCV(cam, width, height, sensorWidth = DEFAULT_SENSOR_WIDTH_MM) {
  const R = rodriguesToMatrix(cam.rvec);
  const Rt = mat3.transpose(R);
  const centreApp = mat3.mulVec(Rt, cam.tvec).map((v) => -v);
  const rotation = mat3.mul(APP_TO_BLENDER, mat3.mul(Rt, CV_CAM_TO_BLENDER_CAM));
  const location = mat3.mulVec(APP_TO_BLENDER, centreApp);
  const f = (cam.fx + cam.fy) / 2; // square pixels (the solver enforces fx = fy)
  return {
    location,
    rotation, // flat 3×3, Blender world ← Blender camera
    rotationEulerXYZ: matrixToEulerXYZ(rotation),
    matrixWorld: [
      [rotation[0], rotation[1], rotation[2], location[0]],
      [rotation[3], rotation[4], rotation[5], location[1]],
      [rotation[6], rotation[7], rotation[8], location[2]],
      [0, 0, 0, 1],
    ],
    lens: (f * sensorWidth) / width,
    sensorWidth,
    sensorHeight: (sensorWidth * height) / width,
    shiftX: (width / 2 - cam.cx) / width,
    shiftY: (cam.cy - height / 2) / width,
    resolutionX: width,
    resolutionY: height,
  };
}

/**
 * Rotation matrix → Blender 'XYZ' Euler angles (radians), i.e. R = Rz(γ)·Ry(β)·Rx(α).
 * These are the values Blender shows in the N-panel (Item ▸ Rotation).
 */
export function matrixToEulerXYZ(R) {
  const r20 = Math.max(-1, Math.min(1, R[6]));
  const beta = Math.asin(-r20);
  if (Math.abs(r20) < 0.9999999) {
    return [Math.atan2(R[7], R[8]), beta, Math.atan2(R[3], R[0])];
  }
  // Gimbal lock: choose γ = 0.
  return [Math.atan2(-R[5], R[4]), beta, 0];
}
