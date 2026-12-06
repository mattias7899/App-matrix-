/**
 * depth.js — a depth camera (Kinect, RealSense, Azure Kinect…) through the small helper program
 * tools/depth-bridge/depth_bridge.py, which sends depth pictures over a local WebSocket.
 * What sticks out of the background (floor or wall) counts as "someone is here".
 */
import { parseDepthFrame, depthStep, accumulateDepthBackground, cleanMap } from './process.js';
import { sensorHomography } from '../mapping.js';

const BACKGROUND_FRAMES = 20;

export class DepthSensor {
  constructor() {
    this.status = 'off'; // off | starting | on | error
    this.message = '';
    this.map = null;
    this.H = null;
    this.cornersKey = '';
    this.frame = null;
    this.background = null;
    this.bgFrames = 0;
    this.wanted = false;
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

  start(url) {
    this.wanted = true;
    if (this.ws && this.url === url && this.status !== 'error') return;
    this.close();
    this.url = url;
    this.setStatus('starting', `Verbinden met het hulpprogramma (${url})…`);
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      this.setStatus('error', `Ongeldig adres: ${url}`);
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => this.setStatus('on', 'Verbonden — wacht op beelden…');
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') {
        try {
          const m = JSON.parse(e.data);
          if (m.info) this.setStatus('on', m.info);
          if (m.error) this.setStatus('error', m.error);
        } catch {
          /* ignore */
        }
        return;
      }
      const f = parseDepthFrame(e.data);
      if (!f) return;
      if (!this.map || this.map.w !== f.w || this.map.h !== f.h) {
        this.map = { w: f.w, h: f.h, data: new Float32Array(f.w * f.h) };
        this.tmp = new Float32Array(f.w * f.h);
        this.captureBackground();
      }
      this.frame = f;
      this.fresh = true;
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.map = null;
      if (this.wanted) {
        this.setStatus('error', 'Geen verbinding met het hulpprogramma. Start depth_bridge.py (zie de uitleg hieronder); de app probeert het elke 3 seconden opnieuw.');
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.wanted && this.start(this.url), 3000);
      }
    };
  }

  close() {
    clearTimeout(this.retry);
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.close();
    }
    this.map = null;
  }

  stop() {
    this.wanted = false;
    this.close();
    if (this.status !== 'off') this.setStatus('off');
  }

  /** Measures the empty floor / wall again (nobody in the picture, please). */
  captureBackground() {
    this.background = null;
    this.bgFrames = BACKGROUND_FRAMES;
  }

  calibrate(corners) {
    const key = JSON.stringify(corners);
    if (key !== this.cornersKey || !this.H) {
      this.cornersKey = key;
      this.H = sensorHomography(corners);
    }
  }

  update(settings) {
    if (!this.map || !this.frame || !this.fresh) return;
    this.fresh = false;
    this.calibrate(settings.corners);
    const { depth } = this.frame;
    if (this.bgFrames > 0) {
      if (!this.background) this.background = new Uint16Array(depth.length);
      accumulateDepthBackground(depth, this.background);
      this.bgFrames--;
      this.map.data.fill(0);
      if (this.bgFrames === 0) this.setStatus('on', '');
      else this.message = 'Achtergrond meten… even niemand in beeld.';
      return;
    }
    depthStep(depth, this.background, this.map.data, settings.minMm, settings.maxMm);
    cleanMap(this.map.data, this.map.w, this.map.h, this.tmp);
  }
}
