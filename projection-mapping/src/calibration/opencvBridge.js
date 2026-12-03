/**
 * opencvBridge.js — thin, memory-safe wrappers around the OpenCV.js calls used by the
 * calibration engine: cv.solvePnP, cv.projectPoints and cv.Rodrigues.
 *
 * OpenCV.js objects (cv.Mat) live on the WebAssembly heap and must be freed explicitly with
 * `.delete()`. Every wrapper below allocates its Mats inside a try/finally so nothing leaks,
 * and converts plain JS arrays in and out so the rest of the app never touches cv.Mat.
 */

export const PNP_METHODS = {
  ITERATIVE: 'ITERATIVE', // Levenberg–Marquardt refinement of the reprojection error (needs an initial guess or ≥ 6 pts)
  EPNP: 'EPNP', // Efficient PnP (closed form, ≥ 4 points)
  SQPNP: 'SQPNP', // Globally optimal SQPnP (≥ 3 points)
};

export class OpenCvBridge {
  /** @param {any} cv the initialised OpenCV.js module */
  constructor(cv) {
    this.cv = cv;
  }

  /** Converts an exception thrown by OpenCV.js (often a raw pointer) into a readable string. */
  describeError(err) {
    const { cv } = this;
    if (typeof err === 'number' && cv && typeof cv.exceptionFromPtr === 'function') {
      try {
        return cv.exceptionFromPtr(err).msg;
      } catch {
        /* fall through */
      }
    }
    return err && err.message ? err.message : String(err);
  }

  /** Returns true when the given SOLVEPNP_* flag exists in this OpenCV.js build. */
  hasMethod(method) {
    return typeof this.cv[`SOLVEPNP_${method}`] === 'number';
  }

  /**
   * cv.solvePnP wrapper.
   * @param {number[][]} objectPoints N×3 (metres, app world)
   * @param {number[][]} imagePoints  N×2 (projector pixels)
   * @param {{fx:number, fy:number, cx:number, cy:number}} K
   * @param {object} [opts]
   * @param {'ITERATIVE'|'EPNP'|'SQPNP'} [opts.method='ITERATIVE']
   * @param {{rvec:number[], tvec:number[]}} [opts.guess]  initial pose (only used by ITERATIVE)
   * @returns {{rvec:number[], tvec:number[]} | null}
   */
  solvePnP(objectPoints, imagePoints, K, { method = PNP_METHODS.ITERATIVE, guess = null } = {}) {
    const { cv } = this;
    const flag = cv[`SOLVEPNP_${method}`];
    if (typeof flag !== 'number') throw new Error(`SOLVEPNP_${method} is not available in this OpenCV.js build`);
    const useGuess = method === PNP_METHODS.ITERATIVE && !!guess;

    const mats = [];
    const track = (m) => (mats.push(m), m);
    try {
      const obj = track(cv.matFromArray(objectPoints.length, 3, cv.CV_64F, objectPoints.flat()));
      const img = track(cv.matFromArray(imagePoints.length, 2, cv.CV_64F, imagePoints.flat()));
      const cam = track(cv.matFromArray(3, 3, cv.CV_64F, [K.fx, 0, K.cx, 0, K.fy, K.cy, 0, 0, 1]));
      const dist = track(cv.Mat.zeros(4, 1, cv.CV_64F));
      const rvec = track(useGuess ? cv.matFromArray(3, 1, cv.CV_64F, guess.rvec) : new cv.Mat());
      const tvec = track(useGuess ? cv.matFromArray(3, 1, cv.CV_64F, guess.tvec) : new cv.Mat());
      const ok = cv.solvePnP(obj, img, cam, dist, rvec, tvec, useGuess, flag);
      if (!ok || rvec.rows * rvec.cols < 3 || tvec.rows * tvec.cols < 3) return null;
      const r = Array.from(rvec.data64F.slice(0, 3));
      const t = Array.from(tvec.data64F.slice(0, 3));
      if (![...r, ...t].every(Number.isFinite)) return null;
      return { rvec: r, tvec: t };
    } catch (err) {
      // Degenerate inputs make OpenCV throw; the caller treats this as "no solution".
      if (typeof console !== 'undefined') console.debug('[opencv] solvePnP failed:', this.describeError(err));
      return null;
    } finally {
      for (const m of mats) m.delete();
    }
  }

  /**
   * cv.projectPoints wrapper (zero lens distortion).
   * @returns {number[][]} N×2 pixel coordinates
   */
  projectPoints(objectPoints, rvecArr, tvecArr, K) {
    const { cv } = this;
    const mats = [];
    const track = (m) => (mats.push(m), m);
    try {
      const obj = track(cv.matFromArray(objectPoints.length, 3, cv.CV_64F, objectPoints.flat()));
      const rvec = track(cv.matFromArray(3, 1, cv.CV_64F, rvecArr));
      const tvec = track(cv.matFromArray(3, 1, cv.CV_64F, tvecArr));
      const cam = track(cv.matFromArray(3, 3, cv.CV_64F, [K.fx, 0, K.cx, 0, K.fy, K.cy, 0, 0, 1]));
      const dist = track(cv.Mat.zeros(4, 1, cv.CV_64F));
      const out = track(new cv.Mat());
      cv.projectPoints(obj, rvec, tvec, cam, dist, out);
      const data = out.data64F;
      const pts = [];
      for (let i = 0; i < objectPoints.length; i++) pts.push([data[2 * i], data[2 * i + 1]]);
      return pts;
    } finally {
      for (const m of mats) m.delete();
    }
  }

  /** cv.Rodrigues wrapper: rotation vector → 3×3 rotation matrix (flat, row-major). */
  rodrigues(rvecArr) {
    const { cv } = this;
    const src = cv.matFromArray(3, 1, cv.CV_64F, rvecArr);
    const dst = new cv.Mat();
    try {
      cv.Rodrigues(src, dst);
      return Array.from(dst.data64F.slice(0, 9));
    } finally {
      src.delete();
      dst.delete();
    }
  }
}
