/** util.js — small helpers shared by the interactive apps (no DOM needed at import time). */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

/** Deterministic random numbers (mulberry32), so tests and previews repeat exactly. */
export function makeRandom(seed = 1) {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.pick = (list) => list[Math.floor(next() * list.length) % list.length];
  return next;
}

export function hexToRgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** Mixes two "#rrggbb" colours → "rgb(…)" string. */
export function mix(a, b, t) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return `rgb(${A.map((x, i) => Math.round(lerp(x, B[i], t))).join(',')})`;
}

/** Big, friendly text with a dark outline: readable on any background. */
export function bigText(g, text, x, y, size, color = '#ffffff', align = 'center') {
  g.save();
  g.font = `700 ${Math.round(size)}px system-ui, "Segoe UI", sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2, size / 7);
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(text, x, y);
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.restore();
}

/**
 * Round of a game: playing for `seconds`, then a result screen for a few seconds, then again.
 * @returns {{update(dt):void, restart():void, playing:boolean, left:number, finished:boolean, justStarted:boolean}}
 * justStarted is true during the first update of every round.
 */
export function makeRound(getSeconds, pause = 6) {
  let fresh = true; // the first update of a round reports justStarted
  const r = {
    phase: 'play',
    t: 0,
    justStarted: false,
    get playing() {
      return r.phase === 'play';
    },
    get left() {
      return Math.max(0, getSeconds() - r.t);
    },
    get finished() {
      return r.phase === 'result';
    },
    update(dt) {
      r.justStarted = fresh;
      fresh = false;
      if (r.justStarted) return;
      r.t += dt;
      if (r.phase === 'play' && r.t >= getSeconds()) {
        r.phase = 'result';
        r.t = 0;
      } else if (r.phase === 'result' && r.t >= pause) {
        r.phase = 'play';
        r.t = 0;
        r.justStarted = true;
      }
    },
    restart() {
      r.phase = 'play';
      r.t = 0;
      fresh = true;
    },
  };
  return r;
}

/** Score + time left, top corners of the content. */
export function drawHud(g, w, h, score, left, label) {
  const size = Math.max(14, Math.min(w, h) * 0.07);
  bigText(g, `${label} ${score}`, size * 0.6, size * 0.9, size, '#ffe066', 'left');
  bigText(g, `⏱ ${Math.ceil(left)}`, w - size * 0.6, size * 0.9, size, '#ffffff', 'right');
}

/** Result screen at the end of a round. */
export function drawResult(g, w, h, title, line) {
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 0, w, h);
  const size = Math.max(18, Math.min(w, h) * 0.13);
  bigText(g, title, w / 2, h / 2 - size * 0.6, size, '#ffe066');
  bigText(g, line, w / 2, h / 2 + size * 0.6, size * 0.55, '#ffffff');
}

/** Shortest signed angle from a to b, in −π…π. */
export function angleDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const DEMO_BANDS = new Float32Array(16);
const DEMO_WAVE = new Float32Array(128);

/**
 * A made-up beat (120 per minute) with a moving spectrum, for music content without a
 * microphone: it always shows something, and the real sound takes over when it is switched on.
 * @param {number} t  seconds
 */
export function demoSound(t) {
  const beatT = (t * 2) % 1; // 2 beats per second
  const kick = Math.exp(-beatT * 6);
  for (let b = 0; b < DEMO_BANDS.length; b++) {
    const k = b / DEMO_BANDS.length;
    DEMO_BANDS[b] = Math.max(0, Math.min(1, (1 - k) * kick * 0.9 + 0.25 + 0.2 * Math.sin(t * 3 + b * 0.7) * (0.4 + k)));
  }
  for (let i = 0; i < DEMO_WAVE.length; i++) DEMO_WAVE[i] = Math.sin(i * 0.25 + t * 9) * 0.35 * (0.4 + kick) + Math.sin(i * 0.9 + t * 4) * 0.1;
  return { level: 0.3 + kick * 0.5, bass: kick, beat: false, bands: DEMO_BANDS, wave: DEMO_WAVE, live: false, demo: true };
}

/** Sound for music content: the microphone when it is live, otherwise the demo beat. */
export function musicSound(input, useDemo, t, st) {
  const s = input.sound;
  if (s && s.live) return s;
  if (!useDemo) return { level: 0, bass: 0, beat: false, bands: DEMO_BANDS.fill(0), wave: DEMO_WAVE.fill(0), live: false };
  const d = demoSound(t);
  // a beat exactly once per period, whatever the frame rate
  const n = Math.floor(t * 2);
  d.beat = n !== st.lastDemoBeat;
  st.lastDemoBeat = n;
  return d;
}
