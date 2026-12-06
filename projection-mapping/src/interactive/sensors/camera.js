/**
 * camera.js — the webcam as a sensor: a small grey picture 30 times a second, turned into a map
 * of where something moves (or, with a background picture, where something is).
 */
import { toGray, motionStep, presenceStep, cleanMap, cameraThreshold } from './process.js';
import { sensorHomography } from '../mapping.js';

export const CAMERA_MAP_WIDTH = 160;

export class CameraSensor {
  constructor() {
    this.status = 'off'; // off | starting | on | error
    this.message = '';
    this.video = null;
    this.stream = null;
    this.map = null; // { w, h, data } — what the engine reads
    this.H = null;
    this.cornersKey = '';
    this.deviceId = '';
    this.lastTime = -1;
    this.background = null;
    this.bgFrames = 0;
    this.onchange = null;
  }

  get on() {
    return this.status === 'on';
  }

  setStatus(status, message = '') {
    this.status = status;
    this.message = message;
    if (this.onchange) this.onchange();
  }

  async start(deviceId = '') {
    if (this.status === 'starting' || (this.on && deviceId === this.deviceId)) return;
    this.stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus('error', 'Deze browser geeft geen toegang tot een camera (open de app via http://127.0.0.1 of https).');
      return;
    }
    this.setStatus('starting', 'Camera starten… sta de toegang toe als de browser erom vraagt.');
    try {
      const video = deviceId ? { deviceId: { exact: deviceId } } : { width: { ideal: 640 }, height: { ideal: 480 } };
      this.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      this.deviceId = deviceId;
      const el = document.createElement('video');
      el.muted = true;
      el.playsInline = true;
      el.srcObject = this.stream;
      await el.play();
      this.video = el;
      const vw = el.videoWidth || 640;
      const vh = el.videoHeight || 480;
      const w = CAMERA_MAP_WIDTH;
      const h = Math.max(8, Math.round((w * vh) / vw));
      this.canvas = document.createElement('canvas');
      this.canvas.width = w;
      this.canvas.height = h;
      this.g = this.canvas.getContext('2d', { willReadFrequently: true });
      this.gray = new Float32Array(w * h);
      this.prev = null;
      this.tmp = new Float32Array(w * h);
      this.raw = new Float32Array(w * h); // before clean-up (movement keeps fading here)
      this.map = { w, h, data: new Float32Array(w * h) };
      this.background = null;
      this.setStatus('on', '');
    } catch (e) {
      this.stop();
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      this.setStatus('error', denied ? 'Geen toestemming voor de camera. Sta de camera toe via het slotje naast het adres.' : `Camera niet gevonden of in gebruik (${e && e.name ? e.name : e}).`);
    }
  }

  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.video = null;
    this.map = null;
    if (this.status !== 'off') this.setStatus('off');
  }

  /** Corners of the beamer image in the camera picture → homography (cached). */
  calibrate(corners) {
    const key = JSON.stringify(corners);
    if (key !== this.cornersKey || !this.H) {
      this.cornersKey = key;
      this.H = sensorHomography(corners);
    }
  }

  /** Grey picture of the current frame at a chosen width (for the automatic corner search). */
  grab(width = 320) {
    const v = this.video;
    if (!v || !v.videoWidth) return null;
    const w = width;
    const h = Math.round((w * v.videoHeight) / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(v, 0, 0, w, h);
    return { w, h, gray: toGray(g.getImageData(0, 0, w, h).data, new Float32Array(w * h)) };
  }

  /** Takes a picture of the empty scene for "presence" mode (averaged over a few frames). */
  captureBackground() {
    this.background = null;
    this.bgFrames = 8;
  }

  update(settings) {
    const v = this.video;
    if (!this.on || !v || v.readyState < 2) return;
    if (v.currentTime === this.lastTime) return;
    this.lastTime = v.currentTime;
    this.calibrate(settings.corners);
    const { w, h, data } = this.map;
    this.g.drawImage(v, 0, 0, w, h);
    toGray(this.g.getImageData(0, 0, w, h).data, this.gray);
    const thr = cameraThreshold(settings.sensitivity);
    if (this.bgFrames > 0) {
      if (!this.background) this.background = this.gray.slice();
      else for (let i = 0; i < this.gray.length; i++) this.background[i] = this.background[i] * 0.7 + this.gray[i] * 0.3;
      this.bgFrames--;
      data.fill(0);
      return;
    }
    if (settings.mode === 'presence' && this.background) {
      presenceStep(this.gray, this.background, this.raw, thr);
    } else {
      if (!this.prev) {
        this.prev = this.gray.slice();
        return;
      }
      motionStep(this.gray, this.prev, this.raw, thr);
    }
    data.set(this.raw);
    cleanMap(data, w, h, this.tmp); // on a copy: the fading movement must not be amplified
  }
}
