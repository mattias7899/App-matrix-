/**
 * Vissenvijver — fish swim calmly through a pond and dart away from whoever comes close.
 * A touch makes a ring in the water.
 */
import { clamp, TAU, angleDiff } from '../util.js';

const KOI = [
  ['#ff7b25', '#ffffff'],
  ['#ffffff', '#ff4d2e'],
  ['#ffcc33', '#ff7b25'],
  ['#ff4d2e', '#222222'],
  ['#f2f2f2', '#333333'],
];

export default {
  id: 'fish',
  name: 'Vissenvijver',
  kind: 'effect',
  icon: '🐟',
  description: 'Vissen zwemmen rustig rond en schieten weg als iemand dichtbij komt.',
  params: [
    { id: 'count', label: 'Aantal vissen', type: 'range', min: 3, max: 40, step: 1, value: 14 },
    { id: 'water', label: 'Waterkleur', type: 'color', value: '#0d3b4f' },
    { id: 'shy', label: 'Schrikachtig', type: 'range', min: 0.1, max: 1, step: 0.05, value: 0.7, unit: '%' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    let fish = [];
    const rings = [];
    const make = () => ({
      x: random() * w,
      y: random() * h,
      a: random() * TAU,
      speed: unit * 0.08,
      turn: 0,
      size: unit * (0.05 + random() * 0.04),
      phase: random() * TAU,
      colors: KOI[Math.floor(random() * KOI.length)],
      fear: 0,
    });
    const fit = () => {
      const n = ctx.params.count;
      while (fish.length < n) fish.push(make());
      if (fish.length > n) fish = fish.slice(0, n);
    };
    fit();

    return {
      get fish() {
        return fish;
      },
      update(dt, input) {
        fit();
        const p = ctx.params;
        const act = input.activity;
        for (const t of input.taps) rings.push({ x: t.x, y: t.y, r: 0, life: 1 });
        for (let i = rings.length - 1; i >= 0; i--) {
          rings[i].r += unit * 0.35 * dt;
          rings[i].life -= dt * 0.8;
          if (rings[i].life <= 0) rings.splice(i, 1);
        }
        for (const f of fish) {
          // look around: where is it busy?
          let fx = 0;
          let fy = 0;
          const look = f.size * 2.2;
          if (act.any) {
            for (let k = 0; k < 8; k++) {
              const ang = (k / 8) * TAU;
              const a = act.at(f.x + Math.cos(ang) * look, f.y + Math.sin(ang) * look);
              fx -= Math.cos(ang) * a;
              fy -= Math.sin(ang) * a;
            }
          }
          for (const r of rings) {
            const dx = f.x - r.x;
            const dy = f.y - r.y;
            const d = Math.hypot(dx, dy);
            if (d < unit * 0.3 && r.life > 0.7) {
              fx += dx / (d || 1);
              fy += dy / (d || 1);
            }
          }
          const danger = Math.hypot(fx, fy) * p.shy;
          if (danger > 0.15) {
            const want = Math.atan2(fy, fx);
            f.a += clamp(angleDiff(f.a, want), -6 * dt, 6 * dt);
            f.fear = Math.min(1, f.fear + danger * dt * 6);
          } else {
            f.turn += (random() - 0.5) * dt * 3;
            f.turn *= Math.exp(-dt);
            f.a += f.turn * dt;
          }
          // keep away from the edges
          const m = f.size * 1.5;
          if (f.x < m || f.x > w - m || f.y < m || f.y > h - m) {
            const want = Math.atan2(h / 2 - f.y, w / 2 - f.x);
            f.a += clamp(angleDiff(f.a, want), -2.5 * dt, 2.5 * dt);
          }
          f.fear = Math.max(0, f.fear - dt * 0.6);
          const v = f.speed * (1 + f.fear * 4);
          f.x = clamp(f.x + Math.cos(f.a) * v * dt, 0, w);
          f.y = clamp(f.y + Math.sin(f.a) * v * dt, 0, h);
          f.phase += dt * (4 + f.fear * 14);
        }
      },
      draw(g) {
        const p = ctx.params;
        g.fillStyle = p.water;
        g.fillRect(0, 0, w, h);
        // soft light patches on the bottom
        const t = ctx.time();
        g.fillStyle = 'rgba(255,255,255,0.04)';
        for (let k = 0; k < 7; k++) {
          const x = (Math.sin(t * 0.13 + k * 1.7) * 0.5 + 0.5) * w;
          const y = (Math.cos(t * 0.11 + k * 2.3) * 0.5 + 0.5) * h;
          g.beginPath();
          g.ellipse(x, y, unit * 0.18, unit * 0.1, k, 0, TAU);
          g.fill();
        }
        for (const f of fish) {
          const s = f.size;
          g.save();
          g.translate(f.x, f.y);
          g.rotate(f.a);
          const wag = Math.sin(f.phase) * 0.35;
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.beginPath();
          g.ellipse(-s * 0.1 + s * 0.15, s * 0.15, s * 0.55, s * 0.22, 0, 0, TAU);
          g.fill();
          g.fillStyle = f.colors[0];
          g.beginPath();
          g.moveTo(-s * 0.45, 0);
          g.lineTo(-s * 0.85, Math.sin(f.phase) * s * 0.1 - s * 0.22 + wag * s * 0.2);
          g.lineTo(-s * 0.85, Math.sin(f.phase) * s * 0.1 + s * 0.22 + wag * s * 0.2);
          g.closePath();
          g.fill();
          g.beginPath();
          g.ellipse(0, 0, s * 0.5, s * 0.2, wag * 0.3, 0, TAU);
          g.fill();
          g.fillStyle = f.colors[1];
          g.beginPath();
          g.ellipse(s * 0.1, -s * 0.03, s * 0.16, s * 0.1, 0.3, 0, TAU);
          g.fill();
          g.fillStyle = '#111';
          g.beginPath();
          g.arc(s * 0.36, -s * 0.07, s * 0.035, 0, TAU);
          g.arc(s * 0.36, s * 0.07, s * 0.035, 0, TAU);
          g.fill();
          g.restore();
        }
        g.lineWidth = Math.max(1.5, unit * 0.006);
        for (const r of rings) {
          g.strokeStyle = `rgba(255,255,255,${(r.life * 0.6).toFixed(3)})`;
          g.beginPath();
          g.arc(r.x, r.y, r.r, 0, TAU);
          g.stroke();
        }
      },
    };
  },
};
