/**
 * solver.js — the projector calibration engine.
 *
 * Problem
 *   Given N anchors (known 3D points X_i on the physical object, in metres) and the projector
 *   pixels x_i where the user aligned them, find the virtual camera (the beamer) that maps
 *   every X_i onto x_i:  intrinsics (focal length f, principal point cx/cy = lens shift) and
 *   pose (rvec, tvec).
 *
 * Why not only cv.solvePnP?
 *   cv.solvePnP solves the *pose* for KNOWN intrinsics. A beamer's focal length (zoom) and lens
 *   shift are unknown, so they are estimated as well. Strategy:
 *
 *    1. Starting points
 *       a. warm start from the previous solution (smooth real-time dragging);
 *       b. closed-form DLT (≥ 6 non-coplanar points) → f, cx, cy, R, t without assumptions;
 *       c. a focal-length sweep (throw ratio 0.3 … 8): for each candidate K the pose is
 *          computed with cv.solvePnP (SQPNP/EPNP + ITERATIVE) and scored by reprojection error.
 *    2. Joint Levenberg–Marquardt refinement of f (+ cx/cy) + pose with an analytic Jacobian,
 *       minimising the pixel reprojection error (single-view equivalent of cv.calibrateCamera
 *       with CALIB_FIX_ASPECT_RATIO, zero distortion and optional fixed principal point).
 *    3. Final pose with cv.solvePnP (method chosen by the user, ITERATIVE by default) using the
 *       refined intrinsics, and reprojection errors with cv.projectPoints.
 *
 *   With fewer than 6 anchors (or coplanar anchors) only the pose is solved and the current
 *   intrinsics are kept ("pose-only" mode).
 */

import { estimateProjectionDLT } from './dlt.js';
import { rodriguesToMatrix, matrixToRodrigues, orthonormalize } from './rotation.js';
import { invertMatrix, solveLinear, symmetricEigen } from './linalg.js';
import { PNP_METHODS } from './opencvBridge.js';
import { DEFAULT_THROW_RATIO } from './pinhole.js';

export const FOCAL_MODES = Object.freeze({ ESTIMATE: 'estimate', FIXED: 'fixed' });
export const PRINCIPAL_POINT_MODES = Object.freeze({
  CENTER: 'center', // no lens shift: principal point in the image centre
  VERTICAL: 'vertical', // vertical lens shift / offset (most beamers), cx fixed in the centre
  FREE: 'free', // horizontal and vertical lens shift
});
export const MIN_POINTS_POSE = 4;
export const MIN_POINTS_INTRINSICS = 6;

/** Throw ratios (distance ÷ width) tried by the focal-length sweep. */
const SWEEP_THROW_RATIOS = [0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.2, 1.45, 1.75, 2.1, 2.6, 3.2, 4.0, 5.0, 6.5, 8.0];
/** Relative thickness below which a point set counts as (nearly) coplanar. */
const COPLANAR_RATIO = 0.02;

/**
 * @typedef {object} CalibrationInput
 * @property {number[][]} objectPoints  N×[X,Y,Z] metres (app world, Y-up)
 * @property {number[][]} imagePoints   N×[u,v] projector pixels
 * @property {{width:number,height:number}} imageSize  projector resolution
 * @property {object} [options]
 * @property {'estimate'|'fixed'} [options.focalMode='estimate']
 * @property {number} [options.fixedFocalPx]           focal length (px) when focalMode = 'fixed'
 * @property {'center'|'vertical'|'free'} [options.principalPoint='vertical']
 * @property {'ITERATIVE'|'EPNP'|'SQPNP'} [options.pnpMethod='ITERATIVE']
 * @property {import('./pinhole.js').CameraState|null} [previous]  current camera (warm start)
 * @property {'fast'|'full'} [quality='full']  'fast' = warm start only (used while dragging)
 */

/**
 * Runs the calibration. Never throws for bad input; check `result.ok`.
 * @param {import('./opencvBridge.js').OpenCvBridge} bridge
 * @param {CalibrationInput} input
 */
export function calibrate(bridge, input) {
  const t0 = now();
  const { objectPoints: X, imagePoints: x, imageSize, previous = null, quality = 'full' } = input;
  const opts = {
    focalMode: FOCAL_MODES.ESTIMATE,
    fixedFocalPx: null,
    principalPoint: PRINCIPAL_POINT_MODES.VERTICAL,
    pnpMethod: PNP_METHODS.ITERATIVE,
    ...(input.options || {}),
  };
  const W = imageSize.width;
  const H = imageSize.height;
  const n = X.length;

  if (n < MIN_POINTS_POSE) {
    return { ok: false, reason: 'too-few-points', needed: MIN_POINTS_POSE, have: n };
  }

  const geometry = analyseGeometry(X);
  if (geometry.collinear) return { ok: false, reason: 'collinear', geometry };

  const intrinsicsSolvable = n >= MIN_POINTS_INTRINSICS && !geometry.coplanar;
  const free = {
    f: opts.focalMode === FOCAL_MODES.ESTIMATE && intrinsicsSolvable,
    cx: opts.principalPoint === PRINCIPAL_POINT_MODES.FREE && intrinsicsSolvable,
    cy: opts.principalPoint !== PRINCIPAL_POINT_MODES.CENTER && intrinsicsSolvable,
  };
  const base = baseIntrinsics(opts, previous, W, H);
  const masked = (intr) => ({
    f: free.f ? intr.f : base.f,
    cx: free.cx ? intr.cx : base.cx,
    cy: free.cy ? intr.cy : base.cy,
  });

  /* ---------------------------------------------------------------- 1. starting points */
  const starts = [];
  if (previous && previous.rvec && previous.tvec) {
    const intr = masked({ f: (previous.fx + previous.fy) / 2, cx: previous.cx, cy: previous.cy });
    starts.push({ ...intr, R: rodriguesToMatrix(previous.rvec), t: previous.tvec.slice(), origin: 'warm' });
  }

  if (quality === 'full' || starts.length === 0) {
    if (intrinsicsSolvable) {
      const dlt = estimateProjectionDLT(X, x);
      if (dlt && dlt.fx > 0 && dlt.fy > 0 && Number.isFinite(dlt.cx) && Number.isFinite(dlt.cy)) {
        const intr = masked({ f: (dlt.fx + dlt.fy) / 2, cx: dlt.cx, cy: dlt.cy });
        starts.push({ ...intr, R: dlt.R, t: dlt.t, origin: 'dlt' });
        const pose = pnpPose(bridge, X, x, intr);
        if (pose) starts.push({ ...intr, ...pose, origin: 'dlt+pnp' });
      }
    }

    const fCandidates = free.f ? SWEEP_THROW_RATIOS.map((tr) => tr * W) : [base.f];
    const cyCandidates = free.cy ? unique([base.cy, H / 2, H, 0]) : [base.cy];
    const scored = [];
    for (const f of fCandidates) {
      for (const cy of cyCandidates) {
        const intr = { f, cx: base.cx, cy };
        const pose = pnpPose(bridge, X, x, intr);
        if (!pose) continue;
        const ev = evaluate(X, x, { ...intr, ...pose });
        if (ev.valid) scored.push({ start: { ...intr, ...pose, origin: 'sweep' }, cost: ev.cost });
      }
    }
    scored.sort((a, b) => a.cost - b.cost);
    for (const s of scored.slice(0, 3)) starts.push(s.start);
  }

  /* ---------------------------------------------------------------- 2. joint refinement */
  let best = null;
  const maxIterations = quality === 'fast' ? 40 : 300;
  for (const start of starts) {
    const res = levenbergMarquardt(X, x, start, free, { maxIterations });
    if (res && (!best || res.cost < best.cost)) best = res;
  }
  if (!best) return { ok: false, reason: 'no-solution', geometry };

  /* ---------------------------------------------------------------- 3. final pose (OpenCV) */
  const K = { fx: best.f, fy: best.f, cx: best.cx, cy: best.cy };
  let pose = { rvec: matrixToRodrigues(best.R), tvec: best.t.slice() };
  let poseSource = 'lm';
  const method = bridge.hasMethod(opts.pnpMethod) ? opts.pnpMethod : PNP_METHODS.ITERATIVE;
  const cvPose =
    method === PNP_METHODS.ITERATIVE
      ? bridge.solvePnP(X, x, K, { method, guess: pose })
      : bridge.solvePnP(X, x, K, { method });
  if (cvPose) {
    const evCv = evaluate(X, x, { f: best.f, cx: best.cx, cy: best.cy, R: rodriguesToMatrix(cvPose.rvec), t: cvPose.tvec });
    // ITERATIVE must not be worse than our own LM optimum; EPNP/SQPNP are used as chosen.
    const acceptable = evCv.valid && (method !== PNP_METHODS.ITERATIVE || evCv.cost <= best.cost * (1 + 1e-6) + 1e-9);
    if (acceptable) {
      pose = cvPose;
      poseSource = `cv.solvePnP(${method})`;
    }
  }

  const projected = bridge.projectPoints(X, pose.rvec, pose.tvec, K);
  const errors = projected.map((p, i) => Math.hypot(p[0] - x[i][0], p[1] - x[i][1]));
  const rms = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / n);
  const maxError = Math.max(...errors);
  const stdDev = estimateStdDev(best, free, n);

  const camera = { fx: K.fx, fy: K.fy, cx: K.cx, cy: K.cy, rvec: pose.rvec, tvec: pose.tvec };
  return {
    ok: true,
    mode: free.f || free.cx || free.cy ? 'full' : 'pose',
    free,
    camera,
    R: bridge.rodrigues(pose.rvec),
    projected,
    errors,
    rms,
    maxError,
    stdDev,
    geometry,
    warnings: collectWarnings({ camera, W, H, rms, stdDev, geometry, n, opts, intrinsicsSolvable }),
    stats: { starts: starts.length, bestStart: best.origin, iterations: best.iterations, poseSource, ms: now() - t0 },
  };
}

/* ======================================================================== helpers */

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function unique(values) {
  return values.filter((v, i) => values.findIndex((w) => Math.abs(w - v) < 1e-9) === i);
}

/** Values used for intrinsics that are NOT being estimated. */
function baseIntrinsics(opts, previous, W, H) {
  const prevF = previous ? (previous.fx + previous.fy) / 2 : null;
  let f = prevF && prevF > 0 ? prevF : DEFAULT_THROW_RATIO * W;
  if (opts.focalMode === FOCAL_MODES.FIXED && opts.fixedFocalPx > 0) f = opts.fixedFocalPx;
  const pp = opts.principalPoint;
  const cx = pp === PRINCIPAL_POINT_MODES.FREE && previous ? previous.cx : W / 2;
  const cy = pp !== PRINCIPAL_POINT_MODES.CENTER && previous ? previous.cy : H / 2;
  return { f, cx, cy };
}

/**
 * Pose for fixed intrinsics with OpenCV: global initialisation (SQPNP, else EPNP) followed by
 * ITERATIVE (Levenberg–Marquardt) refinement. Returns {R, t} or null.
 */
function pnpPose(bridge, X, x, intr) {
  const K = { fx: intr.f, fy: intr.f, cx: intr.cx, cy: intr.cy };
  const initMethod = bridge.hasMethod(PNP_METHODS.SQPNP) ? PNP_METHODS.SQPNP : PNP_METHODS.EPNP;
  const candidates = [];
  const init = bridge.solvePnP(X, x, K, { method: initMethod });
  if (init) candidates.push(init);
  if (initMethod !== PNP_METHODS.EPNP && X.length >= 4) {
    const epnp = bridge.solvePnP(X, x, K, { method: PNP_METHODS.EPNP });
    if (epnp) candidates.push(epnp);
  }
  let best = null;
  for (const c of candidates) {
    const refined = bridge.solvePnP(X, x, K, { method: PNP_METHODS.ITERATIVE, guess: c }) || c;
    for (const p of [refined, c]) {
      const R = rodriguesToMatrix(p.rvec);
      const ev = evaluate(X, x, { ...intr, R, t: p.tvec });
      if (ev.valid && (!best || ev.cost < best.cost)) best = { R, t: p.tvec.slice(), cost: ev.cost };
    }
  }
  return best ? { R: best.R, t: best.t } : null;
}

/**
 * Sum of squared pixel residuals for a parameter state {f, cx, cy, R, t}.
 * `valid` is false when a point lies behind (or on) the camera plane.
 */
function evaluate(X, x, s) {
  const { f, cx, cy, R, t } = s;
  let cost = 0;
  for (let i = 0; i < X.length; i++) {
    const P = X[i];
    const xc = R[0] * P[0] + R[1] * P[1] + R[2] * P[2] + t[0];
    const yc = R[3] * P[0] + R[4] * P[1] + R[5] * P[2] + t[1];
    const zc = R[6] * P[0] + R[7] * P[1] + R[8] * P[2] + t[2];
    if (!(zc > 1e-9)) return { valid: false, cost: Infinity };
    const du = (f * xc) / zc + cx - x[i][0];
    const dv = (f * yc) / zc + cy - x[i][1];
    cost += du * du + dv * dv;
  }
  return { valid: Number.isFinite(cost), cost };
}

/**
 * Builds JᵀJ and Jᵀr for the parameter vector
 *   [ f?, cx?, cy?, ω1, ω2, ω3, t1, t2, t3 ]
 * where ω is a small rotation applied on the left (R ← exp([ω]×)·R).
 * Analytic derivatives: with a = R·X and Xc = a + t,
 *   ∂Xc/∂ω = −[a]×,  ∂Xc/∂t = I,  u = f·Xc/Zc + cx,  v = f·Yc/Zc + cy.
 */
function normalEquations(X, x, s, free, p) {
  const { f, R, t } = s;
  const JtJ = new Float64Array(p * p);
  const Jtr = new Float64Array(p);
  const ju = new Float64Array(p);
  const jv = new Float64Array(p);
  const nIntr = (free.f ? 1 : 0) + (free.cx ? 1 : 0) + (free.cy ? 1 : 0);

  for (let i = 0; i < X.length; i++) {
    const P = X[i];
    const a0 = R[0] * P[0] + R[1] * P[1] + R[2] * P[2];
    const a1 = R[3] * P[0] + R[4] * P[1] + R[5] * P[2];
    const a2 = R[6] * P[0] + R[7] * P[1] + R[8] * P[2];
    const xc = a0 + t[0];
    const yc = a1 + t[1];
    const zc = a2 + t[2];
    const iz = 1 / zc;
    const ru = f * xc * iz + s.cx - x[i][0];
    const rv = f * yc * iz + s.cy - x[i][1];

    // ∂u/∂Xc and ∂v/∂Xc
    const ux = f * iz;
    const uz = -f * xc * iz * iz;
    const vy = f * iz;
    const vz = -f * yc * iz * iz;

    ju.fill(0);
    jv.fill(0);
    let k = 0;
    if (free.f) {
      ju[k] = xc * iz;
      jv[k] = yc * iz;
      k++;
    }
    if (free.cx) {
      ju[k] = 1;
      k++;
    }
    if (free.cy) {
      jv[k] = 1;
      k++;
    }
    // ∂Xc/∂ω = −[a]× = [[0, a2, −a1], [−a2, 0, a0], [a1, −a0, 0]]
    ju[nIntr + 0] = ux * 0 + uz * a1;
    ju[nIntr + 1] = ux * a2 + uz * -a0;
    ju[nIntr + 2] = ux * -a1 + uz * 0;
    jv[nIntr + 0] = vy * -a2 + vz * a1;
    jv[nIntr + 1] = vy * 0 + vz * -a0;
    jv[nIntr + 2] = vy * a0 + vz * 0;
    // ∂Xc/∂t = I
    ju[nIntr + 3] = ux;
    ju[nIntr + 5] = uz;
    jv[nIntr + 4] = vy;
    jv[nIntr + 5] = vz;

    for (let r = 0; r < p; r++) {
      const jur = ju[r];
      const jvr = jv[r];
      Jtr[r] += jur * ru + jvr * rv;
      for (let c = r; c < p; c++) JtJ[r * p + c] += jur * ju[c] + jvr * jv[c];
    }
  }
  for (let r = 0; r < p; r++) for (let c = 0; c < r; c++) JtJ[r * p + c] = JtJ[c * p + r];
  return { JtJ, Jtr };
}

function applyStep(s, delta, free) {
  let k = 0;
  const f = free.f ? s.f + delta[k++] : s.f;
  const cx = free.cx ? s.cx + delta[k++] : s.cx;
  const cy = free.cy ? s.cy + delta[k++] : s.cy;
  const dR = rodriguesToMatrix([delta[k], delta[k + 1], delta[k + 2]]);
  const R = orthonormalize(mul3(dR, s.R));
  const t = [s.t[0] + delta[k + 3], s.t[1] + delta[k + 4], s.t[2] + delta[k + 5]];
  return { f, cx, cy, R, t };
}

function mul3(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  }
  return r;
}

/**
 * Levenberg–Marquardt with Marquardt diagonal scaling and Nielsen's damping update.
 * @returns {null | {f, cx, cy, R, t, cost, iterations, JtJ, p, origin}}
 */
function levenbergMarquardt(X, x, start, free, { maxIterations = 300 } = {}) {
  const p = (free.f ? 1 : 0) + (free.cx ? 1 : 0) + (free.cy ? 1 : 0) + 6;
  let s = { f: start.f, cx: start.cx, cy: start.cy, R: orthonormalize(start.R), t: start.t.slice() };
  let ev = evaluate(X, x, s);
  if (!ev.valid) return null;

  let lambda = -1;
  let nu = 2;
  let iterations = 0;
  let eq = normalEquations(X, x, s, free, p);

  for (; iterations < maxIterations; iterations++) {
    if (ev.cost < 1e-24) break; // exact fit
    const { JtJ, Jtr } = eq;
    if (lambda < 0) {
      let maxDiag = 0;
      for (let i = 0; i < p; i++) maxDiag = Math.max(maxDiag, JtJ[i * p + i]);
      lambda = 1e-3 * maxDiag;
    }
    let accepted = false;
    let converged = false;
    for (let attempt = 0; attempt < 30 && !accepted; attempt++) {
      const A = Float64Array.from(JtJ);
      for (let i = 0; i < p; i++) A[i * p + i] += lambda * Math.max(JtJ[i * p + i], 1e-9);
      const delta = solveLinear(A, Array.from(Jtr, (g) => -g), p);
      if (!delta) {
        lambda *= nu;
        nu *= 2;
        continue;
      }
      const cand = applyStep(s, delta, free);
      if (free.f && !(cand.f > 1e-3)) {
        lambda *= nu;
        nu *= 2;
        continue;
      }
      const evc = evaluate(X, x, cand);
      // predicted reduction of the quadratic model: −(2·δᵀJᵀr + δᵀJᵀJδ)
      let dg = 0;
      let dHd = 0;
      for (let i = 0; i < p; i++) {
        dg += delta[i] * Jtr[i];
        let row = 0;
        for (let j = 0; j < p; j++) row += JtJ[i * p + j] * delta[j];
        dHd += delta[i] * row;
      }
      const predicted = -(2 * dg + dHd);
      const actual = ev.cost - evc.cost;
      if (evc.valid && actual > 0) {
        const rho = predicted > 0 ? actual / predicted : 0.5;
        lambda *= Math.max(1 / 3, 1 - (2 * rho - 1) ** 3);
        nu = 2;
        const stepNorm = Math.sqrt(delta.reduce((acc, d) => acc + d * d, 0));
        converged = actual <= 1e-15 * ev.cost || stepNorm < 1e-13;
        s = cand;
        ev = evc;
        eq = normalEquations(X, x, s, free, p);
        accepted = true;
      } else {
        lambda *= nu;
        nu *= 2;
        if (!Number.isFinite(lambda) || lambda > 1e30) break;
      }
    }
    if (!accepted || converged) break;
  }
  return { ...s, cost: ev.cost, iterations, JtJ: eq.JtJ, p, origin: start.origin };
}

/** 1-σ standard deviations of the estimated intrinsics from the LM covariance σ²(JᵀJ)⁻¹. */
function estimateStdDev(best, free, n) {
  const dof = 2 * n - best.p;
  if (dof <= 0) return null;
  const sigma2 = best.cost / dof;
  const cov = invertMatrix(best.JtJ, best.p);
  if (!cov) return null;
  const out = {};
  let k = 0;
  if (free.f) out.f = Math.sqrt(Math.max(0, sigma2 * cov[k * best.p + k++]));
  if (free.cx) out.cx = Math.sqrt(Math.max(0, sigma2 * cov[k * best.p + k++]));
  if (free.cy) out.cy = Math.sqrt(Math.max(0, sigma2 * cov[k * best.p + k++]));
  return out;
}

/**
 * Describes how well the 3D anchors constrain the problem.
 * planarity  = √(λmin/λmax) of the point covariance (0 = perfectly coplanar)
 * linearity  = √(λmid/λmax)                         (0 = perfectly collinear)
 */
export function analyseGeometry(points) {
  const n = points.length;
  const c = [0, 0, 0];
  for (const p of points) for (let i = 0; i < 3; i++) c[i] += p[i] / n;
  const cov = new Array(9).fill(0);
  for (const p of points) {
    const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i * 3 + j] += (d[i] * d[j]) / n;
  }
  const { values } = symmetricEigen(cov, 3);
  const lmax = Math.max(values[2], 1e-300);
  const planarity = Math.sqrt(Math.max(values[0], 0) / lmax);
  const linearity = Math.sqrt(Math.max(values[1], 0) / lmax);
  return { planarity, linearity, coplanar: planarity < COPLANAR_RATIO, collinear: linearity < COPLANAR_RATIO };
}

function collectWarnings({ camera, W, H, rms, stdDev, geometry, n, opts, intrinsicsSolvable }) {
  const w = [];
  if (opts.focalMode === FOCAL_MODES.ESTIMATE && !intrinsicsSolvable) {
    w.push(geometry.coplanar && n >= MIN_POINTS_INTRINSICS ? 'coplanar' : 'pose-only');
  }
  if (rms > 3) w.push('high-error');
  if (stdDev && stdDev.f && stdDev.f / camera.fx > 0.05) w.push('weak-focal');
  if (camera.cy < -0.75 * H || camera.cy > 1.75 * H || camera.cx < -0.25 * W || camera.cx > 1.25 * W) {
    w.push('extreme-shift');
  }
  return w;
}
