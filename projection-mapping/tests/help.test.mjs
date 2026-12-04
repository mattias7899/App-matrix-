/**
 * Guidance and project tools (run with `npm test`): the step-by-step tutorial (steps, checks,
 * progress, remembered state), the alignment aids of the 2D mapper (test picture on every
 * surface, solo), masks, and the named projects in localStorage.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  TUTORIALS,
  TUTORIAL_MODES,
  defaultHelp,
  normalizeHelp,
  latchDone,
  tutorialView,
  goNext,
  goPrev,
  goTo,
  markDone,
  restartTutorial,
  finishTutorial,
  setTutorialOn,
  stepIndex,
  nextOpenIndex,
  isFinished,
  cornerSurface,
  movedCorners,
  isBent,
  nextAnchor,
} from '../src/help/tutorial.js';
import { WORKFLOW, FAQ } from '../src/help/helpContent.js';
import { createDefaultMapperDoc, makeSurface, makeMask, setMask, normalizeMapperDoc, surfaceKind, MASK_COLOR } from '../src/mapper/surfaces.js';
import { viewDoc, aidsSummary } from '../src/mapper/aids.js';
import { createProjectStore, summarize, cleanName } from '../src/storage/projects.js';
import { createDefaultDoc } from '../src/core/defaults.js';
import { createStore } from '../src/core/store.js';
import { cornerIndices } from '../src/mapper/warp.js';

/* ------------------------------------------------------------------ helpers */

function mapperDoc(n = 1) {
  const doc = createDefaultMapperDoc({ width: 1920, height: 1080 });
  while (doc.surfaces.length < n) doc.surfaces.push(makeSurface(doc));
  return doc;
}

/** A context as helpUi.js builds it. */
function ctx(over = {}) {
  return {
    mode: '2d',
    ui: { beamer: false, uiHidden: false, focusChart: false, blackout: false, cv: { status: 'ready' }, selectedId: null },
    doc2d: mapperDoc(),
    mui: { selectedId: null, selectedPoint: null },
    doc3d: createDefaultDoc(),
    events: new Set(),
    moved: new Map(),
    project: { named: false },
    predict: () => null,
    ...over,
  };
}

function memoryStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

/* ------------------------------------------------------------------ step definitions */

test('tutorial: both modes have unique step ids, texts and a closing step', () => {
  for (const mode of TUTORIAL_MODES) {
    const steps = TUTORIALS[mode];
    assert.ok(steps.length >= 10, `${mode}: enough steps`);
    assert.equal(new Set(steps.map((s) => s.id)).size, steps.length, `${mode}: unique ids`);
    assert.equal(steps[0].manual, true, 'starts with an introduction');
    assert.equal(steps.at(-1).final, true, 'ends with a closing step');
    assert.equal(steps.filter((s) => s.final).length, 1);
    for (const s of steps) {
      assert.ok(typeof s.title === 'string' && s.title.length > 5, `${mode}/${s.id}: title`);
      const body = typeof s.body === 'function' ? s.body(ctx({ mode })) : s.body;
      assert.ok(typeof body === 'string' && body.length > 40, `${mode}/${s.id}: body`);
      assert.ok(s.manual || typeof s.check === 'function', `${mode}/${s.id}: has a check or is manual`);
      for (const sel of [...(s.target || []), ...(s.beamerTarget || [])]) assert.equal(typeof sel, 'string');
      // no unbalanced tags in the html
      for (const tag of ['b', 'p', 'kbd', 'i', 'ul', 'li']) {
        const open = (body.match(new RegExp(`<${tag}>`, 'g')) || []).length;
        const close = (body.match(new RegExp(`</${tag}>`, 'g')) || []).length;
        assert.equal(open, close, `${mode}/${s.id}: <${tag}> balanced`);
      }
    }
  }
  assert.ok(WORKFLOW['2d'].length >= 5 && WORKFLOW['3d'].length >= 5);
  assert.ok(FAQ.length >= 8 && FAQ.every((f) => f.q && f.a));
});

test('tutorial: the remembered state is validated', () => {
  assert.deepEqual(normalizeHelp(null), defaultHelp());
  assert.deepEqual(normalizeHelp('rubbish'), defaultHelp());
  const h = normalizeHelp({
    welcomeSeen: true,
    hints: false,
    tutorial: { on: false, minimized: true, step: { '2d': 'corners', '3d': 'nope' }, done: { '2d': ['beamer', 'x', 'intro', 'beamer'], '3d': 'bad' } },
  });
  assert.equal(h.welcomeSeen, true);
  assert.equal(h.hints, false);
  assert.equal(h.tutorial.on, false);
  assert.equal(h.tutorial.minimized, true);
  assert.equal(h.tutorial.step['2d'], 'corners');
  assert.equal(h.tutorial.step['3d'], 'intro', 'unknown step → first step');
  assert.deepEqual(h.tutorial.done['2d'], ['intro', 'beamer'], 'unknown and duplicate ids dropped, step order kept');
  assert.deepEqual(h.tutorial.done['3d'], []);
  // what the end-to-end tests store to skip the welcome
  const e2e = normalizeHelp({ v: 1, welcomeSeen: true, tutorial: { on: false } });
  assert.equal(e2e.tutorial.on, false);
  assert.equal(e2e.hints, true);
});

test('tutorial: checks latch, done steps are skipped, manual steps wait for "Volgende"', () => {
  let help = normalizeHelp({ welcomeSeen: true });
  const c = ctx();
  assert.equal(tutorialView(help, '2d', c).step.id, 'intro');
  // nothing done yet
  let r = latchDone(help, '2d', c);
  assert.equal(r.help, help, 'unchanged object when nothing is done');
  assert.deepEqual(r.newlyDone, []);

  // the beamer resolution was set and Beamer Mode entered before the tutorial got there
  c.events.add('projector');
  c.ui.beamer = true;
  r = latchDone(help, '2d', c);
  assert.deepEqual(r.newlyDone, ['projector', 'beamer']);
  help = r.help;
  // it stays done when the condition goes away (Beamer Mode left again)
  c.ui.beamer = false;
  assert.deepEqual(latchDone(help, '2d', c).newlyDone, []);
  assert.ok(help.tutorial.done['2d'].includes('beamer'));

  // intro → projector is done, so "Volgende" goes on to focus (optional, not done)
  help = goNext(help, '2d');
  assert.equal(tutorialView(help, '2d', c).step.id, 'focus');
  assert.ok(help.tutorial.done['2d'].includes('intro'), 'a text-only step counts as done once read');
  help = goNext(help, '2d');
  assert.equal(tutorialView(help, '2d', c).step.id, 'corners', 'beamer (done) is skipped');
  help = goPrev(help, '2d');
  assert.equal(tutorialView(help, '2d', c).step.id, 'beamer', '"Vorige" still shows done steps');
  const v = tutorialView(help, '2d', c);
  assert.equal(v.done, true);
  assert.equal(v.doneCount, 3);
  assert.equal(v.total, TUTORIALS['2d'].length);

  // a manual step never latches by itself
  let fresh = goTo(normalizeHelp({ welcomeSeen: true }), '2d', 'intro');
  assert.ok(!latchDone(fresh, '2d', c).help.tutorial.done['2d'].includes('intro'));
  help = goTo(help, '2d', 'intro');
  // a confirm button marks a step done by hand
  help = markDone(help, '2d', 'focus');
  assert.ok(help.tutorial.done['2d'].includes('focus'));
  assert.equal(markDone(help, '2d', 'focus'), help, 'marking twice changes nothing');
  assert.equal(markDone(help, '2d', 'nonsense'), help);
  // the modes have separate progress
  assert.deepEqual(help.tutorial.done['3d'], []);
  assert.equal(stepIndex(help, '3d'), 0);
});

test('tutorial: the end, switching off and on, restarting', () => {
  let help = normalizeHelp({ welcomeSeen: true });
  const steps = TUTORIALS['3d'];
  help = goTo(help, '3d', steps.length - 1);
  assert.equal(nextOpenIndex(help, '3d'), steps.length - 1, 'the closing step is the last one');
  help = finishTutorial(help, '3d');
  assert.equal(help.tutorial.on, false);
  assert.ok(isFinished(help, '3d'));
  assert.ok(!isFinished(help, '2d'));
  // switching a finished tutorial on starts it again from the beginning
  help = setTutorialOn(help, true, '3d');
  assert.equal(help.tutorial.on, true);
  assert.equal(help.tutorial.step['3d'], 'intro');
  assert.deepEqual(help.tutorial.done['3d'], []);
  // off and on in the middle keeps the place
  help = goTo(help, '3d', 'anchors');
  help = setTutorialOn(help, false, '3d');
  help = setTutorialOn(help, true, '3d');
  assert.equal(help.tutorial.step['3d'], 'anchors');
  const minimized = { ...help, tutorial: { ...help.tutorial, minimized: true } };
  assert.equal(setTutorialOn(minimized, true, '3d').tutorial.minimized, false, 'switching on shows the card');
  help = restartTutorial(help, '3d');
  assert.equal(help.tutorial.step['3d'], 'intro');
});

/* ------------------------------------------------------------------ 2D checks */

test('tutorial 2D: four corners, progress and the ring on the next corner', () => {
  const doc = mapperDoc(2);
  const [a, b] = doc.surfaces;
  const c = ctx({ doc2d: doc, mui: { selectedId: a.id, selectedPoint: null } });
  const step = TUTORIALS['2d'].find((s) => s.id === 'corners');
  assert.equal(cornerSurface(c).id, a.id, 'the selected surface');
  assert.deepEqual(step.ring(c), a.points[0], 'ring on corner 1 (top-left) first');
  assert.equal(step.progress(c).n, 0);
  // the top-right and the bottom-left corner were dragged
  c.moved.set(a.id, new Set([1, 2]));
  assert.equal(step.progress(c).n, 2);
  assert.match(step.progress(c).text, /2 van 4 hoeken/);
  assert.deepEqual(step.ring(c), a.points[0]);
  c.moved.get(a.id).add(0);
  assert.deepEqual(step.ring(c), a.points[3], 'then bottom-right (clockwise)');
  assert.equal(step.check(c), false);
  c.moved.get(a.id).add(3);
  assert.equal(step.check(c), true);
  assert.equal(step.ring(c), null);
  // corners of a grid are its outer corners, inner points do not count
  const g = makeSurface(doc, { cols: 3, rows: 3 });
  doc.surfaces.push(g);
  c.mui.selectedId = g.id;
  c.moved.set(g.id, new Set([1, 3, 4, 5, 7]));
  assert.equal(movedCorners(c, g).length, 0);
  c.moved.set(g.id, new Set(cornerIndices(g)));
  assert.equal(movedCorners(c, g).length, 4);
  // nothing selected: the front-most visible surface
  c.mui.selectedId = null;
  g.visible = false;
  assert.equal(cornerSurface(c).id, b.id);
  // without surfaces the card offers "Add Quad"
  const empty = ctx({ doc2d: { ...doc, surfaces: [] } });
  assert.deepEqual(step.actions(empty).map((x) => x.id), ['addQuad']);
  assert.match(step.body(empty), /nog geen vlak/);
});

test('tutorial 2D: picture, more surfaces, bending, masks, H, saving, export', () => {
  const steps = Object.fromEntries(TUTORIALS['2d'].map((s) => [s.id, s]));
  const doc = mapperDoc(1);
  const c = ctx({ doc2d: doc });
  assert.equal(steps.picture.check(c), false, 'the alignment grid is the default picture');
  doc.surfaces[0].pattern = 'checker';
  assert.equal(steps.picture.check(c), true);
  doc.surfaces[0].pattern = 'grid';
  doc.surfaces[0].source = 'media';
  assert.equal(steps.picture.check(c), true);

  assert.equal(steps.more.check(c), false);
  doc.surfaces.push(makeMask(doc));
  assert.equal(steps.more.check(c), false, 'a mask is not a second surface');
  assert.equal(steps.mask.check(c), true);
  doc.surfaces.push(makeSurface(doc));
  assert.equal(steps.more.check(c), true);

  const grid = makeSurface(doc, { cols: 3, rows: 3 });
  doc.surfaces.push(grid);
  assert.equal(isBent(grid), false);
  assert.equal(steps.bend.check(c), false);
  grid.points[4] = [grid.points[4][0] + 1, grid.points[4][1]];
  assert.equal(isBent(grid), false, 'within the tolerance');
  grid.points[4] = [grid.points[4][0] + 25, grid.points[4][1] - 10];
  assert.equal(isBent(grid), true);
  assert.equal(steps.bend.check(c), true);
  // moving all points together is not bending
  const moved = makeSurface(doc, { cols: 3, rows: 3 });
  moved.points = moved.points.map(([x, y]) => [x + 40, y + 13]);
  assert.equal(isBent(moved), false);

  assert.equal(steps.hide.check(c), false);
  c.events.add('hidden');
  c.ui.uiHidden = true;
  assert.equal(steps.hide.check(c), false, 'done once everything is back');
  c.ui.uiHidden = false;
  assert.equal(steps.hide.check(c), true);

  assert.equal(steps.save.check(c), false);
  c.project.named = true;
  assert.equal(steps.save.check(c), true);
  c.events.add('export2d');
  assert.equal(steps.export.check(c), true);

  c.events.add('focusChart');
  c.ui.focusChart = true;
  assert.equal(steps.focus.check(c), false, 'the chart must be closed again');
  assert.match(steps.focus.actions(c)[0].label, /sluiten/);
  c.ui.focusChart = false;
  assert.equal(steps.focus.check(c), true);

  c.mui = { selectedId: doc.surfaces[0].id, selectedPoint: 2 };
  assert.deepEqual(steps.nudge.ring(c), doc.surfaces[0].points[2], 'nudge: ring on the selected point');
  c.mui.selectedPoint = null;
  assert.equal(steps.nudge.ring(c), null);
});

/* ------------------------------------------------------------------ 3D checks */

test('tutorial 3D: anchors, the ring on the predicted position, accuracy', () => {
  const steps = Object.fromEntries(TUTORIALS['3d'].map((s) => [s.id, s]));
  const doc = createDefaultDoc();
  const predicted = new Map(doc.anchors.map((a, i) => [a.id, [100 + i * 50, 200 + i * 10, 2]]));
  const c = ctx({ mode: '3d', doc3d: doc, predict: (id) => predicted.get(id) || null });
  // anchor 1 behind the beamer, anchor 2 outside the picture: the ring goes to anchor 3
  predicted.set(doc.anchors[0].id, [10, 10, -1]);
  predicted.set(doc.anchors[1].id, [-40, 10, 3]);
  assert.equal(nextAnchor(c).anchor.id, doc.anchors[2].id);
  assert.deepEqual(steps.anchors.ring(c), predicted.get(doc.anchors[2].id).slice(0, 2));
  // the user chose another anchor (Tab, 1…9, the list): the ring goes there, but only to one
  // that still has to be placed and is in the picture
  c.ui.selectedId = doc.anchors[5].id;
  assert.equal(nextAnchor(c).anchor.id, doc.anchors[5].id);
  c.ui.selectedId = doc.anchors[1].id; // outside the picture
  assert.equal(nextAnchor(c).anchor.id, doc.anchors[2].id);
  c.ui.selectedId = null;
  assert.equal(steps.anchors.check(c), false);
  for (const a of doc.anchors.slice(2, 6)) {
    a.placed = true;
    a.uv = [500, 500];
  }
  assert.equal(steps.anchors.check(c), true);
  assert.match(steps.anchors.progress(c).text, /4 van 4/);
  // a hidden anchor does not count
  doc.anchors[2].hidden = true;
  assert.equal(steps.anchors.check(c), false);
  doc.anchors[2].hidden = false;

  assert.equal(steps['more-anchors'].check(c), false);
  for (const a of doc.anchors.slice(6, 8)) {
    a.placed = true;
    a.uv = [600, 400];
  }
  assert.equal(steps['more-anchors'].check(c), false, 'also needs a calibration');
  doc.solution = { rms: 2.4, maxError: 4.1, count: 6, mode: 'full' };
  assert.equal(steps['more-anchors'].check(c), true);
  assert.equal(steps['check-rms'].check(c), false);
  assert.match(steps['check-rms'].detail(c), /2,40 px/);
  doc.solution.rms = 0.8;
  assert.equal(steps['check-rms'].check(c), true);
  c.ui.cv.status = 'loading';
  assert.match(steps['check-rms'].detail(c), /OpenCV/);

  c.events.add('object3d');
  assert.equal(steps.object.check(c), true);
  c.events.add('nudge3d');
  assert.equal(steps.fine.check(c), true);
  c.events.add('export3d');
  assert.equal(steps.export.check(c), true);
  // the fine step points at the selected anchor
  c.ui.selectedId = doc.anchors[3].id;
  assert.deepEqual(steps.fine.ring(c), [500, 500]);
});

test('tutorial: a step that throws counts as "nothing to show"', () => {
  const help = goTo(normalizeHelp({ welcomeSeen: true }), '2d', 'corners');
  const broken = ctx({ doc2d: null, mui: null, moved: null });
  const v = tutorialView(help, '2d', broken);
  assert.equal(v.step.id, 'corners');
  assert.equal(v.ring, null);
  assert.ok(Array.isArray(v.actions));
  assert.doesNotThrow(() => latchDone(help, '2d', broken));
});

/* ------------------------------------------------------------------ masks and aids */

test('masks: black, on top, kept black through normalisation, and back to a surface', () => {
  const doc = mapperDoc(1);
  const m = makeMask(doc);
  assert.equal(m.mask, true);
  assert.equal(m.source, 'color');
  assert.equal(m.color, MASK_COLOR);
  assert.equal(m.name, 'Masker 1');
  assert.equal(surfaceKind(m), 'Masker');
  doc.surfaces.push(m);
  assert.equal(makeSurface(doc).name, 'Vlak 2', 'masks do not use up surface numbers');
  assert.equal(makeMask(doc).name, 'Masker 2');
  // a stored mask always comes back black
  const raw = JSON.parse(JSON.stringify(doc));
  raw.surfaces[1].color = '#ff0000';
  raw.surfaces[1].source = 'pattern';
  const n = normalizeMapperDoc(raw);
  assert.equal(n.surfaces[1].mask, true);
  assert.equal(n.surfaces[1].source, 'color');
  assert.equal(n.surfaces[1].color, MASK_COLOR);
  assert.equal(n.surfaces[0].mask, false);
  // older files without the field
  delete raw.surfaces[0].mask;
  assert.equal(normalizeMapperDoc(raw).surfaces[0].mask, false);
  // and back
  setMask(n.surfaces[1], false);
  assert.equal(n.surfaces[1].mask, false);
  assert.equal(n.surfaces[1].source, 'pattern');
  assert.equal(n.surfaces[1].pattern, 'grid');
});

test('aids: test picture on every surface and solo, without touching the document', () => {
  const doc = mapperDoc(2);
  doc.surfaces[0].source = 'color';
  doc.surfaces[0].color = '#ff0000';
  doc.surfaces[0].opacity = 0.5;
  doc.surfaces[0].rotation = 90;
  doc.surfaces[1].pattern = 'checker';
  doc.surfaces.push(makeMask(doc));
  const before = JSON.stringify(doc);
  assert.equal(viewDoc(doc, {}), doc, 'no aid: the document itself');
  assert.equal(viewDoc(doc, { solo: true, selectedId: null }), doc, 'solo without a selection changes nothing');

  const t = viewDoc(doc, { testAll: true });
  assert.ok(t.surfaces.slice(0, 2).every((s) => s.source === 'pattern' && s.pattern === 'grid' && s.opacity === 1 && s.rotation === 0));
  assert.equal(t.surfaces[2].source, 'color', 'a mask stays black');
  assert.equal(t.surfaces[0].points, doc.surfaces[0].points, 'geometry shared (warp cache)');

  const solo = viewDoc(doc, { solo: true, selectedId: doc.surfaces[1].id });
  assert.deepEqual(solo.surfaces.map((s) => s.visible), [false, true, false]);
  assert.equal(JSON.stringify(doc), before, 'the document is untouched');
  assert.match(aidsSummary(doc, { testAll: true, solo: true, selectedId: doc.surfaces[1].id }), /testbeeld.*solo: alleen “Vlak 2”/);
  assert.equal(aidsSummary(doc, {}), '');
});

/* ------------------------------------------------------------------ projects */

test('projects: create, save, load, rename, duplicate, remove — in any storage', () => {
  const storage = memoryStorage();
  const ps = createProjectStore(storage);
  assert.equal(ps.current(), null);
  assert.equal(ps.uniqueName(), 'Project 1');

  const doc = createDefaultDoc();
  const map = mapperDoc(2);
  const a = ps.create({ doc, mapper: map, mode: '2d', thumb: 'data:image/jpeg;base64,AAAA' });
  assert.equal(a.name, 'Project 1');
  assert.equal(a.named, false);
  assert.equal(a.hasThumb, true);
  assert.deepEqual(a.summary, { surfaces: 2, masks: 0, media: 0, anchors: 0, rms: null, model: null });
  assert.equal(ps.current().id, a.id);
  assert.equal(ps.uniqueName(), 'Project 2');
  assert.equal(ps.thumb(a.id), 'data:image/jpeg;base64,AAAA');
  assert.ok(!storage.getItem('pmc.projects.v1').includes('base64'), 'pictures are kept out of the index');

  // save changes into it
  map.surfaces.push(makeMask(map));
  doc.anchors[0].placed = true;
  doc.anchors[0].uv = [10, 10];
  const saved = ps.save(a.id, { doc, mapper: map, mode: '3d', thumb: 'not a picture' });
  assert.equal(saved.mode, '3d');
  assert.equal(saved.summary.masks, 1);
  assert.equal(saved.summary.anchors, 1);
  assert.equal(ps.thumb(a.id), 'data:image/jpeg;base64,AAAA', 'an invalid picture keeps the old one');

  const loaded = ps.load(a.id);
  assert.equal(loaded.mapper.surfaces.length, 3);
  assert.equal(loaded.mapper.surfaces[2].mask, true);
  assert.equal(loaded.doc.anchors[0].placed, true);

  ps.rename(a.id, '  Doos   in de hal ');
  assert.equal(ps.get(a.id).name, 'Doos in de hal');
  assert.equal(ps.get(a.id).named, true);
  assert.equal(ps.rename(a.id, '   ').name, 'Doos in de hal', 'an empty name is ignored');

  const b = ps.duplicate(a.id);
  assert.equal(b.name, 'Doos in de hal (kopie)');
  assert.equal(ps.current().id, a.id, 'a duplicate is not opened');
  assert.equal(ps.thumb(b.id), ps.thumb(a.id));
  assert.equal(ps.duplicate(a.id).name, 'Doos in de hal (kopie 2)');
  assert.equal(ps.copyName('Doos in de hal (kopie)'), 'Doos in de hal (kopie 3)');
  assert.equal(ps.list().length, 3);

  ps.setCurrent(b.id);
  assert.equal(ps.current().id, b.id);
  assert.ok(ps.remove(b.id));
  assert.equal(ps.current(), null, 'removing the current project leaves none current');
  assert.equal(storage.getItem(`pmc.project.${b.id}`), null);
  assert.equal(storage.getItem(`pmc.thumb.${b.id}`), null);
  assert.equal(ps.remove('p-unknown'), false);
  assert.equal(ps.load('p-unknown'), null);
});

test('projects: media of every project is kept, broken data is survived', () => {
  const storage = memoryStorage();
  const ps = createProjectStore(storage);
  const m1 = mapperDoc(1);
  m1.media.push({ id: 'm1', name: 'a.mp4', kind: 'video', mime: 'video/mp4', size: 1, width: 4, height: 4, duration: 1, muted: true });
  m1.surfaces[0].source = 'media';
  m1.surfaces[0].mediaId = 'm1';
  const m2 = mapperDoc(1);
  m2.media.push({ id: 'm2', name: 'b.png', kind: 'image', mime: 'image/png', size: 1, width: 4, height: 4, duration: 0, muted: true });
  m2.surfaces[0].source = 'media';
  m2.surfaces[0].mediaId = 'm2';
  const p1 = ps.create({ doc: createDefaultDoc(), mapper: m1 });
  ps.create({ doc: createDefaultDoc(), mapper: m2 });
  assert.deepEqual([...ps.mediaIds()].sort(), ['m1', 'm2']);

  // a damaged data entry loads with default documents instead of throwing
  storage.setItem(`pmc.project.${p1.id}`, JSON.stringify({ v: 1, doc: { schema: 'something else' }, mapper: { schema: 'x' } }));
  const l = ps.load(p1.id);
  assert.equal(l.mapper, null);
  assert.equal(l.doc.projector.width, 1920);
  // a damaged index
  storage.setItem('pmc.projects.v1', '{"list":[{"id":"bad id"},{"id":"p1","name":5,"updatedAt":"never"}],"current":"p1"}');
  const list = ps.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Project');
  assert.equal(ps.current().id, 'p1');
  storage.setItem('pmc.projects.v1', 'not json');
  assert.deepEqual(ps.list(), []);
});

test('projects: a full storage gives a clear message and leaves nothing half-written', () => {
  const storage = memoryStorage();
  const ps = createProjectStore(storage);
  ps.create({ doc: createDefaultDoc(), mapper: mapperDoc(1) });
  const keys = [...storage.map.keys()].sort();
  storage.setItem = () => {
    const err = new Error('exceeded the quota');
    err.name = 'QuotaExceededError';
    throw err;
  };
  assert.throws(() => ps.create({ doc: createDefaultDoc(), mapper: mapperDoc(1) }), /opslag van deze browser is vol/);
  assert.deepEqual([...storage.map.keys()].sort(), keys);
  assert.equal(cleanName('   '), '');
  assert.equal(cleanName('x'.repeat(80)).length, 60);
  assert.deepEqual(summarize(null, null), { surfaces: 0, masks: 0, media: 0, anchors: 0, rms: null, model: null });
});

test('store: opening another project forgets the undo history', () => {
  const s = createStore({ doc: { n: 1 }, ui: {} });
  s.updateDoc((d) => (d.n = 2));
  assert.ok(s.canUndo());
  s.replaceDoc({ n: 9 }, { history: false });
  s.resetHistory();
  assert.equal(s.canUndo(), false);
  assert.equal(s.canRedo(), false);
  assert.equal(s.doc.n, 9);
  s.replaceDoc({ n: 10 });
  assert.ok(s.canUndo(), 'a normal replace is still undoable');
});
