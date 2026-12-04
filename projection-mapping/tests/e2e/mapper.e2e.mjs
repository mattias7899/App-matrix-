/**
 * End-to-end test of the 2D video mapper (mode 1) in a real browser (Playwright + Chromium):
 *
 *   npm run test:e2e                                   (runs the 3D test, then this one)
 *   node tests/e2e/mapper.e2e.mjs --screenshots docs   (high-DPI screenshots for the README)
 *
 * Everything is done the way a person would do it, and the projected picture is checked pixel by
 * pixel:
 *   1. the app opens in the 2D mode: a starter quad on a pure black (#000) background,
 *   2. corner pinning: the four corners are DRAGGED with the mouse and finished with the ARROW
 *      KEYS (1 px, Shift = 10 px); dragging inside the quad moves all of it, Ctrl+Z undoes that,
 *   3. a PNG with four coloured quadrants goes onto the quad. The projected pixels must follow
 *      the exact homography, including points where an affine (two-triangle) mapping would show
 *      a different colour, whichever diagonal it splits along,
 *   4. a 3×3 grid: the centre point is dragged and the picture's centre follows it (mesh warp);
 *      "Recht trekken" (flatten) and undo,
 *   5. duplicate, layer order (checked in the pixels), delete, undo, Delete key,
 *   6. two WebM videos (recorded in the page with MediaRecorder): loop, muted, playing, new
 *      frames, pause / play all, synchronous restart, sound toggle, paused in the 3D mode,
 *   7. Beamer Mode: 1:1 frame, floating panel with the 2D tab, 1-pixel crosshair. H hides every
 *      handle (overlay completely transparent); the mouse then no longer edits, the arrow keys do,
 *   8. export: the template PNG (outline, corner numbers over the projected picture), the After
 *      Effects and the Blender package (ZIP: script, media byte for byte, template, beamer image).
 *      The After Effects script runs in a mock After Effects and must put every surface where the
 *      app does; with BLENDER_PYTHONS set, Blender renders the package and must show the same
 *      picture as the browser,
 *   9. save / load (localStorage), project JSON download + import, reload (autosave, and the
 *      media from IndexedDB),
 *  10. the standalone build from file:// without network.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../../scripts/serve.mjs';
import { skipWelcome } from './skipWelcome.mjs';
import { squareToQuad, apply, invert3 } from '../../src/mapper/homography.js';
import { warpOf, outlinePolygon, gridLines, pointInPolygon } from '../../src/mapper/warp.js';
import { templateColor } from '../../src/mapper/templateImage.js';
import { planMapperExport, TEMPLATE_FILE, REFERENCE_FILE } from '../../src/export/mapperExportPlan.js';
import { afterEffectsData, AE_SCRIPT_NAME } from '../../src/export/afterEffectsExport.js';
import { blenderData, BLENDER_SCRIPT_NAME } from '../../src/export/blenderMapperExport.js';
import { quadrantPng, quadrantOf, decodePng } from '../helpers/png.mjs';
import { readZip } from '../helpers/zipRead.mjs';
import { runAfterEffectsScript, contentToBeamer, findItem } from '../helpers/aeMock.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const shotsArg = argv.includes('--screenshots') ? argv[argv.indexOf('--screenshots') + 1] : null;
const shotDir = shotsArg ? path.resolve(shotsArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-2d-'));
fs.mkdirSync(shotDir, { recursive: true });
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-2d-work-'));
const DSF = shotsArg ? 2 : 1; // high-DPI only for screenshots meant for people

const W = 1920;
const H = 1080;

/* ------------------------------------------------------------------ scenario */

/** Corner-pinning targets (projector pixels, on pixel centres): a strongly keystoned quad. */
const PIN = { tl: [640.5, 230.5], tr: [1250.5, 180.5], bl: [380.5, 880.5], br: [1530.5, 930.5] };
const ROW_MAJOR = ['tl', 'tr', 'bl', 'br']; // order of a quad's points in the document
const HOMOG = squareToQuad(PIN.tl, PIN.tr, PIN.br, PIN.bl); // unit square (u right, v down) → wall
const HOMOG_INV = invert3(HOMOG);

/** 'tl' | 'tr' | 'bl' | 'br' for texture coordinates, or null within `margin` of the middle lines. */
function quadrant([u, v], margin) {
  if (Math.abs(u - 0.5) < margin || Math.abs(v - 0.5) < margin) return null;
  return `${v < 0.5 ? 't' : 'b'}${u < 0.5 ? 'l' : 'r'}`;
}

/** Texture coordinates of P if the quad were drawn as two affine triangles split along a diagonal. */
function affineUv(P, diagonal) {
  const UV = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] };
  const tris = diagonal === 'tl-br' ? [['tl', 'tr', 'br'], ['tl', 'br', 'bl']] : [['tl', 'tr', 'bl'], ['tr', 'br', 'bl']];
  for (const tri of tris) {
    const [a, b, c] = tri.map((k) => PIN[k]);
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    const l1 = ((P[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (P[1] - a[1])) / det;
    const l2 = ((b[0] - a[0]) * (P[1] - a[1]) - (P[0] - a[0]) * (b[1] - a[1])) / det;
    const l0 = 1 - l1 - l2;
    if (l0 >= -1e-9 && l1 >= -1e-9 && l2 >= -1e-9) {
      return [0, 1].map((j) => l0 * UV[tri[0]][j] + l1 * UV[tri[1]][j] + l2 * UV[tri[2]][j]);
    }
  }
  return [0.5, 0.5];
}

/**
 * Witness pixels: the exact perspective shows a different quadrant there than BOTH affine
 * triangulations (with margins, so texture filtering cannot blur the answer).
 */
function perspectiveWitnesses() {
  const out = [];
  for (let x = 400; x <= 1500; x += 25) {
    for (let y = 200; y <= 900; y += 25) {
      const P = [x + 0.5, y + 0.5];
      const uv = apply(HOMOG_INV, P[0], P[1]);
      if (uv.some((t) => t < 0.03 || t > 0.97)) continue;
      const q = quadrant(uv, 0.04);
      const qa = quadrant(affineUv(P, 'tl-br'), 0.02);
      const qb = quadrant(affineUv(P, 'tr-bl'), 0.02);
      if (q && qa && qb && qa !== q && qb !== q) out.push({ P, q });
    }
  }
  return out;
}
const witnesses = perspectiveWitnesses();

/** Spots near the pinned quad's outer corners (its middle is covered by the surfaces added later). */
const OUTER_SPOTS = [[0.1, 0.08], [0.92, 0.1], [0.08, 0.92], [0.9, 0.9]].map(([u, v]) => apply(HOMOG, u, v));
assert.ok(witnesses.length >= 20, `scenario: only ${witnesses.length} witness pixels`);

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

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const maxDiff = (a, b) => Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i])));
const lit = (c) => c.slice(0, 3).some((v) => v > 60);

/** 2D document, mapper UI and the shared app UI (mode, beamer, H). */
const mstate = (page) =>
  page.evaluate(() => {
    const { store, mapper } = window.pmc;
    const { mode, beamer, uiHidden } = store.ui;
    return JSON.parse(JSON.stringify({ doc: mapper.store.doc, ui: mapper.store.ui, app: { mode, beamer, uiHidden } }));
  });
const surfaceOf = (st, id) => st.doc.surfaces.find((s) => s.id === id);

/** Screen (CSS) position of a projector pixel. */
const toScreen = (page, p) =>
  page.evaluate(([x, y]) => {
    const r = document.getElementById('overlay').getBoundingClientRect();
    const { width, height } = window.pmc.mapper.store.doc.projector;
    return { x: r.left + (x * r.width) / width, y: r.top + (y * r.height) / height };
  }, p);

async function drag(page, from, to) {
  const a = await toScreen(page, from);
  const b = await toScreen(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 });
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}

/** The projected picture (WebGL) at projector pixels, read after the app has drawn its next frame. */
const sample = (page, pts) =>
  page.evaluate(async (pts) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const { renderer, store } = window.pmc.mapper;
    const k = document.getElementById('gl2d').width / store.doc.projector.width;
    return renderer.samplePixels(pts.map(([x, y]) => [x * k, y * k]));
  }, pts);
const quadrants = async (page, pts) => (await sample(page, pts)).map((c) => quadrantOf(c));
const around = ([x, y], d) => [[x - d, y - d], [x + d, y - d], [x - d, y + d], [x + d, y + d]];

/** Playback state of every video the document uses. */
const videoState = (page) =>
  page.evaluate(() => {
    const { store, media } = window.pmc.mapper;
    return store.doc.media
      .filter((m) => m.kind === 'video')
      .map((m) => {
        const e = media.get(m.id);
        const v = e && e.element;
        return { id: m.id, name: m.name, docMuted: m.muted, status: e ? e.status : 'none', paused: v ? v.paused : null, muted: v ? v.muted : null, loop: v ? v.loop : null, time: v ? v.currentTime : null };
      });
  });

/** Waits until the document has `count` media files and every one of them is decoded. */
const waitMedia = (page, count, timeout = 20000) =>
  page.waitForFunction(
    (count) => {
      const { store, media } = window.pmc.mapper;
      return store.doc.media.length === count && !store.ui.busy && store.doc.media.every((m) => media.get(m.id) && media.get(m.id).status === 'ready');
    },
    count,
    { timeout },
  );

/** The panels are drawn by the app's frame loop: DOM checks wait until it has run. */
const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

const clearToasts = (page) => page.evaluate(() => (document.getElementById('toasts').innerHTML = ''));

/** Screenshot without the (transient) toast notifications. */
async function shot(page, name) {
  await clearToasts(page);
  await page.screenshot({ path: path.join(shotDir, name) });
}

async function pressRepeated(page, key, count) {
  for (let i = 0; i < Math.floor(count / 10); i++) await page.keyboard.press(`Shift+${key}`);
  for (let i = 0; i < count % 10; i++) await page.keyboard.press(key);
}

/**
 * Drags point `index` of the selected surface towards `target` with the mouse, dropping it `off`
 * pixels away on purpose (like a hand would), and finishes with the arrow keys.
 * @returns {Promise<number>} arrow-key steps needed
 */
async function pinPoint(page, id, index, target, off) {
  const from = surfaceOf(await mstate(page), id).points[index];
  const drop = [target[0] + off[0], target[1] + off[1]];
  await clearToasts(page);
  await drag(page, from, drop);
  let st = await mstate(page);
  assert.equal(st.ui.selectedPoint, index, `dragging handle ${index + 1} must select it`);
  const p = surfaceOf(st, id).points[index];
  assert.ok(Math.abs(p[0] - drop[0]) <= 4 && Math.abs(p[1] - drop[1]) <= 4, `point ${index + 1} dropped at ${p}, mouse released at ${drop}`);
  const du = target[0] - p[0];
  const dv = target[1] - p[1];
  await page.focus('#overlay');
  await pressRepeated(page, du > 0 ? 'ArrowRight' : 'ArrowLeft', Math.abs(du));
  await pressRepeated(page, dv > 0 ? 'ArrowDown' : 'ArrowUp', Math.abs(dv));
  st = await mstate(page);
  assert.deepEqual(surfaceOf(st, id).points[index], target, `point ${index + 1} must sit exactly on its target pixel`);
  return Math.abs(du) + Math.abs(dv);
}

/** Short WebM clips recorded in the page (canvas → MediaRecorder, VP8): the hue cycles over time. */
const recordClips = (page, specs) =>
  page.evaluate(async (specs) => {
    const type = 'video/webm;codecs=vp8';
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported(type)) throw new Error('MediaRecorder cannot record VP8 WebM here');
    const one = async ({ hue, ms }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      const t0 = performance.now();
      let raf = 0;
      const draw = () => {
        const t = (performance.now() - t0) / 1000;
        ctx.fillStyle = `hsl(${(hue + t * 240) % 360}, 100%, 50%)`;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        raf = requestAnimationFrame(draw);
      };
      draw();
      const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 1e6 });
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const stopped = new Promise((r) => (rec.onstop = r));
      rec.start(100);
      await new Promise((r) => setTimeout(r, ms));
      rec.stop();
      await stopped;
      cancelAnimationFrame(raf);
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    };
    return Promise.all(specs.map(one));
  }, specs);

/** Highest alpha value on the overlay canvas (0 = nothing drawn at all). */
const overlayMaxAlpha = (page) =>
  page.evaluate(() => {
    const c = document.getElementById('overlay');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let m = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
    return m;
  });

/** Clicks a button that downloads a file and saves the file in the work directory. */
async function downloadFrom(page, selector, timeout = 60000) {
  await clearToasts(page);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout }), page.click(selector)]);
  const file = path.join(workDir, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file, bytes: fs.readFileSync(file) };
}

/** ZIP entries below the one top folder, by their path inside it. */
function unpackZip(bytes, folder) {
  const out = new Map();
  for (const [name, data] of readZip(bytes)) {
    assert.ok(name.startsWith(`${folder}/`), `${name}: everything must be inside the folder ${folder}/`);
    out.set(name.slice(folder.length + 1), data);
  }
  return out;
}

/** Distance from p to a polyline (closed: also the last → first segment). */
function distToPolyline(p, pts, closed) {
  let best = Infinity;
  const n = pts.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy));
  }
  return best;
}

/**
 * Where the template draws what (`drawn`: the layout drawTemplate returns, made in the page): per
 * visible surface its outline and grid lines, the corner numbers 1-4 and the label.
 * `clear(p, k, what)` says whether p is free of the ink of every surface (other than k's own
 * outline / corner numbers, for `what` = 'outline' / 'badge') so its colour can be checked.
 */
function templateLayout(doc, drawn) {
  const byId = new Map(drawn.surfaces.map((d) => [d.id, d]));
  const geo = doc.surfaces.map((s, k) => {
    const warp = warpOf(s);
    const d = byId.get(s.id) || { badges: [], label: null };
    return { s, k, warp, badges: d.badges, label: d.label, outline: outlinePolygon(warp, s), lines: gridLines(warp, s) };
  });
  const visible = geo.filter((g) => g.s.visible);
  const inLabel = (p, r) => r && p[0] > r.x - 5 && p[0] < r.x + r.w + 5 && p[1] > r.y - 5 && p[1] < r.y + r.h + 5;
  const inkOf = (g, p, { outline = true, badges = true } = {}) =>
    (outline && (distToPolyline(p, g.outline, true) < 8 || g.lines.some((l) => distToPolyline(p, l, false) < 7))) ||
    (badges && g.badges.some((b) => Math.hypot(p[0] - b[0], p[1] - b[1]) < drawn.badgeRadius + 5));
  const clear = (p, k = -1, what = 'none') =>
    !(p[0] < 720 && p[1] > H - 28) && // caption
    visible.every((g) => !inLabel(p, g.label) && (g.k !== k ? !inkOf(g, p) : !inkOf(g, p, { outline: what !== 'outline', badges: what !== 'badge' })));
  return { geo, visible, clear };
}

/** The template layout as the page draws it (same fonts, so the same label sizes). */
const drawnTemplate = (page) =>
  page.evaluate(async () => {
    const { drawTemplate } = await import('/src/mapper/templateImage.js');
    const { planMapperExport } = await import('/src/export/mapperExportPlan.js');
    const doc = window.pmc.mapper.store.doc;
    const canvas = document.createElement('canvas');
    canvas.width = doc.projector.width;
    canvas.height = doc.projector.height;
    const sizes = new Map(planMapperExport(doc).surfaces.map((s) => [s.id, s.content]));
    return drawTemplate(canvas.getContext('2d'), doc, { sizes });
  });

/** The colour in a 3×3 neighbourhood closest to `want` (lines are anti-aliased), and its distance. */
function closestAround(img, [x, y], want) {
  let best = null;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = img.at(Math.floor(x) + dx, Math.floor(y) + dy);
      const d = maxDiff(c, want);
      if (!best || d < best.d) best = { c, d };
    }
  }
  return best;
}

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

/** Checks outlines and corner numbers of a template image; returns how many spots were checked. */
function checkTemplateInk(img, layout, { transparent }) {
  let n = 0;
  for (const g of layout.visible) {
    const want = hexRgb(templateColor(g.k));
    const spots = [
      ...[[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5], [0.25, 0], [0.75, 1]].map(([u, v]) => ({ p: g.warp.map(u, v), what: 'outline' })),
      ...g.badges.flatMap(([x, y]) => [{ p: [x - 7, y], what: 'badge' }, { p: [x + 7, y], what: 'badge' }]), // beside the digit
    ];
    for (const { p, what } of spots) {
      if (!layout.clear(p, g.k, what)) continue;
      const got = closestAround(img, p, want);
      assert.ok(got.d <= 40, `template: ${what} of "${g.s.name}" at ${p.map((v) => v.toFixed(1))} is ${got.c}, expected ${want}`);
      if (transparent) assert.ok(got.c[3] > 200, `template: ${what} of "${g.s.name}" must be opaque (alpha ${got.c[3]})`);
      n++;
    }
  }
  return n;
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

let exitCode = 0;
console.log(`E2E 2D video mapper — ${url}  (screenshots: ${shotDir})`);
console.log(`Corner targets: ${ROW_MAJOR.map((k) => `${k} ${PIN[k].join(',')}`).join('  ')}; ${witnesses.length} perspective witness pixels`);

let quadId = null;
let gridId = null;
let imageId = null;
let bent = null; // dragged centre of the grid
let videoSpots = null; // [projector pixel showing video A, … video B]
let saved = null;
const uploads = new Map([['kwadranten.png', quadrantPng(256)]]); // file name → the bytes uploaded

try {
  await step('the app opens in the 2D mode: starter quad, pure black background', async () => {
    await page.goto(url);
    await page.waitForFunction(() => window.pmc && window.pmc.mapper, null, { timeout: 30000 });
    const st = await mstate(page);
    assert.equal(st.app.mode, '2d');
    assert.equal(await page.isVisible('#gl2d'), true);
    assert.equal(await page.isVisible('#gl'), false);
    assert.equal(await page.isVisible('#btn-solve'), false, '3D controls are hidden in the 2D mode');
    assert.equal(await page.isVisible('#m-add-quad'), true);
    assert.equal(await page.getAttribute('#tab-2d', 'aria-selected'), 'true');
    assert.match(await page.title(), /^2D Video Mapper/);
    assert.deepEqual(st.doc.projector, { width: W, height: H });
    assert.equal(st.doc.surfaces.length, 1);
    quadId = st.doc.surfaces[0].id;
    assert.equal(st.ui.selectedId, quadId, 'starter quad selected, so its handles show');
    const [bg] = await sample(page, [[60.5, 1040.5]]);
    assert.deepEqual(bg, [0, 0, 0, 255], 'background must be pure black');
    return `${st.doc.surfaces[0].name}, background #000000`;
  });

  await step('corner pinning: drag the four corners, finish with the arrow keys', async () => {
    const offs = { tl: [3, -2], tr: [-4, 3], bl: [2, 4], br: [-23, -14] }; // BR: Shift + arrows (10 px)
    let presses = 0;
    for (const [i, key] of ROW_MAJOR.entries()) presses += await pinPoint(page, quadId, i, PIN[key], offs[key]);
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points, ROW_MAJOR.map((k) => PIN[k]));
    return `4 corners, ${presses} px fixed with the arrow keys`;
  });

  await step('drag inside the quad moves all of it; Ctrl+Z undoes that', async () => {
    const a = await toScreen(page, apply(HOMOG, 0.5, 0.5));
    await clearToasts(page);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 });
    await page.mouse.move(a.x + 60, a.y + 40, { steps: 4 });
    await page.mouse.up();
    let st = await mstate(page);
    const pts = surfaceOf(st, quadId).points;
    const [dx, dy] = [pts[0][0] - PIN.tl[0], pts[0][1] - PIN.tl[1]];
    assert.equal(st.ui.selectedPoint, null, 'dragging inside selects the whole surface');
    assert.ok(dx > 40 && dy > 25, `moved by (${dx}, ${dy})`);
    pts.forEach((p, i) => assert.deepEqual(p, [PIN[ROW_MAJOR[i]][0] + dx, PIN[ROW_MAJOR[i]][1] + dy], 'every point moves by the same amount'));
    await page.focus('#overlay');
    await page.keyboard.press('Control+z');
    st = await mstate(page);
    assert.deepEqual(surfaceOf(st, quadId).points, ROW_MAJOR.map((k) => PIN[k]));
    return `moved (${dx}, ${dy}) px and back`;
  });

  await step('upload a PNG: exact perspective, no kink along the diagonal', async () => {
    await page.setInputFiles('#m-media-file', { name: 'kwadranten.png', mimeType: 'image/png', buffer: uploads.get('kwadranten.png') });
    await waitMedia(page, 1);
    const st = await mstate(page);
    const s = surfaceOf(st, quadId);
    assert.equal(s.source, 'media');
    imageId = s.mediaId;
    assert.deepEqual(pick(st.doc.media[0], ['name', 'kind', 'width', 'height']), { name: 'kwadranten.png', kind: 'image', width: 256, height: 256 });
    // the four quadrants
    const inner = [[0.25, 0.25, 'tl'], [0.75, 0.25, 'tr'], [0.25, 0.75, 'bl'], [0.75, 0.75, 'br']];
    assert.deepEqual(await quadrants(page, inner.map(([u, v]) => apply(HOMOG, u, v))), inner.map((x) => x[2]), 'quadrants in the wrong place');
    // the picture's centre sits at the homography of (0.5, 0.5)
    const near = [[0.46, 0.46, 'tl'], [0.54, 0.46, 'tr'], [0.46, 0.54, 'bl'], [0.54, 0.54, 'br']];
    assert.deepEqual(await quadrants(page, near.map(([u, v]) => apply(HOMOG, u, v))), near.map((x) => x[2]), 'picture centre misplaced');
    // pixels where an affine mapping (either diagonal) would show another colour
    const every = Math.max(1, Math.floor(witnesses.length / 16));
    const sel = witnesses.filter((_, i) => i % every === 0);
    const got = await quadrants(page, sel.map((w) => w.P));
    const wrong = sel.flatMap((w, i) => (got[i] === w.q ? [] : [`${w.P}: expected ${w.q}, got ${got[i]}`]));
    assert.deepEqual(wrong, [], 'projected colours differ from the exact homography');
    // nothing outside the quad
    const outside = await sample(page, [[PIN.tl[0] - 30, PIN.tl[1]], [PIN.br[0] + 30, PIN.br[1]], [W / 2, 60.5]]);
    assert.ok(outside.every((c) => c[0] === 0 && c[1] === 0 && c[2] === 0), `outside the quad must stay black: ${JSON.stringify(outside)}`);
    await shot(page, '2d-perspectief.png');
    return `${inner.length + near.length + sel.length} pixels match the homography; ${sel.length} of them would be wrong with an affine mapping`;
  });

  await step('3×3 grid: drag the centre point and the picture follows (mesh warp), flatten, undo', async () => {
    await page.click('#m-add-grid');
    let st = await mstate(page);
    gridId = st.ui.selectedId;
    const g = surfaceOf(st, gridId);
    assert.deepEqual([g.cols, g.rows, g.points.length], [3, 3, 9]);
    assert.equal(st.doc.surfaces[st.doc.surfaces.length - 1].id, gridId, 'a new surface goes on top');
    await page.selectOption('#m-source', `media:${imageId}`);
    st = await mstate(page);
    assert.equal(surfaceOf(st, gridId).mediaId, imageId);
    assert.equal(st.doc.media.length, 1, 'two surfaces, one media file');
    const centre = g.points[4];
    await page.focus('#overlay');
    await page.keyboard.press('5');
    assert.equal((await mstate(page)).ui.selectedPoint, 4, 'key 5 selects the centre point');
    bent = [centre[0] + 110, centre[1] + 70];
    const presses = await pinPoint(page, gridId, 4, bent, [-5, 3]);
    st = await mstate(page);
    assert.deepEqual(surfaceOf(st, gridId).points.filter((_, i) => i !== 4), g.points.filter((_, i) => i !== 4), 'only the centre point moved');
    const d = 14;
    assert.deepEqual(await quadrants(page, around(bent, d)), ['tl', 'tr', 'bl', 'br'], "the picture's centre must follow the point");
    assert.deepEqual(await quadrants(page, [centre]), ['tl'], 'the old centre now shows the top-left quadrant');
    await shot(page, '2d-raster.png');
    await page.click('#panel button[data-m-act="flatten"]');
    st = await mstate(page);
    assert.deepEqual(surfaceOf(st, gridId).points, g.points, 'flatten: back to the plain perspective of the corners');
    assert.deepEqual(await quadrants(page, around(centre, d)), ['tl', 'tr', 'bl', 'br']);
    await page.focus('#overlay');
    await page.keyboard.press('Control+z');
    assert.deepEqual(surfaceOf(await mstate(page), gridId).points[4], bent, 'undo brings the bend back');
    assert.deepEqual(await quadrants(page, around(bent, d)), ['tl', 'tr', 'bl', 'br']);
    return `centre ${centre} → ${bent} (${presses} px with the arrow keys)`;
  });

  await step('duplicate, Bring Forward / Send Backward (checked in the pixels), delete, undo', async () => {
    let st = await mstate(page);
    const g = surfaceOf(st, gridId);
    const P = [g.points[8][0] - 84, g.points[8][1] - 42]; // inside the grid AND its copy
    const colourAt = async () => {
      const [c] = await sample(page, [P]);
      return c[0] > 230 && c[1] > 230 && c[2] > 230 ? 'white' : quadrantOf(c);
    };
    const order = async () => {
      await nextFrame(page);
      const s = await mstate(page);
      const listed = await page.$$eval('#m-surface-list li', (els) => els.map((e) => e.dataset.sid));
      assert.deepEqual(listed, s.doc.surfaces.map((x) => x.id).reverse(), 'the list shows the front layer on top');
      return s.doc.surfaces.map((x) => x.id);
    };
    await page.click('#m-duplicate');
    st = await mstate(page);
    const copy = surfaceOf(st, st.ui.selectedId);
    assert.equal(copy.name, `${g.name} (kopie)`);
    assert.deepEqual(copy.points, g.points.map(([x, y]) => [x + 32, y + 32]));
    assert.equal(copy.mediaId, imageId);
    await page.selectOption('#m-source', 'color'); // plain white: shows which layer is in front
    assert.deepEqual(await order(), [quadId, gridId, copy.id]);
    assert.equal(await colourAt(), 'white', 'the copy lies on top');
    await page.click('#m-backward');
    assert.deepEqual(await order(), [quadId, copy.id, gridId]);
    assert.equal(await colourAt(), 'br', 'after Send Backward the grid is in front');
    await page.click('#m-backward');
    assert.deepEqual(await order(), [copy.id, quadId, gridId]);
    assert.equal(await page.isDisabled('#m-backward'), true, 'bottom layer: Send Backward disabled');
    await page.click('#m-forward');
    await page.click('#m-forward');
    assert.deepEqual(await order(), [quadId, gridId, copy.id]);
    assert.equal(await page.isDisabled('#m-forward'), true, 'top layer: Bring Forward disabled');
    assert.equal(await colourAt(), 'white');
    await page.click('#m-delete');
    assert.deepEqual(await order(), [quadId, gridId]);
    assert.equal(await colourAt(), 'br');
    await page.focus('#overlay');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await order(), [quadId, gridId, copy.id], 'undo brings the deleted surface back');
    assert.equal(await colourAt(), 'white');
    await page.click(`#m-surface-list li[data-sid="${copy.id}"] .name`);
    assert.equal((await mstate(page)).ui.selectedId, copy.id, 'a click on the list row selects the surface');
    await page.focus('#overlay');
    await page.keyboard.press('Delete');
    assert.deepEqual(await order(), [quadId, gridId]);
    assert.equal(await colourAt(), 'br');
    return 'order verified in the list and in the projected pixels';
  });

  await step('two WebM videos: loop, muted, playing, new frames, pause / play all, synchronous restart', async () => {
    const clips = await recordClips(page, [{ hue: 0, ms: 1600 }, { hue: 180, ms: 1600 }]);
    const ids = [];
    for (const [i, name] of ['clip-a.webm', 'clip-b.webm'].entries()) {
      await page.click('#m-add-quad');
      uploads.set(name, Buffer.from(clips[i], 'base64'));
      await page.setInputFiles('#m-media-file', { name, mimeType: 'video/webm', buffer: uploads.get(name) });
      await waitMedia(page, 2 + i);
      ids.push((await mstate(page)).ui.selectedId);
    }
    const st = await mstate(page);
    const [sa, sb] = ids.map((id) => surfaceOf(st, id));
    assert.notEqual(sa.mediaId, sb.mediaId);
    // video B in the middle of its quad (top layer), video A where B does not cover it
    videoSpots = [
      [sa.points[0][0] + 18, sa.points[0][1] + 16],
      [(sb.points[0][0] + sb.points[3][0]) / 2, (sb.points[0][1] + sb.points[3][1]) / 2],
    ];
    assert.ok(videoSpots[0][0] < sb.points[0][0] && videoSpots[0][1] < sb.points[0][1], 'scenario: spot A must not be covered by B');
    await page.waitForFunction(() => window.pmc.mapper.media.videos().every((e) => e.element.currentTime > 0.2), null, { timeout: 5000 });
    let vs = await videoState(page);
    assert.equal(vs.length, 2);
    for (const v of vs) {
      assert.equal(v.status, 'ready', v.name);
      assert.equal(v.loop, true, `${v.name}: loop`);
      assert.equal(v.muted, true, `${v.name}: muted (browsers only autoplay muted video)`);
      assert.equal(v.docMuted, true);
      assert.equal(v.paused, false, `${v.name}: playing`);
    }
    // new frames reach the projection
    const first = await sample(page, videoSpots);
    await page.waitForTimeout(400);
    const second = await sample(page, videoSpots);
    for (const i of [0, 1]) {
      assert.ok(lit(first[i]), `video ${'AB'[i]} not projected: ${first[i]}`);
      assert.ok(maxDiff(first[i], second[i]) > 40, `video ${'AB'[i]} does not change: ${first[i]} → ${second[i]}`);
    }
    // the clip starts again after its end
    const loop = await page.evaluate(async (id) => {
      const v = window.pmc.mapper.media.get(id).element;
      let last = v.currentTime;
      const t0 = performance.now();
      while (performance.now() - t0 < 4000) {
        await new Promise((r) => setTimeout(r, 40));
        if (v.currentTime + 0.3 < last && !v.paused) return { from: last, to: v.currentTime };
        last = v.currentTime;
      }
      return null;
    }, sa.mediaId);
    assert.ok(loop, 'video A must start again after its end (loop)');
    // pause all / play all
    await page.click('#m-play');
    vs = await videoState(page);
    assert.ok(vs.every((v) => v.paused), 'the play button pauses all videos');
    await nextFrame(page);
    assert.match(await page.textContent('#m-play'), /▶/);
    const pausedAt = vs.map((v) => v.time);
    await page.waitForTimeout(300);
    assert.deepEqual((await videoState(page)).map((v) => v.time), pausedAt, 'paused videos must not advance');
    await page.focus('#overlay');
    await page.keyboard.press('Space');
    assert.ok((await videoState(page)).every((v) => !v.paused), 'Space plays all videos again');
    // synchronous restart
    await page.waitForTimeout(500);
    await page.click('#m-restart');
    vs = await videoState(page);
    assert.ok(vs.every((v) => v.time < 0.35), `restart: ${vs.map((v) => v.time.toFixed(3))}`);
    assert.ok(Math.abs(vs[0].time - vs[1].time) < 0.15, `restarted videos must be in sync: ${vs.map((v) => v.time.toFixed(3))}`);
    return `loop ${loop.from.toFixed(2)} s → ${loop.to.toFixed(2)} s; restart in sync (Δ ${(Math.abs(vs[0].time - vs[1].time) * 1000).toFixed(0)} ms)`;
  });

  await step('sound per video, a copy shares the video, the 3D mode pauses everything', async () => {
    let st = await mstate(page);
    const sel = surfaceOf(st, st.ui.selectedId);
    const [idA, idB] = (await videoState(page)).map((v) => v.id);
    assert.equal(sel.mediaId, idB, 'scenario: the surface with video B is selected');
    await page.click('#m-mute');
    let vs = await videoState(page);
    assert.deepEqual(vs.map((v) => [v.muted, v.docMuted]), [[true, true], [false, false]], 'sound on for B only');
    await nextFrame(page);
    assert.match(await page.textContent('#m-mute'), /aan/);
    assert.equal(vs[1].paused, false, 'B keeps playing with sound');
    await page.click('#m-mute');
    vs = await videoState(page);
    assert.deepEqual(vs.map((v) => [v.muted, v.docMuted]), [[true, true], [true, true]]);
    // Ctrl+D: the copy shows the same element, no second copy of the file
    await page.focus('#overlay');
    await page.keyboard.press('Control+d');
    st = await mstate(page);
    const dup = surfaceOf(st, st.ui.selectedId);
    assert.notEqual(dup.id, sel.id);
    assert.equal(dup.mediaId, idB, 'the copy shows the same video');
    assert.equal(st.doc.media.length, 3);
    assert.equal(await page.evaluate(() => window.pmc.mapper.media.entries.size), 3, 'one element per file');
    await page.keyboard.press('Control+z');
    assert.equal((await mstate(page)).doc.surfaces.length, 4);
    // the 3D calibrator pauses the videos, back in 2D they play on
    await page.click('#tab-3d');
    await nextFrame(page);
    assert.equal((await mstate(page)).app.mode, '3d');
    assert.equal(await page.isVisible('#gl'), true);
    assert.equal(await page.isVisible('#gl2d'), false);
    assert.ok((await videoState(page)).every((v) => v.paused), 'videos pause in the 3D mode');
    await page.click('#tab-2d');
    await nextFrame(page);
    assert.equal((await mstate(page)).app.mode, '2d');
    assert.ok((await videoState(page)).every((v) => !v.paused), 'and play again in the 2D mode');
    assert.equal(idA !== idB, true);
    await page.click(`#m-surface-list li[data-sid="${gridId}"] .name`);
    await page.waitForTimeout(150);
    await shot(page, '2d-mapper.png');
    return 'sound toggled for one video only; copy shares the element; paused while in 3D';
  });

  await step('Beamer Mode: 1:1 frame, floating 2D panel, 1-pixel crosshair, H hides every handle', async () => {
    await page.setViewportSize({ width: W / DSF, height: H / DSF });
    await page.click(`#m-surface-list li[data-sid="${quadId}"] .name`);
    await page.focus('#overlay');
    await page.keyboard.press('1'); // top-left corner of the pinned quad
    await page.keyboard.press('f');
    await page.waitForFunction(() => window.pmc.store.ui.beamer === true, null, { timeout: 5000 });
    await page.waitForTimeout(300);
    assert.equal(await page.isVisible('#panel'), false, 'side panel hidden');
    assert.equal(await page.isVisible('#floating'), true, 'floating panel shown');
    assert.equal(await page.getAttribute('#floating [data-mode-tab="2d"]', 'aria-selected'), 'true');
    assert.equal(await page.isVisible('#floating .fp-body[data-mode="2d"]'), true);
    assert.equal(await page.isVisible('#floating .fp-body[data-mode="3d"]'), false);
    assert.match(await page.textContent('#fp-point'), /linksboven/);
    const frame = await page.evaluate(() => {
      const o = document.getElementById('overlay');
      const g = document.getElementById('gl2d');
      const r = o.getBoundingClientRect();
      return { size: [o.width, o.height, g.width, g.height], left: r.left, top: r.top };
    });
    assert.deepEqual(frame.size, [W, H, W, H], 'every projector pixel is one screen pixel');
    assert.deepEqual([frame.left, frame.top], [0, 0]);
    // the selected corner's crosshair lights exactly one pixel row and one pixel column
    const px = await page.evaluate(([u, v]) => {
      const ctx = document.getElementById('overlay').getContext('2d');
      const x = Math.floor(u);
      const y = Math.floor(v);
      const alpha = (dx, dy) => ctx.getImageData(x + dx, y + dy, 1, 1).data[3];
      return { row: alpha(-6, 0), above: alpha(-6, -1), below: alpha(-6, 1), column: alpha(0, -6), left: alpha(-1, -6), right: alpha(1, -6) };
    }, PIN.tl);
    assert.ok(px.row > 200 && px.column > 200, `crosshair not lit ${JSON.stringify(px)}`);
    assert.ok(px.above === 0 && px.below === 0 && px.left === 0 && px.right === 0, `crosshair not 1 px wide ${JSON.stringify(px)}`);
    // the picture is projected 1:1 as well
    assert.deepEqual(await quadrants(page, OUTER_SPOTS), ['tl', 'tr', 'bl', 'br']);
    await shot(page, '2d-beamer-mode.png');

    await page.keyboard.press('h');
    await page.waitForTimeout(150);
    assert.equal(await page.isVisible('#floating'), false, 'H hides the floating panel');
    assert.equal(await overlayMaxAlpha(page), 0, 'H: no handle, outline or text may be projected');
    await shot(page, '2d-beamer-mode-verborgen.png');
    const before = surfaceOf(await mstate(page), quadId).points;
    await drag(page, PIN.tl, [PIN.tl[0] + 80, PIN.tl[1] + 60]);
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points, before, 'no mouse editing while everything is hidden');
    await page.focus('#overlay');
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points[0], [PIN.tl[0] + 1, PIN.tl[1]], 'the arrow keys still fine-tune');
    await page.keyboard.press('ArrowLeft');
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points[0], PIN.tl);
    await page.keyboard.press('h');
    await page.waitForTimeout(150);
    assert.ok((await overlayMaxAlpha(page)) > 200, 'H again: the handles are back');
    assert.equal(await page.isVisible('#floating'), true);

    // the floating panel's own controls
    await page.click('#floating button[data-m-nudge="1,0"]');
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points[0], [PIN.tl[0] + 1, PIN.tl[1]]);
    await page.click('#floating button[data-m-nudge="-1,0"]');
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points[0], PIN.tl);
    await page.click('#floating [data-mode-tab="3d"]');
    await nextFrame(page);
    assert.equal((await mstate(page)).app.mode, '3d');
    assert.equal(await page.isVisible('#floating .fp-body[data-mode="3d"]'), true);
    assert.ok((await videoState(page)).every((v) => v.paused), 'videos pause in the 3D mode');
    await page.click('#floating [data-mode-tab="2d"]');
    await nextFrame(page);
    assert.equal((await mstate(page)).app.mode, '2d');
    assert.ok((await videoState(page)).every((v) => !v.paused));
    await page.click('#floating [data-app="exit"]');
    await page.waitForFunction(() => window.pmc.store.ui.beamer === false, null, { timeout: 5000 });
    await page.setViewportSize({ width: 1600, height: 900 });
    return `frame ${W}×${H} at (0,0), crosshair 1 px, overlay empty after H`;
  });

  await step('export: template PNG, After Effects and Blender package (ZIP) — media, picture, placement', async () => {
    const { doc } = await mstate(page);
    const drawn = await drawnTemplate(page);
    const layout = templateLayout(doc, drawn);
    const boxes = drawn.surfaces.map((d) => d.label);
    assert.equal(boxes.length, doc.surfaces.filter((x) => x.visible).length, 'one label per visible surface');
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= W && a.y + a.h <= H, 'labels inside the picture');
      for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'labels must not cover each other');
    }
    const spots = OUTER_SPOTS.filter((p) => layout.clear(p));
    assert.ok(spots.length >= 3, 'scenario: picture spots clear of the template drawing');
    const spotQuadrants = OUTER_SPOTS.map((_, i) => ['tl', 'tr', 'bl', 'br'][i]).filter((_, i) => layout.clear(OUTER_SPOTS[i]));
    const quadrantsIn = (img, pts) => pts.map(([x, y]) => quadrantOf(img.at(Math.floor(x), Math.floor(y))));

    // 1. the template: the projected picture with outline, corner numbers and label per surface
    const tpl = await downloadFrom(page, '#m-export-template');
    assert.match(tpl.name, /^projection-mapping-sjabloon-\d{8}-\d{4}\.png$/);
    const tplImg = decodePng(tpl.bytes);
    assert.deepEqual([tplImg.width, tplImg.height], [W, H], 'the template has the projector size');
    assert.deepEqual(quadrantsIn(tplImg, spots), spotQuadrants, 'the template shows the projected picture');
    const inkChecked = checkTemplateInk(tplImg, layout, { transparent: false });
    assert.ok(inkChecked >= 16, `only ${inkChecked} outline / corner-number spots could be checked`);
    if (shotsArg) fs.copyFileSync(tpl.file, path.join(shotDir, '2d-sjabloon.png'));

    // what the packages must contain (the same plan the browser made; video lengths as now known)
    const live = await page.evaluate(() => Object.fromEntries(window.pmc.mapper.media.videos().map((e) => [e.id, e.duration])));
    const plan = planMapperExport({
      ...doc,
      media: doc.media.map((m) => (m.kind === 'video' && !(m.duration > 0) && live[m.id] > 0 ? { ...m, duration: live[m.id] } : m)),
    });
    const lengths = Object.values(live).filter((d) => Number.isFinite(d) && d > 0);
    assert.ok(lengths.length === 2, `the browser knows both video lengths: ${JSON.stringify(live)}`);
    assert.ok(Math.abs(plan.duration - Math.ceil(Math.max(...lengths) * plan.fps - 1e-6) / plan.fps) < 1e-9, 'export length = longest video');
    const wantFiles = (script) => [script, 'LEESMIJ.txt', TEMPLATE_FILE, REFERENCE_FILE, ...plan.files.map((f) => f.path)].sort();
    const checkPackage = (files, script) => {
      assert.deepEqual([...files.keys()].sort(), wantFiles(script));
      for (const f of plan.files) {
        assert.equal(f.role, 'media', `${f.path}: every surface shows an uploaded file`);
        assert.ok(files.get(f.path).equals(uploads.get(f.name)), `${f.path} must be the uploaded ${f.name}, byte for byte`);
      }
      const readme = files.get('LEESMIJ.txt').toString('utf8');
      assert.match(readme, /\r\n/);
      for (const sd of plan.surfaces) assert.ok(readme.includes(`${sd.name}: inhoud ${sd.content.width} x ${sd.content.height} px`), `LEESMIJ: ${sd.name}`);
      const ref = decodePng(files.get(REFERENCE_FILE));
      assert.deepEqual([ref.width, ref.height], [W, H]);
      assert.deepEqual(quadrantsIn(ref, spots), spotQuadrants, 'projectiebeeld.png is the projected picture');
      const guide = decodePng(files.get(TEMPLATE_FILE));
      assert.deepEqual([guide.width, guide.height], [W, H]);
      assert.ok(spots.every(([x, y]) => guide.at(Math.floor(x), Math.floor(y))[3] === 0), 'sjabloon.png is transparent between the lines');
      return { ref, ink: checkTemplateInk(guide, layout, { transparent: true }) };
    };

    // 2. After Effects: run the real script in the mock After Effects
    const ae = await downloadFrom(page, '#m-export-ae');
    assert.match(ae.name, /^projection-mapping-2d-after-effects-\d{8}-\d{4}\.zip$/);
    const aeFiles = unpackZip(ae.bytes, ae.name.replace(/\.zip$/, ''));
    const aePkg = checkPackage(aeFiles, AE_SCRIPT_NAME);
    const footage = {};
    for (const [rel, bytes] of aeFiles) {
      if (rel.endsWith('.png')) {
        const img = decodePng(bytes);
        footage[rel] = { width: img.width, height: img.height };
      }
    }
    for (const f of plan.files) {
      const m = doc.media.find((x) => x.id === f.mediaId);
      if (m.kind === 'video') footage[f.path] = { width: m.width, height: m.height, duration: live[m.id], hasAudio: false };
    }
    const run = runAfterEffectsScript(aeFiles.get(AE_SCRIPT_NAME).toString('utf8'), { scriptPath: '/export/pm.jsx', files: footage });
    assert.deepEqual(run.undo, ['begin:Projection mapping 2D', 'end']);
    assert.equal(run.alerts.length, 1);
    assert.doesNotMatch(run.alerts[0], /Niet gevonden/);
    const main = findItem(run.project, `Beamer ${W}x${H}`);
    assert.deepEqual([main.width, main.height, main.frameRate], [W, H, plan.fps]);
    assert.ok(Math.abs(main.duration - plan.duration) < 1e-9, `composition length ${main.duration} s, expected ${plan.duration} s`);
    const data = afterEffectsData(plan);
    const worst = { quad: 0, grid: 0 };
    let cells = 0;
    plan.surfaces.forEach((sd, k) => {
      const S = data.surfaces[k];
      const layer = main.layers.list.find((l) => l.name === sd.name);
      assert.ok(layer, `layer ${sd.name}`);
      assert.deepEqual([findItem(run.project, S.comp).width, findItem(run.project, S.comp).height], S.content);
      const grid = S.xs.length > 2 || S.ys.length > 2;
      if (grid) {
        cells += layer.source.layers.list.length;
        assert.equal(layer.source.layers.list.length, (S.xs.length - 1) * (S.ys.length - 1));
      }
      const [cw, ch] = S.content;
      let w = 0;
      for (let i = 0; i < 300; i++) {
        const u = i < 4 ? [0, 1, 0, 1][i] : ((i * 0.618034) % 1);
        const v = i < 4 ? [0, 0, 1, 1][i] : ((i * 0.414214 + 0.1) % 1);
        const got = contentToBeamer(layer, S, [u * cw, v * ch]);
        const want = sd.warp.map(u, v);
        w = Math.max(w, Math.hypot(got[0] - want[0], got[1] - want[1]));
      }
      assert.ok(w <= S.maxError + 0.01, `${sd.name}: ${w.toFixed(3)} px from where the app puts it (allowed ${S.maxError})`);
      if (!grid) assert.ok(w < 0.01, `${sd.name}: a quad must be exact in After Effects, ${w} px`);
      worst[grid ? 'grid' : 'quad'] = Math.max(worst[grid ? 'grid' : 'quad'], w);
    });

    // 3. Blender: valid Python; with BLENDER_PYTHONS set, Blender renders it like the browser
    const bl = await downloadFrom(page, '#m-export-blender');
    assert.match(bl.name, /^projection-mapping-2d-blender-\d{8}-\d{4}\.zip$/);
    const blFiles = unpackZip(bl.bytes, bl.name.replace(/\.zip$/, ''));
    const blPkg = checkPackage(blFiles, BLENDER_SCRIPT_NAME);
    const blDir = path.join(workDir, 'blender-export');
    for (const [rel, bytes] of blFiles) {
      fs.mkdirSync(path.dirname(path.join(blDir, rel)), { recursive: true });
      fs.writeFileSync(path.join(blDir, rel), bytes);
    }
    const syntax = spawnSync('python3', ['-I', '-c', 'import ast, sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())', path.join(blDir, BLENDER_SCRIPT_NAME)], { encoding: 'utf8' });
    if (!syntax.error) assert.equal(syntax.status, 0, `Blender script: ${syntax.stderr}`);
    let blender = 'not rendered (set BLENDER_PYTHONS to render it in Blender)';
    const py = (process.env.BLENDER_PYTHONS || '').split(':').filter(Boolean)[0];
    if (py) {
      // witnesses: pixels of the browser's beamer image inside a flat area of the picture or the
      // black background; never on or near a video (it moves on between the two pictures)
      const videos = layout.geo.filter((g) => g.s.source === 'media' && doc.media.find((m) => m.id === g.s.mediaId).kind === 'video');
      const flat = (img, x, y) => {
        const c = img.at(x, y);
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (maxDiff(img.at(x + dx, y + dy), c) > 2) return null;
        return c;
      };
      const witnessesBl = [];
      let black = 0;
      for (let y = 12; y < H - 12; y += 24) {
        for (let x = 12; x < W - 12; x += 24) {
          const p = [x + 0.5, y + 0.5];
          if (videos.some((g) => pointInPolygon(p, g.outline) || distToPolyline(p, g.outline, true) < 12)) continue;
          const c = flat(blPkg.ref, x, y);
          if (!c) continue;
          const q = quadrantOf(c, 4);
          if (!q && !(c[0] === 0 && c[1] === 0 && c[2] === 0)) continue;
          if (!q && black++ >= 60) continue;
          witnessesBl.push({ x, y, rgb: c.slice(0, 3), tol: 4, what: q ? `beeld ${q}` : 'zwart', frame: 1 });
        }
      }
      const pictureWitnesses = witnessesBl.filter((w) => w.what !== 'zwart').length;
      assert.ok(pictureWitnesses >= 100, `scenario: only ${pictureWitnesses} picture witnesses`);
      const expectedPath = path.join(workDir, 'blender-expected.json');
      fs.writeFileSync(
        expectedPath,
        JSON.stringify({
          script: BLENDER_SCRIPT_NAME,
          width: W,
          height: H,
          samples: 8,
          missing: [],
          fps_range: [1, 240],
          duration_range: [0.5, plan.duration + 0.5],
          surfaces: blenderData(plan).surfaces.map((x) => ({ name: x.name, visible: x.visible, segU: x.segU, segV: x.segV })),
          witnesses: witnessesBl,
        }),
      );
      const r = spawnSync(py, [path.join(here, '../blender/verify_mapper_export.py'), blDir, expectedPath], { encoding: 'utf8', timeout: 900000 });
      const line = (r.stdout || '').split('\n').find((l) => l.startsWith('REPORT '));
      const report = line ? JSON.parse(line.slice(7)) : null;
      assert.ok(report && r.status === 0 && !report.failures.length, `Blender: ${report ? JSON.stringify(report.failures) : (r.stderr || r.stdout || String(r.error)).slice(-2000)}`);
      blender =
        `Blender ${report.blender} rendered it: ${witnessesBl.length} pixels (${pictureWitnesses} in the picture) equal the browser's beamer image ` +
        `(max. ${report.worst_ok_difference}/255), ${report.fps} fps, frames ${report.frame_range.join('-')}`;
    }
    return (
      `template ${inkChecked} + ${aePkg.ink} + ${blPkg.ink} outline/corner spots; After Effects: quads exact (${worst.quad.toExponential(1)} px), ` +
      `grid in ${cells} cells within ${worst.grid.toFixed(2)} px; ${blender}`
    );
  });

  await step('save / load the mapping (localStorage)', async () => {
    await page.click('#m-save');
    assert.ok(await page.evaluate(() => !!localStorage.getItem('pmc.mapper.saved.v1')));
    await page.waitForFunction(() => !document.getElementById('m-load').disabled, null, { timeout: 2000 });
    saved = (await mstate(page)).doc;
    await page.click(`#m-surface-list li[data-sid="${quadId}"] .name`);
    await page.focus('#overlay');
    await page.keyboard.press('Shift+ArrowDown'); // whole quad 10 px down
    assert.deepEqual(surfaceOf(await mstate(page), quadId).points[0], [PIN.tl[0], PIN.tl[1] + 10]);
    await page.click('#m-load');
    const st = await mstate(page);
    assert.deepEqual(st.doc.surfaces, saved.surfaces);
    assert.deepEqual(st.doc.media, saved.media);
    return `${saved.surfaces.length} surfaces, ${saved.media.length} media files`;
  });

  await step('project JSON: download (2D + 3D), new mapping, import', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#m-download')]);
    const file = path.join(workDir, download.suggestedFilename());
    await download.saveAs(file);
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(json.doc && Array.isArray(json.doc.anchors), 'the 3D calibration is included');
    assert.equal(json.mapper.schema, 'projection-mapping-2d');
    assert.deepEqual(json.mapper.surfaces, saved.surfaces);
    assert.deepEqual(json.mapper.media.map((m) => m.kind).sort(), ['image', 'video', 'video']);
    page.once('dialog', (d) => d.accept());
    await page.click('#m-reset');
    let st = await mstate(page);
    assert.equal(st.doc.surfaces.length, 1, 'new mapping: one starter quad');
    assert.equal(st.doc.media.length, 0);
    await page.setInputFiles('#m-import-file', file);
    await page.waitForFunction(() => /geïmporteerd/.test(document.getElementById('toasts').textContent));
    await waitMedia(page, 3);
    st = await mstate(page);
    assert.deepEqual(st.doc.surfaces, saved.surfaces);
    return `${download.suggestedFilename()} (${(fs.statSync(file).size / 1024).toFixed(1)} kB; media referenced, not embedded)`;
  });

  await step('reload: autosave restores the mapping, IndexedDB the media', async () => {
    await page.waitForTimeout(700); // autosave debounce
    await page.reload();
    await page.waitForFunction(() => window.pmc && window.pmc.mapper, null, { timeout: 30000 });
    await waitMedia(page, 3);
    const st = await mstate(page);
    assert.equal(st.app.mode, '2d', 'the mode is remembered');
    assert.deepEqual(st.doc.surfaces, saved.surfaces);
    await page.waitForFunction(() => window.pmc.mapper.media.videos().every((e) => !e.element.paused && e.element.currentTime > 0.1), null, { timeout: 5000 });
    const colours = await sample(page, videoSpots);
    assert.ok(colours.every(lit), `videos projected again: ${JSON.stringify(colours)}`);
    assert.deepEqual(await quadrants(page, OUTER_SPOTS), ['tl', 'tr', 'bl', 'br'], 'image projected again');
    return `${st.doc.surfaces.length} surfaces; image + 2 videos from IndexedDB, playing`;
  });

  await step('standalone build works offline from file:// (2D)', async () => {
    const dist = path.join(here, '../../dist/projection-mapping-calibrator.html');
    if (!fs.existsSync(dist)) return 'skipped — run `npm run build` first';
    // Without --allow-file-access-from-files this Chromium now and then gives a file:// page that
    // reloads a fresh, empty localStorage (also with older versions of the app): a quirk of the
    // automated browser, not of the app. With the flag every file:// page shares one origin.
    const fileBrowser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
    try {
      const ctx = await fileBrowser.newContext({ viewport: { width: 1600, height: 900 }, acceptDownloads: true });
      await skipWelcome(ctx);
      await ctx.route(/^https?:/, (route) => route.abort()); // no network at all
      const sp = await ctx.newPage();
      const errors = [];
      sp.on('pageerror', (e) => errors.push(e.message));
      sp.on('console', (m) => {
        if (m.type() === 'error' && !/GL Driver|favicon/.test(m.text())) errors.push(m.text());
      });
      await sp.goto(`file://${dist}`);
      await sp.waitForFunction(() => window.pmc && window.pmc.mapper, null, { timeout: 60000 });
      assert.equal(await sp.evaluate(() => window.pmc.store.ui.mode), '2d');
      await sp.setInputFiles('#m-media-file', { name: 'kwadranten.png', mimeType: 'image/png', buffer: quadrantPng(256) });
      await waitMedia(sp, 1);
      const s = (await mstate(sp)).doc.surfaces[0];
      const Hs = squareToQuad(s.points[0], s.points[1], s.points[3], s.points[2]);
      const inner = [[0.25, 0.25, 'tl'], [0.75, 0.25, 'tr'], [0.25, 0.75, 'bl'], [0.75, 0.75, 'br']];
      const spots = inner.map(([u, v]) => apply(Hs, u, v));
      assert.deepEqual(await quadrants(sp, spots), inner.map((x) => x[2]));
      await sp.waitForTimeout(700);
      await sp.reload();
      await sp.waitForFunction(() => window.pmc && window.pmc.mapper, null, { timeout: 60000 });
      await waitMedia(sp, 1);
      assert.deepEqual(await quadrants(sp, spots), inner.map((x) => x[2]), 'image restored from IndexedDB on file://');
      // the export works offline as well
      const ae = await downloadFrom(sp, '#m-export-ae');
      const files = unpackZip(ae.bytes, ae.name.replace(/\.zip$/, ''));
      assert.ok(files.get('bestanden/kwadranten.png').equals(uploads.get('kwadranten.png')), 'the image in the offline export');
      assert.deepEqual(decodePng(files.get(REFERENCE_FILE)).at(Math.floor(spots[0][0]), Math.floor(spots[0][1])).slice(0, 3), [255, 0, 0]);
      assert.deepEqual(errors, []);
      await ctx.close();
      return `image mapped offline and restored from IndexedDB after a reload; After Effects export offline (${files.size} files)`;
    } finally {
      await fileBrowser.close();
    }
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
