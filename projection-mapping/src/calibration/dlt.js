/**
 * dlt.js — Direct Linear Transform (DLT) camera resectioning.
 *
 * From ≥ 6 non-coplanar 3D↔2D correspondences the DLT estimates the full 3×4 projection
 * matrix P (11 degrees of freedom) in closed form, and decomposes it into
 *     P ~ K · [R | t]
 * with K the (upper-triangular) intrinsic matrix. It provides a good, assumption-free
 * starting point (focal length AND principal point / lens shift) for the non-linear
 * refinement in solver.js. Hartley normalisation is used for numerical stability.
 */

import { mat3, symmetricEigen } from './linalg.js';

/**
 * @param {number[][]} objectPoints  N × [X, Y, Z] (metres)
 * @param {number[][]} imagePoints   N × [u, v]    (pixels)
 * @returns {null | {P:number[], K:number[], R:number[], t:number[], fx:number, fy:number,
 *                   skew:number, cx:number, cy:number}}
 */
export function estimateProjectionDLT(objectPoints, imagePoints) {
  const n = objectPoints.length;
  if (n < 6 || imagePoints.length !== n) return null;

  const { T: T2, points: p2 } = normalize2D(imagePoints);
  const { T: T3, points: p3 } = normalize3D(objectPoints);

  // Accumulate AᵀA (12×12) directly; each correspondence contributes two rows of A.
  const ata = new Float64Array(144);
  const row = new Float64Array(12);
  const addRow = () => {
    for (let i = 0; i < 12; i++) {
      const ri = row[i];
      if (ri === 0) continue;
      for (let j = 0; j < 12; j++) ata[i * 12 + j] += ri * row[j];
    }
  };
  for (let k = 0; k < n; k++) {
    const [X, Y, Z] = p3[k];
    const [u, v] = p2[k];
    row.fill(0);
    row.set([X, Y, Z, 1], 0);
    row.set([-u * X, -u * Y, -u * Z, -u], 8);
    addRow();
    row.fill(0);
    row.set([X, Y, Z, 1], 4);
    row.set([-v * X, -v * Y, -v * Z, -v], 8);
    addRow();
  }

  const { vectors } = symmetricEigen(ata, 12);
  const pn = vectors[0]; // eigenvector of the smallest eigenvalue
  if (!pn.every(Number.isFinite)) return null;

  // De-normalise: P = T2⁻¹ · Pn · T3
  const T2inv = mat3.inverse(T2);
  const Pn = [pn.slice(0, 4), pn.slice(4, 8), pn.slice(8, 12)];
  const tmp = [0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => Pn[i][0] * T3[0][j] + Pn[i][1] * T3[1][j] + Pn[i][2] * T3[2][j] + Pn[i][3] * T3[3][j]));
  let P = [0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => T2inv[i * 3] * tmp[0][j] + T2inv[i * 3 + 1] * tmp[1][j] + T2inv[i * 3 + 2] * tmp[2][j]));

  let M = [P[0][0], P[0][1], P[0][2], P[1][0], P[1][1], P[1][2], P[2][0], P[2][1], P[2][2]];
  if (mat3.det(M) < 0) {
    P = P.map((r) => r.map((x) => -x));
    M = M.map((x) => -x);
  }

  const rq = rqDecompose3(M);
  if (!rq) return null;
  const s = rq.K[8];
  if (!(s > 0)) return null;
  const K = rq.K.map((x) => x / s);
  const R = rq.R;
  const Kinv = mat3.inverse(K);
  if (!Kinv) return null;
  const p4 = [P[0][3] / s, P[1][3] / s, P[2][3] / s];
  const t = mat3.mulVec(Kinv, p4);

  return {
    P: P.flat(),
    K,
    R,
    t,
    fx: K[0],
    fy: K[4],
    skew: K[1],
    cx: K[2],
    cy: K[5],
  };
}

/**
 * RQ decomposition of a 3×3 matrix with det(M) > 0:  M = K · R, K upper triangular with a
 * positive diagonal, R a proper rotation. Uses the "flip + QR (Gram–Schmidt)" construction:
 * with the exchange matrix J, QR of (J·M)ᵀ = Q·U gives K = J·Uᵀ·J and R = J·Qᵀ.
 */
export function rqDecompose3(M) {
  // A = (J·M)ᵀ : J reverses the row order, so the columns of A are the rows of M reversed.
  const a1 = [M[6], M[7], M[8]];
  const a2 = [M[3], M[4], M[5]];
  const a3 = [M[0], M[1], M[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const nrm = (x) => Math.sqrt(dot(x, x));

  const u11 = nrm(a1);
  if (u11 < 1e-300) return null;
  const q1 = a1.map((x) => x / u11);
  const u12 = dot(q1, a2);
  const a2p = a2.map((x, i) => x - u12 * q1[i]);
  const u22 = nrm(a2p);
  if (u22 < 1e-300) return null;
  const q2 = a2p.map((x) => x / u22);
  const u13 = dot(q1, a3);
  const a3p = a3.map((x, i) => x - u13 * q1[i]);
  const u23 = dot(q2, a3p);
  const a3pp = a3p.map((x, i) => x - u23 * q2[i]);
  const u33 = nrm(a3pp);
  if (u33 < 1e-300) return null;
  const q3 = a3pp.map((x) => x / u33);

  // K = J·Uᵀ·J  (upper triangular, positive diagonal)
  const K = [u33, u23, u13, 0, u22, u12, 0, 0, u11];
  // R = J·Qᵀ : rows of Qᵀ are q1,q2,q3 → reversed order
  const R = [...q3, ...q2, ...q1];
  return { K, R };
}

function normalize2D(points) {
  const n = points.length;
  let mu = 0;
  let mv = 0;
  for (const [u, v] of points) {
    mu += u;
    mv += v;
  }
  mu /= n;
  mv /= n;
  let d = 0;
  for (const [u, v] of points) d += Math.hypot(u - mu, v - mv);
  d /= n;
  const s = d > 0 ? Math.SQRT2 / d : 1;
  return {
    T: [s, 0, -s * mu, 0, s, -s * mv, 0, 0, 1],
    points: points.map(([u, v]) => [s * (u - mu), s * (v - mv)]),
  };
}

function normalize3D(points) {
  const n = points.length;
  const c = [0, 0, 0];
  for (const p of points) for (let i = 0; i < 3; i++) c[i] += p[i] / n;
  let d = 0;
  for (const p of points) d += Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
  d /= n;
  const s = d > 0 ? Math.sqrt(3) / d : 1;
  return {
    T: [
      [s, 0, 0, -s * c[0]],
      [0, s, 0, -s * c[1]],
      [0, 0, s, -s * c[2]],
      [0, 0, 0, 1],
    ],
    points: points.map((p) => [s * (p[0] - c[0]), s * (p[1] - c[1]), s * (p[2] - c[2])]),
  };
}
