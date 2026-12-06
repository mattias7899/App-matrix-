/**
 * Zoek en raak aan — numbers, letters, shapes or animals float around; the top tells you which one
 * to find. Touch it (or stand on it) to score; a wrong one wobbles.
 */
import { TAU, bigText, makeRound, drawHud, drawResult, clamp } from '../util.js';

const SETS = {
  numbers: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
  letters: 'ABCDEFGHIJKLMNOPRSTUVWZ'.split(''),
  shapes: ['●', '■', '▲', '★', '♥', '◆'],
  animals: ['🐶', '🐱', '🐭', '🐰', '🦊', '🐻', '🐼', '🐸', '🐵', '🐔', '🐷', '🐮'],
};
const SHAPE_NAMES = { '●': 'cirkel', '■': 'vierkant', '▲': 'driehoek', '★': 'ster', '♥': 'hartje', '◆': 'ruit' };
const ANIMAL_NAMES = { '🐶': 'hond', '🐱': 'kat', '🐭': 'muis', '🐰': 'konijn', '🦊': 'vos', '🐻': 'beer', '🐼': 'panda', '🐸': 'kikker', '🐵': 'aap', '🐔': 'kip', '🐷': 'varken', '🐮': 'koe' };
const COLORS = ['#ffbe0b', '#fb5607', '#ff006e', '#8338ec', '#3a86ff', '#06d6a0'];

export default {
  id: 'findit',
  name: 'Zoek en raak aan',
  kind: 'learn',
  icon: '🔍',
  description: 'Cijfers, letters, vormen of dieren zweven rond. Bovenaan staat welke je moet zoeken: raak hem aan of ga erop staan.',
  params: [
    { id: 'set', label: 'Zoeken naar', type: 'select', options: [['numbers', 'Cijfers 1–10'], ['letters', 'Letters'], ['shapes', 'Vormen'], ['animals', 'Dieren']], value: 'numbers' },
    { id: 'count', label: 'Aantal tegelijk', type: 'range', min: 3, max: 12, step: 1, value: 6 },
    { id: 'speed', label: 'Snelheid', type: 'range', min: 0, max: 1, step: 0.05, value: 0.3, unit: '%' },
    { id: 'seconds', label: 'Speeltijd', type: 'range', min: 30, max: 300, step: 10, value: 90, unit: 's' },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const round = makeRound(() => ctx.params.seconds);
    const st = { items: [], target: null, score: 0, best: 0, key: '', cheer: 0 };
    const r = () => unit * clamp(0.5 / Math.sqrt(ctx.params.count + 2), 0.07, 0.13);
    const label = (v) => (ctx.params.set === 'shapes' ? `de ${SHAPE_NAMES[v]} ${v}` : ctx.params.set === 'animals' ? `de ${ANIMAL_NAMES[v]} ${v}` : v);
    const place = () => {
      for (let tries = 0; tries < 30; tries++) {
        const rad = r();
        const x = rad + random() * (w - 2 * rad);
        const y = h * 0.2 + rad + random() * (h * 0.8 - 2 * rad);
        if (st.items.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + rad)) return [x, y];
      }
      return [w / 2, h / 2];
    };
    const deal = () => {
      const pool = SETS[ctx.params.set] || SETS.numbers;
      const values = [...pool].sort(() => random() - 0.5).slice(0, Math.min(ctx.params.count, pool.length));
      st.items = [];
      for (const v of values) {
        const [x, y] = place();
        const a = random() * TAU;
        st.items.push({ v, x, y, r: r(), vx: Math.cos(a), vy: Math.sin(a), c: COLORS[st.items.length % COLORS.length], wobble: 0, pop: 0 });
      }
      st.target = values[Math.floor(random() * values.length)];
    };
    const inst = {
      st,
      round,
      reset() {
        round.restart();
        st.score = 0;
        deal();
      },
      update(dt, input) {
        const key = `${ctx.params.set}|${ctx.params.count}`;
        round.update(dt);
        if (key !== st.key || round.justStarted) {
          st.key = key;
          if (round.justStarted) st.score = 0;
          deal();
        }
        if (round.finished) st.best = Math.max(st.best, st.score);
        st.cheer = Math.max(0, st.cheer - dt);
        const speed = unit * 0.15 * ctx.params.speed;
        for (const o of st.items) {
          o.x += o.vx * speed * dt;
          o.y += o.vy * speed * dt;
          if (o.x < o.r || o.x > w - o.r) o.vx *= -1;
          if (o.y < h * 0.2 + o.r || o.y > h - o.r) o.vy *= -1;
          o.x = clamp(o.x, o.r, w - o.r);
          o.y = clamp(o.y, h * 0.2 + o.r, h - o.r);
          o.wobble = Math.max(0, o.wobble - dt * 2);
        }
        if (!round.playing) return;
        const act = input.activity;
        for (const o of st.items) {
          const tapped = input.taps.some((t) => !t.sound && Math.hypot(t.x - o.x, t.y - o.y) < o.r * 1.1);
          const stood = act.any && act.max(o.x, o.y, o.r * 0.6) > 0.6;
          if (!tapped && !stood) continue;
          if (o.v === st.target) {
            st.score++;
            st.cheer = 1;
            deal();
            break;
          } else if (tapped) o.wobble = 1;
        }
      },
      draw(g) {
        g.fillStyle = '#0f2a1d';
        g.fillRect(0, 0, w, h);
        for (const o of st.items) {
          const dx = Math.sin(o.wobble * 30) * o.wobble * o.r * 0.25;
          g.fillStyle = o.wobble > 0 ? '#c01c28' : o.c;
          g.beginPath();
          g.arc(o.x + dx, o.y, o.r, 0, TAU);
          g.fill();
          bigText(g, o.v, o.x + dx, o.y + o.r * 0.06, o.r * 1.1);
        }
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(0, 0, w, h * 0.17);
        if (round.playing) {
          bigText(g, st.cheer > 0 ? 'Gevonden! 🎉' : `Zoek ${label(st.target)}`, w / 2, h * 0.085, unit * 0.075, st.cheer > 0 ? '#8ff0a4' : '#ffffff');
          drawHud(g, w, h * 0.17, st.score, round.left, '🔍');
        } else drawResult(g, w, h, `${st.score} gevonden!`, st.best ? `Beste ronde: ${st.best} · zo meteen opnieuw` : 'Zo meteen opnieuw');
      },
    };
    return inst;
  },
};
