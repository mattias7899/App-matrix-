/**
 * Interactive content (run with `npm test`): settings schema, the surface model, the mapping
 * between content, beamer and sensors, the auto-detected camera corners, the engine with mouse
 * and sensor input, and every app running for a while with input.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { APPS, KINDS, findApp, appParams, normalizeInputs, INPUTS } from '../src/interactive/catalog.js';
import { normalizeParams, cleanParam, defaultParams, formatParam } from '../src/interactive/params.js';
import { normalizeSensors, DEFAULT_SENSORS } from '../src/interactive/sensorsModel.js';
import { makeActivity, paintCircle, surfaceUv, sensorHomography, cellLookup, findBrightQuad, gridSize } from '../src/interactive/mapping.js';
import { InteractiveEngine, canvasSize } from '../src/interactive/engine.js';
import { createDefaultMapperDoc, makeSurface, normalizeMapperDoc } from '../src/mapper/surfaces.js';
import { warpOf } from '../src/mapper/warp.js';
import { apply } from '../src/mapper/homography.js';
import { fakeCanvas } from './helpers/fakeCanvas.mjs';

const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b} (±${eps})`);

/* ------------------------------------------------------------------ settings */

test('params: defaults, clamping, snapping, unknown keys', () => {
  const schema = findApp('balloons').params;
  const d = defaultParams(schema);
  assert.equal(d.seconds, 60);
  const p = normalizeParams(schema, { seconds: 999, speed: 'x', size: 'giant', bogus: 1 });
  assert.equal(p.seconds, 180);
  assert.equal(p.speed, 0.5);
  assert.equal(p.size, 'normal');
  assert.ok(!('bogus' in p));
  assert.equal(cleanParam({ type: 'range', min: 0, max: 1, step: 0.05, value: 0.5 }, 0.333), 0.35);
  assert.equal(cleanParam({ type: 'color', value: '#000000' }, '#ABCDEF'), '#abcdef');
  assert.equal(formatParam({ type: 'range', unit: '%', step: 0.05 }, 0.6), '60 %');
  assert.equal(formatParam({ type: 'range', unit: 's', step: 10 }, 60), '60 s');
});

test('catalog: every app is complete and original-named', () => {
  assert.ok(APPS.length >= 6);
  const ids = new Set();
  for (const a of APPS) {
    assert.ok(a.id && !ids.has(a.id), a.id);
    ids.add(a.id);
    assert.ok(Object.keys(KINDS).includes(a.kind), a.id);
    assert.ok(a.name && a.description && a.icon);
    assert.equal(typeof a.create, 'function');
    for (const p of a.params) assert.ok(['range', 'select', 'color', 'text'].includes(p.type), `${a.id}.${p.id}`);
  }
  assert.deepEqual(normalizeInputs(null), { pointer: true, camera: false, depth: false, sound: false });
  assert.deepEqual(normalizeInputs({ camera: 1 }), { pointer: true, camera: true, depth: false, sound: false });
  assert.equal(INPUTS.length, 4);
});

test('surface model: interactive source, app, params per app, inputs, sensors survive normalize', () => {
  const doc = createDefaultMapperDoc();
  const s = doc.surfaces[0];
  assert.equal(s.app, 'water');
  assert.deepEqual(s.inputs, { pointer: true, camera: false, depth: false, sound: false });
  Object.assign(s, { source: 'interactive', app: 'balloons', appParams: { balloons: { seconds: 30 }, nope: { a: 1 } }, inputs: { pointer: false, camera: true } });
  doc.sensors.camera.corners = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]];
  const n = normalizeMapperDoc(JSON.parse(JSON.stringify(doc)));
  const t = n.surfaces[0];
  assert.equal(t.source, 'interactive');
  assert.equal(t.app, 'balloons');
  assert.equal(t.appParams.balloons.seconds, 30);
  assert.equal(t.appParams.balloons.speed, 0.5);
  assert.ok(!('nope' in t.appParams));
  assert.deepEqual(t.inputs, { pointer: false, camera: true, depth: false, sound: false });
  assert.deepEqual(n.sensors.camera.corners[2], [0.9, 0.9]);
  // unknown app → default; old files without sensors → defaults
  const old = JSON.parse(JSON.stringify(doc));
  old.surfaces[0].app = 'unknown';
  delete old.sensors;
  const m = normalizeMapperDoc(old);
  assert.equal(m.surfaces[0].app, 'water');
  assert.deepEqual(m.sensors.depth, { ...DEFAULT_SENSORS.depth });
});

test('sensors: bad values are fixed', () => {
  const s = normalizeSensors({ camera: { mode: 'x', sensitivity: 7, corners: [[0, 0]] }, depth: { url: 'http://x', minMm: 5, maxMm: 1 }, sound: { sensitivity: -1 } });
  assert.equal(s.camera.mode, 'motion');
  assert.equal(s.camera.sensitivity, 1);
  assert.equal(s.camera.corners, null);
  assert.equal(s.depth.url, DEFAULT_SENSORS.depth.url);
  assert.equal(s.depth.minMm, 10);
  assert.ok(s.depth.maxMm > s.depth.minMm);
  assert.equal(s.sound.sensitivity, 0);
});

/* ------------------------------------------------------------------ mapping */

test('activity grid: size, bilinear at(), max() in a circle, brush', () => {
  assert.deepEqual(gridSize(800, 400), { cols: 48, rows: 24 });
  assert.deepEqual(gridSize(300, 600), { cols: 24, rows: 48 });
  const a = makeActivity(480, 240);
  assert.equal(a.at(100, 100), 0);
  paintCircle(a, 240, 120, 40);
  assert.ok(a.refresh());
  assert.ok(a.at(240, 120) > 0.9);
  assert.equal(a.at(20, 20), 0);
  assert.ok(a.max(300, 120, 40) > 0.5, 'circle reaches the painted spot');
  assert.equal(a.max(20, 20, 10), 0);
});

test('surfaceUv inverts the warp: perspective quad (exact) and a bent grid (Newton)', () => {
  const doc = createDefaultMapperDoc();
  const quad = makeSurface(doc);
  quad.points = [[300, 200], [1500, 150], [1600, 900], [250, 1000]];
  const wq = warpOf(quad);
  for (const [u, v] of [[0.2, 0.3], [0.5, 0.5], [0.9, 0.05]]) {
    const [x, y] = wq.map(u, v);
    const r = surfaceUv(wq, x, y);
    near(r[0], u, 1e-9);
    near(r[1], v, 1e-9);
  }
  assert.equal(surfaceUv(wq, 10, 10), null);

  const grid = makeSurface(doc, { cols: 3, rows: 3, rect: [400, 200, 1400, 900] });
  grid.points[4] = [950, 600]; // bend the middle
  const wg = warpOf(grid);
  for (const [u, v] of [[0.25, 0.25], [0.5, 0.5], [0.8, 0.6]]) {
    const [x, y] = wg.map(u, v);
    const r = surfaceUv(wg, x, y);
    near(r[0], u, 1e-4, 'u');
    near(r[1], v, 1e-4, 'v');
  }
  assert.equal(surfaceUv(wg, 100, 100), null);
});

test('sensor lookup: a camera that sees the beamer image in a smaller, shifted quad', () => {
  const doc = createDefaultMapperDoc({ width: 1000, height: 500 });
  const s = makeSurface(doc, { rect: [0, 0, 1000, 500] }); // the whole image
  const corners = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];
  const H = sensorHomography(corners);
  const [cx, cy] = apply(H, 0, 0);
  near(cx, 0.25, 1e-12);
  near(cy, 0.25, 1e-12);
  const table = cellLookup(warpOf(s), doc.projector, H, 100, 100, 4, 2);
  // cell (0,0): centre u = 1/8, v = 1/4 → sensor 0.25 + 0.5/8, 0.25 + 0.5/4
  assert.equal(table[0], Math.floor((0.25 + 0.5 * 0.25) * 100) * 100 + Math.floor((0.25 + 0.5 / 8) * 100));
  assert.ok([...table].every((i) => i >= 0));
  const off = cellLookup(warpOf(s), doc.projector, sensorHomography([[1.2, 0], [2, 0], [2, 1], [1.2, 1]]), 100, 100, 4, 2);
  assert.ok([...off].every((i) => i === -1));
});

test('findBrightQuad: finds the corners of a projected (tilted) quad in a camera difference image', () => {
  const w = 200;
  const h = 150;
  const diff = new Float32Array(w * h);
  const quad = [[30, 20], [170, 35], [160, 130], [40, 120]];
  const inside = (x, y) => {
    let s = 0;
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = quad[i];
      const [bx, by] = quad[(i + 1) % 4];
      const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (c < 0) return false;
      s++;
    }
    return s === 4;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) diff[y * w + x] = inside(x + 0.5, y + 0.5) ? 0.8 : 0.05;
  diff[5 * w + 5] = 1; // a lone reflection is ignored
  const found = findBrightQuad(diff, w, h);
  assert.ok(found);
  found.forEach(([x, y], i) => {
    near(x * w, quad[i][0], 2.5, `corner ${i} x`);
    near(y * h, quad[i][1], 2.5, `corner ${i} y`);
  });
  assert.equal(findBrightQuad(new Float32Array(w * h), w, h, 0.5), null);
});

/* ------------------------------------------------------------------ engine */

function setup(app = 'water', inputs = {}) {
  const doc = createDefaultMapperDoc({ width: 1920, height: 1080 });
  const s = doc.surfaces[0];
  s.points = [[460, 240], [1460, 240], [460, 840], [1460, 840]];
  Object.assign(s, { source: 'interactive', app, inputs: { pointer: true, camera: false, depth: false, sound: false, ...inputs } });
  const hub = { camera: null, depth: null, sound: null };
  const engine = new InteractiveEngine({ createCanvas: fakeCanvas, sensors: hub });
  const rec = engine.ensure(s, doc);
  return { doc, s, hub, engine, rec };
}

test('engine: canvas size follows the surface, capped', () => {
  const { s, rec } = setup();
  const size = canvasSize(s);
  assert.equal(rec.w, size.w);
  assert.ok(Math.max(size.w, size.h) <= 800);
  near(size.w / size.h, 1000 / 600, 0.02);
});

test('engine: a mouse press on the beamer image becomes a tap and activity on that spot', () => {
  const { engine, rec } = setup('stardust');
  const seen = [];
  const inst = rec.inst;
  rec.inst = { update: (dt, input) => seen.push({ taps: input.taps.slice(), at: input.activity.at(rec.w / 2, rec.h / 2), any: input.activity.any }), draw: () => {} };
  assert.equal(engine.pointer('down', 10, 10), false, 'outside the surface');
  assert.equal(engine.pointer('down', 960, 540, 1), true);
  engine.step(0);
  assert.equal(seen[0].taps.length, 1);
  near(seen[0].taps[0].x, rec.w / 2, 1);
  near(seen[0].taps[0].y, rec.h / 2, 1);
  assert.ok(seen[0].at > 0.8);
  engine.pointer('up', 960, 540, 1);
  for (let k = 1; k < 40; k++) engine.step(k * 16);
  assert.equal(seen.at(-1).taps.length, 0);
  assert.ok(!seen.at(-1).any, 'the touch fades out');
  rec.inst = inst;
});

test('engine: pointer input switched off → the press is not taken', () => {
  const { engine } = setup('water', { pointer: false });
  assert.equal(engine.pointer('down', 960, 540), false);
});

test('engine: camera activity reaches the right cells, and stepping onto a spot is a tap', () => {
  const { engine, rec, hub } = setup('fish', { camera: true });
  const map = { w: 64, h: 48, data: new Float32Array(64 * 48) };
  hub.camera = { map, H: sensorHomography(null) }; // camera sees exactly the beamer image
  const seen = [];
  rec.inst = { update: (dt, input) => seen.push({ taps: input.taps.slice(), act: input.activity }), draw: () => {} };
  engine.step(0);
  assert.ok(!seen[0].act.any);
  // someone stands at projector (700, 400): surface u = 0.24, v = 0.2667
  const sx = Math.floor((700 / 1920) * 64);
  const sy = Math.floor((400 / 1080) * 48);
  for (let y = sy - 1; y <= sy + 1; y++) for (let x = sx - 1; x <= sx + 1; x++) map.data[y * 64 + x] = 1;
  engine.step(16);
  const last = seen.at(-1);
  assert.ok(last.act.at(0.24 * rec.w, 0.2667 * rec.h) > 0.5);
  assert.equal(last.act.at(0.8 * rec.w, 0.8 * rec.h), 0);
  assert.ok(last.taps.length >= 1 && last.taps.length <= 4);
  near(last.taps[0].x / rec.w, 0.24, 0.06);
  engine.step(32);
  assert.equal(seen.at(-1).taps.length, 0, 'standing still is no new tap');
  assert.deepEqual(engine.wants(), { camera: true, depth: false, sound: false });
});

test('engine: sound beats ripple effects, never pop balloons by themselves', () => {
  const fx = setup('water', { sound: true });
  fx.hub.sound = { on: true, state: { level: 0.5, bass: 0.6, beat: true } };
  let taps = 0;
  fx.rec.inst = { update: (dt, input) => (taps += input.taps.length), draw: () => {} };
  fx.engine.step(0);
  assert.equal(taps, 1);
  const game = setup('balloons', { sound: true });
  game.hub.sound = { on: true, state: { level: 0.5, bass: 0.6, beat: true } };
  let gtaps = 0;
  game.rec.inst = { update: (dt, input) => (gtaps += input.taps.length), draw: () => {} };
  game.engine.step(0);
  assert.equal(gtaps, 0);
});

test('engine: switching app or changing the shape a lot starts new content; params are live', () => {
  const { engine, s, doc, rec } = setup('balloons');
  const again = engine.ensure(s, doc);
  assert.equal(again, rec);
  engine.ensure({ ...s, appParams: { balloons: { seconds: 20 } } }, doc);
  assert.equal(rec.ctx.params.seconds, 20);
  const other = engine.ensure({ ...s, app: 'fish' }, doc);
  assert.notEqual(other, rec);
  const tall = engine.ensure({ ...s, app: 'fish', points: [[900, 100], [1000, 100], [900, 1000], [1000, 1000]] }, doc);
  assert.notEqual(tall, other);
  engine.retain(new Set());
  assert.equal(engine.records.size, 0);
});

/* ------------------------------------------------------------------ apps */

for (const app of APPS) {
  test(`app ${app.id}: runs 20 s with touches and camera-like activity, stays finite`, () => {
    const { engine, rec, hub } = setup(app.id, { camera: true, sound: true });
    const map = { w: 32, h: 18, data: new Float32Array(32 * 18) };
    hub.camera = { map, H: sensorHomography(null) };
    hub.sound = { on: true, state: { level: 0.4, bass: 0.3, beat: false } };
    let t = 0;
    for (let k = 0; k < 1200; k++) {
      t += 1000 / 60;
      if (k % 90 === 10) engine.pointer('down', 700 + (k % 7) * 80, 400 + (k % 5) * 60, 1);
      if (k % 90 === 30) engine.pointer('up', 0, 0, 1);
      map.data.fill(0);
      const cx = Math.floor(((Math.sin(k / 40) + 1) / 2) * 31);
      for (let y = 6; y < 12; y++) map.data[y * 32 + cx] = 1;
      hub.sound.state = { level: 0.4, bass: 0.3, beat: k % 30 === 0 };
      engine.step(t);
    }
    assert.ok(rec.canvas.calls.count > 1000, 'drew something');
    const inst = rec.inst;
    for (const key of ['leaves', 'fish', 'particles', 'balloons', 'flies']) {
      if (inst[key]) for (const o of inst[key]) assert.ok(Number.isFinite(o.x) && Number.isFinite(o.y), `${app.id}.${key}`);
    }
    if (inst.energy) assert.ok(Number.isFinite(inst.energy()));
  });
}

test('balloons: a tap on a balloon pops it and scores; the round ends and starts again', () => {
  const { engine, rec, s, doc } = setup('balloons');
  engine.ensure({ ...s, appParams: { balloons: { seconds: 20 } } }, doc);
  engine.step(0);
  const b = rec.inst.balloons[0];
  assert.ok(b);
  const pos = warpOf(s).map(b.x / rec.w, b.y / rec.h);
  engine.pointer('down', pos[0], pos[1], 3);
  engine.step(16);
  engine.pointer('up', 0, 0, 3);
  assert.ok(rec.inst.score >= 1, 'popped (overlapping balloons may pop together)');
  let t = 16;
  while (rec.inst.round.playing && t < 30000) engine.step((t += 100));
  assert.ok(rec.inst.round.finished);
  while (!rec.inst.round.playing && t < 60000) engine.step((t += 100));
  assert.ok(rec.inst.round.playing);
  assert.equal(rec.inst.score, 0, 'new round, new score');
  engine.restart(s.id);
  assert.equal(rec.inst.score, 0);
});

test('fireflies: standing on a firefly catches it', () => {
  const { engine, rec, hub } = setup('fireflies', { camera: true, pointer: false });
  const map = { w: 96, h: 54, data: new Float32Array(96 * 54) };
  hub.camera = { map, H: sensorHomography(null) };
  engine.step(0);
  engine.step(16);
  const f = rec.inst.flies[0];
  // light up the camera pixels that see this firefly
  const [X, Y] = warpOf(rec.surface).map(f.x / rec.w, f.y / rec.h);
  const cx = Math.floor((X / 1920) * 96);
  const cy = Math.floor((Y / 1080) * 54);
  for (let y = cy - 3; y <= cy + 3; y++) for (let x = cx - 3; x <= cx + 3; x++) if (x >= 0 && y >= 0 && x < 96 && y < 54) map.data[y * 96 + x] = 1;
  engine.step(32);
  assert.ok(rec.inst.score >= 1);
});

/* ------------------------------------------------------------------ sensors */

import { motionStep, presenceStep, depthStep, accumulateDepthBackground, cleanMap, soundStep, parseDepthFrame, cameraThreshold } from '../src/interactive/sensors/process.js';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('camera processing: movement lights up and fades, presence against a background, specks removed', () => {
  const w = 10;
  const h = 10;
  const prev = new Float32Array(w * h).fill(0.5);
  const out = new Float32Array(w * h);
  const frame = new Float32Array(w * h).fill(0.5);
  for (let y = 3; y < 6; y++) for (let x = 3; x < 6; x++) frame[y * w + x] = 0.9;
  motionStep(frame, prev, out, cameraThreshold(0.5));
  assert.equal(out[4 * w + 4], 1);
  assert.equal(out[0], 0);
  motionStep(frame, prev, out, cameraThreshold(0.5)); // nothing moves any more
  assert.ok(out[4 * w + 4] < 1 && out[4 * w + 4] > 0.5, 'fades');
  const bg = new Float32Array(w * h).fill(0.5);
  presenceStep(frame, bg, out, 0.1);
  assert.equal(out[4 * w + 4], 1);
  const speck = new Float32Array(w * h);
  speck[5 * w + 5] = 1;
  cleanMap(speck, w, h, new Float32Array(w * h));
  assert.equal(speck[5 * w + 5], 0);
  assert.ok(cameraThreshold(1) < cameraThreshold(0), 'more sensitive = lower threshold');
});

test('depth processing: only what sticks out of the floor within the band counts', () => {
  const bg = new Uint16Array(4);
  accumulateDepthBackground(Uint16Array.from([2500, 2500, 0, 2500]), bg);
  accumulateDepthBackground(Uint16Array.from([2490, 2500, 0, 2500]), bg);
  assert.deepEqual([...bg], [2500, 2500, 0, 2500]);
  const out = new Float32Array(4);
  depthStep(Uint16Array.from([1500, 2480, 1000, 0]), bg, out, 60, 1500);
  assert.equal(out[0], 1, 'a person 1 m tall');
  assert.equal(out[1], 0, '2 cm: noise');
  assert.equal(out[2], 0, 'no background');
  assert.equal(out[3], 0, 'no measurement');
});

test('sound: louder with more sensitivity, a beat on a jump in the low tones', () => {
  const st = {};
  const quiet = soundStep(0.02, 0.05, 0.5, 0, st);
  assert.ok(!quiet.beat);
  for (let t = 1; t < 20; t++) soundStep(0.02, 0.05, 0.5, t * 20, st);
  const hit = soundStep(0.3, 0.7, 0.5, 500, st);
  assert.ok(hit.beat);
  assert.ok(!soundStep(0.3, 0.7, 0.5, 520, st).beat, 'not twice in a row');
  assert.ok(soundStep(0.05, 0, 1, 0, {}).level > soundStep(0.05, 0, 0, 0, {}).level);
});

test('depth frame format', () => {
  const buf = new ArrayBuffer(10 + 2 * 3 * 2);
  const v = new DataView(buf);
  'PMD1'.split('').forEach((c, i) => v.setUint8(i, c.charCodeAt(0)));
  v.setUint16(4, 3, true);
  v.setUint16(6, 2, true);
  v.setUint16(10, 1234, true);
  const f = parseDepthFrame(buf);
  assert.equal(f.w, 3);
  assert.equal(f.depth[0], 1234);
  assert.equal(parseDepthFrame(new ArrayBuffer(12)), null);
});

const hasPython = spawnSync('python3', ['--version']).status === 0;
test('depth helper (python, simulated camera) sends depth frames over a WebSocket', { skip: !hasPython && 'python3 not found' }, async () => {
  const script = fileURLToPath(new URL('../tools/depth-bridge/depth_bridge.py', import.meta.url));
  const port = 18765 + Math.floor(Math.random() * 1000);
  const proc = spawn('python3', [script, '--camera', 'simulate', '--port', String(port), '--frames', '200'], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((res, rej) => {
      proc.stdout.on('data', (d) => String(d).includes('ws://') && res());
      proc.on('exit', () => rej(new Error('bridge stopped')));
    });
    const frames = await new Promise((res, rej) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      ws.binaryType = 'arraybuffer';
      const got = { info: '', frames: [] };
      ws.onmessage = (e) => {
        if (typeof e.data === 'string') got.info = JSON.parse(e.data).info;
        else got.frames.push(parseDepthFrame(e.data));
        if (got.frames.length === 3) {
          ws.close();
          res(got);
        }
      };
      ws.onerror = (e) => rej(new Error(e.message || 'websocket error'));
    });
    assert.match(frames.info, /Simulatie/);
    const f = frames.frames[2];
    assert.equal(f.w, 160);
    assert.equal(f.h, 120);
    const min = Math.min(...f.depth);
    assert.ok(min < 1600 && Math.max(...f.depth) === 2500, `people stand on a floor (${min})`);
  } finally {
    proc.kill();
  }
});

import { planMapperExport } from '../src/export/mapperExportPlan.js';

test('export: an interactive surface becomes a still name board, not a "missing" file', () => {
  const doc = createDefaultMapperDoc();
  Object.assign(doc.surfaces[0], { source: 'interactive', app: 'fish', rotation: 90 });
  const plan = planMapperExport(doc);
  const f = plan.files[0];
  assert.equal(f.role, 'status');
  assert.equal(f.status, 'interactive');
  assert.equal(f.label, 'Vissenvijver');
  assert.match(f.path, /^bestanden\/interactief-Vissenvijver\.png$/);
  assert.equal(plan.surfaces[0].pictureSettings.rotation, 0, 'shown as in the app: plain');
});
