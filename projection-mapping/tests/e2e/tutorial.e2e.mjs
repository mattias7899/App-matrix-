/**
 * End-to-end test of the guidance and the tools around the two modes, in a real browser
 * (Playwright + Chromium), done the way a person would:
 *
 *   npm run test:e2e                                     (all end-to-end tests)
 *   node tests/e2e/tutorial.e2e.mjs --screenshots docs   (high-DPI screenshots for the README)
 *
 *   1. first visit: the welcome window; the 2D mapper is chosen with the tutorial on,
 *   2. the whole 2D tutorial. Each step must be recognised from what is done in the app and the
 *      card must move on by itself: the resolution, the focus chart (checked in its pixels, and
 *      it must block editing until Esc), Beamer Mode, the four corners dragged where the ring
 *      points, the arrow keys, a test picture, a second quad, a bent grid, a mask (the projected
 *      pixels must be black under it), interactive water (then undone), H twice, a project name; the export step is skipped and
 *      "Afsluiten" switches the tutorial off,
 *   3. the tutorial on and off (🎓, ✕, –, the help window, a step chosen in the help window) and
 *      the explanations in the panels on and off,
 *   4. the aids in the projected pixels: blackout, test pattern everywhere, solo — none of them
 *      changes the mapping itself,
 *   5. projects: name, new (empty, no undo back into the other project), open, copy, delete,
 *      download / import as a project, thumbnails, reload,
 *   6. the 3D tutorial: object, Beamer Mode, six anchors dragged from where the ring shows them,
 *      the calibration, the arrow keys, H, the Blender export.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../../scripts/serve.mjs';
import { warpOf, outlinePolygon, pointInPolygon } from '../../src/mapper/warp.js';
import { CHART_CORNERS } from '../../src/render/focusChart.js';
import { TUTORIAL_2D, TUTORIAL_3D } from '../../src/help/tutorial.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const shotsArg = argv.includes('--screenshots') ? argv[argv.indexOf('--screenshots') + 1] : null;
const shotDir = shotsArg ? path.resolve(shotsArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-tut-'));
fs.mkdirSync(shotDir, { recursive: true });
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-tut-work-'));
const DSF = shotsArg ? 2 : 1;

const W = 1920;
const H = 1080;
/** Where the corners of the starter quad go (projector pixels), clear of both card positions. */
const PIN = { tl: [560.5, 240.5], tr: [1360.5, 200.5], br: [1400.5, 860.5], bl: [520.5, 820.5] };

/* ------------------------------------------------------------------ helpers */
const results = [];
async function step(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true });
    console.log(`  ✔ ${name}${info ? ` — ${info}` : ''} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false });
    console.log(`  ✘ ${name}\n    ${String(err && err.stack ? err.stack : err).split('\n').slice(0, 8).join('\n    ')}`);
    throw err;
  }
}

const nextFrame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const clearToasts = (page) => page.evaluate(() => (document.getElementById('toasts').innerHTML = ''));
async function shot(page, name) {
  await clearToasts(page);
  await nextFrame(page);
  await page.screenshot({ path: path.join(shotDir, name) });
}

/** Tutorial state as the app keeps it, plus what the card shows. */
const tut = (page) =>
  page.evaluate(() => {
    const { help, store } = window.pmc;
    const mode = store.ui.mode;
    const t = help.help.tutorial;
    const $ = (id) => document.getElementById(id);
    return {
      mode,
      on: t.on,
      step: t.step[mode],
      done: t.done[mode],
      card: !$('tutorial').hidden && getComputedStyle($('tutorial')).display !== 'none',
      title: $('tut-title').textContent,
      status: $('tut-status').textContent,
      next: $('tut-next').textContent,
    };
  });
/** Waits until the card shows step `id` (the card moves on by itself a moment after a step is done). */
async function waitStep(page, id, timeout = 8000) {
  await page.waitForFunction(
    (id) => {
      const mode = window.pmc.store.ui.mode;
      return window.pmc.help.help.tutorial.step[mode] === id && !document.getElementById('tutorial').hidden;
    },
    id,
    { timeout },
  );
  await nextFrame(page);
  const steps = (await tut(page)).mode === '3d' ? TUTORIAL_3D : TUTORIAL_2D;
  const def = steps.find((s) => s.id === id);
  const t = await tut(page);
  assert.ok(t.title.startsWith(def.title), `card title “${t.title}” for step ${id}`);
  return t;
}
const cardAction = (page, id) => page.click(`#tut-actions button[data-tut-act="${id}"]`);

/** The ring on the projection: its centre on the screen, or null when it is not shown. */
const ring = (page) =>
  page.evaluate(() => {
    const el = document.getElementById('tut-ring');
    if (el.hidden || getComputedStyle(el).display === 'none') return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
const near = (a, b, tol = 1.5) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;

const mstate = (page) =>
  page.evaluate(() => JSON.parse(JSON.stringify({ doc: window.pmc.mapper.store.doc, ui: window.pmc.mapper.store.ui })));
const state3d = (page) =>
  page.evaluate(() => JSON.parse(JSON.stringify({ doc: window.pmc.store.doc, ui: { ...window.pmc.store.ui, cv: window.pmc.store.ui.cv } })));

/** Screen (CSS) position of a projector pixel. */
const toScreen = (page, p) =>
  page.evaluate(([x, y]) => {
    const r = document.getElementById('overlay').getBoundingClientRect();
    const { width, height } = window.pmc.store.doc.projector;
    return { x: r.left + (x * r.width) / width, y: r.top + (y * r.height) / height };
  }, p);

/** The anchor the ring shows (tutorial.js nextAnchor): the selected one while it still has to be placed, else the first. */
const anchorToPlace = (page) =>
  page.evaluate(() => {
    const { store, actions } = window.pmc;
    const { width: W, height: H } = store.doc.projector;
    const usable = (a) => {
      if (!a || a.hidden || a.placed) return null;
      const p = actions.predicted(a.id);
      return p && p[2] > 0 && p[0] >= 0 && p[1] >= 0 && p[0] <= W && p[1] <= H ? { id: a.id, label: a.label, p } : null;
    };
    const selected = usable(store.doc.anchors.find((a) => a.id === store.ui.selectedId));
    return selected || store.doc.anchors.map(usable).find(Boolean) || null;
  });

/** Whether a screen point lies under the floating panel or the tutorial card (12 px margin). */
const coveredByUi = (page, { x, y }) =>
  page.evaluate(
    ({ x, y }) =>
      ['floating', 'tutorial'].some((id) => {
        const el = document.getElementById(id);
        if (!el || el.hidden || !el.offsetParent) return false;
        const r = el.getBoundingClientRect();
        return x > r.left - 12 && x < r.right + 12 && y > r.top - 12 && y < r.bottom + 12;
      }),
    { x, y },
  );

async function dragScreen(page, a, b) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}
const drag = async (page, from, to) => dragScreen(page, await toScreen(page, from), await toScreen(page, to));

/** The projected 2D picture (WebGL) at projector pixels, after the next frame. */
const sample = (page, pts) =>
  page.evaluate(async (pts) => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const { renderer, store } = window.pmc.mapper;
    const k = document.getElementById('gl2d').width / store.doc.projector.width;
    return renderer.samplePixels(pts.map(([x, y]) => [x * k, y * k]));
  }, pts);
const lit = (c) => c.slice(0, 3).some((v) => v > 60);
const black = (c) => c.slice(0, 3).every((v) => v < 12);
const white = (c) => c.slice(0, 3).every((v) => v > 235);

/** Highest alpha on the overlay canvas (handles, outlines). */
const overlayMaxAlpha = (page) =>
  page.evaluate(() => {
    const c = document.getElementById('overlay');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let m = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > m) m = d[i];
    return m;
  });

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const close = (a, b, tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

async function enterBeamer(page) {
  await page.setViewportSize({ width: W / DSF, height: H / DSF });
  await page.focus('#overlay');
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.pmc.store.ui.beamer === true, null, { timeout: 5000 });
  await page.waitForTimeout(250);
}
async function exitBeamer(page) {
  await page.focus('#overlay');
  await page.keyboard.press('f');
  await page.waitForFunction(() => window.pmc.store.ui.beamer === false, null, { timeout: 5000 });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(150);
}

/** Clicks a button that downloads a file and keeps the file. */
async function downloadFrom(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), click()]);
  const file = path.join(workDir, dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), file };
}

/* ------------------------------------------------------------------ test */
const { server, url } = await startServer({ port: 0 });
const browser = await chromium.launch();
// a first visit: nothing stored, so the welcome window must show
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: DSF, acceptDownloads: true });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !/GL Driver|favicon/.test(m.text())) consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push(e.message));
page.on('dialog', (d) => d.accept()); // "Project … verwijderen?"

let exitCode = 0;
console.log(`E2E tutorial, aids and projects — ${url}  (screenshots: ${shotDir})`);

try {
  let quadId;

  await step('first visit: the welcome window, then the 2D mapper with the tutorial', async () => {
    await page.goto(url);
    await page.waitForFunction(() => window.pmc && window.pmc.help, null, { timeout: 30000 });
    assert.equal(await page.evaluate(() => document.getElementById('welcome').open), true, 'the welcome window opens on a first visit');
    assert.equal(await page.isChecked('#welcome-tutorial'), true, 'with the tutorial, unless unticked');
    await shot(page, 'welkom.png');
    await page.click('#welcome-2d');
    assert.equal(await page.evaluate(() => document.getElementById('welcome').open), false);
    const t = await waitStep(page, 'intro');
    assert.equal(t.mode, '2d');
    assert.equal(t.on, true);
    assert.equal(await page.getAttribute('#btn-tutorial', 'aria-pressed'), 'true');
    assert.match(await page.textContent('#btn-tutorial'), /Tutorial: aan/);
    assert.equal(t.next.trim(), 'Volgende ▶');
    const st = await mstate(page);
    quadId = st.ui.selectedId;
    assert.ok(quadId, 'the starter quad is selected');
    // the start tips are left to the tutorial
    assert.doesNotMatch(await page.textContent('#toasts'), /sleep de hoeken van het vlak/);
    return `${TUTORIAL_2D.length} steps for 2D, ${TUTORIAL_3D.length} for 3D`;
  });

  await step('tutorial 2D: resolution (highlighted controls, “Resolutie klopt ✓”)', async () => {
    await page.click('#tut-next');
    let t = await waitStep(page, 'projector');
    assert.equal(t.next.trim(), 'Overslaan ▶', 'an open step can be skipped');
    assert.equal(await page.evaluate(() => document.getElementById('proj-preset').classList.contains('tut-target')), true, 'the resolution control is highlighted');
    await cardAction(page, 'confirm');
    await page.waitForFunction(() => /Gelukt/.test(document.getElementById('tut-status').textContent));
    t = await waitStep(page, 'focus');
    assert.ok(t.done.includes('projector'));
    return 'done, card moved on by itself';
  });

  await step('tutorial 2D: focus chart — pixels, editing blocked, Esc', async () => {
    await page.focus('#overlay');
    await page.keyboard.press('1'); // top-left corner of the quad selected
    await cardAction(page, 'focusChart');
    await page.waitForFunction(() => document.body.classList.contains('aid-focus'));
    await nextFrame(page);
    const corners = await page.evaluate(([W, H]) => {
      const c = document.getElementById('aid');
      const k = c.width / W;
      const ctx = c.getContext('2d');
      const at = (x, y) => [...ctx.getImageData(Math.floor(x * k), Math.floor(y * k), 1, 1).data].slice(0, 3);
      return { size: [c.width, c.height], visible: getComputedStyle(c).display !== 'none', px: [at(30, 2), at(W - 30, 2), at(W - 30, H - 2), at(30, H - 2)], centre: at(W / 2, H / 2) };
    }, [W, H]);
    assert.equal(corners.visible, true);
    corners.px.forEach((c, i) => assert.ok(close(c, hex(CHART_CORNERS[i])), `corner marker ${i + 1}: ${c} ≠ ${CHART_CORNERS[i]}`));
    await shot(page, 'scherpstelbeeld.png');
    // nothing behind the chart can be moved by accident
    const before = await mstate(page);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Delete');
    assert.deepEqual((await mstate(page)).doc, before.doc, 'the arrow keys and Delete do nothing while the chart is shown');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.body.classList.contains('aid-focus'));
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('aid')).display), 'none', 'the chart is gone after Esc');
    await waitStep(page, 'beamer');
    return `corner markers ${CHART_CORNERS.join(' ')} on a ${corners.size.join(' × ')} canvas`;
  });

  await step('tutorial 2D: Beamer Mode from the card', async () => {
    await page.setViewportSize({ width: W / DSF, height: H / DSF });
    await cardAction(page, 'beamer');
    await page.waitForFunction(() => window.pmc.store.ui.beamer === true, null, { timeout: 5000 });
    await waitStep(page, 'corners');
    const frame = await page.evaluate(() => {
      const o = document.getElementById('overlay');
      const r = o.getBoundingClientRect();
      return [o.width, o.height, r.left, r.top];
    });
    assert.deepEqual(frame, [W, H, 0, 0], '1:1 on the beamer');
    assert.equal(await page.isVisible('#floating'), true);
    return 'frame 1920 × 1080 at (0, 0)';
  });

  await step('tutorial 2D: the four corners, dragged where the ring points', async () => {
    const order = [['tl', 0], ['tr', 1], ['br', 3], ['bl', 2]]; // clockwise, as the ring asks
    for (const [n, [key, index]] of order.entries()) {
      await nextFrame(page);
      const s = (await mstate(page)).doc.surfaces.find((x) => x.id === quadId);
      const handle = await toScreen(page, s.points[index]);
      const r = await ring(page);
      assert.ok(r && near(r, handle), `ring at ${JSON.stringify(r)}, corner ${key} at ${JSON.stringify(handle)}`);
      // the card never covers the handle to drag
      const covered = await page.evaluate(({ x, y }) => {
        const el = document.getElementById('tutorial');
        const c = el.getBoundingClientRect();
        const f = document.getElementById('floating').getBoundingClientRect();
        const r = (b) => [b.left, b.top, b.right, b.bottom].map(Math.round).join(',');
        return x >= c.left && x <= c.right && y >= c.top && y <= c.bottom ? `card ${r(c)} (${el.className}), floating panel ${r(f)}` : '';
      }, handle);
      assert.equal(covered, '', `the card covers corner ${key} at ${handle.x.toFixed(0)},${handle.y.toFixed(0)}`);
      if (n === 1) await shot(page, 'tutorial-hoeken.png');
      await dragScreen(page, handle, await toScreen(page, PIN[key]));
      const st = await mstate(page);
      assert.deepEqual(st.doc.surfaces.find((x) => x.id === quadId).points[index], PIN[key]);
      if (n < 3) {
        await page.waitForFunction((n) => new RegExp(`${n} van 4 hoeken`).test(document.getElementById('tut-status').textContent), n + 1);
      }
    }
    const t = await waitStep(page, 'nudge');
    assert.ok(t.done.includes('corners'));
    return 'ring followed TL → TR → BR → BL';
  });

  await step('tutorial 2D: arrow keys, test picture, second quad', async () => {
    const st = await mstate(page);
    assert.equal(st.ui.selectedPoint, 2, 'the last dragged corner stays selected');
    const r = await ring(page);
    assert.ok(r && near(r, await toScreen(page, PIN.bl)), 'the ring marks the selected point');
    await page.focus('#overlay');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    PIN.bl = [PIN.bl[0] + 3, PIN.bl[1]];
    assert.deepEqual((await mstate(page)).doc.surfaces.find((x) => x.id === quadId).points[2], PIN.bl);
    await waitStep(page, 'picture');
    await cardAction(page, 'checker');
    assert.equal((await mstate(page)).doc.surfaces.find((x) => x.id === quadId).pattern, 'checker');
    await waitStep(page, 'more');
    await cardAction(page, 'addQuad');
    await waitStep(page, 'bend');
    return 'nudged 3 px, checker, 2 quads';
  });

  let gridId;
  let maskId;
  await step('tutorial 2D: bend a grid, then a mask covers it (black in the projected pixels)', async () => {
    await cardAction(page, 'addGrid');
    let st = await mstate(page);
    const grid = st.doc.surfaces[st.doc.surfaces.length - 1];
    gridId = grid.id;
    assert.equal(grid.points.length, 9);
    // a plain white grid, so the mask is easy to see in the pixels
    await page.evaluate(() => {
      window.pmc.mapper.actions.setSource('color');
      window.pmc.mapper.actions.setProp({ color: '#ffffff' });
    });
    await drag(page, grid.points[4], [grid.points[4][0] + 60, grid.points[4][1] + 40]);
    await waitStep(page, 'mask');
    await cardAction(page, 'addMask');
    st = await mstate(page);
    const mask = st.doc.surfaces[st.doc.surfaces.length - 1];
    maskId = mask.id;
    assert.equal(mask.mask, true);
    assert.equal(st.ui.selectedId, maskId, 'the new mask is selected');
    assert.match(await page.textContent(`#m-surface-list li[data-sid="${maskId}"]`), /Masker 1.*masker \(zwart\)/s);
    const g = st.doc.surfaces.find((x) => x.id === gridId);
    const gridPoly = outlinePolygon(warpOf(g), g);
    const maskPoly = outlinePolygon(warpOf(mask), mask);
    const centre = mask.points.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
    const outside = [g.points[0][0] + 20, g.points[0][1] + 20];
    assert.ok(pointInPolygon(centre, gridPoly) && pointInPolygon(centre, maskPoly));
    assert.ok(pointInPolygon(outside, gridPoly) && !pointInPolygon(outside, maskPoly));
    const [under, beside] = await sample(page, [centre, outside]);
    assert.ok(black(under), `under the mask: ${under}`);
    assert.ok(white(beside), `the grid next to the mask: ${beside}`);
    // interactive content: "do it for me" puts water ripples on the grid; a done step stays done,
    // so Ctrl+Z brings the white grid back for the steps that follow
    await waitStep(page, 'interactive');
    await cardAction(page, 'interactive');
    let ia = await mstate(page);
    const water = ia.doc.surfaces.find((x) => x.id === gridId);
    assert.equal(water.source, 'interactive');
    assert.equal(water.app, 'water');
    await page.waitForSelector('#floating [data-m-when="interactive"]', { state: 'visible' }); // Beamer Mode: in the floating panel
    await waitStep(page, 'hide');
    await page.keyboard.press('Control+z');
    ia = await mstate(page);
    assert.equal(ia.doc.surfaces.find((x) => x.id === gridId).source, 'color');
    assert.ok((await tut(page)).done.includes('interactive'));
    return `mask black (${under.slice(0, 3)}), grid beside it white`;
  });

  await step('tutorial 2D: H hides everything (the card too), H brings it back', async () => {
    await page.focus('#overlay');
    await page.keyboard.press('h');
    await page.waitForFunction(() => window.pmc.store.ui.uiHidden === true);
    await nextFrame(page);
    assert.equal(await page.isVisible('#tutorial'), false, 'the card is not projected');
    assert.equal(await page.isVisible('#tut-ring'), false);
    assert.equal(await overlayMaxAlpha(page), 0, 'no handles');
    await page.keyboard.press('h');
    await waitStep(page, 'save');
    return 'card hidden with the rest';
  });

  await step('tutorial 2D: name the project from the card, skip the export, finish', async () => {
    await cardAction(page, 'projects');
    await page.waitForFunction(() => document.getElementById('projects').open);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'proj-name', 'an unnamed project invites a name');
    await page.keyboard.type('Etalage Kerst');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.pmc.projects.info().named);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('projects').open);
    await nextFrame(page); // the header is drawn with the next frame
    assert.match(await page.textContent('#project-name'), /Etalage Kerst/);
    let t = await waitStep(page, 'export');
    assert.equal(t.next.trim(), 'Overslaan ▶');
    await page.click('#tut-next');
    t = await waitStep(page, 'done');
    assert.equal(t.next.trim(), 'Afsluiten ✓');
    const done = t.done;
    for (const s of TUTORIAL_2D) if (!['export', 'done'].includes(s.id)) assert.ok(done.includes(s.id), `step ${s.id} done`);
    await page.click('#tut-next');
    await page.waitForFunction(() => document.getElementById('tutorial').hidden);
    t = await tut(page);
    assert.equal(t.on, false);
    assert.match(await page.textContent('#btn-tutorial'), /Tutorial: uit/);
    await exitBeamer(page);
    return `${done.length}/${TUTORIAL_2D.length} steps done, export skipped`;
  });

  await step('tutorial on / off: 🎓, minimise, help window (steps, panel explanations)', async () => {
    await page.click('#btn-tutorial');
    let t = await waitStep(page, 'intro'); // finished: on again = from the start
    assert.equal(t.on, true);
    await page.click('#tut-min');
    await nextFrame(page);
    assert.equal(await page.isVisible('#tutorial'), false);
    assert.equal(await page.isVisible('#tut-pill'), true);
    assert.match(await page.textContent('#tut-pill'), /Stap 1\/15/);
    await page.click('#tut-pill');
    await nextFrame(page);
    assert.equal(await page.isVisible('#tutorial'), true);
    await page.click('#tut-close');
    await nextFrame(page);
    assert.equal((await tut(page)).on, false);
    assert.equal(await page.isVisible('#tutorial'), false);
    // help window: ? key
    await page.focus('#overlay');
    await page.keyboard.press('?');
    await page.waitForFunction(() => document.getElementById('help').open);
    assert.equal(await page.locator('#help-steps li').count(), TUTORIAL_2D.length);
    assert.ok((await page.locator('#help-keys tr').count()) > 15, 'all shortcuts');
    assert.ok((await page.locator('#help-faq details').count()) >= 6, 'frequent problems');
    await shot(page, 'hulp.png');
    // the panels' explanations off and on again
    const hint = '#panel section .hint:not([id])';
    assert.equal(await page.locator(hint).first().isVisible(), true);
    await page.uncheck('#help-hints');
    await nextFrame(page);
    assert.equal(await page.evaluate(() => document.body.classList.contains('no-hints')), true);
    assert.equal(await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)).display, hint), 'none');
    await page.check('#help-hints');
    await nextFrame(page);
    assert.notEqual(await page.evaluate((sel) => getComputedStyle(document.querySelector(sel)).display, hint), 'none');
    // keys behind the window do nothing while it is open
    const before = await mstate(page);
    await page.keyboard.press('n');
    assert.equal((await mstate(page)).doc.surfaces.length, before.doc.surfaces.length, 'N must not add a quad behind the help window');
    // jump to a step from the list: the tutorial comes back on there
    await page.click('#help-steps button[data-step="mask"]');
    t = await waitStep(page, 'mask');
    assert.equal(t.on, true);
    assert.equal(await page.evaluate(() => document.getElementById('help').open), false);
    assert.match(t.status, /Gelukt/, 'a step that was done shows it');
    await page.click('#btn-tutorial');
    await nextFrame(page);
    assert.equal((await tut(page)).on, false);
    return 'on, minimised, off, help window, hints off/on, jump to a step';
  });

  await step('aids: blackout (B), test pattern everywhere (T), solo (S) — the mapping stays the same', async () => {
    const before = await mstate(page);
    const g = before.doc.surfaces.find((x) => x.id === gridId);
    const mask = before.doc.surfaces.find((x) => x.id === maskId);
    const maskCentre = mask.points.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
    const besideMask = [g.points[0][0] + 20, g.points[0][1] + 20];
    // spots on the first quad (checker) outside every other surface
    const others = before.doc.surfaces.filter((x) => x.id !== quadId).map((x) => outlinePolygon(warpOf(x), x));
    const quad = before.doc.surfaces.find((x) => x.id === quadId);
    const quadPoly = outlinePolygon(warpOf(quad), quad);
    const spots = [];
    for (let x = 1270; x <= 1340; x += 10) for (let y = 760; y <= 820; y += 10) if (pointInPolygon([x, y], quadPoly) && !others.some((p) => pointInPolygon([x, y], p))) spots.push([x, y]);
    assert.ok(spots.length >= 8, 'spots on the first quad only');
    const base = await sample(page, [maskCentre, besideMask, ...spots]);
    assert.ok(black(base[0]) && white(base[1]) && base.slice(2).some(lit));

    // B: the pictures disappear, the handles stay
    await page.focus('#overlay');
    await page.keyboard.press('b');
    await nextFrame(page);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('gl2d')).visibility), 'hidden');
    assert.ok((await overlayMaxAlpha(page)) > 0, 'handles stay visible during the blackout');
    assert.equal(await page.getAttribute('#aid-blackout', 'aria-pressed'), 'true');
    await page.keyboard.press('b');
    await nextFrame(page);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('gl2d')).visibility), 'visible');

    // T: the alignment grid instead of the pictures (a mask stays black)
    await page.keyboard.press('t');
    let px = await sample(page, [maskCentre, besideMask]);
    assert.ok(black(px[0]), 'the mask stays black with the test pattern');
    assert.ok(!white(px[1]), `the white grid shows the test pattern: ${px[1]}`);
    assert.equal(await page.getAttribute('#aid-testall', 'aria-pressed'), 'true');
    await shot(page, 'testbeeld-overal.png');
    await page.keyboard.press('t');
    px = await sample(page, [besideMask]);
    assert.ok(white(px[0]));

    // S: only the selected surface (the grid): its masked middle shows, the first quad is gone
    await page.click(`#m-surface-list li[data-sid="${gridId}"] .name`);
    await page.focus('#overlay');
    await page.keyboard.press('s');
    px = await sample(page, [maskCentre, besideMask, ...spots]);
    assert.ok(white(px[0]), `solo: the mask is not drawn either (${px[0]})`);
    assert.ok(white(px[1]));
    assert.ok(px.slice(2).every(black), 'solo: the other surfaces are black');
    await page.keyboard.press('s');
    px = await sample(page, [maskCentre, ...spots]);
    assert.ok(black(px[0]) && px.slice(1).some(lit), 'everything back');
    assert.deepEqual((await mstate(page)).doc, before.doc, 'the aids do not change the mapping');
    return `${spots.length} spots checked`;
  });

  let mainId;
  await step('projects: new (empty, own undo history), name, open, copy, delete', async () => {
    mainId = await page.evaluate(() => window.pmc.projects.info().id);
    const main = await mstate(page);
    await page.click('#btn-projects');
    await page.waitForFunction(() => document.getElementById('projects').open);
    assert.equal(await page.inputValue('#proj-name'), 'Etalage Kerst');
    assert.equal(await page.locator('#proj-list li').count(), 1);
    assert.match(await page.getAttribute('#proj-list li.current .proj-thumb img', 'src'), /^data:image\/jpeg;base64,/);
    // new project: an empty mapping, the window stays open for its name
    await page.click('#proj-new');
    await page.waitForFunction((id) => window.pmc.projects.info().id !== id, mainId);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'proj-name');
    await page.keyboard.type('Garage');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.pmc.projects.info().name === 'Garage' && window.pmc.projects.info().named);
    let st = await mstate(page);
    assert.equal(st.doc.surfaces.length, 1, 'a new project starts with one quad');
    assert.equal(await page.evaluate(() => window.pmc.mapper.store.canUndo() || window.pmc.store.canUndo()), false, 'no undo back into the other project');
    assert.equal(await page.locator('#proj-list li').count(), 2);
    await shot(page, 'projecten.png');
    // open the first one again
    await page.click(`#proj-list li[data-pid="${mainId}"] button[data-pact="open"]`);
    await page.waitForFunction((id) => window.pmc.projects.info().id === id && !document.getElementById('projects').open, mainId);
    st = await mstate(page);
    assert.deepEqual(st.doc.surfaces, main.doc.surfaces, 'the project comes back as it was');
    await nextFrame(page);
    assert.deepEqual(
      await page.evaluate(() => window.pmc.projects.projects.list().map((m) => m.name).sort()),
      ['Etalage Kerst', 'Garage'],
      'closing the window does not give the opened project the name of the previous one',
    );
    assert.equal(await page.evaluate(() => window.pmc.mapper.store.canUndo()), false);
    // copy and delete (in the window)
    await page.click('#btn-projects');
    const garageId = await page.evaluate(() => window.pmc.projects.projects.list().find((m) => m.name === 'Garage').id);
    await page.click(`#proj-list li[data-pid="${garageId}"] button[data-pact="duplicate"]`);
    await page.waitForFunction(() => document.querySelectorAll('#proj-list li').length === 3);
    const copy = await page.evaluate(() => window.pmc.projects.projects.list().find((m) => m.name === 'Garage (kopie)'));
    assert.ok(copy, 'copy named “Garage (kopie)”');
    await page.click(`#proj-list li[data-pid="${copy.id}"] button[data-pact="remove"]`);
    await page.waitForFunction(() => document.querySelectorAll('#proj-list li').length === 2);
    assert.equal(await page.evaluate(() => window.pmc.projects.info().id), mainId, 'deleting another project keeps the open one');
    return 'Etalage Kerst ⇄ Garage, copy deleted';
  });

  await step('projects: download, import as a new project, delete the open project, reload', async () => {
    const garageId = await page.evaluate(() => window.pmc.projects.projects.list().find((m) => m.name === 'Garage').id);
    const dl = await downloadFrom(page, () => page.click(`#proj-list li[data-pid="${garageId}"] button[data-pact="download"]`));
    assert.equal(dl.name, 'Garage.json');
    const json = JSON.parse(fs.readFileSync(dl.file, 'utf8'));
    assert.equal(json.project.name, 'Garage');
    assert.equal(json.mapper.surfaces.length, 1);
    await page.setInputFiles('#proj-import', dl.file);
    await page.waitForFunction(() => window.pmc.projects.projects.list().length === 3 && !document.getElementById('projects').open);
    const imported = await page.evaluate(() => window.pmc.projects.info());
    assert.equal(imported.name, 'Garage');
    assert.notEqual(imported.id, garageId, 'imported as a new project');
    assert.equal((await mstate(page)).doc.surfaces.length, 1);
    // deleting the open project continues in the most recent other one
    await page.click('#btn-projects');
    await page.click(`#proj-list li[data-pid="${imported.id}"] button[data-pact="remove"]`);
    await page.waitForFunction((id) => window.pmc.projects.info().id === id, mainId);
    await page.keyboard.press('Escape');
    assert.equal((await mstate(page)).doc.surfaces.length, 4);
    // thumbnails: a small JPEG of the projection
    const thumb = await page.evaluate(async (id) => {
      const src = window.pmc.projects.projects.thumb(id);
      const img = new Image();
      img.src = src;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight, src.length];
    }, mainId);
    assert.deepEqual(thumb.slice(0, 2), [192, 108]);
    // reload: the open project comes back
    const before = await mstate(page);
    await page.waitForTimeout(900);
    await page.reload();
    await page.waitForFunction(() => window.pmc && window.pmc.projects, null, { timeout: 30000 });
    await nextFrame(page);
    assert.equal(await page.evaluate(() => document.getElementById('welcome').open), false, 'the welcome window only comes once');
    assert.equal(await page.evaluate(() => window.pmc.projects.info().id), mainId);
    assert.match(await page.textContent('#project-name'), /Etalage Kerst/);
    assert.deepEqual((await mstate(page)).doc.surfaces, before.doc.surfaces);
    assert.equal(await page.evaluate(() => window.pmc.projects.projects.list().length), 2);
    return `${dl.name} imported; thumbnail ${thumb[0]} × ${thumb[1]} (${(thumb[2] / 1024).toFixed(1)} kB)`;
  });

  await step('tutorial 3D: object, Beamer Mode, six anchors where the ring shows them, calibration', async () => {
    await page.click('#tab-3d');
    await page.waitForFunction(() => window.pmc.store.ui.mode === '3d');
    await page.waitForFunction(() => window.pmc.store.ui.cv.status === 'ready', null, { timeout: 60000 });
    await page.click('#btn-tutorial');
    let t = await waitStep(page, 'intro');
    assert.equal(t.mode, '3d');
    await page.click('#tut-next');
    await waitStep(page, 'projector'); // after the reload nothing is known about this session
    await cardAction(page, 'confirm');
    await waitStep(page, 'object');
    assert.equal(await page.evaluate(() => document.getElementById('box-fields').classList.contains('tut-target')), true);
    await cardAction(page, 'confirm');
    await waitStep(page, 'focus');
    await page.click('#tut-next'); // skip
    await waitStep(page, 'beamer');
    await enterBeamer(page);
    await waitStep(page, 'anchors');
    // where the anchors are predicted now; the "real" corners are all 12, 8 px off (a slightly
    // turned beamer), so the calibration can match them exactly
    const start = await page.evaluate(() => Object.fromEntries(window.pmc.store.doc.anchors.map((a) => [a.id, window.pmc.actions.predicted(a.id)])));
    const target = (id) => [start[id][0] + 12, start[id][1] + 8];
    let placed = 0;
    while (placed < 6) {
      // let the calibration settle: the prediction (and the ring) follow it
      await page.waitForFunction(() => {
        const { store, service } = window.pmc;
        const n = store.doc.anchors.filter((a) => a.placed && !a.hidden).length;
        return !store.ui.dragging && (n < 4 || (store.doc.solution && !service.isStale(store.doc)));
      }, null, { timeout: 15000 });
      await nextFrame(page);
      let next = await anchorToPlace(page);
      // on a small screen the floating panel can lie over it: Tab chooses the next anchor and
      // the ring follows the choice (as a person would do; the panel could also be dragged away)
      for (let tries = 0; next && (await coveredByUi(page, await toScreen(page, next.p))) && tries < 8; tries++) {
        await page.focus('#overlay');
        await page.keyboard.press('Tab');
        await nextFrame(page);
        next = await anchorToPlace(page);
      }
      assert.ok(next, 'an anchor to place');
      const at = await toScreen(page, next.p);
      const r = await ring(page);
      assert.ok(r && near(r, at), `ring ${JSON.stringify(r)} at anchor ${next.label} ${JSON.stringify(at)}`);
      if (placed === 2) await shot(page, 'tutorial-3d-ankers.png');
      await dragScreen(page, at, await toScreen(page, target(next.id)));
      await page.waitForFunction((id) => window.pmc.store.doc.anchors.find((a) => a.id === id).placed, next.id);
      placed++;
    }
    // more-anchors and check-rms are done together: the card goes on to the fine-tuning
    t = await waitStep(page, 'fine', 15000);
    for (const id of ['anchors', 'more-anchors', 'check-rms']) assert.ok(t.done.includes(id), `${id} done`);
    const s = await state3d(page);
    assert.ok(s.doc.solution.rms < 1.5 && s.doc.solution.count >= 6, `RMS ${s.doc.solution.rms}`);
    return `6 anchors, RMS ${s.doc.solution.rms.toFixed(2)} px`;
  });

  await step('tutorial 3D: arrow keys, H, Blender export from the card, finish', async () => {
    await page.focus('#overlay');
    await page.keyboard.press('ArrowLeft');
    await waitStep(page, 'hide');
    await page.keyboard.press('h');
    await page.waitForFunction(() => window.pmc.store.ui.uiHidden);
    await page.keyboard.press('h');
    await waitStep(page, 'export');
    const dl = await downloadFrom(page, () => cardAction(page, 'export3d'));
    assert.match(dl.name, /\.py$/);
    // the project already has a name, so that step was done in the background
    let t = await waitStep(page, 'done');
    assert.ok(t.done.includes('save') && t.done.includes('export'));
    await page.click('#tut-next');
    await page.waitForFunction(() => document.getElementById('tutorial').hidden);
    t = await tut(page);
    assert.equal(t.on, false);
    await exitBeamer(page);
    return `${dl.name}; ${t.done.length}/${TUTORIAL_3D.length} steps done`;
  });

  await step('no errors in the browser console', async () => {
    assert.deepEqual(consoleErrors, []);
  });
} catch {
  exitCode = 1;
} finally {
  await browser.close();
  server.close();
  fs.rmSync(workDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} steps passed. Screenshots: ${shotDir}`);
process.exit(exitCode || (failed ? 1 : 0));
