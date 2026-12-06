/**
 * Interactive content, part 2 (run with `npm test`): sound bands, the music apps' demo, the quiz
 * (sets, own questions, tap and dwell), "Zoek en raak aan", the p5.js sketches in the document
 * and the p5 app without a browser.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { findApp, appParams } from '../src/interactive/catalog.js';
import { cleanParam } from '../src/interactive/params.js';
import { bandsFromSpectrum, waveFromSamples, BAND_COUNT } from '../src/interactive/sensors/process.js';
import { demoSound, musicSound, makeRandom } from '../src/interactive/util.js';
import { parseQuestions, makeQuestion, QUIZ_SETS } from '../src/interactive/quizData.js';
import { answerBoxes } from '../src/interactive/apps/quiz.js';
import { normalizeSketches, sketchOf, SKETCH_EXAMPLES, nextSketchId } from '../src/interactive/sketches.js';
import { sketchDocument } from '../src/interactive/sketchHost.js';
import { InteractiveEngine } from '../src/interactive/engine.js';
import { createDefaultMapperDoc, normalizeMapperDoc } from '../src/mapper/surfaces.js';
import { warpOf } from '../src/mapper/warp.js';
import { makeActivity, paintCircle } from '../src/interactive/mapping.js';
import { fakeCanvas } from './helpers/fakeCanvas.mjs';

const quiet = { level: 0, bass: 0, beat: false, live: false };
const input = (w, h, extra = {}) => ({ w, h, dt: 1 / 30, time: 0, taps: [], pointers: [], sound: quiet, activity: makeActivity(w, h), ...extra });
const ctxFor = (id, w = 800, h = 450, params = {}) => {
  let t = 0;
  const ctx = { w, h, params: { ...appParams(id), ...params }, random: makeRandom(42), time: () => t, createCanvas: fakeCanvas };
  return { ctx, advance: (dt) => (t += dt) };
};

/* ------------------------------------------------------------------ sound */

test('sound: spectrum → 16 log bands (bass left, treble right), waveform resampled', () => {
  const fftSize = 2048;
  const sr = 48000;
  const freq = new Uint8Array(fftSize / 2);
  const bin = (hz) => Math.round(hz / (sr / fftSize));
  freq[bin(60)] = 255; // a bass tone
  const bands = bandsFromSpectrum(freq, sr, fftSize, 0.3);
  assert.equal(bands.length, BAND_COUNT);
  assert.ok(bands[0] > 0.9 || bands[1] > 0.9, 'bass band');
  assert.ok(bands.slice(4).every((v) => v === 0), 'nothing high');
  freq.fill(0);
  freq[bin(8000)] = 200;
  const hi = bandsFromSpectrum(freq, sr, fftSize, 0.3);
  assert.ok(hi[BAND_COUNT - 1] > 0.5 || hi[BAND_COUNT - 2] > 0.5, 'treble band');
  const wave = waveFromSamples(Float32Array.from({ length: 1024 }, (_, i) => Math.sin(i / 10)), 128);
  assert.equal(wave.length, 128);
  assert.ok(Math.max(...wave) > 0.9 && Math.min(...wave) < -0.9);
});

test('sound: demo plays 120 bpm when no microphone; a live microphone always wins', () => {
  const d = demoSound(0.01);
  assert.equal(d.bands.length, 16);
  assert.equal(d.wave.length, 128);
  assert.ok(d.level > 0 && d.demo);
  const st = {};
  let beats = 0;
  for (let t = 0; t < 2; t += 1 / 60) if (musicSound({ sound: quiet }, true, t, st).beat) beats++;
  assert.equal(beats, 4, 'two beats a second');
  const off = musicSound({ sound: quiet }, false, 0.3, {});
  assert.equal(off.level, 0);
  const live = { level: 0.4, bass: 0.2, beat: true, live: true, bands: new Float32Array(16), wave: new Float32Array(128) };
  assert.equal(musicSound({ sound: live }, true, 0.3, {}), live);
});

test('music apps run with demo, live sound and silence', () => {
  for (const id of ['spectrum', 'pulse', 'wave']) {
    const app = findApp(id);
    assert.equal(app.kind, 'music');
    assert.deepEqual(app.defaultInputs, { sound: true });
    for (const demo of ['on', 'off']) {
      const { ctx, advance } = ctxFor(id, 640, 360, { demo });
      const inst = app.create(ctx);
      const g = fakeCanvas(640, 360).getContext('2d');
      for (let i = 0; i < 90; i++) {
        advance(1 / 30);
        inst.update(1 / 30, input(640, 360, { taps: i === 10 ? [{ x: 100, y: 100 }] : [] }));
        inst.draw(g);
      }
    }
  }
  // the equalizer follows the bands
  const { ctx, advance } = ctxFor('spectrum', 640, 360, { demo: 'off' });
  const eq = findApp('spectrum').create(ctx);
  const bands = new Float32Array(16).fill(0);
  bands[3] = 1;
  for (let i = 0; i < 30; i++) {
    advance(1 / 30);
    eq.update(1 / 30, input(640, 360, { sound: { level: 0.5, bass: 0.5, beat: false, live: true, bands, wave: new Float32Array(128) } }));
  }
  assert.ok(eq.bands[3] > 0.8 && eq.bands[10] < 0.05);
  // the light pulse makes a ring on a tap
  const p = ctxFor('pulse', 640, 360, { demo: 'off' });
  const pulse = findApp('pulse').create(p.ctx);
  pulse.update(1 / 30, input(640, 360, { taps: [{ x: 50, y: 60 }] }));
  assert.ok(pulse.rings.length >= 1);
});

/* ------------------------------------------------------------------ quiz */

test('quiz data: own questions are parsed; every set gives a question with the right answer marked', () => {
  const qs = parseQuestions('Hoeveel poten heeft een spin? | 8 | 6 | 4\n\nzonder antwoorden\nA? | ja | nee\r\n');
  assert.equal(qs.length, 2);
  assert.deepEqual(qs[0], { q: 'Hoeveel poten heeft een spin?', answers: ['8', '6', '4'], correct: 0 });
  const random = makeRandom(7);
  for (const [set] of QUIZ_SETS) {
    for (let i = 0; i < 40; i++) {
      const q = makeQuestion(set, random, qs, i);
      assert.ok(q.answers.length >= 2 && q.answers.length <= 4, set);
      assert.equal(new Set(q.answers).size, q.answers.length, `${set}: distinct answers ${q.answers}`);
      assert.ok(q.correct >= 0 && q.correct < q.answers.length);
      if (set === 'sums10' || set === 'sums20' || set === 'tables') {
        const expr = q.q.replace(' = ?', '').replace('×', '*').replace('−', '-');
        assert.equal(String(Function(`return ${expr}`)()), q.answers[q.correct], q.q);
      }
      if (set === 'custom') assert.equal(q.answers[q.correct], qs[i % 2].answers[0]);
      if (set === 'letters') assert.equal(q.answers[q.correct], q.word[0].toUpperCase());
    }
  }
  assert.equal(cleanParam({ type: 'text', max: 10, value: '' }, 'a\r\nb' + 'x'.repeat(20)).length, 10);
});

test('quiz: a tap on the right box scores, dwelling on a box chooses it, a round ends with a result', () => {
  const W = 800;
  const H = 450;
  const { ctx, advance } = ctxFor('quiz', W, H, { set: 'sums10', questions: 3, dwell: 1 });
  const quiz = findApp('quiz').create(ctx);
  const step = (extra = {}, dt = 1 / 30) => {
    advance(dt);
    quiz.update(dt, input(W, H, extra));
  };
  step();
  const centre = (i) => {
    const b = quiz.st.boxes[i];
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };
  // tap the right answer
  step({ taps: [centre(quiz.st.q.correct)] });
  assert.equal(quiz.st.phase, 'feedback');
  assert.equal(quiz.st.score, 1);
  for (let i = 0; i < 70; i++) step();
  assert.equal(quiz.st.phase, 'ask');
  // stand on a wrong answer
  const wrong = (quiz.st.q.correct + 1) % quiz.st.q.answers.length;
  const act = makeActivity(W, H);
  const c = centre(wrong);
  paintCircle(act, c.x, c.y, 60);
  act.refresh();
  let chosen = false;
  for (let i = 0; i < 90 && !chosen; i++) {
    step({ activity: act });
    chosen = quiz.st.phase === 'feedback';
  }
  assert.ok(chosen, 'dwell chooses');
  assert.equal(quiz.st.chosen, wrong);
  assert.equal(quiz.st.score, 1);
  for (let i = 0; i < 70; i++) step();
  step({ taps: [centre(quiz.st.q.correct)] });
  for (let i = 0; i < 70; i++) step();
  assert.equal(quiz.st.phase, 'result');
  assert.equal(quiz.st.score, 2);
  const g = fakeCanvas(W, H).getContext('2d');
  quiz.draw(g);
  for (let i = 0; i < 200; i++) step();
  assert.equal(quiz.st.phase, 'ask', 'starts again');
  assert.equal(quiz.st.score, 0);
  // own questions: changing them starts over with them
  ctx.params = { ...ctx.params, set: 'custom', custom: 'Kleur van gras? | groen | rood' };
  step();
  assert.equal(quiz.st.q.q, 'Kleur van gras?');
  assert.equal(quiz.st.boxes.length, 2);
  assert.equal(answerBoxes(4, W, H).length, 4);
});

/* ------------------------------------------------------------------ find it */

test('zoek en raak aan: touching the asked item scores and asks a new one; a wrong one wobbles', () => {
  const W = 800;
  const H = 450;
  const { ctx, advance } = ctxFor('findit', W, H, { set: 'animals', count: 6, speed: 0 });
  const app = findApp('findit').create(ctx);
  const step = (extra = {}) => {
    advance(1 / 30);
    app.update(1 / 30, input(W, H, extra));
  };
  step();
  assert.equal(app.st.items.length, 6);
  const target = app.st.items.find((o) => o.v === app.st.target);
  const other = app.st.items.find((o) => o.v !== app.st.target);
  step({ taps: [{ x: other.x, y: other.y }] });
  assert.equal(app.st.score, 0);
  assert.ok(other.wobble > 0);
  step({ taps: [{ x: target.x, y: target.y }] });
  assert.equal(app.st.score, 1);
  const g = fakeCanvas(W, H).getContext('2d');
  app.draw(g);
  for (const set of ['numbers', 'letters', 'shapes']) {
    ctx.params = { ...ctx.params, set };
    step();
    assert.ok(app.st.items.every((o) => o.x >= o.r - 1e-6 && o.x <= W - o.r + 1e-6));
    app.draw(g);
  }
});

/* ------------------------------------------------------------------ p5.js sketches */

test('sketches: stored in the document, checked, linked from the surface', () => {
  const list = normalizeSketches([
    { id: 'k1', name: ' Mijn ', code: 'a\r\nb' },
    { id: 'k1', name: '', code: 5 },
    null,
    { id: 'bad id!', name: 'x'.repeat(100), code: 'c' },
  ]);
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], { id: 'k1', name: 'Mijn', code: 'a\nb' });
  assert.notEqual(list[1].id, 'k1');
  assert.equal(list[1].code, '');
  assert.equal(list[2].name.length, 60);
  assert.equal(nextSketchId(list), 'k4');
  const doc = createDefaultMapperDoc();
  assert.deepEqual(doc.sketches, []);
  doc.sketches = [{ id: 'k1', name: 'A', code: 'x' }, { id: 'k2', name: 'B', code: 'y' }];
  Object.assign(doc.surfaces[0], { source: 'interactive', app: 'p5', sketchId: 'k2' });
  const back = normalizeMapperDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(back.surfaces[0].app, 'p5');
  assert.equal(back.surfaces[0].sketchId, 'k2');
  assert.equal(sketchOf(back.surfaces[0], back).code, 'y');
  back.surfaces[0].sketchId = 'gone';
  assert.equal(sketchOf(back.surfaces[0], back).id, 'k1', 'falls back to the first');
  const again = normalizeMapperDoc({ ...JSON.parse(JSON.stringify(doc)), sketches: [] });
  assert.equal(again.surfaces[0].sketchId, null);
  assert.ok(SKETCH_EXAMPLES.length >= 4);
});

test('sketch frame document: code is embedded safely, p5 source cannot close the script', () => {
  const html = sketchDocument('var s = "</script><b>";', 320, 200, 't1', 'let a = "</script><img src=x onerror=alert(1)>"; ');
  assert.ok(!html.includes('</script><b>') && !html.includes('</script><img'), 'no early script end');
  assert.ok(html.includes('W: 320, H: 200'));
  // the sketch starts on the line the frame reports for it
  const start = Number(/__pm.start = (\d+)/.exec(html)[1]);
  assert.match(html.split('\n')[start - 1], /^let a = /);
});

test('p5 app: without a browser it shows a notice; the engine hands it the code and disposes it', () => {
  const doc = createDefaultMapperDoc();
  doc.sketches = [{ id: 'k1', name: 'A', code: 'function draw(){}' }];
  const s = doc.surfaces[0];
  Object.assign(s, { source: 'interactive', app: 'p5', sketchId: 'k1' });
  // without host
  const plain = new InteractiveEngine({ createCanvas: fakeCanvas });
  plain.ensure(s, doc);
  plain.step(0);
  plain.step(16);
  // with a fake host
  const made = [];
  const sketchHost = (w, h) => {
    const host = { w, h, loads: [], frames: 0, disposed: false, bitmap: null, error: null, load(c) { this.loads.push(c); }, frame() { this.frames++; }, dispose() { this.disposed = true; } };
    made.push(host);
    return host;
  };
  const engine = new InteractiveEngine({ createCanvas: fakeCanvas, sketchHost });
  const rec = engine.ensure(s, doc);
  engine.step(0);
  engine.step(16);
  assert.equal(made.length, 1);
  assert.deepEqual(made[0].loads, ['function draw(){}']);
  assert.equal(made[0].frames, 2);
  doc.sketches[0].code = 'function draw(){background(0)}';
  engine.ensure(s, doc);
  engine.step(32);
  assert.equal(made[0].loads.length, 2, 'new code reloads');
  // a pressed pointer reaches the sketch as a pointer
  const seen = [];
  const orig = rec.inst.update;
  rec.inst.update = (dt, inp) => {
    seen.push(inp.pointers.length);
    orig(dt, inp);
  };
  const c = warpOf(s).map(0.5, 0.5);
  engine.pointer('down', c[0], c[1], 1);
  engine.step(48);
  assert.equal(seen.at(-1), 1);
  engine.retain(new Set());
  assert.ok(made[0].disposed, 'disposed when the surface stops being interactive');
});
