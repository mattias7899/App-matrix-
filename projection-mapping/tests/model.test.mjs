/**
 * Model loading: OBJ and GLB parsing, welding, units, up-axis, re-centring, feature edges and
 * anchor suggestions (run with `npm test`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseModelFile, processModel, computeEdges, suggestCornerVertices } from '../src/model/modelLoader.js';
import { boxMesh } from '../src/model/boxModel.js';

const HOUSE_OBJ = `# small house: box 80 x 50 x 60 + gable roof up to 80
v -0.4 0 0.3
v 0.4 0 0.3
v 0.4 0 -0.3
v -0.4 0 -0.3
v -0.4 0.5 0.3
v 0.4 0.5 0.3
v 0.4 0.5 -0.3
v -0.4 0.5 -0.3
v -0.4 0.8 0
v 0.4 0.8 0
vn 0 0 1
vt 0 0
f 1 4 3 2
f 1 2 6 5
f 3 4 8 7
f 4 1 5 9 8
f 2 3 7 10 6
f 5 6 10 9
f 7 8 9 10
`;

const enc = (s) => new TextEncoder().encode(s).buffer;
const close = (a, b, eps = 1e-6) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < eps);
const hasVertex = (vertices, p) => vertices.some((v) => close(v, p));

test('OBJ: polygons are triangulated and shared corners welded into one vertex', async () => {
  const raw = await parseModelFile('huis.obj', enc(HOUSE_OBJ));
  assert.equal(raw.format, 'obj');
  const m = processModel(raw, {});
  assert.equal(m.vertices.length, 10);
  assert.equal(m.faces.length, 16); // 5 quads × 2 + 2 pentagons × 3
  assert.equal(m.edges.length, 15); // V − E + F = 2 → 10 − 15 + 7
  assert.ok(m.allEdges.length > m.edges.length, 'triangle diagonals are not feature edges');
  assert.deepEqual(m.bounds, { min: [-0.4, 0, -0.3], max: [0.4, 0.8, 0.3] });
});

test('units, Z-up conversion and re-centring', async () => {
  const raw = await parseModelFile('huis.obj', enc(HOUSE_OBJ));
  const cm = processModel(raw, { unit: 'cm' });
  assert.ok(hasVertex(cm.vertices, [0.004, 0.008, 0]), 'cm → m');
  const zup = processModel(raw, { upAxis: 'z' });
  // Z-up file (x, y, z) → app Y-up (x, z, −y): the ridge (−0.4, 0.8, 0) becomes (−0.4, 0, −0.8)
  assert.ok(hasVertex(zup.vertices, [-0.4, 0, -0.8]));
  const rec = processModel(raw, { upAxis: 'z', recenter: true });
  assert.ok(close(rec.bounds.min, [-0.4, 0, -0.4]) && close(rec.bounds.max, [0.4, 0.6, 0.4]), JSON.stringify(rec.bounds));
});

test('anchor suggestions pick the extreme corners with readable names', async () => {
  const m = processModel(await parseModelFile('huis.obj', enc(HOUSE_OBJ)), {});
  const picks = suggestCornerVertices(m.vertices, m.bounds);
  assert.equal(picks.length, 8);
  const byName = Object.fromEntries(picks.map((p) => [p.name, m.vertices[p.index]]));
  assert.deepEqual(byName['onder-voor-links'], [-0.4, 0, 0.3]);
  assert.deepEqual(byName['boven-voor-links'], [-0.4, 0.5, 0.3]); // eave corner, not the ridge
  assert.deepEqual(byName['boven-achter-rechts'], [0.4, 0.5, -0.3]);
});

test('feature edges of a triangulated box are its 12 edges', () => {
  const box = boxMesh({ width: 100, height: 50, depth: 30 });
  const tris = box.faces.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
  const { featureEdges, allEdges } = computeEdges(box.vertices, tris, 20);
  assert.equal(featureEdges.length, 12);
  assert.equal(allEdges.length, 18);
});

/** Minimal GLB writer (one indexed mesh, one node). */
function makeGlb({ positions, indices, node = {}, extensionsUsed = null }) {
  const pad = (b, fill = 0) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4, fill)]);
  const pos = pad(Buffer.from(new Float32Array(positions).buffer));
  const idx = pad(Buffer.from(new Uint16Array(indices).buffer));
  const bin = Buffer.concat([pos, idx]);
  const axis = (k) => positions.filter((_, i) => i % 3 === k);
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, ...node }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: positions.length * 4 },
      { buffer: 0, byteOffset: pos.length, byteLength: indices.length * 2 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3', min: [0, 1, 2].map((k) => Math.min(...axis(k))), max: [0, 1, 2].map((k) => Math.max(...axis(k))) },
      { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' },
    ],
    ...(extensionsUsed ? { extensionsUsed, extensionsRequired: extensionsUsed } : {}),
  };
  const jsonChunk = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const chunk = (type, data) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.writeUInt32LE(type, 4);
    return Buffer.concat([h, data]);
  };
  const body = Buffer.concat([chunk(0x4e4f534a, jsonChunk), chunk(0x004e4942, bin)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + body.length, 8);
  const out = Buffer.concat([header, body]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
}

const CUBE = {
  positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
};

test('GLB: node transforms are applied and the mesh is welded', async () => {
  const glb = makeGlb({ ...CUBE, node: { translation: [2, 0, 0], scale: [0.5, 0.5, 0.5] } });
  const raw = await parseModelFile('kubus.glb', glb);
  assert.equal(raw.format, 'glb');
  assert.equal(raw.meshCount, 1);
  const m = processModel(raw, {});
  assert.equal(m.vertices.length, 8);
  assert.equal(m.faces.length, 12);
  assert.equal(m.edges.length, 12);
  assert.ok(close(m.bounds.min, [2, 0, 0]) && close(m.bounds.max, [2.5, 0.5, 0.5]), JSON.stringify(m.bounds));
});

test('GLB with Draco compression gives a clear Dutch error', async () => {
  const glb = makeGlb({ ...CUBE, extensionsUsed: ['KHR_draco_mesh_compression'] });
  await assert.rejects(parseModelFile('draco.glb', glb), /Draco/);
});

test('unsupported files and empty models are rejected', async () => {
  await assert.rejects(parseModelFile('model.stl', enc('solid x')), /Alleen \.obj, \.glb/);
  await assert.rejects(parseModelFile('leeg.obj', enc('# niets\nv 0 0 0\n')), /geen driehoeken/);
});
