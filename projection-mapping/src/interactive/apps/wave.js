/**
 * Klankgolf — the sound itself as a glowing line that leaves a trail, like an oscilloscope.
 * Where people stand, the line bends upward.
 */
import { musicSound } from '../util.js';

export default {
  id: 'wave',
  name: 'Klankgolf',
  kind: 'music',
  icon: '〰️',
  description: 'Het geluid als gloeiende golflijn met een spoor. Waar iemand staat, buigt de lijn omhoog.',
  defaultInputs: { sound: true },
  params: [
    { id: 'color', label: 'Lijnkleur', type: 'color', value: '#38f9d7' },
    { id: 'lines', label: 'Aantal lijnen', type: 'range', min: 1, max: 5, step: 1, value: 3 },
    { id: 'trail', label: 'Spoor', type: 'select', options: [['short', 'kort'], ['long', 'lang']], value: 'long' },
    { id: 'demo', label: 'Zonder microfoon', type: 'select', options: [['on', 'demo-ritme tonen'], ['off', 'stil (zwart)']], value: 'on' },
  ],
  create(ctx) {
    const { w, h } = ctx;
    const unit = Math.min(w, h);
    const st = {};
    const trail = ctx.createCanvas(w, h);
    const tg = trail.getContext('2d');
    let wave = new Float32Array(128);
    let lift = new Float32Array(128);
    let level = 0;
    return {
      get wave() {
        return wave;
      },
      update(dt, input) {
        const s = musicSound(input, ctx.params.demo === 'on', ctx.time(), st);
        wave = s.wave || wave;
        level += (s.level - level) * Math.min(1, dt * 10);
        const act = input.activity;
        for (let i = 0; i < lift.length; i++) {
          const x = (i / (lift.length - 1)) * w;
          let m = 0;
          if (act.any) for (let k = 0; k < 6; k++) m = Math.max(m, act.at(x, (k + 0.5) * (h / 6)));
          lift[i] += (m - lift[i]) * Math.min(1, dt * 6);
        }
      },
      draw(g) {
        const p = ctx.params;
        tg.globalCompositeOperation = 'source-over';
        tg.fillStyle = `rgba(0,0,0,${p.trail === 'short' ? 0.35 : 0.12})`;
        tg.fillRect(0, 0, w, h);
        tg.globalCompositeOperation = 'lighter';
        tg.strokeStyle = p.color;
        tg.lineJoin = 'round';
        const n = p.lines;
        for (let l = 0; l < n; l++) {
          const cy = (h * (l + 1)) / (n + 1);
          tg.globalAlpha = l === Math.floor(n / 2) ? 1 : 0.55;
          tg.lineWidth = Math.max(1.5, unit * 0.008);
          tg.beginPath();
          for (let i = 0; i < wave.length; i++) {
            const x = (i / (wave.length - 1)) * w;
            const y = cy - wave[i] * h * (0.35 / n) * (1 + level) * (1 - 0.25 * Math.abs(l - (n - 1) / 2)) - lift[i] * h * 0.2;
            if (i) tg.lineTo(x, y);
            else tg.moveTo(x, y);
          }
          tg.stroke();
        }
        tg.globalAlpha = 1;
        g.drawImage(trail, 0, 0);
      },
    };
  },
};
