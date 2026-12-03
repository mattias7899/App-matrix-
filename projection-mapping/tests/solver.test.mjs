/**
 * Calibration engine tests against synthetic ground truth (run: npm test).
 * OpenCV.js is the real vendored build, loaded in Node.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { loadOpenCvNode } from './helpers/opencv-node.mjs';
import { makeScenario, perturb } from './helpers/scenarios.mjs';
import { OpenCvBridge } from '../src/calibration/opencvBridge.js';
import { calibrate, analyseGeometry } from '../src/calibration/solver.js';
import { estimateProjectionDLT, rqDecompose3 } from '../src/calibration/dlt.js';
import { rodriguesToMatrix, matrixToRodrigues } from '../src/calibration/rotation.js';
import { cameraCenter, projectPoints, defaultCamera } from '../src/calibration/pinhole.js';
import { mat3 } from '../src/calibration/linalg.js';
import { boxBounds } from '../src/model/boxModel.js';

const cv = await loadOpenCvNode();
const bridge = new OpenCvBridge(cv);

const relErr = (a, b) => Math.abs(a - b) / Math.abs(b);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

test('Rodrigues conversions match cv.Rodrigues', () => {
  for (const r of [[0.1, -0.2, 0.3], [2.9, 0.4, -0.7], [1e-9, 0, 0], [0, Math.PI - 1e-6, 0]]) {
    const ours = rodriguesToMatrix(r);
    const theirs = bridge.rodrigues(r);
    ours.forEach((v, i) => assert.ok(Math.abs(v - theirs[i]) < 1e-12, `R[${i}] ${v} vs ${theirs[i]}`));
    const back = rodriguesToMatrix(matrixToRodrigues(ours));
    back.forEach((v, i) => assert.ok(Math.abs(v - ours[i]) < 1e-9));
  }
});

test('RQ decomposition reproduces K·R', () => {
  const K = [2100, 0.3, 950, 0, 2080, 1020, 0, 0, 1];
  const R = rodriguesToMatrix([0.3, -1.1, 0.25]);
  const M = mat3.mul(K, R).map((v) => v * 3.7);
  const rq = rqDecompose3(M);
  const Kn = rq.K.map((v) => v / rq.K[8]);
  Kn.forEach((v, i) => assert.ok(Math.abs(v - K[i]) < 1e-9 * Math.max(1, Math.abs(K[i])), `K[${i}]`));
  rq.R.forEach((v, i) => assert.ok(Math.abs(v - R[i]) < 1e-12, `R[${i}]`));
});

test('DLT recovers intrinsics exactly from noise-free data', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const sc = makeScenario(seed, { shift: 'free' });
    const dlt = estimateProjectionDLT(sc.corners, sc.imagePoints);
    assert.ok(dlt, `seed ${seed}`);
    assert.ok(relErr(dlt.fx, sc.camera.fx) < 1e-6, `fx seed ${seed}: ${dlt.fx} vs ${sc.camera.fx}`);
    assert.ok(Math.abs(dlt.cx - sc.camera.cx) < 1e-3, `cx seed ${seed}`);
    assert.ok(Math.abs(dlt.cy - sc.camera.cy) < 1e-3, `cy seed ${seed}`);
  }
});

test('Noise-free: exact recovery of focal length, lens shift and pose (all modes)', () => {
  for (const shift of ['center', 'vertical', 'free']) {
    for (let seed = 1; seed <= 25; seed++) {
      const sc = makeScenario(seed, { shift });
      const res = calibrate(bridge, {
        objectPoints: sc.corners,
        imagePoints: sc.imagePoints,
        imageSize: { width: sc.width, height: sc.height },
        options: { principalPoint: shift },
        previous: null,
      });
      assert.ok(res.ok, `${shift}/${seed}: ${res.reason}`);
      const c = res.camera;
      assert.ok(relErr(c.fx, sc.camera.fx) < 1e-6, `${shift}/${seed} f ${c.fx} vs ${sc.camera.fx}`);
      assert.ok(Math.abs(c.cx - sc.camera.cx) < 1e-3, `${shift}/${seed} cx ${c.cx} vs ${sc.camera.cx}`);
      assert.ok(Math.abs(c.cy - sc.camera.cy) < 1e-3, `${shift}/${seed} cy ${c.cy} vs ${sc.camera.cy}`);
      assert.ok(dist3(cameraCenter(c), sc.eye) < 1e-6, `${shift}/${seed} centre`);
      assert.ok(res.rms < 1e-6, `${shift}/${seed} rms ${res.rms}`);
      assert.match(res.stats.poseSource, /cv\.solvePnP\(ITERATIVE\)/);
    }
  }
});

test('Noisy + pixel-snapped anchors: solver reaches (at least) the ground-truth error level', () => {
  let worstF = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const sc = makeScenario(seed, { shift: 'vertical' });
    const noisy = perturb(sc.imagePoints, seed, 0.5, true);
    const res = calibrate(bridge, {
      objectPoints: sc.corners,
      imagePoints: noisy,
      imageSize: { width: sc.width, height: sc.height },
      options: { principalPoint: 'vertical' },
    });
    assert.ok(res.ok);
    // RMS of the ground-truth camera on the same noisy data:
    const gt = projectPoints(sc.camera, sc.corners);
    const gtRms = Math.sqrt(gt.reduce((s, p, i) => s + (p[0] - noisy[i][0]) ** 2 + (p[1] - noisy[i][1]) ** 2, 0) / gt.length);
    assert.ok(res.rms <= gtRms + 1e-6, `seed ${seed}: rms ${res.rms} > gt ${gtRms}`);
    worstF = Math.max(worstF, relErr(res.camera.fx, sc.camera.fx));
    assert.ok(res.stdDev && res.stdDev.f > 0, 'std-dev reported');
  }
  assert.ok(worstF < 0.08, `worst focal error ${worstF}`);
});

test('Agrees with cv.calibrateCameraExtended (single view, fixed aspect, zero distortion)', () => {
  const flagsBase =
    cv.CALIB_USE_INTRINSIC_GUESS | cv.CALIB_FIX_ASPECT_RATIO | cv.CALIB_ZERO_TANGENT_DIST | cv.CALIB_FIX_K1 | cv.CALIB_FIX_K2 | cv.CALIB_FIX_K3;
  let compared = 0;
  for (const mode of ['center', 'free']) {
    for (let seed = 1; seed <= 14; seed++) {
      const sc = makeScenario(seed + 100, { shift: mode });
      // cv.calibrateCamera* refuses a principal point outside the image ("Principal point must
      // be within the image") — exactly the common beamer case with ≥ 100 % offset. That is why
      // the app uses its own refinement; the cross-check is limited to in-image principal points.
      const margin = 0.02;
      if (sc.camera.cy < margin * sc.height || sc.camera.cy > (1 - margin) * sc.height) continue;
      compared++;
      const noisy = perturb(sc.imagePoints, seed, 0.7, false);
      const ours = calibrate(bridge, {
        objectPoints: sc.corners,
        imagePoints: noisy,
        imageSize: { width: sc.width, height: sc.height },
        options: { principalPoint: mode },
      });
      // OpenCV reference, initialised from the ground truth (CV_64F all the way).
      const objVec = new cv.MatVector();
      const imgVec = new cv.MatVector();
      const o = cv.matFromArray(sc.corners.length, 1, cv.CV_32FC3, sc.corners.flat());
      const im = cv.matFromArray(noisy.length, 1, cv.CV_32FC2, noisy.flat());
      objVec.push_back(o);
      imgVec.push_back(im);
      const K = cv.matFromArray(3, 3, cv.CV_64F, [sc.camera.fx * 1.05, 0, mode === 'center' ? sc.width / 2 : sc.camera.cx, 0, sc.camera.fx * 1.05, mode === 'center' ? sc.height / 2 : sc.camera.cy, 0, 0, 1]);
      const D = cv.Mat.zeros(5, 1, cv.CV_64F);
      const rv = new cv.MatVector();
      const tv = new cv.MatVector();
      const s1 = new cv.Mat();
      const s2 = new cv.Mat();
      const pe = new cv.Mat();
      const flags = flagsBase | (mode === 'center' ? cv.CALIB_FIX_PRINCIPAL_POINT : 0);
      const crit = new cv.TermCriteria(cv.TermCriteria_COUNT + cv.TermCriteria_EPS, 500, 1e-15);
      const rms = cv.calibrateCameraExtended(objVec, imgVec, new cv.Size(sc.width, sc.height), K, D, rv, tv, s1, s2, pe, flags, crit);
      const fCv = K.data64F[0];
      const cxCv = K.data64F[2];
      const cyCv = K.data64F[5];
      [o, im, K, D, rv, tv, s1, s2, pe, objVec, imgVec].forEach((m) => m.delete());

      assert.ok(relErr(ours.camera.fx, fCv) < 2e-5, `${mode}/${seed}: f ours ${ours.camera.fx} vs cv ${fCv}`);
      assert.ok(Math.abs(ours.camera.cx - cxCv) < 0.05, `${mode}/${seed}: cx ${ours.camera.cx} vs ${cxCv}`);
      assert.ok(Math.abs(ours.camera.cy - cyCv) < 0.05, `${mode}/${seed}: cy ${ours.camera.cy} vs ${cyCv}`);
      assert.ok(ours.rms <= rms + 1e-4, `${mode}/${seed}: rms ours ${ours.rms} vs cv ${rms}`);
    }
  }
  assert.ok(compared >= 20, `only ${compared} scenarios compared`);
});

test('Handles beamer offsets with the principal point outside the image (cy ≥ H)', () => {
  const sc = makeScenario(4, { shift: 'free' });
  // Force a classic "100 % offset" table-top beamer: principal point on/below the bottom edge.
  for (const cy of [sc.height, 1.25 * sc.height]) {
    const camera = { ...sc.camera, cy };
    const imagePoints = projectPoints(camera, sc.corners).map(([u, v]) => [u, v]);
    const res = calibrate(bridge, {
      objectPoints: sc.corners,
      imagePoints,
      imageSize: { width: sc.width, height: sc.height },
      options: { principalPoint: 'free' },
    });
    assert.ok(res.ok);
    assert.ok(Math.abs(res.camera.cy - cy) < 1e-3, `cy ${res.camera.cy} vs ${cy}`);
    assert.ok(relErr(res.camera.fx, sc.camera.fx) < 1e-6);
  }
});

test('Pose-only with 4 and 5 anchors keeps the given intrinsics', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const sc = makeScenario(seed, { shift: 'vertical' });
    for (const subset of [[4, 5, 6, 1], [4, 5, 6, 7, 0]]) {
      const res = calibrate(bridge, {
        objectPoints: subset.map((i) => sc.corners[i]),
        imagePoints: subset.map((i) => sc.imagePoints[i]),
        imageSize: { width: sc.width, height: sc.height },
        options: { principalPoint: 'vertical' },
        previous: { ...sc.camera, rvec: [0, 0.2, 0], tvec: [0, 0, 4] }, // right intrinsics, wrong pose
      });
      assert.ok(res.ok, `seed ${seed}`);
      assert.equal(res.mode, 'pose');
      assert.ok(res.warnings.includes('pose-only'));
      assert.equal(res.camera.fx, sc.camera.fx);
      assert.ok(dist3(cameraCenter(res.camera), sc.eye) < 1e-6, `seed ${seed} subset ${subset.length}`);
    }
  }
});

test('Coplanar anchors fall back to pose-only with a warning', () => {
  const sc = makeScenario(3);
  const top = [4, 5, 6, 7];
  const geo = analyseGeometry(top.map((i) => sc.corners[i]));
  assert.ok(geo.coplanar);
  const res = calibrate(bridge, {
    objectPoints: top.map((i) => sc.corners[i]),
    imagePoints: top.map((i) => sc.imagePoints[i]),
    imageSize: { width: sc.width, height: sc.height },
    previous: sc.camera,
  });
  assert.ok(res.ok);
  assert.equal(res.mode, 'pose');
});

test('Fixed focal length (known throw ratio) estimates only lens shift + pose', () => {
  const sc = makeScenario(9, { shift: 'vertical' });
  const res = calibrate(bridge, {
    objectPoints: sc.corners,
    imagePoints: sc.imagePoints,
    imageSize: { width: sc.width, height: sc.height },
    options: { focalMode: 'fixed', fixedFocalPx: sc.camera.fx, principalPoint: 'vertical' },
  });
  assert.equal(res.camera.fx, sc.camera.fx);
  assert.ok(Math.abs(res.camera.cy - sc.camera.cy) < 1e-4);
  assert.equal(res.free.f, false);
});

test('Starting from the default camera with fast (warm) solves converges like a drag sequence', () => {
  const sc = makeScenario(21, { shift: 'vertical' });
  let cam = defaultCamera(boxBounds(sc.box), sc.width, sc.height);
  // Simulate the user dragging anchors one by one; full solve after each placement.
  for (let k = 6; k <= 8; k++) {
    const res = calibrate(bridge, {
      objectPoints: sc.corners.slice(0, k),
      imagePoints: sc.imagePoints.slice(0, k),
      imageSize: { width: sc.width, height: sc.height },
      previous: cam,
      quality: 'full',
    });
    assert.ok(res.ok);
    cam = res.camera;
  }
  assert.ok(relErr(cam.fx, sc.camera.fx) < 1e-6);
  const fast = calibrate(bridge, {
    objectPoints: sc.corners,
    imagePoints: perturb(sc.imagePoints, 5, 0.2),
    imageSize: { width: sc.width, height: sc.height },
    previous: cam,
    quality: 'fast',
  });
  assert.ok(fast.ok && fast.rms < 0.5, `fast rms ${fast.rms}`);
});

test('EPNP and SQPNP final-pose methods work and ITERATIVE is at least as accurate', () => {
  const sc = makeScenario(33, { shift: 'vertical' });
  const noisy = perturb(sc.imagePoints, 33, 0.8);
  const run = (pnpMethod) =>
    calibrate(bridge, { objectPoints: sc.corners, imagePoints: noisy, imageSize: { width: sc.width, height: sc.height }, options: { pnpMethod } });
  const it = run('ITERATIVE');
  const ep = run('EPNP');
  const sq = run('SQPNP');
  assert.ok(it.ok && ep.ok && sq.ok);
  assert.match(ep.stats.poseSource, /EPNP/);
  assert.match(sq.stats.poseSource, /SQPNP/);
  assert.ok(it.rms <= ep.rms + 1e-9 && it.rms <= sq.rms + 1e-9);
});
