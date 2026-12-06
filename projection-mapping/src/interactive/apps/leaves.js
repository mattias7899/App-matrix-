/**
 * Bladeren — a carpet of leaves (or blossom, or confetti) that is blown aside by whoever walks
 * through it or touches it, and slowly settles again.
 */
import { clamp, TAU } from '../util.js';

const PALETTES = {
  autumn: { bg: '#2b1d10', colors: ['#c0392b', '#e67e22', '#f1c40f', '#a0522d', '#d35400'] },
  blossom: { bg: '#1f2b1a', colors: ['#ffb7c5', '#ffffff', '#f8c8dc', '#ffd1e8', '#f49ac1'] },
  confetti: { bg: '#141428', colors: ['#ff4d6d', '#ffd60a', '#4cc9f0', '#80ffdb', '#b5179e'] },
};

export default {
  id: 'leaves',
  name: 'Bladeren',
  kind: 'effect',
  icon: '🍂',
  description: 'Een tapijt van bladeren dat opzij waait als iemand erdoor loopt of het aanraakt.',
  params: [
    { id: 'palette', label: 'Soort', type: 'select', options: [['autumn', 'Herfstbladeren'], ['blossom', 'Bloesem'], ['confetti', 'Confetti']], value: 'autumn' },
    { id: 'count', label: 'Aantal', type: 'range', min: 40, max: 600, step: 10, value: 220 },
    { id: 'force', label: 'Wegwaaien', type: 'range', min: 0.2, max: 1, step: 0.05, value: 0.6, unit: '%' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    let leaves = [];
    const make = () => ({
      x: random() * w,
      y: random() * h,
      vx: 0,
      vy: 0,
      a: random() * TAU,
      va: 0,
      size: unit * (0.025 + random() * 0.025),
      c: Math.floor(random() * 5),
      lift: 0,
    });
    const fit = () => {
      const n = ctx.params.count;
      while (leaves.length < n) leaves.push(make());
      if (leaves.length > n) leaves = leaves.slice(0, n);
    };
    fit();

    return {
      get leaves() {
        return leaves;
      },
      update(dt, input) {
        fit();
        const p = ctx.params;
        const act = input.activity;
        const k = unit * 9 * p.force;
        const step = unit * 0.03;
        for (const l of leaves) {
          if (act.any) {
            const a = act.at(l.x, l.y);
            if (a > 0.1) {
              const gx = act.at(l.x + step, l.y) - act.at(l.x - step, l.y);
              const gy = act.at(l.x, l.y + step) - act.at(l.x, l.y - step);
              const len = Math.hypot(gx, gy);
              const dx = len > 0.02 ? -gx / len : random() * 2 - 1;
              const dy = len > 0.02 ? -gy / len : random() * 2 - 1;
              l.vx += dx * k * a * dt;
              l.vy += dy * k * a * dt;
              l.va += (random() - 0.5) * 20 * a * dt;
              l.lift = Math.min(1, l.lift + a * dt * 4);
            }
          }
          for (const t of input.taps) {
            const dx = l.x - t.x;
            const dy = l.y - t.y;
            const d = Math.hypot(dx, dy);
            const r = unit * 0.18;
            if (d < r) {
              const f = (1 - d / r) * unit * 1.6 * p.force;
              l.vx += (dx / (d || 1)) * f;
              l.vy += (dy / (d || 1)) * f;
              l.va += (random() - 0.5) * 8;
              l.lift = 1;
            }
          }
          const fr = Math.exp(-dt * 2.5);
          l.vx *= fr;
          l.vy *= fr;
          l.va *= fr;
          l.x += l.vx * dt;
          l.y += l.vy * dt;
          l.a += l.va * dt;
          l.lift = Math.max(0, l.lift - dt * 0.8);
          if (l.x < 0 || l.x > w) {
            l.x = clamp(l.x, 0, w);
            l.vx *= -0.5;
          }
          if (l.y < 0 || l.y > h) {
            l.y = clamp(l.y, 0, h);
            l.vy *= -0.5;
          }
        }
      },
      draw(g) {
        const pal = PALETTES[ctx.params.palette] || PALETTES.autumn;
        g.fillStyle = pal.bg;
        g.fillRect(0, 0, w, h);
        const confetti = ctx.params.palette === 'confetti';
        for (const l of leaves) {
          const s = l.size * (1 + l.lift * 0.35);
          g.save();
          g.translate(l.x + l.lift * s * 0.3, l.y + l.lift * s * 0.3);
          g.fillStyle = 'rgba(0,0,0,0.3)';
          g.rotate(l.a);
          if (confetti) g.fillRect(-s * 0.5, -s * 0.25, s, s * 0.5);
          else {
            g.beginPath();
            g.ellipse(0, 0, s, s * 0.45, 0, 0, TAU);
            g.fill();
          }
          g.translate(-l.lift * s * 0.3, -l.lift * s * 0.3);
          g.fillStyle = pal.colors[l.c];
          if (confetti) {
            g.fillRect(-s * 0.5, -s * 0.25, s, s * 0.5);
          } else {
            g.beginPath();
            g.moveTo(-s, 0);
            g.quadraticCurveTo(0, -s * 0.6, s, 0);
            g.quadraticCurveTo(0, s * 0.6, -s, 0);
            g.fill();
            g.strokeStyle = 'rgba(0,0,0,0.25)';
            g.lineWidth = Math.max(1, s * 0.06);
            g.beginPath();
            g.moveTo(-s * 0.9, 0);
            g.lineTo(s * 0.9, 0);
            g.stroke();
          }
          g.restore();
        }
      },
    };
  },
};
