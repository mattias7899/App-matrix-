/**
 * End-to-end test of the complete app in a real browser (Playwright + Chromium):
 *
 *   npm run test:e2e                       (screenshots in a temp folder)
 *   node tests/e2e/app.e2e.mjs --screenshots docs   (high-DPI screenshots for the README)
 *
 * Scenario: a "virtual beamer" with a known position, rotation, focal length and lens shift looks
 * at the default 60 × 40 × 40 cm box. The test projects the box corners with that ground truth,
 * then uses the UI exactly like a person would:
 *   1. hides the corners the beamer cannot see (panel button),
 *   2. selects each anchor with its number key, DRAGS it with the mouse onto the target pixel and
 *      finishes with the ARROW KEYS (1-pixel steps),
 *   3. lets OpenCV solvePnP + the refinement compute the camera and checks it against the truth,
 *   4. exports the Blender script (download) and — when Blender/bpy is available — runs it and
 *      verifies Blender's camera,
 *   5. saves / clears / loads the calibration (localStorage), reloads the page (autosave),
 *   6. Beamer Mode: fullscreen, floating panel, H, and a pixel check that the crosshair of an
 *      anchor lights exactly one projector pixel row and column,
 *   7. uploads an OBJ model, auto-suggests anchors and adds one in pick mode.
 * The app opens in the 2D video mapper; the test first switches to the 3D calibrator with its tab
 * (the 2D mode has its own test: mapper.e2e.mjs).
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../../scripts/serve.mjs';
import { skipWelcome } from './skipWelcome.mjs';
import { lookAtOpenCV, matrixToRodrigues } from '../../src/calibration/rotation.js';
import { mat3 } from '../../src/calibration/linalg.js';
import { projectPoints, cameraCenter } from '../../src/calibration/pinhole.js';
import { boxCorners, boxBounds, BOX_FACES } from '../../src/model/boxModel.js';
import { blenderCameraFromOpenCV, appToBlender } from '../../src/export/cameraConversion.js';
import { DEFAULT_EXPORT_OPTIONS } from '../../src/export/blenderExport.js';
import { rotationBetween } from '../helpers/scenarios.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const shotsArg = argv.includes('--screenshots') ? argv[argv.indexOf('--screenshots') + 1] : null;
const shotDir = shotsArg ? path.resolve(shotsArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-'));
fs.mkdirSync(shotDir, { recursive: true });
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-work-'));
const DSF = shotsArg ? 2 : 1; // high-DPI only for screenshots meant for people

const W = 1920;
const H = 1080;
const BOX = { width: 60, height: 40, depth: 40 }; // = app default

/* ------------------------------------------------------------------ ground truth */
function groundTruth() {
  const f = 1.42 * W; // throw ratio 1.42
  const cx = W / 2;
  const cy = 0.94 * H; // typical beamer lens offset: optical axis near the bottom edge
  const eye = [0.85, 1.25, 2.05]; // right-front, above the box (metres)
  const centre = [0, 0.2, 0];
  const look = lookAtOpenCV(eye, centre, [0, 1, 0]);
  // tilt so the box centre lands in the middle of the image despite the lens shift
  const d = [(W / 2 - cx) / f, (H / 2 - cy) / f, 1];
  const n = Math.hypot(...d);
  const R = mat3.mul(rotationBetween([0, 0, 1], d.map((v) => v / n)), look.R);
  const t = mat3.mulVec(R, eye).map((v) => -v);
  return { fx: f, fy: f, cx, cy, rvec: matrixToRodrigues(R), tvec: t };
}

const GT = groundTruth();
const corners = boxCorners(BOX);
const gtCentre = cameraCenter(GT);
const visible = new Set();
for (const face of BOX_FACES) {
  const [a, b, c] = face.idx.map((i) => corners[i].position);
  const nrm = cross(sub(b, a), sub(c, a));
  if (dot(nrm, sub(gtCentre, a)) > 0) face.idx.forEach((i) => visible.add(corners[i].key));
}
const targets = Object.fromEntries(
  projectPoints(GT, corners.map((c) => c.position)).map(([u, v], i) => [corners[i].key, [Math.floor(u) + 0.5, Math.floor(v) + 0.5]]),
);
for (const key of visible) {
  const [u, v] = targets[key];
  assert.ok(u > 30 && u < W - 30 && v > 30 && v < H - 30, `scenario: corner ${key} outside the image (${u}, ${v})`);
}

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/* ------------------------------------------------------------------ helpers */
const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name}${info ? ` — ${info}` : ''} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`  ✘ ${name}\n    ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 6).join('\n    ')}`);
    throw err;
  }
}

const state = (page) =>
  page.evaluate(() => {
    const { doc, ui } = window.pmc.store;
    return JSON.parse(JSON.stringify({ doc, ui, stale: window.pmc.service.isStale(doc) }));
  });

/** Screen (CSS) position of an anchor: its placement, or its predicted position. */
const anchorScreen = (page, id) =>
  page.evaluate((id) => {
    const { store, actions } = window.pmc;
    const a = store.doc.anchors.find((x) => x.id === id);
    const uv = a.placed ? a.uv : actions.predicted(id);
    const r = document.getElementById('overlay').getBoundingClientRect();
    const { width, height } = store.doc.projector;
    return { x: r.left + (uv[0] * r.width) / width, y: r.top + (uv[1] * r.height) / height };
  }, id);

const projectorToScreen = (page, uv) =>
  page.evaluate((uv) => {
    const r = document.getElementById('overlay').getBoundingClientRect();
    const { width, height } = window.pmc.store.doc.projector;
    return { x: r.left + (uv[0] * r.width) / width, y: r.top + (uv[1] * r.height) / height };
  }, uv);

/** Screenshot without the (transient) toast notifications. */
async function shot(page, name) {
  await page.evaluate(() => (document.getElementById('toasts').innerHTML = ''));
  await page.screenshot({ path: path.join(shotDir, name) });
}

async function pressRepeated(page, key, count) {
  for (let i = 0; i < Math.floor(count / 10); i++) await page.keyboard.press(`Shift+${key}`);
  for (let i = 0; i < count % 10; i++) await page.keyboard.press(key);
}

const waitSolved = (page) =>
  page.waitForFunction(() => {
    const { store, service } = window.pmc;
    const d = store.doc;
    return !!d.solution && d.solution.quality === 'full' && !service.isStale(d) && !store.ui.dragging;
  }, null, { timeout: 15000 });

function findBlenderRunners() {
  const runners = [];
  for (const py of (process.env.BLENDER_PYTHONS || '').split(':').filter(Boolean)) runners.push({ cmd: py, args: (s, e) => [path.join(here, '../blender/verify_export.py'), s, e] });
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['blender'], { encoding: 'utf8' });
  if (which.status === 0) runners.push({ cmd: 'blender', args: (s, e) => ['-b', '--factory-startup', '--python', path.join(here, '../blender/verify_export.py'), '--', s, e] });
  return runners;
}

/* ------------------------------------------------------------------ test */
const { server, url } = await startServer({ port: 0 });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: DSF, acceptDownloads: true });
await skipWelcome(context);
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/GL Driver|favicon/.test(m.text())) consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push(e.message));

let exportedPy = null;
let exitCode = 0;
console.log(`E2E — ${url}  (screenshots: ${shotDir})`);
console.log(`Ground truth: f ${GT.fx.toFixed(1)} px, cy ${GT.cy.toFixed(1)} px, beamer at ${gtCentre.map((v) => v.toFixed(3)).join(', ')} m; visible corners: ${[...visible].join(' ')}`);

try {
  await step('app loads, switch to the 3D calibrator, OpenCV.js becomes ready', async () => {
    await page.goto(url);
    await page.waitForFunction(() => window.pmc && window.pmc.store.ui.cv.status !== 'loading', null, { timeout: 60000 });
    assert.equal(await page.evaluate(() => window.pmc.store.ui.mode), '2d', 'the app opens in the 2D video mapper');
    await page.click('#tab-3d');
    await page.waitForFunction(() => document.body.classList.contains('mode-3d'), null, { timeout: 2000 });
    assert.equal(await page.isVisible('#gl'), true);
    assert.equal(await page.isVisible('#gl2d'), false);
    assert.equal(await page.isVisible('#btn-solve'), true);
    assert.match(await page.title(), /^3D Blender Calibrator/);
    const s = await state(page);
    assert.equal(s.ui.mode, '3d');
    assert.equal(s.ui.cv.status, 'ready', s.ui.cv.message);
    assert.equal(await page.isDisabled('#btn-solve'), false, 'solve button must be enabled once OpenCV is ready');
    assert.equal(s.doc.anchors.length, 8);
    assert.deepEqual(s.doc.projector, { width: W, height: H });
    return s.ui.cv.message;
  });

  await step('hide the corners the beamer cannot see', async () => {
    for (const c of corners) {
      if (!visible.has(c.key)) await page.click(`li[data-id="${c.key}"] button[data-act="hide"]`);
    }
    const s = await state(page);
    assert.equal(s.doc.anchors.filter((a) => a.hidden).length, 8 - visible.size);
    return `${8 - visible.size} hidden`;
  });

  await step('drag every visible anchor onto its target and fine-tune with the arrow keys', async () => {
    let arrowPresses = 0;
    for (const c of corners) {
      if (!visible.has(c.key)) continue;
      await page.focus('#overlay');
      await page.keyboard.press(c.label); // select by number
      const from = await anchorScreen(page, c.key);
      // drop a few pixels off on purpose (like a hand would), then correct with the arrow keys
      const off = [((Number(c.label) * 5) % 9) - 4, ((Number(c.label) * 3) % 7) - 3];
      const to = await projectorToScreen(page, [targets[c.key][0] + off[0], targets[c.key][1] + off[1]]);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
      await page.mouse.move(to.x, to.y, { steps: 6 });
      await page.mouse.up();
      let a = (await state(page)).doc.anchors.find((x) => x.id === c.key);
      assert.ok(a.placed, `${c.key} should be placed after dragging`);
      const du = targets[c.key][0] - a.uv[0];
      const dv = targets[c.key][1] - a.uv[1];
      assert.ok(Math.abs(du) <= 6 && Math.abs(dv) <= 6, `${c.key}: drop too far off (${du}, ${dv})`);
      await pressRepeated(page, du > 0 ? 'ArrowRight' : 'ArrowLeft', Math.abs(du));
      await pressRepeated(page, dv > 0 ? 'ArrowDown' : 'ArrowUp', Math.abs(dv));
      arrowPresses += Math.abs(du) + Math.abs(dv);
      a = (await state(page)).doc.anchors.find((x) => x.id === c.key);
      assert.deepEqual(a.uv, targets[c.key], `${c.key} must sit exactly on its target pixel`);
    }
    return `${visible.size} anchors, ${arrowPresses} arrow-key presses`;
  });

  let solvedCamera;
  await step('calibration matches the ground truth', async () => {
    await waitSolved(page);
    const s = await state(page);
    const sol = s.doc.solution;
    const cam = s.doc.camera;
    solvedCamera = cam;
    const posErr = Math.hypot(...sub(cameraCenter(cam), gtCentre));
    const fErr = Math.abs(cam.fx - GT.fx) / GT.fx;
    const cyErr = Math.abs(cam.cy - GT.cy);
    assert.equal(sol.mode, 'full');
    assert.equal(sol.count, visible.size);
    assert.ok(sol.rms < 0.6, `rms ${sol.rms}`);
    assert.ok(fErr < 0.02, `focal error ${(fErr * 100).toFixed(2)} %`);
    assert.ok(cyErr < 0.03 * H, `cy error ${cyErr.toFixed(1)} px`);
    assert.ok(posErr < 0.025, `position error ${(posErr * 100).toFixed(2)} cm`);
    assert.match(await page.textContent('#results'), /Volledige kalibratie/);
    await shot(page, 'kalibratie-venster.png');
    return `RMS ${sol.rms.toFixed(3)} px, f ${cam.fx.toFixed(1)} px (${(fErr * 100).toFixed(2)} %), cy ${cam.cy.toFixed(1)} px, position error ${(posErr * 1000).toFixed(1)} mm, solver ${sol.poseSource}`;
  });

  await step('export to Blender (.py download)', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-export')]);
    const name = download.suggestedFilename();
    assert.match(name, /^projection_mapping_\d{4}-\d{2}-\d{2}_\d{4}\.py$/);
    exportedPy = path.join(workDir, name);
    await download.saveAs(exportedPy);
    const py = fs.readFileSync(exportedPy, 'utf8');
    assert.match(py, /COLLECTION_NAME = "ProjectionMapping_Setup"/);
    assert.match(py, /import bpy/);
    return `${name} (${(py.length / 1024).toFixed(1)} kB)`;
  });

  await step('run the exported script in Blender', async () => {
    const runners = findBlenderRunners();
    if (!runners.length) return 'skipped — no Blender (set BLENDER_PYTHONS or put blender on the PATH)';
    const s = await state(page);
    const bcam = blenderCameraFromOpenCV(s.doc.camera, W, H, s.doc.export.sensorWidth);
    const pred = projectPoints(s.doc.camera, s.doc.anchors.map((a) => a.position));
    const b = boxBounds(BOX);
    const bmin = appToBlender(b.min);
    const bmax = appToBlender(b.max);
    const expected = {
      collection: DEFAULT_EXPORT_OPTIONS.collectionName,
      object: s.doc.export.objectName,
      camera: s.doc.export.cameraName,
      width: W,
      height: H,
      blenderCamera: bcam,
      anchors: s.doc.anchors.filter((a) => !a.hidden).map((a) => ({ position: a.position, predicted: pred[s.doc.anchors.indexOf(a)].slice(0, 2) })),
      bboxBlender: { min: [0, 1, 2].map((i) => Math.min(bmin[i], bmax[i])), max: [0, 1, 2].map((i) => Math.max(bmin[i], bmax[i])) },
      checkOutwardNormals: true,
      polygons: 6,
      uv: true,
    };
    const expectedPath = path.join(workDir, 'expected.json');
    fs.writeFileSync(expectedPath, JSON.stringify(expected));
    // Blender camera vs. the TRUE beamer position (converted to Blender's Z-up frame)
    const gtBlender = appToBlender(gtCentre);
    const out = [];
    for (const r of runners) {
      const res = spawnSync(r.cmd, r.args(exportedPy, expectedPath), { encoding: 'utf8', timeout: 180000 });
      const line = (res.stdout || '').split('\n').find((l) => l.startsWith('REPORT '));
      assert.ok(line, `no report from ${r.cmd}: ${(res.stderr || '').slice(-1500)}`);
      const rep = JSON.parse(line.slice(7));
      assert.deepEqual(rep.failures, [], `Blender ${rep.blender}: ${rep.failures.join('; ')}`);
      const locErr = Math.hypot(...sub(bcam.location, gtBlender));
      assert.ok(locErr < 0.025, `Blender camera ${(locErr * 100).toFixed(2)} cm from the true beamer position`);
      out.push(`Blender ${rep.blender}: ${rep.worst_world_to_camera_view_px.toExponential(1)} px, lens ${rep.lens_mm.toFixed(2)} mm`);
    }
    return out.join(' · ');
  });

  await step('save, clear and load the calibration (localStorage)', async () => {
    await page.click('#btn-save');
    assert.ok(await page.evaluate(() => !!localStorage.getItem('pmc.saved.v1')));
    await page.waitForFunction(() => !document.getElementById('btn-load').disabled, null, { timeout: 2000 });
    await page.click('#anchors-unplace-all');
    let s = await state(page);
    assert.equal(s.doc.anchors.filter((a) => a.placed).length, 0);
    await page.click('#btn-load');
    await waitSolved(page);
    s = await state(page);
    assert.equal(s.doc.anchors.filter((a) => a.placed).length, visible.size);
    assert.ok(Math.abs(s.doc.camera.fx - solvedCamera.fx) < 1e-6 * solvedCamera.fx);
    return 'restored';
  });

  await step('reload: autosave restores everything', async () => {
    await page.waitForTimeout(600); // autosave debounce
    await page.reload();
    await page.waitForFunction(() => window.pmc && window.pmc.store.ui.cv.status === 'ready', null, { timeout: 60000 });
    const s = await state(page);
    assert.equal(s.doc.anchors.filter((a) => a.placed && !a.hidden).length, visible.size);
    for (const key of visible) assert.deepEqual(s.doc.anchors.find((a) => a.id === key).uv, targets[key]);
    assert.ok(Math.abs(s.doc.camera.fx - solvedCamera.fx) < 1e-6 * solvedCamera.fx);
    return `${visible.size} anchors and camera restored`;
  });

  await step('JSON download round trip', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btn-download')]);
    const file = path.join(workDir, download.suggestedFilename());
    await download.saveAs(file);
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(json.doc.anchors.filter((a) => a.placed).length, visible.size);
    assert.equal(json.mapper && json.mapper.schema, 'projection-mapping-2d', 'the project file holds the 2D mapping as well');
    await page.setInputFiles('#import-file', file);
    await page.waitForFunction(() => /geïmporteerd/.test(document.getElementById('toasts').textContent));
    return download.suggestedFilename();
  });

  await step('Beamer Mode: fullscreen, floating panel, H, 1-pixel crosshair', async () => {
    await page.setViewportSize({ width: W / DSF, height: H / DSF });
    await page.focus('#overlay');
    await page.keyboard.press(corners.find((c) => visible.has(c.key)).label); // select an anchor
    await page.keyboard.press('f');
    await page.waitForFunction(() => window.pmc.store.ui.beamer === true, null, { timeout: 5000 });
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#panel'), false, 'side panel must be hidden');
    assert.equal(await page.isVisible('#floating'), true, 'floating panel must be shown');
    // the frame must cover the screen 1:1 — every projector pixel is one screen pixel
    const frame = await page.evaluate(() => {
      const c = document.getElementById('overlay');
      const r = c.getBoundingClientRect();
      return { w: c.width, h: c.height, left: r.left, top: r.top, gl: [document.getElementById('gl').width, document.getElementById('gl').height] };
    });
    assert.deepEqual([frame.w, frame.h, frame.gl[0], frame.gl[1]], [W, H, W, H], `frame ${JSON.stringify(frame)}`);
    assert.deepEqual([frame.left, frame.top], [0, 0]);
    // pixel check on the overlay: crosshair column lit, neighbouring columns dark
    const s = await state(page);
    const a = s.doc.anchors.find((x) => x.id === s.ui.selectedId);
    const px = await page.evaluate(([u, v]) => {
      const ctx = document.getElementById('overlay').getContext('2d');
      const x = Math.floor(u);
      const y = Math.floor(v);
      const alpha = (dx, dy) => ctx.getImageData(x + dx, y + dy, 1, 1).data[3];
      return { centre: alpha(0, 4), left: alpha(-1, 4), right: alpha(1, 4), up: alpha(4, 0), above: alpha(4, -1), below: alpha(4, 1) };
    }, a.uv);
    assert.ok(px.centre > 200 && px.up > 200, `crosshair not lit ${JSON.stringify(px)}`);
    assert.ok(px.left === 0 && px.right === 0 && px.above === 0 && px.below === 0, `crosshair not 1 px wide ${JSON.stringify(px)}`);
    await shot(page, 'beamer-mode.png');
    await page.keyboard.press('h');
    await page.waitForTimeout(100);
    assert.equal(await page.isVisible('#floating'), false, 'H must hide the floating panel');
    const overlayAlpha = await page.evaluate(() => {
      const c = document.getElementById('overlay');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let m = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
      return m;
    });
    assert.equal(overlayAlpha, 0, 'H must hide every anchor and crosshair (overlay transparent)');
    await shot(page, 'beamer-mode-verborgen.png');
    await page.keyboard.press('h');
    await page.click('#fp-exit');
    await page.waitForFunction(() => window.pmc.store.ui.beamer === false, null, { timeout: 5000 });
    await page.setViewportSize({ width: 1600, height: 900 });
    return `frame ${frame.w}×${frame.h} at (0,0), crosshair alpha ${px.centre} / neighbours 0`;
  });

  await step('upload an OBJ model, suggest anchors, pick a vertex', async () => {
    const obj = houseObj();
    await page.click('#kind-custom');
    await page.setInputFiles('#model-file', { name: 'huisje.obj', mimeType: 'text/plain', buffer: Buffer.from(obj) });
    await page.waitForFunction(() => window.pmc.store.doc.model.kind === 'custom' && !window.pmc.store.ui.modelBusy, null, { timeout: 10000 });
    let s = await state(page);
    const suggested = s.doc.anchors.length;
    assert.ok(suggested >= 6, `suggested ${suggested} anchors`);
    assert.equal(s.doc.model.custom.name, 'huisje.obj');
    // pick mode: click the left end of the roof ridge (−0.4, 0.8, 0) to make it an anchor
    await page.focus('#overlay');
    await page.keyboard.press('p');
    const ridge = await page.evaluate(() => {
      const vs = window.pmc.runtime.current.vertices; // welded: indices differ from the OBJ file
      let index = -1;
      let best = Infinity;
      vs.forEach((p, i) => {
        const d = Math.hypot(p[0] + 0.4, p[1] - 0.8, p[2]);
        if (d < best) [best, index] = [d, i];
      });
      return { index, position: vs[index], distance: best };
    });
    assert.ok(ridge.distance < 1e-6, 'ridge vertex not found in the processed mesh');
    const uv = projectPoints(s.doc.camera, [ridge.position])[0];
    const pt = await projectorToScreen(page, uv);
    await page.mouse.click(pt.x, pt.y);
    s = await state(page);
    await page.keyboard.press('p');
    const anchor = s.doc.anchors.find((a) => a.source === 'vertex' && a.vertexIndex === ridge.index);
    assert.ok(anchor, 'pick mode should create an anchor on the ridge vertex');
    assert.equal(s.ui.selectedId, anchor.id);
    await shot(page, 'eigen-model.png');
    return `${suggested} anchors suggested, ridge vertex picked as anchor ${anchor.label}`;
  });

  await step('standalone build works offline from file://', async () => {
    const dist = path.join(here, '../../dist/projection-mapping-calibrator.html');
    if (!fs.existsSync(dist)) return 'skipped — run `npm run build` first';
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
    await skipWelcome(ctx);
    await ctx.route(/^https?:/, (route) => route.abort()); // no network at all
    const sp = await ctx.newPage();
    const errors = [];
    sp.on('pageerror', (e) => errors.push(e.message));
    await sp.goto(`file://${dist}`);
    await sp.waitForFunction(() => window.pmc && window.pmc.store.ui.cv.status !== 'loading', null, { timeout: 60000 });
    assert.equal(await sp.evaluate(() => window.pmc.store.ui.cv.status), 'ready', 'embedded OpenCV.js must load offline');
    await sp.click('#tab-3d');
    const hidden = corners.filter((c) => !visible.has(c.key)).map((c) => c.key);
    const placed = Object.fromEntries([...visible].map((k) => [k, targets[k]]));
    await sp.evaluate(([hidden, placed]) => {
      const { actions } = window.pmc;
      hidden.forEach((id) => actions.toggleHidden(id));
      for (const [id, uv] of Object.entries(placed)) {
        actions.beginDrag(id);
        actions.dragTo(id, uv);
        actions.endDrag();
      }
    }, [hidden, placed]);
    await waitSolved(sp);
    const cam = await sp.evaluate(() => window.pmc.store.doc.camera);
    const posErr = Math.hypot(...sub(cameraCenter(cam), gtCentre));
    assert.ok(posErr < 0.025, `standalone: position error ${(posErr * 100).toFixed(2)} cm`);
    const [download] = await Promise.all([sp.waitForEvent('download'), sp.click('#btn-export')]);
    assert.match(download.suggestedFilename(), /\.py$/);
    assert.deepEqual(errors, []);
    await ctx.close();
    return `OpenCV embedded, solved offline (position error ${(posErr * 1000).toFixed(1)} mm), .py exported`;
  });

  await step('no errors in the browser console', async () => {
    assert.deepEqual(consoleErrors, []);
  });
} catch {
  exitCode = 1;
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} steps passed. Screenshots: ${shotDir}`);
process.exit(exitCode || failed ? 1 : 0);

/** A small house (box + gable roof) as OBJ text, in metres, Y-up. Vertex 9 (index 8) is a ridge end. */
function houseObj() {
  const v = [
    [-0.4, 0, 0.3], [0.4, 0, 0.3], [0.4, 0, -0.3], [-0.4, 0, -0.3],
    [-0.4, 0.5, 0.3], [0.4, 0.5, 0.3], [0.4, 0.5, -0.3], [-0.4, 0.5, -0.3],
    [-0.4, 0.8, 0], [0.4, 0.8, 0],
  ];
  const f = [
    [1, 4, 3, 2], [1, 2, 6, 5], [3, 4, 8, 7], [4, 1, 5, 9, 8], [2, 3, 7, 10, 6], [5, 6, 10, 9], [7, 8, 9, 10],
  ];
  return `# huisje\n${v.map((p) => `v ${p.join(' ')}`).join('\n')}\n${f.map((x) => `f ${x.join(' ')}`).join('\n')}\n`;
}
