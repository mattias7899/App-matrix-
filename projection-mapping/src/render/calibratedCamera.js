/**
 * calibratedCamera.js — a Three.js camera driven directly by OpenCV intrinsics/extrinsics.
 *
 * A normal THREE.PerspectiveCamera only knows a symmetric vertical FOV. A beamer has an
 * off-centre principal point (lens shift), so the projection matrix is built from K:
 *
 *        ⎡ 2fx/W     0     1 − 2cx/W        0      ⎤
 *   P =  ⎢   0     2fy/H   2cy/H − 1        0      ⎥      (OpenGL clip space, y up,
 *        ⎢   0       0    −(f+n)/(f−n)  −2fn/(f−n)  ⎥       pixel origin top-left)
 *        ⎣   0       0       −1             0      ⎦
 *
 * and the pose from the OpenCV world→camera transform (R, t): camera centre C = −Rᵀt and the
 * camera axes are the rows of R with y and z flipped (OpenCV looks along +z with y down, Three.js
 * looks along −z with y up).
 */

import * as THREE from 'three';
import { rodriguesToMatrix } from '../calibration/rotation.js';

export class CalibratedCamera extends THREE.PerspectiveCamera {
  constructor() {
    super(40, 16 / 9, 0.01, 1000);
    this.intrinsics = { fx: 1500, fy: 1500, cx: 960, cy: 540, width: 1920, height: 1080 };
  }

  /**
   * @param {import('../calibration/pinhole.js').CameraState} cam
   * @param {number} width   projector width (px)
   * @param {number} height  projector height (px)
   */
  setFromCalibration(cam, width, height) {
    this.intrinsics = { fx: cam.fx, fy: cam.fy, cx: cam.cx, cy: cam.cy, width, height };
    // Keep the standard fields meaningful for code that reads them.
    this.aspect = width / height;
    this.fov = THREE.MathUtils.radToDeg(2 * Math.atan(height / (2 * cam.fy)));
    this.updateProjectionMatrix();

    const R = rodriguesToMatrix(cam.rvec);
    const t = cam.tvec;
    // Camera centre C = −Rᵀ·t
    const C = new THREE.Vector3(
      -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
      -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
      -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]),
    );
    // Columns of the camera→world rotation: x = R row 0, y = −R row 1, z = −R row 2.
    const basis = new THREE.Matrix4().set(
      R[0], -R[3], -R[6], 0,
      R[1], -R[4], -R[7], 0,
      R[2], -R[5], -R[8], 0,
      0, 0, 0, 1,
    );
    this.position.copy(C);
    this.quaternion.setFromRotationMatrix(basis);
    this.updateMatrixWorld(true);
  }

  /** Builds the off-axis projection matrix from the intrinsics (overrides the FOV version). */
  updateProjectionMatrix() {
    if (!this.intrinsics) {
      super.updateProjectionMatrix();
      return;
    }
    const { fx, fy, cx, cy, width: W, height: H } = this.intrinsics;
    const n = this.near;
    const f = this.far;
    this.projectionMatrix.set(
      (2 * fx) / W, 0, 1 - (2 * cx) / W, 0,
      0, (2 * fy) / H, (2 * cy) / H - 1, 0,
      0, 0, -(f + n) / (f - n), (-2 * f * n) / (f - n),
      0, 0, -1, 0,
    );
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }

  /** Projects a world point to projector pixels with Three.js maths (used for cross-checks). */
  projectToPixels(point) {
    const v = new THREE.Vector3(...point).project(this);
    const { width: W, height: H } = this.intrinsics;
    return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H];
  }
}
