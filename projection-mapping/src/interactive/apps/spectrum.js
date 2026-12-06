/**
 * Equalizer — the sound as coloured bars (or a ring), low tones left / inside, high tones right /
 * outside. Without a microphone it shows a demo beat.
 */
import { TAU, musicSound } from '../util.js';

const PALETTES = {
  neon: (k) => `hsl(${(190 + k * 140) % 360},100%,60%)`,
  fire: (k) => `hsl(${10 + k * 45},100%,${45 + k * 20}%)`,
  rainbow: (k) => `hsl(${k * 300},95%,58%)`,
  white: () => '#ffffff',
};

export default {
  id: 'spectrum',
  name: 'Equalizer',
  kind: 'music',
  icon: '📊',
  description: 'Gekleurde balken die meebewegen met de muziek: links de lage tonen, rechts de hoge.',
  defaultInputs: { sound: true },
  params: [
    { id: 'style', label: 'Vorm', type: 'select', options: [['bars', 'Balken'], ['mirror', 'Gespiegeld (midden)'], ['ring', 'Ring']], value: 'bars' },
    { id: 'palette', label: 'Kleuren', type: 'select', options: [['neon', 'Neon'], ['fire', 'Vuur'], ['rainbow', 'Regenboog'], ['white', 'Wit']], value: 'neon' },
    { id: 'demo', label: 'Zonder microfoon', type: 'select', options: [['on', 'demo-ritme tonen'], ['off', 'stil (zwart)']], value: 'on' },
  ],
  create(ctx) {
    const { w, h } = ctx;
    const unit = Math.min(w, h);
    const st = {};
    const smooth = new Float32Array(16);
    const peaks = new Float32Array(16);
    let flash = 0;
    let sound = null;
    return {
      get bands() {
        return smooth;
      },
      update(dt, input) {
        sound = musicSound(input, ctx.params.demo === 'on', ctx.time(), st);
        const n = smooth.length;
        for (let b = 0; b < n; b++) {
          const v = sound.bands[Math.floor((b * sound.bands.length) / n)] || 0;
          smooth[b] = v > smooth[b] ? v : smooth[b] + (v - smooth[b]) * Math.min(1, dt * 8);
          peaks[b] = Math.max(smooth[b], peaks[b] - dt * 0.4);
        }
        if (sound.beat) flash = 1;
        flash = Math.max(0, flash - dt * 4);
      },
      draw(g) {
        const p = ctx.params;
        const col = PALETTES[p.palette] || PALETTES.neon;
        g.fillStyle = `rgb(${Math.round(flash * 30)},${Math.round(flash * 20)},${Math.round(10 + flash * 40)})`;
        g.fillRect(0, 0, w, h);
        const n = smooth.length;
        if (p.style === 'ring') {
          const cx = w / 2;
          const cy = h / 2;
          const r0 = unit * (0.16 + flash * 0.03);
          g.lineCap = 'round';
          for (let k = 0; k < n * 2; k++) {
            const b = k < n ? k : 2 * n - 1 - k;
            const a = (k / (n * 2)) * TAU - Math.PI / 2;
            const len = unit * 0.32 * smooth[b];
            g.strokeStyle = col(b / n);
            g.lineWidth = Math.max(2, ((TAU * r0) / (n * 2)) * 0.6);
            g.beginPath();
            g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
            g.lineTo(cx + Math.cos(a) * (r0 + len + 2), cy + Math.sin(a) * (r0 + len + 2));
            g.stroke();
          }
          g.fillStyle = col(0.2);
          g.globalAlpha = 0.25 + flash * 0.5;
          g.beginPath();
          g.arc(cx, cy, r0 * 0.8, 0, TAU);
          g.fill();
          g.globalAlpha = 1;
          return;
        }
        const gap = w / n;
        const bw = gap * 0.72;
        for (let b = 0; b < n; b++) {
          const x = b * gap + (gap - bw) / 2;
          const bh = Math.max(2, smooth[b] * h * (p.style === 'mirror' ? 0.46 : 0.9));
          const ph = peaks[b] * h * (p.style === 'mirror' ? 0.46 : 0.9);
          g.fillStyle = col(b / n);
          if (p.style === 'mirror') {
            g.fillRect(x, h / 2 - bh, bw, bh * 2);
            g.fillRect(x, h / 2 - ph - 4, bw, 3);
            g.fillRect(x, h / 2 + ph + 1, bw, 3);
          } else {
            g.fillRect(x, h - bh, bw, bh);
            g.fillRect(x, h - ph - 5, bw, 3);
          }
        }
      },
    };
  },
};
