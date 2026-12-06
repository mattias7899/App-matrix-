/**
 * engine.js — runs the interactive content of all surfaces.
 *
 * Per interactive surface the engine keeps a canvas (the surface's picture), the running app and
 * an activity grid. Every frame it collects what the inputs report — mouse / touch on the beamer
 * image, webcam, depth camera, microphone — in the content coordinates of that surface, lets the
 * app update and draw, and the renderer uploads the canvas as the surface's texture.
 *
 * Each surface chooses its own inputs (surface.inputs), so one wall can react to sound while the
 * floor next to it reacts to the webcam.
 */
import { findApp, DEFAULT_APP, appParams } from './catalog.js';
import { warpOf } from '../mapper/warp.js';
import { contentSize } from '../mapper/exportGeometry.js';
import { makeActivity, paintCircle, cellLookup, surfaceUv } from './mapping.js';
import { makeRandom } from './util.js';
import { sketchOf } from './sketches.js';

export const MAX_CONTENT_PX = 800;
const QUIET = Object.freeze({ level: 0, bass: 0, beat: false, live: false });

/** Canvas size for a surface: its content size, the long side at most MAX_CONTENT_PX. */
export function canvasSize(s, warp = warpOf(s), max = MAX_CONTENT_PX) {
  const { width, height } = contentSize(s, warp);
  const k = Math.min(1, max / Math.max(width, height));
  return { w: Math.max(32, Math.round(width * k)), h: Math.max(32, Math.round(height * k)) };
}

let seedCounter = 1;

function dispose(rec) {
  try {
    if (rec.inst && rec.inst.dispose) rec.inst.dispose();
  } catch (e) {
    console.warn(e);
  }
}

export class InteractiveEngine {
  /**
   * @param {object} o
   * @param {(w:number, h:number) => HTMLCanvasElement} o.createCanvas
   * @param {object} [o.sensors]  SensorHub (camera / depth / sound), optional
   * @param {(w:number, h:number) => object} [o.sketchHost]  runs p5.js sketches (browser only)
   */
  constructor({ createCanvas, sensors = null, sketchHost = null }) {
    this.createCanvas = createCanvas;
    this.sketchHost = sketchHost;
    this.sensors = sensors;
    this.records = new Map();
    this.doc = null;
    this.lastTime = null;
    this.pointers = new Map(); // pointer id → { surfaceId, x, y } (content px)
  }

  /** Prepares (or reuses) the running content of a surface; returns { canvas, … }. */
  ensure(s, doc) {
    this.doc = doc;
    const warp = warpOf(s);
    const app = findApp(s.app) || findApp(DEFAULT_APP);
    let rec = this.records.get(s.id);
    const size = canvasSize(s, warp);
    const aspectChanged = rec && Math.abs(Math.log(size.w / size.h / (rec.w / rec.h))) > 0.25;
    if (!rec || rec.app !== app || aspectChanged) {
      if (rec) dispose(rec);
      rec = this.create(s.id, app, size);
      this.records.set(s.id, rec);
    }
    const p = appParams(app.id, s.appParams && s.appParams[app.id]);
    if (JSON.stringify(p) !== rec.paramsKey) {
      rec.paramsKey = JSON.stringify(p);
      rec.ctx.params = p;
    }
    if (app.id === 'p5') {
      const k = sketchOf(s, doc);
      rec.ctx.code = k ? k.code : '';
    }
    rec.surface = s;
    rec.warp = warp;
    rec.visible = !!s.visible;
    return rec;
  }

  create(id, app, { w, h }) {
    const canvas = this.createCanvas(w, h);
    const random = makeRandom(seedCounter++ * 7919);
    const rec = {
      id,
      app,
      canvas,
      g: canvas.getContext('2d'),
      w,
      h,
      t: 0,
      paramsKey: '',
      act: makeActivity(w, h),
      touch: null,
      sense: null,
      prevSense: null,
      cooldown: null,
      luts: {},
      taps: [],
      visible: true,
    };
    rec.touch = new Float32Array(rec.act.data.length);
    rec.sense = new Float32Array(rec.act.data.length);
    rec.prevSense = new Float32Array(rec.act.data.length);
    rec.cooldown = new Float32Array(rec.act.data.length);
    rec.ctx = { w, h, params: appParams(app.id), random, time: () => rec.t, createCanvas: this.createCanvas, sketchHost: this.sketchHost, code: '' };
    rec.inst = app.create(rec.ctx);
    return rec;
  }

  /** Forgets the content of surfaces that are no longer interactive. */
  retain(ids) {
    for (const [id, rec] of this.records) {
      if (ids.has(id)) continue;
      dispose(rec);
      this.records.delete(id);
    }
  }

  get active() {
    for (const r of this.records.values()) if (r.visible) return true;
    return false;
  }

  /** Starts a game again from the beginning (and clears an effect). */
  restart(id) {
    const rec = this.records.get(id);
    if (!rec) return;
    if (rec.inst.reset) rec.inst.reset();
    else {
      dispose(rec);
      rec.inst = rec.app.create(rec.ctx);
    }
  }

  /** Which sensors the visible interactive surfaces use. */
  wants() {
    const w = { camera: false, depth: false, sound: false };
    for (const r of this.records.values()) {
      if (!r.visible || !r.surface.inputs) continue;
      for (const k of Object.keys(w)) if (r.surface.inputs[k]) w[k] = true;
    }
    return w;
  }

  /* ------------------------------------------------------------------ mouse / touch */

  /** Top-most visible interactive surface under a projector point that takes mouse input. */
  hit(X, Y) {
    if (!this.doc) return null;
    const surfaces = this.doc.surfaces;
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const s = surfaces[i];
      if (!s.visible) continue;
      const rec = this.records.get(s.id);
      const uv = surfaceUv(warpOf(s), X, Y);
      if (!uv) continue;
      if (!rec || !s.inputs || !s.inputs.pointer) return null; // something else covers it
      return { rec, x: uv[0] * rec.w, y: uv[1] * rec.h };
    }
    return null;
  }

  /**
   * Mouse / touch on the beamer image, in projector pixels.
   * @param {'down'|'move'|'up'} kind
   * @returns {boolean} true when an interactive surface took it
   */
  pointer(kind, X, Y, id = 0) {
    if (kind === 'up') {
      return this.pointers.delete(id);
    }
    const h = this.hit(X, Y);
    if (kind === 'down') {
      if (!h) return false;
      h.rec.taps.push({ x: h.x, y: h.y });
      this.pointers.set(id, { surfaceId: h.rec.id, x: h.x, y: h.y });
      return true;
    }
    const p = this.pointers.get(id);
    if (!p) return false;
    if (h && h.rec.id === p.surfaceId) {
      p.x = h.x;
      p.y = h.y;
    } else {
      p.x = NaN; // left the surface: keep the press, paint nothing
    }
    return true;
  }

  /* ------------------------------------------------------------------ frame */

  /** Advances all visible content to `time` (ms) and draws it. */
  step(time) {
    const dt = this.lastTime === null ? 1 / 60 : Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    const hub = this.sensors;
    if (hub && typeof hub.update === 'function') hub.update(time);
    for (const rec of this.records.values()) {
      if (!rec.visible) continue;
      rec.t += dt;
      const inputs = rec.surface.inputs || {};
      const input = this.collect(rec, inputs, dt, hub);
      rec.inst.update(dt, input);
      rec.g.setTransform(1, 0, 0, 1, 0, 0);
      rec.g.globalAlpha = 1;
      rec.g.globalCompositeOperation = 'source-over';
      rec.inst.draw(rec.g);
      rec.taps = [];
    }
  }

  collect(rec, inputs, dt, hub) {
    const { act, touch, sense, prevSense, cooldown } = rec;
    const n = act.data.length;
    // mouse / touch: a soft brush where a pointer is pressed, fading out
    const fade = Math.exp(-dt * 8);
    for (let i = 0; i < n; i++) touch[i] *= fade;
    const taps = inputs.pointer ? rec.taps.slice() : [];
    if (inputs.pointer) {
      const r = Math.min(rec.w, rec.h) * 0.07;
      const brush = { ...act, data: touch };
      for (const p of this.pointers.values()) if (p.surfaceId === rec.id && Number.isFinite(p.x)) paintCircle(brush, p.x, p.y, r);
    }
    // sensors: sampled through a lookup table per surface
    prevSense.set(sense);
    sense.fill(0);
    let sensed = false;
    if (hub) {
      for (const kind of ['camera', 'depth']) {
        if (!inputs[kind]) continue;
        const sensor = hub[kind];
        const map = sensor && sensor.map;
        if (!map || !sensor.H) continue;
        const lut = this.lookup(rec, kind, sensor.H, map.w, map.h);
        const data = map.data;
        for (let i = 0; i < n; i++) {
          const j = lut[i];
          if (j >= 0 && data[j] > sense[i]) sense[i] = data[j];
        }
        sensed = true;
      }
    }
    for (let i = 0; i < n; i++) act.data[i] = Math.max(touch[i], sense[i]);
    act.refresh();
    // someone steps / reaches onto a spot: a "tap" there (at most a few per frame)
    if (sensed) {
      let made = 0;
      for (let i = 0; i < n; i++) {
        cooldown[i] = Math.max(0, cooldown[i] - dt);
        if (made < 4 && sense[i] > 0.6 && prevSense[i] < 0.35 && cooldown[i] === 0) {
          taps.push({ x: ((i % act.cols) + 0.5) * act.cellW, y: (Math.floor(i / act.cols) + 0.5) * act.cellH, sensor: true });
          cooldown[i] = 0.6;
          made++;
        }
      }
    }
    const sound = inputs.sound && hub && hub.sound && hub.sound.on ? hub.sound.state : QUIET;
    if (sound.beat && rec.app.kind === 'effect') taps.push({ x: rec.ctx.random() * rec.w, y: rec.ctx.random() * rec.h, sound: true });
    const pointers = [];
    if (inputs.pointer) for (const p of this.pointers.values()) if (p.surfaceId === rec.id && Number.isFinite(p.x)) pointers.push({ x: p.x, y: p.y });
    return { w: rec.w, h: rec.h, dt, time: rec.t, activity: act, taps, pointers, sound };
  }

  /** Activity cell → sensor pixel table, rebuilt when the surface or the calibration changes. */
  lookup(rec, kind, H, sw, sh) {
    const l = rec.luts[kind];
    if (l && l.warp === rec.warp && l.H === H && l.sw === sw && l.sh === sh) return l.table;
    const table = cellLookup(rec.warp, this.doc.projector, H, sw, sh, rec.act.cols, rec.act.rows);
    rec.luts[kind] = { warp: rec.warp, H, sw, sh, table };
    return table;
  }
}
