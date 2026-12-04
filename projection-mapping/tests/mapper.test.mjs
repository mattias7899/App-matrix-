/**
 * 2D video mapper: homography, perspective / mesh warp, tessellation for the GPU and the
 * surface document (run with `npm test`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { squareToQuad, apply, applyHomogeneous, invert3, quadShape, quadToQuad } from '../src/mapper/homography.js';
import {
  createWarp,
  tessellate,
  outlinePolygon,
  pointInPolygon,
  diagonals,
  resampleSurface,
  flattenSurface,
  surfaceCorners,
} from '../src/mapper/warp.js';
import {
  createDefaultMapperDoc,
  makeSurface,
  normalizeMapperDoc,
  duplicateSurface,
  moveLayer,
  removeSurface,
  rescaleMapperDoc,
  setGridSize,
  MAPPER_SCHEMA,
} from '../src/mapper/surfaces.js';

/** Deterministic pseudo-random numbers. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Strong-perspective trapezoid-like quad (TL, TR, BR, BL), convex. */
const PERSPECTIVE_QUAD = [
  [412.5, 180.5],
  [1530.5, 300.5],
  [1390.5, 880.5],
  [560.5, 1000.5],
];

/** A surface (cols × rows) whose points are exactly the homography image of the regular grid. */
function perspectiveGrid(quad, cols, rows, interpolation = 'smooth') {
  const H = squareToQuad(...quad);
  const points = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) points.push(apply(H, c / (cols - 1), r / (rows - 1)));
  return { cols, rows, points, interpolation };
}

const quadSurface = (q) => ({ cols: 2, rows: 2, points: [q[0], q[1], q[3], q[2]], interpolation: 'smooth' });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('homography maps the unit square onto the quad; the centre goes to the diagonal intersection', () => {
  const H = squareToQuad(...PERSPECTIVE_QUAD);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => assert.ok(dist(apply(H, u, v), PERSPECTIVE_QUAD[i]) < 1e-9));
  // intersection of the diagonals TL–BR and TR–BL
  const [p0, p1, p2, p3] = PERSPECTIVE_QUAD;
  const d1 = [p2[0] - p0[0], p2[1] - p0[1]];
  const d2 = [p3[0] - p1[0], p3[1] - p1[1]];
  const t = ((p1[0] - p0[0]) * d2[1] - (p1[1] - p0[1]) * d2[0]) / (d1[0] * d2[1] - d1[1] * d2[0]);
  const X = [p0[0] + t * d1[0], p0[1] + t * d1[1]];
  const centre = apply(H, 0.5, 0.5);
  assert.ok(dist(centre, X) < 1e-9, `${centre} vs ${X}`);
  // what two affinely textured triangles would show instead: the midpoint of a diagonal
  const affine = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
  assert.ok(dist(affine, centre) > 40, 'scenario must have strong perspective');
  // inverse + quad-to-quad
  const Hi = invert3(H);
  const [a, b, w] = applyHomogeneous(Hi, ...centre);
  assert.ok(Math.abs(a / w - 0.5) < 1e-12 && Math.abs(b / w - 0.5) < 1e-12 && w > 0);
  const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const Hq = quadToQuad(square, PERSPECTIVE_QUAD);
  assert.ok(dist(apply(Hq, 0.25, 0.75), apply(H, 0.25, 0.75)) < 1e-9);
});

test('quad shape: convex (both orientations) vs concave, bow-tie and degenerate', () => {
  assert.equal(quadShape(PERSPECTIVE_QUAD).convex, true);
  assert.equal(quadShape([...PERSPECTIVE_QUAD].reverse()).convex, true);
  assert.equal(quadShape([[0, 0], [100, 0], [30, 30], [0, 100]]).convex, false); // concave
  assert.equal(quadShape([[0, 0], [100, 100], [100, 0], [0, 100]]).convex, false); // bow-tie
  assert.equal(quadShape([[0, 0], [50, 0], [100, 0], [0, 100]]).convex, false); // collinear
  assert.equal(squareToQuad([0, 0], [50, 0], [100, 0], [150, 0]), null);
});

test('quad warp is the exact homography; its GPU mesh is 4 homogeneous vertices', () => {
  const s = quadSurface(PERSPECTIVE_QUAD);
  const warp = createWarp(s);
  assert.equal(warp.mode, 'perspective');
  assert.equal(warp.straight, true);
  const H = squareToQuad(...PERSPECTIVE_QUAD);
  const rand = rng(7);
  for (let i = 0; i < 200; i++) {
    const u = rand();
    const v = rand();
    assert.ok(dist(warp.map(u, v), apply(H, u, v)) < 1e-9);
  }
  const mesh = tessellate(warp, s);
  assert.equal(mesh.positions.length, 12);
  assert.equal(mesh.indices.length, 6);
  for (let k = 0; k < 4; k++) {
    const [x, y, w] = mesh.positions.slice(3 * k, 3 * k + 3);
    assert.ok(w > 0);
    assert.ok(dist([x / w, y / w], warp.map(mesh.uvs[2 * k], mesh.uvs[2 * k + 1])) < 1e-3);
  }
  // Inside a triangle the GPU interpolates (x·w, y·w, w) linearly in (u, v): that IS the homography.
  const [a, b, c] = [0, 1, 3].map((k) => [...mesh.positions.slice(3 * k, 3 * k + 3)]);
  const [ua, ub, uc] = [0, 1, 3].map((k) => [mesh.uvs[2 * k], mesh.uvs[2 * k + 1]]);
  // barycentric point in uv space → homogeneous position by linear interpolation
  const l = [0.2, 0.5, 0.3];
  const uv = [0, 1].map((i) => l[0] * ua[i] + l[1] * ub[i] + l[2] * uc[i]);
  const hpos = [0, 1, 2].map((i) => l[0] * a[i] + l[1] * b[i] + l[2] * c[i]);
  assert.ok(dist([hpos[0] / hpos[2], hpos[1] / hpos[2]], apply(H, uv[0], uv[1])) < 1e-3);
});

test('a grid whose inner points follow the perspective is exactly the homography (no bending)', () => {
  const H = squareToQuad(...PERSPECTIVE_QUAD);
  for (const interpolation of ['smooth', 'linear']) {
    for (const [cols, rows] of [[3, 3], [5, 4], [2, 6]]) {
      const s = perspectiveGrid(PERSPECTIVE_QUAD, cols, rows, interpolation);
      const warp = createWarp(s);
      assert.equal(warp.mode, 'perspective');
      const rand = rng(cols * 31 + rows);
      for (let i = 0; i < 300; i++) {
        const u = rand();
        const v = rand();
        const d = dist(warp.map(u, v), apply(H, u, v));
        assert.ok(d < 1e-6, `${interpolation} ${cols}×${rows} at (${u.toFixed(3)}, ${v.toFixed(3)}): ${d} px`);
      }
    }
  }
});

test('mesh warp passes through every control point and is continuous across cells', () => {
  const rand = rng(99);
  for (const interpolation of ['smooth', 'linear']) {
    const s = perspectiveGrid(PERSPECTIVE_QUAD, 4, 3, interpolation);
    s.points = s.points.map(([x, y], k) => ([0, 3, 8, 11].includes(k) ? [x, y] : [x + (rand() - 0.5) * 60, y + (rand() - 0.5) * 60]));
    const warp = createWarp(s);
    assert.equal(warp.mode, 'perspective');
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) assert.ok(dist(warp.map(c / 3, r / 2), s.points[r * 4 + c]) < 1e-6, `${interpolation} point ${r},${c}`);
    }
    for (const u of [1 / 3, 2 / 3]) {
      for (const v of [0.1, 0.5, 0.9]) assert.ok(dist(warp.map(u - 1e-9, v), warp.map(u + 1e-9, v)) < 1e-4);
    }
    // the GPU mesh reproduces the warp at its vertices, with w > 0 everywhere
    const mesh = tessellate(warp, s);
    assert.ok(mesh.segU >= 12 && mesh.segV >= 8);
    const nVert = mesh.positions.length / 3;
    for (let k = 0; k < nVert; k += 7) {
      const [x, y, w] = mesh.positions.slice(3 * k, 3 * k + 3);
      assert.ok(w > 0);
      assert.ok(dist([x / w, y / w], warp.map(mesh.uvs[2 * k], mesh.uvs[2 * k + 1])) < 1e-2);
    }
    assert.ok(Math.max(...mesh.indices) < nVert);
  }
});

test('non-convex corners fall back to flat interpolation and are flagged', () => {
  const s = quadSurface([[100.5, 100.5], [900.5, 100.5], [300.5, 300.5], [100.5, 800.5]]);
  const warp = createWarp(s);
  assert.equal(warp.convex, false);
  assert.equal(warp.mode, 'flat');
  assert.ok(dist(warp.map(1, 1), [300.5, 300.5]) < 1e-9);
  assert.ok(dist(warp.map(0.5, 0), [500.5, 100.5]) < 1e-9);
});

test('re-sampling keeps the shape; flattening removes the bending', () => {
  const quad = quadSurface(PERSPECTIVE_QUAD);
  const H = squareToQuad(...PERSPECTIVE_QUAD);
  const grid = resampleSurface(quad, 4, 3);
  assert.equal(grid.points.length, 12);
  assert.deepEqual(surfaceCorners(grid), surfaceCorners(quad));
  const w = createWarp(grid);
  const rand = rng(3);
  for (let i = 0; i < 100; i++) {
    const u = rand();
    const v = rand();
    assert.ok(dist(w.map(u, v), apply(H, u, v)) < 0.75, 'pixel-centre snapping only');
  }
  const bent = { ...grid, points: grid.points.map(([x, y], k) => (k === 5 ? [x + 40, y - 25] : [x, y])) };
  const flat = flattenSurface(bent);
  flat.points.forEach((p, k) => assert.ok(dist(p, grid.points[k]) < 1e-9));
  // grid size via the document helper (clamped, shape kept)
  const g5 = setGridSize(quad, 5, 99);
  assert.equal(g5.cols, 5);
  assert.equal(g5.rows, 12);
});

test('outline, diagonals and hit testing', () => {
  const s = quadSurface(PERSPECTIVE_QUAD);
  const warp = createWarp(s);
  const poly = outlinePolygon(warp, s);
  assert.equal(poly.length, 4);
  assert.ok(pointInPolygon(warp.map(0.5, 0.5), poly));
  assert.ok(pointInPolygon(warp.map(0.02, 0.97), poly));
  assert.ok(!pointInPolygon([10, 10], poly));
  const [d1, d2] = diagonals(warp);
  assert.equal(d1.length, 2);
  assert.ok(dist(d1[0], PERSPECTIVE_QUAD[0]) < 1e-9 && dist(d2[1], PERSPECTIVE_QUAD[3]) < 1e-9);
  const grid = createWarp(perspectiveGrid(PERSPECTIVE_QUAD, 3, 3));
  assert.ok(outlinePolygon(grid, { cols: 3, rows: 3 }).length > 4);
});

test('mapper document: defaults, validation, layers, duplicate, delete, rescale', () => {
  const doc = createDefaultMapperDoc({ width: 1920, height: 1080 });
  assert.equal(doc.schema, MAPPER_SCHEMA);
  assert.equal(doc.surfaces.length, 1);
  const s1 = doc.surfaces[0];
  assert.equal(s1.cols, 2);
  assert.ok(s1.points.every(([x, y]) => x % 1 === 0.5 && y % 1 === 0.5), 'points on pixel centres');

  const grid = makeSurface(doc, { cols: 3, rows: 3 });
  doc.surfaces.push(grid);
  doc.media.push({ id: 'm1', name: 'clip.webm', kind: 'video', mime: 'video/webm', size: 10, width: 64, height: 48, duration: 2, muted: true });
  grid.source = 'media';
  grid.mediaId = 'm1';
  const copy = duplicateSurface(doc, grid.id);
  assert.deepEqual(doc.surfaces.map((s) => s.id), ['s1', 's2', 's3']);
  assert.equal(copy.mediaId, 'm1');
  assert.ok(moveLayer(doc, 's3', -1));
  assert.deepEqual(doc.surfaces.map((s) => s.id), ['s1', 's3', 's2']);
  assert.equal(moveLayer(doc, 's1', -1), false);

  // JSON round trip is lossless
  const back = normalizeMapperDoc(JSON.parse(JSON.stringify(doc)));
  assert.deepEqual(back, doc);

  // invalid entries are dropped, unknown fields ignored
  const messy = JSON.parse(JSON.stringify(doc));
  messy.surfaces.push({ id: 'bad', cols: 3, rows: 3, points: [[0, 0]] }, null, { cols: 2, rows: 2, points: [[0, 0], [1, 0], [0, 1], ['x', 1]] });
  messy.surfaces[0].evil = '<script>';
  messy.surfaces[0].opacity = 7;
  messy.media.push({ id: 'unused', name: 'x.png', kind: 'image' });
  const clean = normalizeMapperDoc(messy);
  assert.equal(clean.surfaces.length, 3);
  assert.equal(clean.surfaces[0].evil, undefined);
  assert.equal(clean.surfaces[0].opacity, 1);
  assert.deepEqual(clean.media.map((m) => m.id), ['m1']);
  assert.throws(() => normalizeMapperDoc({ schema: 'something-else', surfaces: [] }), /2D-mapping/);
  assert.throws(() => normalizeMapperDoc(null));

  // deleting the last user of a media file drops its entry
  removeSurface(doc, 's2');
  assert.deepEqual(doc.media.map((m) => m.id), ['m1']);
  removeSurface(doc, 's3');
  assert.deepEqual(doc.media, []);

  // rescale 1920×1080 → 1280×720: pixel centres stay centres, pixel corners stay corners
  const r = createDefaultMapperDoc({ width: 1920, height: 1080 });
  r.surfaces[0].points = [[0, 0], [1920, 0], [0, 1080], [960.5, 540.5]];
  assert.ok(rescaleMapperDoc(r, 1280, 720));
  assert.deepEqual(r.surfaces[0].points, [[0, 0], [1280, 0], [0, 720], [640.5, 360.5]]);
  assert.deepEqual(r.projector, { width: 1280, height: 720 });
  assert.equal(rescaleMapperDoc(r, 1280, 720), false);
});
