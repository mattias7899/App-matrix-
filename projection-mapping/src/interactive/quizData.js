/**
 * quizData.js — questions for the quiz: generated sets (sums, tables, colours, first letters) and
 * the user's own questions, one per line:
 *
 *     Hoeveel poten heeft een spin? | 8 | 6 | 4
 *
 * The first answer after the question is the right one; the answers are shuffled when shown.
 */

export const QUIZ_SETS = Object.freeze([
  ['sums10', 'Optellen tot 10'],
  ['sums20', 'Optellen en aftrekken tot 20'],
  ['tables', 'Tafels van 1 tot 10'],
  ['colors', 'Kleuren herkennen'],
  ['letters', 'Met welke letter begint het?'],
  ['custom', 'Eigen vragen'],
]);

export const EXAMPLE_QUESTIONS = [
  'Hoeveel poten heeft een spin? | 8 | 6 | 4',
  'Wat is de hoofdstad van België? | Brussel | Antwerpen | Gent',
  'Welk dier zegt “boe”? | koe | schaap | eend',
  'Hoeveel dagen heeft een week? | 7 | 5 | 10',
].join('\n');

const COLORS = [
  ['rood', '#e53935'],
  ['blauw', '#1e88e5'],
  ['geel', '#fdd835'],
  ['groen', '#43a047'],
  ['oranje', '#fb8c00'],
  ['paars', '#8e24aa'],
  ['roze', '#f06292'],
  ['bruin', '#795548'],
  ['zwart', '#111111'],
  ['wit', '#fafafa'],
];

const WORDS = [
  ['🍎', 'appel'],
  ['🍌', 'banaan'],
  ['🐱', 'kat'],
  ['🐶', 'hond'],
  ['🐟', 'vis'],
  ['🏠', 'huis'],
  ['🌙', 'maan'],
  ['☀️', 'zon'],
  ['🚗', 'auto'],
  ['🐘', 'olifant'],
  ['🦁', 'leeuw'],
  ['🍓', 'aardbei'],
  ['🌳', 'boom'],
  ['🐸', 'kikker'],
  ['🎈', 'ballon'],
  ['🐭', 'muis'],
  ['🚲', 'fiets'],
  ['🐝', 'bij'],
  ['🥕', 'wortel'],
  ['🐢', 'schildpad'],
];

/** Parses the user's questions; lines without a question and two answers are skipped. */
export function parseQuestions(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const parts = line.split('|').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 3) continue;
    out.push({ q: parts[0], answers: parts.slice(1, 5), correct: 0 });
  }
  return out;
}

function distinctNumbers(right, random, lo, hi, n = 3) {
  const set = new Set([right]);
  let guard = 0;
  while (set.size < n && guard++ < 100) {
    const off = Math.round((random() - 0.5) * 6) || 1;
    const v = right + off;
    if (v >= lo && v <= hi) set.add(v);
  }
  for (let v = lo; set.size < n && v <= hi; v++) set.add(v);
  return [...set].map(String);
}

/**
 * One question of a set: { q, answers: [...], correct, swatch?, emoji? } (correct = index).
 * @param {string} set
 * @param {() => number} random
 * @param {object[]} custom  parsed own questions
 * @param {number} index    running number (own questions are asked in order, then again)
 */
export function makeQuestion(set, random, custom = [], index = 0) {
  const pick = (list) => list[Math.floor(random() * list.length) % list.length];
  let item;
  if (set === 'sums10') {
    const a = Math.floor(random() * 6);
    const b = Math.floor(random() * (11 - a));
    item = { q: `${a} + ${b} = ?`, answers: distinctNumbers(a + b, random, 0, 10), correct: 0 };
  } else if (set === 'sums20') {
    if (random() < 0.5) {
      const a = Math.floor(random() * 11);
      const b = Math.floor(random() * (21 - a));
      item = { q: `${a} + ${b} = ?`, answers: distinctNumbers(a + b, random, 0, 20), correct: 0 };
    } else {
      const a = 5 + Math.floor(random() * 16);
      const b = Math.floor(random() * (a + 1));
      item = { q: `${a} − ${b} = ?`, answers: distinctNumbers(a - b, random, 0, 20), correct: 0 };
    }
  } else if (set === 'tables') {
    const a = 1 + Math.floor(random() * 10);
    const b = 1 + Math.floor(random() * 10);
    const r = a * b;
    const wrong = new Set([r]);
    for (const c of [r + a, r - a, r + b, r - b, r + 1, r + 10]) if (c > 0 && wrong.size < 3) wrong.add(c);
    item = { q: `${a} × ${b} = ?`, answers: [...wrong].map(String), correct: 0 };
  } else if (set === 'colors') {
    const right = pick(COLORS);
    const others = COLORS.filter((c) => c !== right);
    const a = pick(others);
    const b = pick(others.filter((c) => c !== a));
    item = { q: 'Welke kleur is dit?', swatch: right[1], answers: [right[0], a[0], b[0]], correct: 0 };
  } else if (set === 'letters') {
    const [emoji, word] = pick(WORDS);
    const first = word[0].toUpperCase();
    const letters = new Set([first]);
    while (letters.size < 3) letters.add(String.fromCharCode(65 + Math.floor(random() * 26)));
    item = { q: `${word.charAt(0).toUpperCase()}${word.slice(1).replace(/./g, '·')}`, emoji, word, answers: [...letters], correct: 0, hideQ: true };
    item.q = 'Met welke letter begint het?';
  } else {
    const list = custom.length ? custom : parseQuestions('Nog geen eigen vragen? | Typ ze bij de instellingen | Oké');
    const base = list[index % list.length];
    item = { q: base.q, answers: base.answers.slice(), correct: 0 };
  }
  // shuffle the answers, keep track of the right one
  const order = item.answers.map((a, i) => ({ a, i, k: random() }));
  order.sort((x, y) => x.k - y.k);
  item.correct = order.findIndex((o) => o.i === 0);
  item.answers = order.map((o) => o.a);
  return item;
}
