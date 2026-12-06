/**
 * Vuurvliegjes vangen — little lights dance through a night meadow. Catch them by touching
 * them, standing on them or waving at them; caught fireflies fly into the jar.
 */
import { TAU, clamp, makeRound, drawHud, drawResult, angleDiff } from '../util.js';

export default {
  id: 'fireflies',
  name: 'Vuurvliegjes vangen',
  kind: 'game',
  icon: '🪲',
  description: 'Lichtjes dansen door een donkere wei. Vang ze door ze aan te raken of erop te gaan staan: ze vliegen in de pot.',
  params: [
    { id: 'seconds', label: 'Speeltijd', type: 'range', min: 20, max: 180, step: 10, value: 60, unit: 's' },
    { id: 'count', label: 'Vuurvliegjes tegelijk', type: 'range', min: 3, max: 25, step: 1, value: 8 },
    { id: 'speed', label: 'Snelheid', type: 'range', min: 0.2, max: 1, step: 0.05, value: 0.45, unit: '%' },
    { id: 'color', label: 'Lichtkleur', type: 'color', value: '#d4ff4f' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const round = makeRound(() => ctx.params.seconds);
    const jar = { x: w / 2, y: h - unit * 0.12, r: unit * 0.08 };
    let flies = [];
    let flying = [];
    let score = 0;
    let best = 0;
    const grass = Array.from({ length: 60 }, () => ({ x: random() * w, hgt: unit * (0.05 + random() * 0.1), lean: random() - 0.5 }));
    const make = () => ({ x: unit * 0.1 + random() * (w - unit * 0.2), y: unit * 0.1 + random() * (h - unit * 0.35), a: random() * TAU, turn: 0, blink: random() * TAU });
    const fit = () => {
      const n = ctx.params.count;
      while (flies.length < n) flies.push(make());
      if (flies.length > n) flies = flies.slice(0, n);
    };

    return {
      get flies() {
        return flies;
      },
      get score() {
        return score;
      },
      round,
      reset() {
        round.restart();
        flies = [];
        flying = [];
        score = 0;
      },
      update(dt, input) {
        round.update(dt);
        if (round.justStarted) {
          score = 0;
          flies = [];
        }
        if (round.finished) best = Math.max(best, score);
        const p = ctx.params;
        if (round.playing) fit();
        const act = input.activity;
        const catchR = unit * 0.06;
        for (let i = flies.length - 1; i >= 0; i--) {
          const f = flies[i];
          const caught =
            round.playing && ((act.any && act.max(f.x, f.y, catchR) > 0.5) || input.taps.some((t) => Math.hypot(t.x - f.x, t.y - f.y) < catchR * 1.6));
          if (caught) {
            score++;
            flying.push({ x: f.x, y: f.y, t: 0, sx: f.x, sy: f.y });
            flies.splice(i, 1);
            continue;
          }
          f.turn += (random() - 0.5) * dt * 8;
          f.turn *= Math.exp(-dt * 2);
          f.a += f.turn * dt;
          const m = unit * 0.08;
          if (f.x < m || f.x > w - m || f.y < m || f.y > h - unit * 0.3) f.a += clamp(angleDiff(f.a, Math.atan2(h * 0.4 - f.y, w / 2 - f.x)), -3 * dt, 3 * dt);
          const v = unit * 0.25 * p.speed;
          f.x = clamp(f.x + Math.cos(f.a) * v * dt, 0, w);
          f.y = clamp(f.y + Math.sin(f.a) * v * dt, 0, h);
          f.blink += dt * 3;
        }
        if (!round.playing) flies.length = 0;
        for (const q of flying) {
          q.t += dt * 1.4;
          const e = Math.min(1, q.t);
          q.x = q.sx + (jar.x - q.sx) * e;
          q.y = q.sy + (jar.y - q.sy) * e - Math.sin(e * Math.PI) * unit * 0.15;
        }
        flying = flying.filter((q) => q.t < 1);
      },
      draw(g) {
        const t = ctx.time();
        const p = ctx.params;
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#070b1f');
        sky.addColorStop(1, '#0f2417');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#1d3a22';
        g.lineWidth = Math.max(1, unit * 0.006);
        for (const s of grass) {
          g.beginPath();
          g.moveTo(s.x, h);
          g.quadraticCurveTo(s.x + s.lean * s.hgt * 0.4, h - s.hgt * 0.6, s.x + s.lean * s.hgt + Math.sin(t + s.x) * unit * 0.005, h - s.hgt);
          g.stroke();
        }
        // jar
        g.strokeStyle = 'rgba(200,230,255,0.7)';
        g.fillStyle = 'rgba(200,230,255,0.08)';
        g.lineWidth = Math.max(2, unit * 0.008);
        g.beginPath();
        g.roundRect(jar.x - jar.r, jar.y - jar.r * 1.1, jar.r * 2, jar.r * 2.1, jar.r * 0.3);
        g.fill();
        g.stroke();
        const glow = Math.min(1, score / 15);
        if (glow > 0) {
          g.fillStyle = p.color;
          g.globalAlpha = 0.15 + glow * 0.5;
          g.beginPath();
          g.roundRect(jar.x - jar.r * 0.85, jar.y - jar.r * 0.9, jar.r * 1.7, jar.r * 1.85, jar.r * 0.25);
          g.fill();
          g.globalAlpha = 1;
        }
        g.globalCompositeOperation = 'lighter';
        const dot = (x, y, a) => {
          const r = unit * 0.035;
          const grad = g.createRadialGradient(x, y, 0, x, y, r);
          grad.addColorStop(0, p.color);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.globalAlpha = a;
          g.fillStyle = grad;
          g.fillRect(x - r, y - r, 2 * r, 2 * r);
          g.fillStyle = '#ffffff';
          g.fillRect(x - unit * 0.004, y - unit * 0.004, unit * 0.008, unit * 0.008);
        };
        for (const f of flies) dot(f.x, f.y, 0.55 + 0.45 * Math.sin(f.blink));
        for (const q of flying) dot(q.x, q.y, 1);
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
        if (round.playing) drawHud(g, w, h, score, round.left, '✨');
        else drawResult(g, w, h, `${score} gevangen!`, best > 0 ? `Beste ronde: ${best} · zo meteen opnieuw` : 'Zo meteen opnieuw');
      },
    };
  },
};
