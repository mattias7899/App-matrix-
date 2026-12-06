/** microphone.js — the microphone as a sensor: loudness, low tones and beats (Web Audio). */
import { soundStep, bandsFromSpectrum, waveFromSamples, BAND_COUNT } from './process.js';

export class MicrophoneSensor {
  constructor() {
    this.status = 'off';
    this.message = '';
    this.state = { level: 0, bass: 0, beat: false };
    this.run = {};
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
    if (this.status === 'starting' || this.on) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.setStatus('error', 'Deze browser geeft geen toegang tot een microfoon.');
      return;
    }
    this.setStatus('starting', 'Microfoon starten… sta de toegang toe als de browser erom vraagt.');
    try {
      const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) };
      this.stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ac = new Ctx();
      const src = this.ac.createMediaStreamSource(this.stream);
      this.an = this.ac.createAnalyser();
      this.an.fftSize = 1024;
      this.an.smoothingTimeConstant = 0.4;
      src.connect(this.an);
      this.time = new Float32Array(this.an.fftSize);
      this.freq = new Uint8Array(this.an.frequencyBinCount);
      this.setStatus('on', this.ac.state === 'suspended' ? 'Klik één keer in de pagina om het geluid te starten.' : '');
    } catch (e) {
      this.stop();
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      this.setStatus('error', denied ? 'Geen toestemming voor de microfoon. Sta hem toe via het slotje naast het adres.' : `Microfoon niet gevonden (${e && e.name ? e.name : e}).`);
    }
  }

  /** Browsers start audio only after a click: call this from a user gesture. */
  resume() {
    if (this.ac && this.ac.state === 'suspended') this.ac.resume().then(() => this.setStatus('on', ''));
  }

  stop() {
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    if (this.ac) this.ac.close().catch(() => {});
    this.stream = null;
    this.ac = null;
    this.state = { level: 0, bass: 0, beat: false };
    if (this.status !== 'off') this.setStatus('off');
  }

  update(settings, now) {
    if (!this.on || !this.an) return;
    this.an.getFloatTimeDomainData(this.time);
    let sum = 0;
    for (let i = 0; i < this.time.length; i++) sum += this.time[i] * this.time[i];
    const rms = Math.sqrt(sum / this.time.length);
    this.an.getByteFrequencyData(this.freq);
    const hz = this.ac.sampleRate / this.an.fftSize;
    const top = Math.max(2, Math.round(160 / hz));
    let bass = 0;
    for (let i = 1; i <= top; i++) bass += this.freq[i];
    const st = soundStep(rms, bass / top / 255, settings.sensitivity, now, this.run);
    st.bands = bandsFromSpectrum(this.freq, this.ac.sampleRate, this.an.fftSize, settings.sensitivity, BAND_COUNT);
    st.wave = waveFromSamples(this.time, 128);
    st.live = true;
    this.state = st;
  }
}
