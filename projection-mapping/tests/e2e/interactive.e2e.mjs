/**
 * End-to-end test of the interactive content in a real browser (Playwright + Chromium):
 *
 *   node tests/e2e/interactive.e2e.mjs                    (part of npm run test:e2e)
 *   node tests/e2e/interactive.e2e.mjs --screenshots docs
 *
 *   1. a surface gets interactive content from the "Beeld" menu; the settings are built from the
 *      app, a slider changes the document (one undo step),
 *   2. play mode (I): a mouse press on the beamer image makes stardust exactly there; the
 *      handles are hidden and dragging no longer moves the surface,
 *   3. the webcam: a simulated camera (a canvas the test paints) — switching it on opens the
 *      sensor window; "Hoeken automatisch zoeken" projects white / black and must find the beamer
 *      image where the simulated camera "sees" it; a person moving in the camera picture
 *      must light up the activity of the right spot of the surface,
 *   4. the microphone (Chromium's fake device) starts,
 *   5. the depth camera: depth_bridge.py --camera simulate, connected over WebSocket,
 *   6. reload keeps everything (autosave).
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../../scripts/serve.mjs';
import { skipWelcome } from './skipWelcome.mjs';
import { warpOf } from '../../src/mapper/warp.js';
import { apply } from '../../src/mapper/homography.js';
import { sensorHomography } from '../../src/interactive/mapping.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const shotsArg = argv.includes('--screenshots') ? argv[argv.indexOf('--screenshots') + 1] : null;
const shotDir = shotsArg ? path.resolve(shotsArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-ia-'));
fs.mkdirSync(shotDir, { recursive: true });
const DSF = shotsArg ? 2 : 1;

// where the simulated camera "sees" the beamer image (fractions of the camera picture)
const SEEN = [
  [0.18, 0.14],
  [0.86, 0.2],
  [0.8, 0.86],
  [0.14, 0.8],
];

let passed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  passed++;
  console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
}
const shot = async (page, name) => shotsArg && page.screenshot({ path: path.join(shotDir, `${name}.png`) });

/** Simulated webcam: a canvas stream the page paints, seen through getUserMedia. */
function fakeCamera(seen) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 240;
  const g = c.getContext('2d');
  const cam = { person: null, t: 0 };
  window.__fakeCam = cam;
  const draw = () => {
    cam.t++;
    g.fillStyle = '#202020';
    g.fillRect(0, 0, 320, 240);
    const flash = document.getElementById('calib-flash');
    if (flash && !flash.hidden && !flash.classList.contains('black')) {
      g.fillStyle = '#f0f0f0';
      g.beginPath();
      seen.forEach(([x, y], i) => (i ? g.lineTo(x * 320, y * 240) : g.moveTo(x * 320, y * 240)));
      g.closePath();
      g.fill();
    }
    if (cam.person) {
      // a person that sways a little, so "movement" sees it
      const [x, y] = cam.person;
      g.fillStyle = '#e0e0e0';
      g.beginPath();
      g.arc(x * 320 + Math.sin(cam.t / 2) * 6, y * 240, 14, 0, Math.PI * 2);
      g.fill();
    }
    requestAnimationFrame(draw);
  };
  draw();
  const stream = c.captureStream(30);
  const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (constraints && constraints.video) return stream;
    return real(constraints);
  };
}

const hasPython = spawnSync('python3', ['--version']).status === 0;
const { server, url } = await startServer({ port: 0 });
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: DSF });
await context.grantPermissions(['camera', 'microphone'], { origin: url.replace(/\/$/, '') });
await skipWelcome(context);
await context.addInitScript(fakeCamera, SEEN);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let bridge = null;

const sample = (pts) =>
  page.evaluate(async (pts) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const { renderer, store } = window.pmc.mapper;
    const k = document.getElementById('gl2d').width / store.doc.projector.width;
    return renderer.samplePixels(pts.map(([x, y]) => [x * k, y * k]));
  }, pts);
const toScreen = (p) =>
  page.evaluate(([x, y]) => {
    const r = document.getElementById('overlay').getBoundingClientRect();
    const { width, height } = window.pmc.mapper.store.doc.projector;
    return { x: r.left + (x * r.width) / width, y: r.top + (y * r.height) / height };
  }, p);
const surface = () => page.evaluate(() => window.pmc.mapper.store.doc.surfaces[0]);
const waitFor = async (fn, what, ms = 8000) => {
  const t0 = Date.now();
  for (;;) {
    const v = await page.evaluate(fn);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await page.waitForTimeout(100);
  }
};

try {
  await page.goto(url);
  await page.waitForFunction(() => window.pmc && window.pmc.mapper);

  await step('interactive content from the Beeld menu, settings built from the app', async () => {
    const s0 = await surface();
    await page.evaluate((id) => window.pmc.mapper.actions.selectSurface(id, null), s0.id);
    const options = await page.$$eval('#m-source option', (os) => os.map((o) => o.value));
    for (const id of ['water', 'leaves', 'fish', 'stardust', 'balloons', 'fireflies']) assert.ok(options.includes(`app:${id}`), id);
    await page.selectOption('#m-source', 'app:balloons');
    const s = await surface();
    assert.equal(s.source, 'interactive');
    assert.equal(s.app, 'balloons');
    await page.waitForSelector('#m-interactive', { state: 'visible', timeout: 3000 });
    assert.ok(!(await page.isVisible('[data-m-crop="x"]')), 'no crop for live content');
    assert.match(await page.textContent('#m-app-desc'), /Ballonnen|ballonnen/);
    assert.equal(await page.$$eval('#m-app-params [data-m-param]', (e) => e.length), 4);
    assert.equal(await page.textContent('#m-restart-app'), '↺ Nieuwe ronde');
    // the sky of the game is on the surface (a corner without balloons)
    const [x0, y0] = s.points[0];
    const [px] = await sample([[x0 + 6, y0 + 40]]);
    assert.ok(px[2] > 180 && px[0] < 160, `sky blue: ${px}`);
    // a slider: the document follows, one undo step
    const before = s.appParams.balloons ? s.appParams.balloons.seconds : 60;
    await page.$eval('#m-app-params [data-m-param="seconds"]', (el) => {
      el.value = '30';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.value = '20';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal((await surface()).appParams.balloons.seconds, 20);
    await page.keyboard.press('Control+z');
    const back = (await surface()).appParams.balloons;
    assert.equal(back ? back.seconds : 60, before);
    await page.$eval('#m-interactive', (el) => el.scrollIntoView({ block: 'center' }));
    await shot(page, 'interactief-paneel');
  });

  await step('play mode: a press makes stardust right there, the surface does not move', async () => {
    await page.selectOption('#m-source', 'app:stardust');
    await page.click('#m-playmode');
    assert.equal(await page.evaluate(() => window.pmc.mapper.store.ui.play), true);
    const s = await surface();
    const c = warpOf(s).map(0.5, 0.5);
    const ring = [-14, 0, 14].flatMap((dx) => [-14, 0, 14].map((dy) => [c[0] + dx, c[1] + dy]));
    const dark = Math.max(...(await sample(ring)).map((p) => p[0] + p[1] + p[2]));
    const at = await toScreen(c);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(at.x + 20, at.y + 10, { steps: 5 });
    await page.mouse.move(at.x, at.y, { steps: 5 });
    const lit = Math.max(...(await sample(ring)).map((p) => p[0] + p[1] + p[2]));
    await page.mouse.up();
    assert.ok(lit > dark + 150, `stardust where pressed: ${dark} → ${lit}`);
    assert.deepEqual((await surface()).points, s.points, 'nothing was dragged');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.pmc.mapper.store.ui.play), false);
  });

  await step('webcam: switching it on opens the sensor window; corners found automatically', async () => {
    await page.selectOption('#m-source', 'app:fireflies');
    await page.check('[data-m-input="camera"]');
    await page.waitForSelector('#sensors[open]');
    await waitFor(() => window.pmc.interactive.hub.camera.status === 'on', 'camera on');
    await page.click('#cam-auto');
    await waitFor(() => !!window.pmc.mapper.store.doc.sensors.camera.corners && document.getElementById('sensors').open, 'auto corners', 12000);
    const corners = await page.evaluate(() => window.pmc.mapper.store.doc.sensors.camera.corners);
    corners.forEach(([x, y], i) => {
      assert.ok(Math.abs(x - SEEN[i][0]) < 0.02 && Math.abs(y - SEEN[i][1]) < 0.02, `corner ${i + 1}: ${x.toFixed(3)}, ${y.toFixed(3)} vs ${SEEN[i]}`);
    });
    assert.match(await page.textContent('[data-sensor-status="camera"]'), /Hoeken ingesteld/);
    await page.waitForTimeout(400);
    await shot(page, 'sensoren-webcam-hoeken');
  });

  await step('webcam: a person moving in the camera picture lights up that spot of the surface', async () => {
    await page.click('#sensors [data-close]');
    const s = await surface();
    const corners = await page.evaluate(() => window.pmc.mapper.store.doc.sensors.camera.corners);
    const { width: W, height: H } = await page.evaluate(() => window.pmc.mapper.store.doc.projector);
    const [X, Y] = warpOf(s).map(0.3, 0.6);
    const seenAt = apply(sensorHomography(corners), X / W, Y / H);
    await page.evaluate((p) => (window.__fakeCam.person = p), seenAt);
    const value = await waitFor(
      () => {
        const rec = window.pmc.interactive.engine.records.get(window.pmc.mapper.store.doc.surfaces[0].id);
        const v = rec.act.at(0.3 * rec.w, 0.6 * rec.h);
        const far = rec.act.at(0.8 * rec.w, 0.2 * rec.h);
        return v > 0.4 && far === 0 ? v : 0;
      },
      'activity at the person',
    );
    assert.ok(value > 0.4);
    assert.match(await page.textContent('[data-input-state="camera"]'), /werkt/);
    await page.evaluate(() => (window.__fakeCam.person = null));
  });

  await step('microphone starts (fake device)', async () => {
    await page.check('[data-m-input="sound"]');
    await waitFor(() => window.pmc.interactive.hub.sound.status === 'on', 'microphone on');
    if (await page.isVisible('#sensors[open]')) await page.click('#sensors [data-close]');
    await page.uncheck('[data-m-input="sound"]');
    await waitFor(() => window.pmc.interactive.hub.sound.status === 'off', 'microphone off again');
  });

  if (hasPython) {
    await step('depth camera through depth_bridge.py (simulated): connects and sees people', async () => {
      const port = 18900 + Math.floor(Math.random() * 500);
      bridge = spawn('python3', [path.join(here, '../../tools/depth-bridge/depth_bridge.py'), '--camera', 'simulate', '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
      await new Promise((res) => bridge.stdout.on('data', (d) => String(d).includes('ws://') && res()));
      await page.evaluate((u) => window.pmc.mapper.actions.setSensors('depth', { url: u }), `ws://127.0.0.1:${port}`);
      await page.check('[data-m-input="depth"]');
      await page.waitForSelector('#sensors[open]');
      assert.equal(await page.getAttribute('[data-sensor-tab="depth"]', 'aria-selected'), 'true');
      await waitFor(() => window.pmc.interactive.hub.depth.status === 'on' && window.pmc.interactive.hub.depth.frame, 'depth frames');
      await waitFor(() => {
        const m = window.pmc.interactive.hub.depth.map;
        return m && m.data.some((v) => v > 0.5);
      }, 'someone above the floor');
      assert.match(await page.textContent('[data-sensor-status="depth"]'), /Simulatie|Werkt/);
      await page.waitForTimeout(300);
      await shot(page, 'sensoren-diepte');
      await page.click('#sensors [data-close]');
      await page.uncheck('[data-m-input="depth"]');
    });
  } else console.log('  - depth camera skipped (python3 not found)');

  await step('reload keeps the interactive surface and the sensor settings', async () => {
    await page.waitForTimeout(1200); // autosave
    await page.reload();
    await page.waitForFunction(() => window.pmc && window.pmc.mapper);
    const s = await surface();
    assert.equal(s.source, 'interactive');
    assert.equal(s.app, 'fireflies');
    assert.equal(s.inputs.camera, true);
    assert.ok(await page.evaluate(() => !!window.pmc.mapper.store.doc.sensors.camera.corners));
    await waitFor(() => window.pmc.interactive.hub.camera.status === 'on', 'camera starts again by itself');
  });

  assert.deepEqual(errors, [], `no errors in the page:\n${errors.join('\n')}`);
  console.log(`interactive e2e: ${passed} steps passed${shotsArg ? `, screenshots in ${shotDir}` : ''}`);
} finally {
  if (bridge) bridge.kill();
  await browser.close();
  server.close();
  if (!shotsArg) fs.rmSync(shotDir, { recursive: true, force: true });
}
