/**
 * Lichtpuls — rings and colour that pulse on every beat; the louder, the bigger. Whoever stands
 * on the surface (camera) or touches it starts a ring there.
 */
import { TAU, musicSound } from '../util.js';

export default {
  id: 'pulse',
  name: 'Lichtpuls',
  kind: 'music',
  icon: '💥',
  description: 'Ringen en kleuren die op de maat van de muziek pulseren. Aanraken of erop staan maakt er een ring bij.',
  defaultInputs: { sound: true },
  params: [
    { id: 'hue', label: 'Kleurtoon', type: 'range', min: 0, max: 360, step: 5, value: 280, unit: '°' },
    { id: 'shift', label: 'Kleuren wisselen', type: 'select', options: [['beat', 'op elke tel'], ['slow', 'langzaam'], ['off', 'niet']], value: 'beat' },
    { id: 'demo', label: 'Zonder microfoon', type: 'select', options: [['on', 'demo-ritme tonen'], ['off', 'stil (zwart)']], value: 'on' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const st = {};
    let rings = [];
    let hue = 0;
    let glow = 0;
    let level = 0;
    const ring = (x, y, strength) => rings.push({ x, y, r: unit * 0.02, v: unit * (0.5 + strength), life: 1, hue: hue + random() * 40 });
    return {
      get rings() {
        return rings;
      },
      update(dt, input) {
        const p = ctx.params;
        const s = musicSound(input, p.demo === 'on', ctx.time(), st);
        level += (s.level - level) * Math.min(1, dt * 10);
        if (p.shift === 'slow') hue += dt * 20;
        if (s.beat) {
          glow = 1;
          if (p.shift === 'beat') hue += 47;
          ring(w / 2, h / 2, s.bass);
        }
        for (const t of input.taps) ring(t.x, t.y, 0.3);
        glow = Math.max(0, glow - dt * 3);
        for (const r of rings) {
          r.r += r.v * dt;
          r.life -= dt * 0.7;
        }
        rings = rings.filter((r) => r.life > 0).slice(-60);
      },
      draw(g) {
        const base = ctx.params.hue + hue;
        g.fillStyle = `hsl(${base % 360},70%,${(4 + glow * 14).toFixed(1)}%)`;
        g.fillRect(0, 0, w, h);
        g.globalCompositeOperation = 'lighter';
        for (const r of rings) {
          g.strokeStyle = `hsla(${(ctx.params.hue + r.hue) % 360},100%,60%,${Math.max(0, r.life).toFixed(3)})`;
          g.lineWidth = unit * 0.02 * (0.4 + r.life);
          g.beginPath();
          g.arc(r.x, r.y, r.r, 0, TAU);
          g.stroke();
        }
        const cr = unit * (0.08 + level * 0.25);
        const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, cr);
        grad.addColorStop(0, `hsla(${(base + 30) % 360},100%,75%,0.9)`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(w / 2 - cr, h / 2 - cr, cr * 2, cr * 2);
        g.globalCompositeOperation = 'source-over';
      },
    };
  },
};
