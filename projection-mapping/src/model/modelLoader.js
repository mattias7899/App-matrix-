/**
 * modelLoader.js — loads a user model (.obj / .glb / embedded .gltf) into a plain mesh:
 *
 *   { vertices: [[x,y,z]…] (metres, app world Y-up), faces: [[a,b,c]…] (triangles),
 *     edges: [[i,j]…] (feature edges), allEdges: [[i,j]…], bounds: {min,max} }
 *
 * All meshes of the file are merged in world space (node transforms applied) and identical
 * vertices are welded, so a corner shared by several faces is ONE vertex — exactly what an
 * anchor needs.
 */

import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

/** Metres per file unit. */
export const UNIT_SCALE = Object.freeze({ m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 });
export const FEATURE_EDGE_ANGLE_DEG = 20;
export const LARGE_MODEL_TRIANGLES = 300000;

/**
 * Parses the file into a welded, indexed BufferGeometry in the file's own coordinates.
 * @param {string} name     file name (extension decides the parser)
 * @param {ArrayBuffer} data
 * @returns {Promise<{format:string, geometry:THREE.BufferGeometry, meshCount:number}>}
 */
export async function parseModelFile(name, data) {
  const ext = String(name).toLowerCase().split('.').pop();
  let root;
  let format;
  if (ext === 'obj') {
    format = 'obj';
    root = new OBJLoader().parse(new TextDecoder().decode(data));
  } else if (ext === 'glb' || ext === 'gltf') {
    format = ext;
    root = await new Promise((resolve, reject) => {
      const fail = (err) => reject(new Error(describeGltfError(err)));
      try {
        new GLTFLoader().parse(data, '', (gltf) => resolve(gltf.scene), fail);
      } catch (err) {
        fail(err); // some problems (e.g. a required extension) are thrown synchronously
      }
    });
  } else {
    throw new Error('Alleen .obj, .glb en .gltf (met ingebedde data) worden ondersteund.');
  }

  root.updateMatrixWorld(true);
  const positions = [];
  let meshCount = 0;
  const v = new THREE.Vector3();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.attributes.position) return;
    meshCount++;
    const g = obj.geometry;
    const pos = g.attributes.position;
    const index = g.index;
    const count = index ? index.count : pos.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++) {
        const vi = index ? index.getX(i + k) : i + k;
        v.fromBufferAttribute(pos, vi).applyMatrix4(obj.matrixWorld);
        positions.push(v.x, v.y, v.z);
      }
    }
  });
  if (!positions.length) throw new Error('Het bestand bevat geen driehoeken (mesh-geometrie).');

  let geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeBoundingBox();
  const diag = geometry.boundingBox.getSize(new THREE.Vector3()).length() || 1;
  geometry = mergeVertices(geometry, diag * 1e-6);
  return { format, geometry, meshCount };
}

function describeGltfError(err) {
  const msg = err && err.message ? err.message : String(err);
  if (/draco/i.test(msg)) return 'Draco-gecomprimeerde modellen worden niet ondersteund. Exporteer de GLB zonder compressie.';
  if (/meshopt/i.test(msg)) return 'Meshopt-gecomprimeerde modellen worden niet ondersteund. Exporteer zonder compressie.';
  if (/uri|load|fetch|bin/i.test(msg)) return 'Externe bestanden (.bin/texturen) kunnen niet geladen worden. Gebruik een .glb of een .gltf met ingebedde data.';
  return `Kon het model niet lezen: ${msg}`;
}

/**
 * Applies units, up-axis and optional re-centring, and derives faces/edges.
 * @param {{geometry:THREE.BufferGeometry}} raw
 * @param {{unit:keyof UNIT_SCALE, upAxis:'y'|'z', recenter:boolean}} settings
 */
export function processModel(raw, { unit = 'm', upAxis = 'y', recenter = false } = {}) {
  const scale = UNIT_SCALE[unit] ?? 1;
  const pos = raw.geometry.attributes.position.array;
  const idx = raw.geometry.index.array;
  const n = pos.length / 3;
  const vertices = new Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i] * scale;
    const y = pos[3 * i + 1] * scale;
    const z = pos[3 * i + 2] * scale;
    vertices[i] = upAxis === 'z' ? [x, z, -y] : [x, y, z];
  }
  let bounds = computeBounds(vertices);
  if (recenter) {
    const off = [(bounds.min[0] + bounds.max[0]) / 2, bounds.min[1], (bounds.min[2] + bounds.max[2]) / 2];
    for (const p of vertices) {
      p[0] -= off[0];
      p[1] -= off[1];
      p[2] -= off[2];
    }
    bounds = computeBounds(vertices);
  }
  // OBJ/glTF coordinates pass through 32-bit floats (0.4 → 0.4000000059…); rounding to 0.1 µm
  // restores the intended values without losing any real precision.
  for (const p of vertices) {
    for (let k = 0; k < 3; k++) p[k] = Math.round(p[k] * 1e7) / 1e7 || 0;
  }
  bounds = computeBounds(vertices);
  const faces = [];
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = idx[i];
    const b = idx[i + 1];
    const c = idx[i + 2];
    if (a !== b && b !== c && a !== c) faces.push([a, b, c]);
  }
  const { featureEdges, allEdges } = computeEdges(vertices, faces, FEATURE_EDGE_ANGLE_DEG);
  return { vertices, faces, edges: featureEdges, allEdges, bounds };
}

export function computeBounds(vertices) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const p of vertices) {
    for (let k = 0; k < 3; k++) {
      if (p[k] < min[k]) min[k] = p[k];
      if (p[k] > max[k]) max[k] = p[k];
    }
  }
  return { min, max };
}

/**
 * Feature edges: boundary edges, non-manifold edges and edges whose adjacent faces meet at more
 * than `angleDeg` (same rule as THREE.EdgesGeometry, but returning vertex index pairs).
 */
export function computeEdges(vertices, faces, angleDeg) {
  const cosLimit = Math.cos((angleDeg * Math.PI) / 180);
  const normals = faces.map(([a, b, c]) => {
    const p = vertices[a];
    const q = vertices[b];
    const r = vertices[c];
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const nrm = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(nrm[0], nrm[1], nrm[2]);
    return len > 0 ? nrm.map((x) => x / len) : null;
  });
  const map = new Map();
  faces.forEach((f, fi) => {
    for (let k = 0; k < f.length; k++) {
      const a = f[k];
      const b = f[(k + 1) % f.length];
      const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
      const entry = map.get(key);
      if (entry) entry.faces.push(fi);
      else map.set(key, { a: Math.min(a, b), b: Math.max(a, b), faces: [fi] });
    }
  });
  const featureEdges = [];
  const allEdges = [];
  for (const { a, b, faces: adj } of map.values()) {
    allEdges.push([a, b]);
    if (adj.length !== 2) {
      featureEdges.push([a, b]);
      continue;
    }
    const n1 = normals[adj[0]];
    const n2 = normals[adj[1]];
    if (!n1 || !n2) continue;
    if (n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2] < cosLimit) featureEdges.push([a, b]);
  }
  return { featureEdges, allEdges };
}

/**
 * Suggests up to 8 anchor vertices: the most extreme vertex towards each corner of the
 * bounding box (great for boxes, buildings and most man-made objects).
 */
export function suggestCornerVertices(vertices, bounds) {
  const c = [0, 1, 2].map((k) => (bounds.min[k] + bounds.max[k]) / 2);
  const h = [0, 1, 2].map((k) => Math.max((bounds.max[k] - bounds.min[k]) / 2, 1e-9));
  const picks = [];
  for (const sy of [-1, 1]) {
    for (const [sx, sz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      let best = -1;
      let bestScore = -Infinity;
      vertices.forEach((p, i) => {
        const score = (sx * (p[0] - c[0])) / h[0] + (sy * (p[1] - c[1])) / h[1] + (sz * (p[2] - c[2])) / h[2];
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      });
      if (best >= 0 && !picks.some((pk) => pk.index === best)) {
        picks.push({
          index: best,
          name: `${sy > 0 ? 'boven' : 'onder'}-${sz > 0 ? 'voor' : 'achter'}-${sx > 0 ? 'rechts' : 'links'}`,
        });
      }
    }
  }
  return picks;
}
