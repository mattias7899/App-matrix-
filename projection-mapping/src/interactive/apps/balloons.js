/**
 * Ballonnen knallen — balloons float up; tap them, or jump / wave on them, to pop them.
 * Rounds with a timer and a score; afterwards a short result screen, then a new round.
 */
import { TAU, makeRound, drawHud, drawResult } from '../util.js';

const COLORS = ['#ff4d6d', '#ffd60a', '#4cc9f0', '#80ed99', '#c77dff', '#ff9f1c'];

export default {
  id: 'balloons',
  name: 'Ballonnen knallen',
  kind: 'game',
  icon: '🎈',
  description: 'Ballonnen zweven omhoog: tik, spring of zwaai erop om ze te laten knallen. Hoeveel haal je in één ronde?',
  params: [
    { id: 'seconds', label: 'Speeltijd', type: 'range', min: 20, max: 180, step: 10, value: 60, unit: 's' },
    { id: 'speed', label: 'Snelheid', type: 'range', min: 0.3, max: 1, step: 0.05, value: 0.5, unit: '%' },
    { id: 'many', label: 'Ballonnen tegelijk', type: 'range', min: 3, max: 30, step: 1, value: 10 },
    { id: 'size', label: 'Grootte', type: 'select', options: [['small', 'klein'], ['normal', 'normaal'], ['big', 'groot (kleuters)']], value: 'normal' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const round = makeRound(() => ctx.params.seconds);
    let balloons = [];
    let bits = [];
    let score = 0;
    let best = 0;
    let wait = 0;
    const radius = () => unit * (ctx.params.size === 'small' ? 0.06 : ctx.params.size === 'big' ? 0.12 : 0.085);
    const make = (anywhere) => {
      const r = radius() * (0.85 + random() * 0.3);
      return { x: r + random() * (w - 2 * r), y: anywhere ? h * (0.3 + random() * 0.7) : h + r, r, c: COLORS[Math.floor(random() * COLORS.length)], sway: random() * TAU, v: 0.7 + random() * 0.6 };
    };
    const pop = (b) => {
      score++;
      for (let k = 0; k < 14; k++) {
        const a = random() * TAU;
        const v = unit * (0.2 + random() * 0.5);
        bits.push({ x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, c: b.c });
      }
    };

    return {
      get balloons() {
        return balloons;
      },
      get score() {
        return score;
      },
      round,
      reset() {
        round.restart();
        balloons = [];
        bits = [];
        score = 0;
      },
      update(dt, input) {
        round.update(dt);
        if (round.justStarted) {
          score = 0;
          balloons = Array.from({ length: Math.ceil(ctx.params.many / 2) }, () => make(true));
        }
        if (round.finished) best = Math.max(best, score);
        const p = ctx.params;
        if (round.playing) {
          wait -= dt;
          if (balloons.length < p.many && wait <= 0) {
            balloons.push(make(false));
            wait = 0.3 + random() * 0.6;
          }
          const act = input.activity;
          for (let i = balloons.length - 1; i >= 0; i--) {
            const b = balloons[i];
            const hit = (act.any && act.max(b.x, b.y, b.r * 0.8) > 0.5) || input.taps.some((t) => Math.hypot(t.x - b.x, t.y - b.y) < b.r * 1.15);
            if (hit) {
              pop(b);
              balloons.splice(i, 1);
              continue;
            }
            b.sway += dt * 1.5;
            b.y -= unit * 0.25 * p.speed * b.v * dt;
            b.x += Math.sin(b.sway) * unit * 0.03 * dt;
            if (b.y < -b.r * 2) balloons.splice(i, 1);
          }
        } else {
          for (const b of balloons) b.y -= unit * 0.6 * dt;
          balloons = balloons.filter((b) => b.y > -b.r * 2);
        }
        for (const q of bits) {
          q.x += q.vx * dt;
          q.y += q.vy * dt;
          q.vy += unit * 0.8 * dt;
          q.life -= dt * 1.5;
        }
        bits = bits.filter((q) => q.life > 0);
      },
      draw(g) {
        const sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#5bc0eb');
        sky.addColorStop(1, '#bde0fe');
        g.fillStyle = sky;
        g.fillRect(0, 0, w, h);
        for (const b of balloons) {
          g.strokeStyle = 'rgba(60,60,60,0.6)';
          g.lineWidth = Math.max(1, unit * 0.003);
          g.beginPath();
          g.moveTo(b.x, b.y + b.r * 1.15);
          g.quadraticCurveTo(b.x + Math.sin(b.sway) * b.r * 0.3, b.y + b.r * 1.6, b.x, b.y + b.r * 2.1);
          g.stroke();
          g.fillStyle = b.c;
          g.beginPath();
          g.ellipse(b.x, b.y, b.r * 0.88, b.r * 1.05, 0, 0, TAU);
          g.fill();
          g.beginPath();
          g.moveTo(b.x - b.r * 0.12, b.y + b.r * 1.15);
          g.lineTo(b.x + b.r * 0.12, b.y + b.r * 1.15);
          g.lineTo(b.x, b.y + b.r * 1.0);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.45)';
          g.beginPath();
          g.ellipse(b.x - b.r * 0.3, b.y - b.r * 0.4, b.r * 0.18, b.r * 0.28, -0.5, 0, TAU);
          g.fill();
        }
        for (const q of bits) {
          g.globalAlpha = Math.max(0, q.life);
          g.fillStyle = q.c;
          g.fillRect(q.x - unit * 0.008, q.y - unit * 0.008, unit * 0.016, unit * 0.016);
        }
        g.globalAlpha = 1;
        if (round.playing) drawHud(g, w, h, score, round.left, '🎈');
        else drawResult(g, w, h, `${score} ${score === 1 ? 'ballon' : 'ballonnen'}!`, best > 0 ? `Beste ronde: ${best} · zo meteen opnieuw` : 'Zo meteen opnieuw');
      },
    };
  },
};
