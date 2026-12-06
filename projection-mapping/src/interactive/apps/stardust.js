/**
 * Sterrenstof — a quiet starry sky; wherever someone moves, glittering dust appears and drifts
 * away. Sound (when switched on) makes it sparkle along.
 */
import { TAU } from '../util.js';

const PALETTES = {
  rainbow: null,
  gold: [42, 52],
  ice: [185, 215],
  magic: [270, 320],
};

export default {
  id: 'stardust',
  name: 'Sterrenstof',
  kind: 'effect',
  icon: '✨',
  description: 'Een sterrenhemel: waar iemand beweegt, verschijnt glinsterend sterrenstof.',
  params: [
    { id: 'palette', label: 'Kleuren', type: 'select', options: [['rainbow', 'Regenboog'], ['gold', 'Goud'], ['ice', 'IJs'], ['magic', 'Toverpaars']], value: 'rainbow' },
    { id: 'amount', label: 'Hoeveelheid', type: 'range', min: 0.2, max: 1, step: 0.05, value: 0.6, unit: '%' },
    { id: 'trail', label: 'Spoor', type: 'select', options: [['short', 'kort'], ['long', 'lang']], value: 'long' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const parts = [];
    const MAX = 1800;
    const stars = Array.from({ length: Math.round((w * h) / (unit * unit) * 90) }, () => ({ x: random() * w, y: random() * h, p: random() * TAU, s: 0.5 + random() * 1.5 }));
    const hue = () => {
      const r = PALETTES[ctx.params.palette];
      return r ? r[0] + random() * (r[1] - r[0]) : random() * 360;
    };
    const spawn = (x, y, speed) => {
      if (parts.length >= MAX) parts.shift();
      const a = random() * TAU;
      const v = unit * speed * (0.2 + random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - unit * 0.03, life: 1, decay: 0.5 + random() * 0.7, hue: hue(), size: unit * (0.004 + random() * 0.01) });
    };

    return {
      get particles() {
        return parts;
      },
      update(dt, input) {
        const p = ctx.params;
        const act = input.activity;
        if (act.any) {
          const n = Math.round(act.cols * act.rows * 0.5 * p.amount);
          for (let k = 0; k < n; k++) {
            const i = Math.floor(random() * act.data.length);
            const a = act.data[i];
            if (a > 0.2 && random() < a) {
              const x = ((i % act.cols) + random()) * (w / act.cols);
              const y = (Math.floor(i / act.cols) + random()) * (h / act.rows);
              spawn(x, y, 0.08);
            }
          }
        }
        for (const t of input.taps) for (let k = 0; k < 40 * p.amount; k++) spawn(t.x, t.y, 0.35);
        const s = input.sound;
        if (s.level > 0.1) for (let k = 0; k < s.level * 12 * p.amount; k++) spawn(random() * w, random() * h, 0.05);
        const decayK = p.trail === 'short' ? 1.6 : 0.9;
        for (let i = parts.length - 1; i >= 0; i--) {
          const q = parts[i];
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.vx *= Math.exp(-dt * 1.2);
          q.vy *= Math.exp(-dt * 1.2);
          q.life -= q.decay * decayK * dt;
          if (q.life <= 0) parts.splice(i, 1);
        }
      },
      draw(g) {
        const t = ctx.time();
        g.fillStyle = '#05060f';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff';
        for (const st of stars) {
          g.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2 + st.p));
          g.fillRect(st.x, st.y, st.s, st.s);
        }
        g.globalCompositeOperation = 'lighter';
        for (const q of parts) {
          g.globalAlpha = Math.max(0, q.life);
          g.fillStyle = `hsl(${q.hue.toFixed(0)},100%,${(55 + 25 * q.life).toFixed(0)}%)`;
          g.beginPath();
          g.arc(q.x, q.y, q.size * (0.6 + q.life), 0, TAU);
          g.fill();
        }
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      },
    };
  },
};
