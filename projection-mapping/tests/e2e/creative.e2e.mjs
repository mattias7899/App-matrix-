/**
 * End-to-end test of interactive content part 2 in a real browser (Playwright + Chromium):
 *
 *   node tests/e2e/creative.e2e.mjs                    (part of npm run test:e2e)
 *   node tests/e2e/creative.e2e.mjs --screenshots docs
 *
 *   1. p5.js: choosing "Eigen schets" makes a first sketch; the code editor opens, a sketch that
 *      fills red turns the surface red (it runs in a sandboxed frame); a syntax error is shown
 *      with its line; the tapped(x, y) hook gets a click on the beamer image in play mode,
 *   2. the quiz: a tap on the right answer in play mode scores; own questions via the text field,
 *   3. music: the equalizer switches the microphone on (Chromium's fake device) and draws bars,
 *   4. reload keeps the sketches.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../../scripts/serve.mjs';
import { skipWelcome } from './skipWelcome.mjs';
import { warpOf } from '../../src/mapper/warp.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const shotsArg = argv.includes('--screenshots') ? argv[argv.indexOf('--screenshots') + 1] : null;
const shotDir = shotsArg ? path.resolve(shotsArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-cr-'));
fs.mkdirSync(shotDir, { recursive: true });
const DSF = shotsArg ? 2 : 1;

let passed = 0;
async function step(name, fn) {
  const t0 = Date.now();
  await fn();
  passed++;
  console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
}
const shot = async (page, name) => shotsArg && page.screenshot({ path: path.join(shotDir, `${name}.png`) });

const { server, url } = await startServer({ port: 0 });
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: DSF });
await context.grantPermissions(['camera', 'microphone'], { origin: url.replace(/\/$/, '') });
await skipWelcome(context);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const surface = () => page.evaluate(() => window.pmc.mapper.store.doc.surfaces[0]);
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
const waitFor = async (fn, what, ms = 8000, arg) => {
  const t0 = Date.now();
  for (;;) {
    const v = await page.evaluate(fn, arg);
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await page.waitForTimeout(100);
  }
};
/** Types code into the editor as a user would (replacing everything). */
const setCode = async (code) => {
  await page.$eval(
    '#sk-code',
    (el, code) => {
      el.value = code;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    code,
  );
};

try {
  await page.goto(url);
  await page.waitForFunction(() => window.pmc && window.pmc.mapper);
  const s0 = await surface();
  await page.evaluate((id) => window.pmc.mapper.actions.selectSurface(id, null), s0.id);
  const centre = warpOf(s0).map(0.5, 0.5);

  await step('p5.js: a first sketch is made, the editor runs code on the surface', async () => {
    const options = await page.$$eval('#m-source option', (os) => os.map((o) => o.value));
    for (const id of ['quiz', 'findit', 'spectrum', 'pulse', 'wave', 'p5']) assert.ok(options.includes(`app:${id}`), id);
    await page.selectOption('#m-source', 'app:p5');
    const s = await surface();
    assert.equal(s.app, 'p5');
    const sketches = await page.evaluate(() => window.pmc.mapper.store.doc.sketches);
    assert.equal(sketches.length, 1);
    assert.equal(s.sketchId, sketches[0].id);
    await page.waitForSelector('#m-sketch-row', { state: 'visible' });
    await page.click('#m-edit-sketch');
    await page.waitForSelector('#sketch-editor[open]');
    assert.match(await page.inputValue('#sk-code'), /function tapped/);
    await setCode('function setup() {\n  createCanvas(windowWidth, windowHeight);\n}\n\nfunction draw() {\n  background(255, 0, 0);\n}\n');
    await page.click('#sk-run');
    // the preview and the surface turn red
    await waitFor(() => {
      const g = document.getElementById('sk-preview').getContext('2d');
      const d = g.getImageData(10, 10, 1, 1).data;
      return d[0] > 200 && d[1] < 40;
    }, 'red preview');
    const t0 = Date.now();
    for (;;) {
      const [px] = await sample([centre]);
      if (px[0] > 200 && px[1] < 50 && px[2] < 50) break;
      if (Date.now() - t0 > 8000) throw new Error(`surface not red: ${px}`);
      await page.waitForTimeout(150);
    }
    // the sandbox cannot reach the app
    const frames = await page.$$eval('iframe.sketch-frame', (fs) => fs.map((f) => f.getAttribute('sandbox')));
    assert.ok(frames.length >= 2 && frames.every((x) => x === 'allow-scripts'), frames.join());
  });

  await step('p5.js: an error is shown with its line number', async () => {
    await setCode('function setup() {\n  createCanvas(100, 100);\n}\n\nfunction draw() {\n  background(0);\n  circle(10, 10,;\n}\n');
    await page.click('#sk-run');
    await page.waitForSelector('#sk-error:not([hidden])', { timeout: 8000 });
    const text = await page.textContent('#sk-error');
    assert.match(text, /Regel 7/, text);
    assert.equal(await page.textContent('#sk-gutter b'), '7');
    // runtime error inside draw()
    await setCode('function setup() {\n  createCanvas(100, 100);\n}\nfunction draw() {\n  bestaatNiet();\n}\n');
    await page.click('#sk-run');
    await waitFor(() => /Regel 5/.test(document.getElementById('sk-error').textContent), 'runtime error line');
    await shot(page, 'p5-editor-fout');
  });

  await step('p5.js: tapped(x, y) gets a click on the beamer image in play mode', async () => {
    await setCode(
      'let hit = null;\nfunction setup() {\n  createCanvas(windowWidth, windowHeight);\n}\nfunction tapped(x, y) {\n  hit = { x, y };\n}\nfunction draw() {\n  background(0, 0, 80);\n  if (hit) {\n    fill(0, 255, 0);\n    noStroke();\n    circle(hit.x, hit.y, 60);\n  }\n}\n',
    );
    await page.click('#sk-run');
    await page.waitForSelector('#sk-error', { state: 'hidden' });
    await page.click('#sketch-editor [data-close]');
    await page.click('#m-playmode');
    const spot = warpOf(await surface()).map(0.3, 0.6);
    const [before] = await sample([spot]);
    assert.ok(before[1] < 80, `not green yet: ${before}`);
    const at = await toScreen(spot);
    await page.mouse.click(at.x, at.y);
    const t0 = Date.now();
    for (;;) {
      const [px] = await sample([spot]);
      if (px[1] > 200 && px[0] < 60) break;
      if (Date.now() - t0 > 5000) throw new Error(`no green circle where clicked: ${px}`);
      await page.waitForTimeout(100);
    }
    await shot(page, 'p5-op-vlak');
    await page.keyboard.press('Escape');
  });

  await step('editor: examples, copy and delete; apply to the surface', async () => {
    await page.click('#m-edit-sketch');
    await page.waitForSelector('#sketch-editor[open]');
    await page.selectOption('#sk-example', 'music');
    let list = await page.evaluate(() => window.pmc.mapper.store.doc.sketches.map((k) => k.name));
    assert.deepEqual(list.slice(-1), ['Muziekbalken']);
    await page.waitForTimeout(800);
    await shot(page, 'p5-editor');
    await page.click('#sk-copy');
    list = await page.evaluate(() => window.pmc.mapper.store.doc.sketches.map((k) => k.name));
    assert.equal(list.at(-1), 'Muziekbalken (kopie)');
    page.once('dialog', (d) => d.accept());
    await page.click('#sk-delete');
    await page.waitForFunction(() => window.pmc.mapper.store.doc.sketches.length === 2);
    await page.fill('#sk-name', 'Balken');
    await page.click('#sk-apply');
    const s = await surface();
    const k = await page.evaluate((id) => window.pmc.mapper.store.doc.sketches.find((x) => x.id === id), s.sketchId);
    assert.equal(k.name, 'Balken');
    await page.click('#sketch-editor [data-close]');
    await page.waitForFunction(() => document.querySelectorAll('iframe.sketch-frame').length === 1, null, { timeout: 3000 }); // preview gone, surface stays
  });

  await step('quiz: tapping the right answer in play mode scores', async () => {
    await page.selectOption('#m-source', 'app:quiz');
    await page.waitForFunction(() => document.querySelectorAll('iframe.sketch-frame').length === 0, null, { timeout: 3000 }); // sketch frame removed
    await page.waitForSelector('#m-app-params textarea[data-m-param="custom"]');
    await page.selectOption('#m-app-params [data-m-param="set"]', 'custom');
    await page.fill('#m-app-params textarea[data-m-param="custom"]', 'Welke kleur heeft gras? | groen | rood | blauw');
    const s = await surface();
    assert.equal(s.appParams.quiz.custom, 'Welke kleur heeft gras? | groen | rood | blauw');
    const q = await waitFor(() => {
      const rec = window.pmc.interactive.engine.records.values().next().value;
      return rec && rec.inst.st && rec.inst.st.q && rec.inst.st.q.q === 'Welke kleur heeft gras?' && { ...rec.inst.st.q, boxes: rec.inst.st.boxes, w: rec.w, h: rec.h };
    }, 'own question');
    await page.click('#m-playmode');
    const b = q.boxes[q.correct];
    const spot = warpOf(s).map((b.x + b.w / 2) / q.w, (b.y + b.h / 2) / q.h);
    const at = await toScreen(spot);
    await page.mouse.click(at.x, at.y);
    await waitFor(() => window.pmc.interactive.engine.records.values().next().value.inst.st.score === 1, 'scored');
    await page.waitForTimeout(200);
    await shot(page, 'quiz');
    await page.keyboard.press('Escape');
  });

  await step('music: the equalizer switches the microphone on and draws bars', async () => {
    await page.selectOption('#m-source', 'app:spectrum');
    const s = await surface();
    assert.equal(s.inputs.sound, true, 'music switches sound on');
    await waitFor(() => window.pmc.interactive.hub.sound.status === 'on' || document.querySelector('#sensors[open]'), 'microphone on or its setup');
    if (await page.isVisible('#sensors[open]')) await page.click('#sensors [data-close]');
    await waitFor(() => window.pmc.interactive.hub.sound.status === 'on', 'microphone on');
    await waitFor(() => {
      const rec = window.pmc.interactive.engine.records.values().next().value;
      return rec.inst.bands && Array.from(rec.inst.bands).some((v) => v > 0.05);
    }, 'bands move (fake microphone beeps)');
    await page.waitForTimeout(300);
    await shot(page, 'muziek-equalizer');
  });

  await step('reload keeps the sketches', async () => {
    await page.waitForTimeout(1200); // autosave
    await page.reload();
    await page.waitForFunction(() => window.pmc && window.pmc.mapper);
    const doc = await page.evaluate(() => window.pmc.mapper.store.doc);
    assert.equal(doc.sketches.length, 2);
    assert.ok(doc.sketches.some((k) => k.name === 'Balken'));
    assert.equal(doc.surfaces[0].app, 'spectrum');
  });

  assert.deepEqual(errors, [], `no errors in the page:\n${errors.join('\n')}`);
  console.log(`creative e2e: ${passed} steps passed${shotsArg ? `, screenshots in ${shotDir}` : ''}`);
} finally {
  await browser.close();
  server.close();
  if (!shotsArg) fs.rmSync(shotDir, { recursive: true, force: true });
}
