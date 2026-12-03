/**
 * Synthetic ground-truth scenarios: a box on the floor and a "beamer" with a known focal length,
 * lens shift and pose. Used to verify that the solver recovers exactly what was put in, and that
 * the Blender export reproduces the same projection.
 */
import { rodriguesToMatrix, matrixToRodrigues, lookAtOpenCV } from '../../src/calibration/rotation.js';
import { mat3 } from '../../src/calibration/linalg.js';
import { boxCorners } from '../../src/model/boxModel.js';

/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Rotation that maps unit vector a onto unit vector b (flat 3×3). */
export function rotationBetween(a, b) {
  const axis = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const s = Math.hypot(...axis);
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (s < 1e-12) return mat3.identity();
  const angle = Math.atan2(s, c);
  return rodriguesToMatrix(axis.map((v) => (v / s) * angle));
}

/**
 * @param {number} seed
 * @param {object} [o]
 * @param {'center'|'vertical'|'free'} [o.shift='vertical']  kind of lens shift in the ground truth
 */
export function makeScenario(seed, { width = 1920, height = 1080, shift = 'vertical' } = {}) {
  const rand = rng(seed);
  const range = (a, b) => a + (b - a) * rand();
  for (let attempt = 0; attempt < 200; attempt++) {
    const box = { width: range(20, 120), height: range(20, 120), depth: range(20, 120) }; // cm
    const corners = boxCorners(box).map((c) => c.position);
    const f = range(0.7, 2.8) * width;
    const cx = shift === 'free' ? width / 2 + range(-0.12, 0.12) * width : width / 2;
    const cy = shift === 'center' ? height / 2 : height / 2 + range(-0.15, 0.6) * height;

    const center = [0, (box.height / 100) * 0.5, 0];
    const extent = Math.max(box.width, box.depth, box.height) / 100;
    const coverage = range(0.3, 0.7);
    const distance = (f * extent) / (coverage * width) + extent;
    const az = range(-55, 55) * (Math.PI / 180);
    const el = range(5, 40) * (Math.PI / 180);
    const eye = [
      center[0] + distance * Math.cos(el) * Math.sin(az),
      center[1] + distance * Math.sin(el),
      center[2] + distance * Math.cos(el) * Math.cos(az),
    ];
    const look = lookAtOpenCV(eye, center, [0, 1, 0]);
    // Rotate so that the box centre lands near the image centre despite the lens shift,
    // plus a little random roll/yaw so that nothing is perfectly aligned.
    const dCam = [(width / 2 - cx) / f, (height / 2 - cy) / f, 1];
    const n = Math.hypot(...dCam);
    const Q = rotationBetween([0, 0, 1], dCam.map((v) => v / n));
    const jitter = rodriguesToMatrix([range(-0.03, 0.03), range(-0.03, 0.03), range(-0.06, 0.06)]);
    const R = mat3.mul(jitter, mat3.mul(Q, look.R));
    const t = mat3.mulVec(R, eye).map((v) => -v);
    const camera = { fx: f, fy: f, cx, cy, rvec: matrixToRodrigues(R), tvec: t };

    // Every corner must be in front of the camera and inside the image (2 % margin).
    const pts = corners.map((X) => {
      const xc = mat3.mulVec(R, X).map((v, i) => v + t[i]);
      return [(f * xc[0]) / xc[2] + cx, (f * xc[1]) / xc[2] + cy, xc[2]];
    });
    const inside = pts.every(([u, v, z]) => z > 0.1 && u > 0.02 * width && u < 0.98 * width && v > 0.02 * height && v < 0.98 * height);
    if (!inside) continue;
    return { box, corners, camera, imagePoints: pts.map(([u, v]) => [u, v]), width, height, eye };
  }
  throw new Error(`could not build scenario for seed ${seed}`);
}

/** Adds Gaussian pixel noise (σ px) and optionally snaps to pixel centres like the UI does. */
export function perturb(points, seed, sigma, snap = false) {
  const rand = rng(seed * 7919 + 13);
  return points.map(([u, v]) => {
    let a = u + sigma * gaussian(rand);
    let b = v + sigma * gaussian(rand);
    if (snap) {
      a = Math.floor(a) + 0.5;
      b = Math.floor(b) + 0.5;
    }
    return [a, b];
  });
}
