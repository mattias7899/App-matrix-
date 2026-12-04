/**
 * End-to-end check of the Blender export (run: npm run test:blender).
 *
 * 1. builds synthetic beamer scenarios, solves them with the real calibration engine (OpenCV.js);
 * 2. generates the Blender script exactly like the app does;
 * 3. runs it in real Blender (bpy) and verifies — with Blender's own camera maths — that every
 *    anchor lands on the same pixel as in the web app, plus geometry/idempotency checks;
 * 4. 2D video mapper: builds a 2D export (mapperCase.mjs), lets Blender build and render it and
 *    compares the beamer image with the colours the app shows at witness points (pictures with
 *    crop / mirror / rotation, bent grid, soft edge, transparency, hidden surface, looping video).
 *
 * Blender interpreters: set BLENDER_PYTHONS to a ':'-separated list of Python executables that
 * can `import bpy` (pip install bpy), and/or have `blender` on the PATH (runs with -b --python).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadOpenCvNode } from '../helpers/opencv-node.mjs';
import { makeScenario, perturb } from '../helpers/scenarios.mjs';
import { OpenCvBridge } from '../../src/calibration/opencvBridge.js';
import { calibrate } from '../../src/calibration/solver.js';
import { projectPoints } from '../../src/calibration/pinhole.js';
import { boxMesh, boxBounds } from '../../src/model/boxModel.js';
import { generateBlenderScript, DEFAULT_EXPORT_OPTIONS } from '../../src/export/blenderExport.js';
import { blenderCameraFromOpenCV, appToBlender } from '../../src/export/cameraConversion.js';
import { buildMapperCase } from './mapperCase.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-blender-'));
const bridge = new OpenCvBridge(await loadOpenCvNode());

/** A convex "house" (box + gable roof), triangulated like an OBJ/GLB import would be. */
function houseMesh() {
  const w = 0.8;
  const d = 0.6;
  const h = 0.5;
  const ridge = 0.8;
  const v = [
    [-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, 0, -d / 2], [-w / 2, 0, -d / 2],
    [-w / 2, h, d / 2], [w / 2, h, d / 2], [w / 2, h, -d / 2], [-w / 2, h, -d / 2],
    [-w / 2, ridge, 0], [w / 2, ridge, 0],
  ];
  let tris = [
    [0, 3, 2], [0, 2, 1], // floor
    [0, 1, 5], [0, 5, 4], // front
    [2, 3, 7], [2, 7, 6], // back
    [3, 0, 4], [3, 4, 8], [3, 8, 7], // left gable
    [1, 2, 6], [1, 6, 9], [1, 9, 5], // right gable
    [4, 5, 9], [4, 9, 8], // roof front
    [6, 7, 8], [6, 8, 9], // roof back
  ];
  const c = [0, ridge / 2, 0];
  tris = tris.map((t) => {
    const [a, b, e] = t.map((i) => v[i]);
    const n = cross(sub(b, a), sub(e, a));
    const m = [(a[0] + b[0] + e[0]) / 3 - c[0], (a[1] + b[1] + e[1]) / 3 - c[1], (a[2] + b[2] + e[2]) / 3 - c[2]];
    return n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0 ? t : [t[0], t[2], t[1]];
  });
  return { vertices: v, faces: tris, bounds: { min: [-w / 2, 0, -d / 2], max: [w / 2, ridge, d / 2] } };
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function buildCase(name, { seed, shift, kind, clearScene, noise }) {
  const sc = makeScenario(seed, { shift });
  let mesh;
  let objectPoints;
  let bounds;
  if (kind === 'box') {
    const m = boxMesh(sc.box);
    mesh = { kind: 'box', vertices: m.vertices, faces: m.faces };
    objectPoints = sc.corners;
    bounds = boxBounds(sc.box);
  } else {
    const h = houseMesh();
    mesh = { kind: 'custom', vertices: h.vertices, faces: h.faces };
    objectPoints = h.vertices;
    bounds = h.bounds;
  }
  const gtPixels = projectPoints(sc.camera, objectPoints).map(([u, v]) => [u, v]);
  const placed = perturb(gtPixels, seed, noise, true);
  const res = calibrate(bridge, {
    objectPoints,
    imagePoints: placed,
    imageSize: { width: sc.width, height: sc.height },
    options: { principalPoint: shift },
  });
  if (!res.ok) throw new Error(`${name}: calibration failed (${res.reason})`);
  const predicted = projectPoints(res.camera, objectPoints).map(([u, v]) => [u, v]);
  const anchors = objectPoints.map((p, i) => ({ label: String(i + 1), name: `p${i + 1}`, position: p, predicted: predicted[i], placed: placed[i] }));
  const options = { ...DEFAULT_EXPORT_OPTIONS, clearScene };
  const script = generateBlenderScript({
    camera: res.camera,
    projector: { width: sc.width, height: sc.height },
    mesh,
    anchors,
    calibration: { rms: res.rms, maxError: res.maxError, mode: res.mode, anchorsUsed: anchors.length },
    options,
  });
  const bmin = appToBlender(bounds.min);
  const bmax = appToBlender(bounds.max);
  const expected = {
    collection: options.collectionName,
    object: options.objectName,
    camera: options.cameraName,
    width: sc.width,
    height: sc.height,
    blenderCamera: blenderCameraFromOpenCV(res.camera, sc.width, sc.height, options.sensorWidth),
    anchors: anchors.map((a) => ({ position: a.position, predicted: a.predicted })),
    bboxBlender: { min: [0, 1, 2].map((i) => Math.min(bmin[i], bmax[i])), max: [0, 1, 2].map((i) => Math.max(bmin[i], bmax[i])) },
    checkOutwardNormals: true,
    ...(kind === 'box' ? { polygons: 6, uv: true } : {}),
  };
  const scriptPath = path.join(outDir, `${name}.py`);
  const expectedPath = path.join(outDir, `${name}.json`);
  fs.writeFileSync(scriptPath, script);
  fs.writeFileSync(expectedPath, JSON.stringify(expected, null, 2));
  return { name, scriptPath, expectedPath, rms: res.rms, cy: res.camera.cy };
}

const cases = [
  buildCase('box_vertical_shift', { seed: 7, shift: 'vertical', kind: 'box', clearScene: false, noise: 0.4 }),
  buildCase('box_free_shift_clear', { seed: 12, shift: 'free', kind: 'box', clearScene: true, noise: 0.4 }),
  buildCase('house_custom_mesh', { seed: 5, shift: 'vertical', kind: 'custom', clearScene: false, noise: 0.3 }),
];

const runners = [];
for (const py of (process.env.BLENDER_PYTHONS || '').split(':').filter(Boolean)) {
  runners.push({ label: py, cmd: py, args: (s, e, v = 'verify_export.py') => [path.join(here, v), s, e] });
}
const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['blender'], { encoding: 'utf8' });
if (which.status === 0) {
  runners.push({ label: 'blender', cmd: 'blender', args: (s, e, v = 'verify_export.py') => ['-b', '--factory-startup', '--python', path.join(here, v), '--', s, e] });
}
if (!runners.length) {
  console.error('No Blender found: set BLENDER_PYTHONS or put `blender` on the PATH.');
  process.exit(2);
}

let failed = 0;
for (const runner of runners) {
  for (const c of cases) {
    const r = spawnSync(runner.cmd, runner.args(c.scriptPath, c.expectedPath), { encoding: 'utf8', timeout: 180000 });
    const reportLine = (r.stdout || '').split('\n').find((l) => l.startsWith('REPORT '));
    const report = reportLine ? JSON.parse(reportLine.slice(7)) : null;
    const ok = r.status === 0 && report && report.failures.length === 0;
    if (!ok) failed++;
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  Blender ${report ? report.blender : '?'}  ${c.name.padEnd(22)}` +
        (report
          ? `  max deviation ${report.worst_world_to_camera_view_px.toExponential(2)} px (view) / ${report.worst_calc_matrix_px.toExponential(2)} px (matrix)` +
            `  lens ${report.lens_mm.toFixed(3)} mm  shift ${report.shift.map((s) => s.toFixed(4)).join('/')}  polys ${report.polygons}`
          : ''),
    );
    if (!ok) {
      console.log(report ? report.failures : '', (r.stderr || '').slice(-3000), (r.stdout || '').slice(-3000));
    }
  }
}
const mapperCase = buildMapperCase(outDir);
for (const runner of runners) {
  const c = mapperCase;
  const r = spawnSync(runner.cmd, runner.args(c.dir, c.expectedPath, 'verify_mapper_export.py'), { encoding: 'utf8', timeout: 600000 });
  const reportLine = (r.stdout || '').split('\n').find((l) => l.startsWith('REPORT '));
  const report = reportLine ? JSON.parse(reportLine.slice(7)) : null;
  const ok = r.status === 0 && report && report.failures.length === 0;
  if (!ok) failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  Blender ${report ? report.blender : '?'}  ${c.name.padEnd(22)}` +
      (report ? `  ${report.witnesses} witness pixels in frames ${report.frames.join(',')}, largest accepted difference ${report.worst_ok_difference}/255, camera ${report.camera_error_px.toExponential(1)} px` : ''),
  );
  if (!ok) console.log(report ? report.failures : '', (r.stderr || '').slice(-3000), (r.stdout || '').slice(-3000));
}
console.log(`\nScripts and expectations: ${outDir}`);
process.exit(failed ? 1 : 0);
