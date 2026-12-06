/**
 * sensorDialog.js — the "Sensoren instellen" window: webcam, depth camera and microphone.
 *
 * Shows the live sensor picture with what counts as "someone is here" in colour, and the four
 * corners of the beamer image on top of it. Drag the corners, or let the app find them: it
 * projects white and then black for a moment and looks where the camera picture changes.
 */
import { setText, setValue } from './dom.js';
import { findBrightQuad, FULL_CORNERS } from '../interactive/mapping.js';
import { normalizeSensors } from '../interactive/sensorsModel.js';

const $ = (id) => document.getElementById(id);

const KINDS = ['camera', 'depth', 'sound'];
const LABELS = ['1', '2', '3', '4'];
const HANDLE_CSS = 18;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class SensorDialog {
  /**
   * @param {object} deps  { mstore, mapper, hub, syncSensors(), toast, frame: HTMLElement }
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.dialog = $('sensors');
    this.kind = 'camera';
    this.drag = null;
    this.loop = 0;
    this.bind();
  }

  get settings() {
    return normalizeSensors(this.mstore.doc.sensors);
  }

  open(kind = 'camera') {
    if (!this.dialog.open) this.dialog.showModal();
    this.show(KINDS.includes(kind) ? kind : 'camera');
    this.tick();
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  show(kind) {
    this.kind = kind;
    for (const k of KINDS) this.hub.hold(k, k === kind && this.dialog.open);
    this.syncSensors();
    for (const b of this.dialog.querySelectorAll('[data-sensor-tab]')) b.setAttribute('aria-selected', String(b.dataset.sensorTab === kind));
    for (const p of this.dialog.querySelectorAll('[data-sensor-pane]')) p.hidden = p.dataset.sensorPane !== kind;
    this.render();
    if (kind === 'camera') this.listCameras();
  }

  bind() {
    const d = this.dialog;
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) this.close();
      const tab = e.target.closest('[data-sensor-tab]');
      if (tab) this.show(tab.dataset.sensorTab);
    });
    d.addEventListener('close', () => {
      for (const k of KINDS) this.hub.hold(k, false);
      cancelAnimationFrame(this.loop);
      this.loop = 0;
      if (!this.calibrating) this.syncSensors();
    });
    const set = (t, live) => {
      const [kind, key] = t.dataset.sensorSet.split('.');
      let v = t.value;
      if (t.type === 'range') v = parseFloat(v);
      if (key === 'url') v = v.trim();
      this.mapper.setSensors(kind, { [key]: v }, live ? { history: `sensor:${kind}:${key}` } : undefined);
      this.syncSensors();
      this.render();
    };
    d.addEventListener('input', (e) => e.target.dataset.sensorSet && e.target.type === 'range' && set(e.target, true));
    d.addEventListener('change', (e) => e.target.dataset.sensorSet && e.target.type !== 'range' && set(e.target, false));
    $('cam-auto').addEventListener('click', () => this.autoCorners());
    $('cam-reset-corners').addEventListener('click', () => this.mapper.setSensors('camera', { corners: null }));
    $('depth-reset-corners').addEventListener('click', () => this.mapper.setSensors('depth', { corners: null }));
    $('cam-bg').addEventListener('click', () => {
      this.hub.camera.captureBackground();
      this.toast('Leeg beeld vastgelegd — vanaf nu telt alles wat afwijkt.', { kind: 'ok' });
    });
    $('depth-bg').addEventListener('click', () => {
      this.hub.depth.captureBackground();
      this.toast('De lege vloer / muur wordt gemeten — ga even uit beeld.', { timeout: 4000 });
    });
    for (const [id, kind] of [
      ['cam-preview', 'camera'],
      ['depth-preview', 'depth'],
    ]) {
      const c = $(id);
      c.addEventListener('pointerdown', (e) => this.onDown(e, c, kind));
      c.addEventListener('pointermove', (e) => this.onMove(e, c, kind));
      c.addEventListener('pointerup', (e) => this.onUp(e, c));
      c.addEventListener('pointercancel', (e) => this.onUp(e, c));
    }
    window.addEventListener('pointerdown', () => this.hub.sound.resume(), { capture: true, passive: true });
  }

  /* ------------------------------------------------------------------ corners */

  corners(kind) {
    return (this.settings[kind].corners || FULL_CORNERS).map((p) => p.slice());
  }

  toNorm(e, c) {
    const r = c.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }

  onDown(e, c, kind) {
    const p = this.toNorm(e, c);
    const r = c.getBoundingClientRect();
    let best = -1;
    let bestD = HANDLE_CSS;
    this.corners(kind).forEach(([x, y], i) => {
      const d = Math.hypot((x - p[0]) * r.width, (y - p[1]) * r.height);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) return;
    this.drag = { kind, index: best, history: `sensor-corners:${kind}:${Date.now()}` };
    c.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  onMove(e, c, kind) {
    const d = this.drag;
    if (!d || d.kind !== kind) return;
    const p = this.toNorm(e, c).map((v) => Math.min(1.2, Math.max(-0.2, v)));
    const corners = this.corners(kind);
    corners[d.index] = p;
    this.mapper.setSensors(kind, { corners }, { history: d.history });
  }

  onUp(e, c) {
    this.drag = null;
    if (c.hasPointerCapture?.(e.pointerId)) c.releasePointerCapture(e.pointerId);
  }

  /**
   * Projects white, then black over the beamer image and compares what the camera sees: the
   * bright quadrilateral is the beamer image.
   */
  async autoCorners() {
    const cam = this.hub.camera;
    if (!cam.on) {
      this.toast('De camera staat nog niet aan.', { kind: 'warn' });
      return;
    }
    const flash = $('calib-flash');
    const r = this.frame.getBoundingClientRect();
    Object.assign(flash.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const grabAvg = async () => {
      let acc = null;
      for (let k = 0; k < 4; k++) {
        const g = cam.grab(320);
        if (!g) return null;
        if (!acc) acc = { ...g, gray: new Float32Array(g.gray.length) };
        for (let i = 0; i < g.gray.length; i++) acc.gray[i] += g.gray[i] / 4;
        await wait(70);
      }
      return acc;
    };
    this.calibrating = true;
    this.close();
    this.hub.hold('camera', true);
    let found = null;
    try {
      flash.className = '';
      flash.hidden = false;
      await wait(800);
      const white = await grabAvg();
      flash.className = 'black';
      await wait(800);
      const black = await grabAvg();
      if (white && black) {
        const diff = new Float32Array(white.gray.length);
        for (let i = 0; i < diff.length; i++) diff[i] = Math.max(0, white.gray[i] - black.gray[i]);
        found = findBrightQuad(diff, white.w, white.h);
      }
    } finally {
      flash.hidden = true;
      this.calibrating = false;
      this.open('camera');
    }
    if (found) {
      this.mapper.setSensors('camera', { corners: found });
      this.toast('Hoeken gevonden. Controleer ze in het camerabeeld en sleep ze bij als het nodig is.', { kind: 'ok', timeout: 6000 });
    } else {
      this.toast('Het beamerbeeld is niet gevonden in het camerabeeld. Richt de camera op het beeld, maak de ruimte donkerder of sleep de hoeken zelf.', { kind: 'warn', timeout: 9000 });
    }
  }

  async listCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const sel = $('cam-device');
      const key = list.map((d) => d.deviceId + d.label).join('|');
      if (sel.dataset.key === key) return;
      sel.dataset.key = key;
      sel.innerHTML =
        '<option value="">Standaardcamera</option>' +
        list
          .filter((d) => d.deviceId)
          .map((d, i) => `<option value="${d.deviceId.replace(/"/g, '&quot;')}">${(d.label || `Camera ${i + 1}`).replace(/</g, '&lt;')}</option>`)
          .join('');
      setValue(sel, this.settings.camera.deviceId);
    } catch {
      /* no list: the default camera still works */
    }
  }

  /* ------------------------------------------------------------------ drawing */

  tick() {
    if (this.loop || !this.dialog.open) return;
    const step = (t) => {
      this.loop = 0;
      if (!this.dialog.open) return;
      this.hub.update(t);
      this.renderLive();
      this.loop = requestAnimationFrame(step);
    };
    this.loop = requestAnimationFrame(step);
  }

  /** Settings fields and status lines (cheap; on every change). */
  render() {
    if (!this.dialog.open) return;
    const s = this.settings;
    setValue($('cam-mode'), s.camera.mode);
    setValue($('cam-sens'), s.camera.sensitivity);
    setText($('cam-sens-out'), `${Math.round(s.camera.sensitivity * 100)} %`);
    $('cam-bg-row').hidden = s.camera.mode !== 'presence';
    setValue($('depth-url'), s.depth.url);
    setValue($('depth-min'), s.depth.minMm);
    setValue($('depth-max'), s.depth.maxMm);
    setText($('depth-min-out'), `${s.depth.minMm} mm`);
    setText($('depth-max-out'), `${s.depth.maxMm} mm`);
    setValue($('sound-sens'), s.sound.sensitivity);
    setText($('sound-sens-out'), `${Math.round(s.sound.sensitivity * 100)} %`);
    for (const k of KINDS) {
      const el = this.dialog.querySelector(`[data-sensor-status="${k}"]`);
      const sensor = this.hub[k];
      const text = {
        off: 'Uit.',
        starting: sensor.message || 'Starten…',
        on: sensor.message || (k === 'sound' ? 'De microfoon luistert.' : s[k].corners ? 'Werkt. Hoeken ingesteld.' : 'Werkt. Stel nog de hoeken in (nu: het hele beeld).'),
        error: sensor.message || 'Werkt niet.',
      }[sensor.status];
      el.className = `sensor-status ${sensor.status}`;
      setText(el, text);
    }
  }

  renderLive() {
    this.render();
    if (this.kind === 'camera') this.drawCamera();
    else if (this.kind === 'depth') this.drawDepth();
    else this.drawSound();
  }

  fitCanvas(c, aspect) {
    const w = 640;
    const h = Math.round(w / aspect);
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
  }

  drawCamera() {
    const c = $('cam-preview');
    const cam = this.hub.camera;
    const g = c.getContext('2d');
    const v = cam.video;
    this.fitCanvas(c, v && v.videoWidth ? v.videoWidth / v.videoHeight : 4 / 3);
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    if (v && v.videoWidth) g.drawImage(v, 0, 0, c.width, c.height);
    if (cam.map) this.drawMap(g, c, cam.map, [0, 229, 255]);
    this.drawCorners(g, c, this.corners('camera'));
  }

  drawDepth() {
    const c = $('depth-preview');
    const dep = this.hub.depth;
    const f = dep.frame;
    const g = c.getContext('2d');
    this.fitCanvas(c, f ? f.w / f.h : 4 / 3);
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    if (f && dep.map) {
      if (!this.depthImg || this.depthImg.width !== f.w || this.depthImg.height !== f.h) {
        this.depthCanvas = document.createElement('canvas');
        this.depthCanvas.width = f.w;
        this.depthCanvas.height = f.h;
        this.depthImg = this.depthCanvas.getContext('2d').createImageData(f.w, f.h);
      }
      const d = this.depthImg.data;
      let max = 1;
      for (let i = 0; i < f.depth.length; i++) if (f.depth[i] > max) max = f.depth[i];
      for (let i = 0; i < f.depth.length; i++) {
        const v = f.depth[i] ? 255 - Math.round((f.depth[i] / max) * 200) : 0;
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
        d[i * 4 + 3] = 255;
      }
      this.depthCanvas.getContext('2d').putImageData(this.depthImg, 0, 0);
      g.imageSmoothingEnabled = false;
      g.drawImage(this.depthCanvas, 0, 0, c.width, c.height);
      this.drawMap(g, c, dep.map, [255, 120, 40]);
    }
    this.drawCorners(g, c, this.corners('depth'));
  }

  drawMap(g, c, map, [r, gg, b]) {
    if (!this.mapCanvas || this.mapCanvas.width !== map.w || this.mapCanvas.height !== map.h) {
      this.mapCanvas = document.createElement('canvas');
      this.mapCanvas.width = map.w;
      this.mapCanvas.height = map.h;
      this.mapImg = this.mapCanvas.getContext('2d').createImageData(map.w, map.h);
    }
    const d = this.mapImg.data;
    for (let i = 0; i < map.data.length; i++) {
      d[i * 4] = r;
      d[i * 4 + 1] = gg;
      d[i * 4 + 2] = b;
      d[i * 4 + 3] = Math.round(map.data[i] * 170);
    }
    this.mapCanvas.getContext('2d').putImageData(this.mapImg, 0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mapCanvas, 0, 0, c.width, c.height);
  }

  drawCorners(g, c, corners) {
    const pts = corners.map(([x, y]) => [x * c.width, y * c.height]);
    g.lineWidth = 2;
    g.strokeStyle = '#ffd400';
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.stroke();
    const rCss = HANDLE_CSS * 0.6;
    const k = c.width / Math.max(1, c.getBoundingClientRect().width);
    pts.forEach(([x, y], i) => {
      g.fillStyle = '#ffd400';
      g.beginPath();
      g.arc(x, y, rCss * k, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#000';
      g.font = `bold ${Math.round(12 * k)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(LABELS[i], x, y + 0.5);
    });
  }

  drawSound() {
    const st = this.hub.sound.state;
    $('sound-level').style.width = `${Math.round(st.level * 100)}%`;
    const beat = $('sound-beat');
    if (st.beat) this.beatUntil = performance.now() + 150;
    beat.classList.toggle('on', performance.now() < (this.beatUntil || 0));
  }
}
