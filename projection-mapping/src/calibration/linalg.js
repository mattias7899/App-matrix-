/**
 * linalg.js — small, dependency-free dense linear algebra helpers (double precision).
 *
 * Conventions
 *  - Vectors are plain arrays `[x, y, z]`.
 *  - Matrices are flat, row-major arrays. A 3×3 matrix is `[m00, m01, m02, m10, ..., m22]`.
 *  - Generic n×n helpers take the dimension `n` explicitly.
 *
 * These routines are intentionally tiny and readable: the calibration problems solved in this
 * app have at most a dozen unknowns, so numerical robustness matters far more than speed.
 */

/* ------------------------------------------------------------------ 3-vectors */

export const vec3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  norm: (a) => Math.hypot(a[0], a[1], a[2]),
  normalize(a) {
    const n = Math.hypot(a[0], a[1], a[2]);
    return n > 0 ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0];
  },
};

/* ------------------------------------------------------------------ 3×3 matrices */

export const mat3 = {
  identity: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],

  mul(a, b) {
    const r = new Array(9);
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
      }
    }
    return r;
  },

  mulVec: (a, v) => [
    a[0] * v[0] + a[1] * v[1] + a[2] * v[2],
    a[3] * v[0] + a[4] * v[1] + a[5] * v[2],
    a[6] * v[0] + a[7] * v[1] + a[8] * v[2],
  ],

  transpose: (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]],

  det: (a) =>
    a[0] * (a[4] * a[8] - a[5] * a[7]) -
    a[1] * (a[3] * a[8] - a[5] * a[6]) +
    a[2] * (a[3] * a[7] - a[4] * a[6]),

  inverse(a) {
    const d = mat3.det(a);
    if (!Number.isFinite(d) || Math.abs(d) < 1e-300) return null;
    const inv = [
      a[4] * a[8] - a[5] * a[7], a[2] * a[7] - a[1] * a[8], a[1] * a[5] - a[2] * a[4],
      a[5] * a[6] - a[3] * a[8], a[0] * a[8] - a[2] * a[6], a[2] * a[3] - a[0] * a[5],
      a[3] * a[7] - a[4] * a[6], a[1] * a[6] - a[0] * a[7], a[0] * a[4] - a[1] * a[3],
    ];
    return inv.map((x) => x / d);
  },

  /** Skew-symmetric cross-product matrix [v]× so that [v]× w = v × w. */
  skew: (v) => [0, -v[2], v[1], v[2], 0, -v[0], -v[1], v[0], 0],
};

/* ------------------------------------------------------------------ generic n×n */

/**
 * Eigen-decomposition of a real symmetric n×n matrix with the cyclic Jacobi method.
 * Robust and accurate for the small matrices used here (n ≤ 12).
 *
 * @param {ArrayLike<number>} input  flat row-major symmetric matrix
 * @param {number} n
 * @returns {{values:number[], vectors:number[][]}} eigenvalues sorted ascending and the
 *          matching unit eigenvectors (vectors[k] belongs to values[k]).
 */
export function symmetricEigen(input, n) {
  const a = Float64Array.from(input);
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;

  let total = 0;
  for (let i = 0; i < n * n; i++) total += a[i] * a[i];
  const tolerance = 1e-30 * Math.max(total, 1e-300);

  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p * n + q] ** 2;
    if (off <= tolerance) break;

    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = a[p * n + q];
        if (apq === 0) continue;
        const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        // A ← A·P  (columns p and q)
        for (let k = 0; k < n; k++) {
          const akp = a[k * n + p];
          const akq = a[k * n + q];
          a[k * n + p] = c * akp - s * akq;
          a[k * n + q] = s * akp + c * akq;
        }
        // A ← Pᵀ·A  (rows p and q)
        for (let k = 0; k < n; k++) {
          const apk = a[p * n + k];
          const aqk = a[q * n + k];
          a[p * n + k] = c * apk - s * aqk;
          a[q * n + k] = s * apk + c * aqk;
        }
        // V ← V·P
        for (let k = 0; k < n; k++) {
          const vkp = v[k * n + p];
          const vkq = v[k * n + q];
          v[k * n + p] = c * vkp - s * vkq;
          v[k * n + q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const order = [...Array(n).keys()].sort((i, j) => a[i * n + i] - a[j * n + j]);
  return {
    values: order.map((i) => a[i * n + i]),
    vectors: order.map((i) => Array.from({ length: n }, (_, k) => v[k * n + i])),
  };
}

/**
 * Solves the linear system A·x = b (A: n×n, flat row-major) with Gaussian elimination and
 * partial pivoting. Returns `null` when A is (numerically) singular.
 */
export function solveLinear(A, b, n) {
  const m = Float64Array.from(A);
  const x = Float64Array.from(b);
  let scale = 0;
  for (let i = 0; i < n * n; i++) scale = Math.max(scale, Math.abs(m[i]));
  const eps = Math.max(scale, 1e-300) * 1e-15;

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r * n + col]) > Math.abs(m[pivot * n + col])) pivot = r;
    }
    if (Math.abs(m[pivot * n + col]) <= eps) return null;
    if (pivot !== col) {
      for (let k = 0; k < n; k++) {
        const tmp = m[col * n + k];
        m[col * n + k] = m[pivot * n + k];
        m[pivot * n + k] = tmp;
      }
      const tmp = x[col];
      x[col] = x[pivot];
      x[pivot] = tmp;
    }
    const d = m[col * n + col];
    for (let r = col + 1; r < n; r++) {
      const f = m[r * n + col] / d;
      if (f === 0) continue;
      for (let k = col; k < n; k++) m[r * n + k] -= f * m[col * n + k];
      x[r] -= f * x[col];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let k = r + 1; k < n; k++) s -= m[r * n + k] * x[k];
    x[r] = s / m[r * n + r];
  }
  return Array.from(x);
}

/** Inverse of an n×n matrix (flat row-major) or `null` if singular. */
export function invertMatrix(A, n) {
  const inv = new Array(n * n).fill(0);
  for (let col = 0; col < n; col++) {
    const e = new Array(n).fill(0);
    e[col] = 1;
    const x = solveLinear(A, e, n);
    if (!x) return null;
    for (let row = 0; row < n; row++) inv[row * n + col] = x[row];
  }
  return inv;
}
