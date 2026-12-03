/**
 * The Three.js camera must project exactly like the OpenCV pinhole model, otherwise the
 * wireframe on the beamer would not match the solved calibration.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { CalibratedCamera } from '../src/render/calibratedCamera.js';
import { projectPoints } from '../src/calibration/pinhole.js';
import { makeScenario } from './helpers/scenarios.mjs';
import { loadOpenCvNode } from './helpers/opencv-node.mjs';
import { OpenCvBridge } from '../src/calibration/opencvBridge.js';

const bridge = new OpenCvBridge(await loadOpenCvNode());

test('CalibratedCamera (Three.js) projects identically to OpenCV projectPoints', () => {
  for (const shift of ['center', 'vertical', 'free']) {
    for (let seed = 1; seed <= 20; seed++) {
      const sc = makeScenario(seed, { shift });
      const cam = new CalibratedCamera();
      cam.setFromCalibration(sc.camera, sc.width, sc.height);
      const K = { fx: sc.camera.fx, fy: sc.camera.fy, cx: sc.camera.cx, cy: sc.camera.cy };
      const cvPts = bridge.projectPoints(sc.corners, sc.camera.rvec, sc.camera.tvec, K);
      const jsPts = projectPoints(sc.camera, sc.corners);
      sc.corners.forEach((X, i) => {
        const [u, v] = cam.projectToPixels(X);
        assert.ok(Math.hypot(u - cvPts[i][0], v - cvPts[i][1]) < 1e-6, `${shift}/${seed}/${i}: three (${u}, ${v}) vs cv (${cvPts[i]})`);
        assert.ok(Math.hypot(jsPts[i][0] - cvPts[i][0], jsPts[i][1] - cvPts[i][1]) < 1e-9);
      });
    }
  }
});
