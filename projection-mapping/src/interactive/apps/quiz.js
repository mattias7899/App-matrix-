/**
 * Quiz — a question with big answer fields on the surface. Choose an answer by touching it, or
 * by standing on it for a moment (a bar fills up). Built-in sets for counting, tables, colours and
 * first letters, or your own questions.
 */
import { bigText, clamp } from '../util.js';
import { QUIZ_SETS, EXAMPLE_QUESTIONS, makeQuestion, parseQuestions } from '../quizData.js';

const BOX_COLORS = ['#3a86ff', '#ff006e', '#fb5607', '#8338ec'];

/** Answer fields: a row of 2…4 boxes in the lower part of the content. */
export function answerBoxes(n, w, h) {
  const top = h * 0.42;
  const pad = Math.min(w, h) * 0.04;
  const cols = n;
  const bw = (w - pad * (cols + 1)) / cols;
  const bh = h - top - pad;
  return Array.from({ length: n }, (_, i) => ({ x: pad + i * (bw + pad), y: top, w: bw, h: bh }));
}

export default {
  id: 'quiz',
  name: 'Quiz',
  kind: 'learn',
  icon: '❓',
  description: 'Een vraag met grote antwoordvakken: kies door aan te raken of even op een vak te gaan staan. Rekenen, kleuren, letters of eigen vragen.',
  params: [
    { id: 'set', label: 'Vragen', type: 'select', options: QUIZ_SETS.map((x) => x.slice()), value: 'sums10' },
    { id: 'questions', label: 'Vragen per ronde', type: 'range', min: 3, max: 20, step: 1, value: 8 },
    { id: 'dwell', label: 'Blijven staan om te kiezen', type: 'range', min: 0.5, max: 3, step: 0.25, value: 1.25, unit: 's' },
    {
      id: 'custom',
      label: 'Eigen vragen (bij “Eigen vragen”)',
      type: 'text',
      rows: 5,
      max: 4000,
      value: EXAMPLE_QUESTIONS,
      hint: 'Eén vraag per regel: vraag | juist antwoord | fout | fout (2 tot 4 antwoorden; ze worden geschud).',
    },
  ],
  create(ctx) {
    const { w, h, random } = ctx;
    const unit = Math.min(w, h);
    const st = { q: null, n: 0, score: 0, phase: 'ask', t: 0, chosen: -1, hold: [], confetti: [] };
    const next = () => {
      const custom = parseQuestions(ctx.params.custom);
      st.q = makeQuestion(ctx.params.set, random, custom, st.n);
      st.boxes = answerBoxes(st.q.answers.length, w, h);
      st.hold = st.q.answers.map(() => 0);
      st.phase = 'ask';
      st.t = 0;
      st.chosen = -1;
    };
    let setKey = '';
    const choose = (i) => {
      st.chosen = i;
      st.phase = 'feedback';
      st.t = 0;
      st.n++;
      if (i === st.q.correct) {
        st.score++;
        const b = st.boxes[i];
        for (let k = 0; k < 40; k++)
          st.confetti.push({ x: b.x + b.w / 2, y: b.y + b.h / 2, vx: (random() - 0.5) * unit * 1.4, vy: -random() * unit * 1.2, life: 1, c: BOX_COLORS[k % 4] });
      }
    };
    const inst = {
      st,
      reset() {
        st.n = 0;
        st.score = 0;
        st.confetti = [];
        next();
      },
      /** Box under a content point, or −1. */
      boxAt(x, y) {
        return st.boxes.findIndex((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      },
      update(dt, input) {
        const key = `${ctx.params.set}|${ctx.params.custom}`;
        if (key !== setKey) {
          setKey = key;
          inst.reset();
        }
        st.t += dt;
        if (st.phase === 'ask') {
          for (const t of input.taps) {
            const i = inst.boxAt(t.x, t.y);
            if (i >= 0 && !t.sound) {
              choose(i);
              break;
            }
          }
          if (st.phase === 'ask' && input.activity.any && st.t > 0.6) {
            st.boxes.forEach((b, i) => {
              // the middle of the box must be busy (somebody standing on it)
              const busy = input.activity.max(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.3) > 0.5;
              st.hold[i] = busy ? st.hold[i] + dt : Math.max(0, st.hold[i] - dt * 2);
            });
            const i = st.hold.findIndex((v) => v >= ctx.params.dwell);
            if (i >= 0) choose(i);
          }
        } else if (st.phase === 'feedback' && st.t > 1.8) {
          if (st.n >= ctx.params.questions) {
            st.phase = 'result';
            st.t = 0;
          } else next();
        } else if (st.phase === 'result' && st.t > 6) {
          inst.reset();
        }
        for (const c of st.confetti) {
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.vy += unit * 1.5 * dt;
          c.life -= dt * 0.8;
        }
        st.confetti = st.confetti.filter((c) => c.life > 0);
      },
      draw(g) {
        const q = st.q;
        g.fillStyle = '#10162b';
        g.fillRect(0, 0, w, h);
        if (!q) return;
        if (st.phase === 'result') {
          const good = st.score / Math.max(1, st.n);
          bigText(g, good >= 0.8 ? 'Super gedaan! 🌟' : good >= 0.5 ? 'Goed gedaan! 👍' : 'Blijven oefenen! 💪', w / 2, h * 0.38, unit * 0.11, '#ffe066');
          bigText(g, `${st.score} van de ${st.n} goed`, w / 2, h * 0.58, unit * 0.08);
          return;
        }
        // question
        const qy = h * 0.2;
        if (q.swatch) {
          bigText(g, q.q, w / 2, h * 0.08, unit * 0.06);
          g.fillStyle = q.swatch;
          g.strokeStyle = '#ffffff';
          g.lineWidth = Math.max(2, unit * 0.008);
          g.beginPath();
          g.roundRect(w / 2 - unit * 0.18, h * 0.14, unit * 0.36, h * 0.22, unit * 0.03);
          g.fill();
          g.stroke();
        } else if (q.emoji) {
          bigText(g, q.q, w / 2, h * 0.08, unit * 0.06);
          bigText(g, q.emoji, w / 2, h * 0.25, unit * 0.16);
        } else {
          const size = clamp((w * 0.9) / Math.max(8, q.q.length) * 1.7, unit * 0.05, unit * 0.13);
          bigText(g, q.q, w / 2, qy, size);
        }
        // answers
        st.boxes.forEach((b, i) => {
          let fill = BOX_COLORS[i % 4];
          if (st.phase === 'feedback') {
            if (i === q.correct) fill = '#2ec27e';
            else if (i === st.chosen) fill = '#c01c28';
            else fill = '#3d4357';
          }
          g.fillStyle = fill;
          g.beginPath();
          g.roundRect(b.x, b.y, b.w, b.h, unit * 0.03);
          g.fill();
          const frac = st.phase === 'ask' ? Math.min(1, st.hold[i] / ctx.params.dwell) : 0;
          if (frac > 0) {
            g.fillStyle = 'rgba(255,255,255,0.35)';
            g.fillRect(b.x, b.y + b.h * (1 - frac), b.w, b.h * frac);
          }
          const text = q.answers[i];
          const size = clamp((b.w / Math.max(2, text.length)) * 1.5, unit * 0.05, unit * 0.14);
          bigText(g, text, b.x + b.w / 2, b.y + b.h / 2, size);
        });
        if (st.phase === 'feedback') bigText(g, st.chosen === q.correct ? 'Goed zo! 🎉' : 'Bijna! Het groene vak is juist.', w / 2, h * 0.36, unit * 0.06, st.chosen === q.correct ? '#8ff0a4' : '#ffbe6f');
        bigText(g, `${Math.min(st.n + (st.phase === 'ask' ? 1 : 0), ctx.params.questions)}/${ctx.params.questions}`, w - unit * 0.05, unit * 0.05, unit * 0.045, '#9aa4c0', 'right');
        bigText(g, `⭐ ${st.score}`, unit * 0.05, unit * 0.05, unit * 0.045, '#ffe066', 'left');
        for (const c of st.confetti) {
          g.globalAlpha = Math.max(0, c.life);
          g.fillStyle = c.c;
          g.fillRect(c.x, c.y, unit * 0.015, unit * 0.025);
        }
        g.globalAlpha = 1;
      },
    };
    return inst;
  },
};
