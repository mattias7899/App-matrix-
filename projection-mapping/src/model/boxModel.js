/**
 * boxModel.js — the default calibration object: a box (cuboid) of W × H × D centimetres.
 *
 * App world coordinates (same as Three.js / glTF): Y-up, right-handed, metres.
 * The box stands on the floor centred on the origin:
 *     x ∈ [−W/2, W/2]   (Breedte X)
 *     y ∈ [0, H]        (Hoogte Y)
 *     z ∈ [−D/2, D/2]   (Diepte Z) — the FRONT face is at z = +D/2, facing the default camera.
 * "Left/right" are as seen from the front.
 */

/** Corner definitions: sign pattern per axis (y: 0 = bottom, 1 = top). */
export const BOX_CORNERS = [
  { key: 'c1', name: 'onder-voor-links', s: [-1, 0, 1] },
  { key: 'c2', name: 'onder-voor-rechts', s: [1, 0, 1] },
  { key: 'c3', name: 'onder-achter-rechts', s: [1, 0, -1] },
  { key: 'c4', name: 'onder-achter-links', s: [-1, 0, -1] },
  { key: 'c5', name: 'boven-voor-links', s: [-1, 1, 1] },
  { key: 'c6', name: 'boven-voor-rechts', s: [1, 1, 1] },
  { key: 'c7', name: 'boven-achter-rechts', s: [1, 1, -1] },
  { key: 'c8', name: 'boven-achter-links', s: [-1, 1, -1] },
];

/** Quads with counter-clockwise winding seen from outside (outward normals). */
export const BOX_FACES = [
  { name: 'voor', idx: [0, 1, 5, 4] },
  { name: 'rechts', idx: [1, 2, 6, 5] },
  { name: 'achter', idx: [2, 3, 7, 6] },
  { name: 'links', idx: [3, 0, 4, 7] },
  { name: 'boven', idx: [4, 5, 6, 7] },
  { name: 'onder', idx: [0, 3, 2, 1] },
];

export const BOX_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * @param {{width:number, height:number, depth:number}} dims  centimetres
 * @returns {{key:string, label:string, name:string, position:number[]}[]} corners in metres
 */
export function boxCorners({ width, height, depth }) {
  const hx = width / 200;
  const hy = height / 100;
  const hz = depth / 200;
  return BOX_CORNERS.map((c, i) => ({
    key: c.key,
    label: String(i + 1),
    name: c.name,
    position: [c.s[0] * hx, c.s[1] * hy, c.s[2] * hz],
  }));
}

/**
 * Plain mesh description (metres) used by the renderer and the Blender exporter.
 * @returns {{vertices:number[][], faces:number[][], edges:number[][]}}
 */
export function boxMesh(dims) {
  return {
    vertices: boxCorners(dims).map((c) => c.position),
    faces: BOX_FACES.map((f) => f.idx.slice()),
    edges: BOX_EDGES.map((e) => e.slice()),
  };
}

/** Axis-aligned bounds of the box in metres. */
export function boxBounds({ width, height, depth }) {
  return {
    min: [-width / 200, 0, -depth / 200],
    max: [width / 200, height / 100, depth / 200],
  };
}
