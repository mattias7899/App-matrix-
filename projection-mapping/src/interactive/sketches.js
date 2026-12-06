/**
 * sketches.js — the user's own p5.js sketches, stored in the mapping document:
 *
 *   doc.sketches: [{ id: 'k1', name: 'Mijn schets', code: '…' }]
 *   surface.sketchId: 'k1'      which sketch a "p5.js" surface runs
 *
 * Besides the normal p5.js functions a sketch can use (all set before every draw()):
 *   taps          [{x, y}]  new touches / steps this frame
 *   activityAt(x, y)        0…1 how busy that spot is (mouse, webcam, depth camera)
 *   soundLevel, soundBass   0…1, beat (true on a beat), bands (16 × 0…1), wave (128 × −1…1)
 *   function tapped(x, y)   called for every new touch / step
 * mouseX / mouseY / mouseIsPressed follow the mouse or a finger on the beamer image.
 */

export const MAX_SKETCHES = 50;
export const MAX_CODE = 100000;

export const SKETCH_EXAMPLES = Object.freeze([
  {
    id: 'empty',
    name: 'Lege schets',
    code: `function setup() {
  createCanvas(windowWidth, windowHeight);
}

function draw() {
  background(20);
  fill(255);
  circle(mouseX, mouseY, 80);
}
`,
  },
  {
    id: 'bubbles',
    name: 'Bellen bij aanraking',
    code: `// Raak het vlak aan (of stap erop): er komen bellen.
let bellen = [];

function setup() {
  createCanvas(windowWidth, windowHeight);
  noStroke();
}

function tapped(x, y) {
  for (let i = 0; i < 12; i++) {
    bellen.push({ x, y, vx: random(-3, 3), vy: random(-6, -1), r: random(10, 40), kleur: color(random(255), random(150, 255), 255, 180) });
  }
}

function draw() {
  background(10, 20, 40, 60);
  for (const b of bellen) {
    b.x += b.vx;
    b.y += b.vy;
    b.r *= 0.985;
    fill(b.kleur);
    circle(b.x, b.y, b.r * 2);
  }
  bellen = bellen.filter((b) => b.r > 2);
}
`,
  },
  {
    id: 'follow',
    name: 'Volg de bezoekers',
    code: `// Lichtjes kleuren op waar iemand staat of beweegt (webcam / dieptecamera / muis).
function setup() {
  createCanvas(windowWidth, windowHeight);
  colorMode(HSB);
  noStroke();
}

function draw() {
  background(0, 0, 0, 0.15);
  const stap = 24;
  for (let y = stap / 2; y < height; y += stap) {
    for (let x = stap / 2; x < width; x += stap) {
      const a = activityAt(x, y);
      if (a > 0.05) {
        fill((frameCount + x * 0.3) % 360, 80, 100, a);
        circle(x, y, stap * a * 1.4);
      }
    }
  }
}
`,
  },
  {
    id: 'music',
    name: 'Muziekbalken',
    code: `// Zet bij "Reageert op" het geluid aan.
function setup() {
  createCanvas(windowWidth, windowHeight);
  colorMode(HSB);
  noStroke();
}

function draw() {
  background(0, 0, beat ? 30 : 0);
  const b = width / bands.length;
  for (let i = 0; i < bands.length; i++) {
    fill(i * 20, 90, 100);
    const h = bands[i] * height;
    rect(i * b + 2, height - h, b - 4, h);
  }
}
`,
  },
]);

export const exampleCode = (id) => (SKETCH_EXAMPLES.find((e) => e.id === id) || SKETCH_EXAMPLES[1]).code;

export function nextSketchId(sketches) {
  let n = 1;
  while (sketches.some((k) => k.id === `k${n}`)) n++;
  return `k${n}`;
}

export function nextSketchName(sketches) {
  let n = sketches.length + 1;
  while (sketches.some((k) => k.name === `Schets ${n}`)) n++;
  return `Schets ${n}`;
}

/** Checked list of sketches (unknown fields dropped, ids unique). */
export function normalizeSketches(raw) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  for (const k of raw) {
    if (!k || typeof k !== 'object' || out.length >= MAX_SKETCHES) continue;
    let id = typeof k.id === 'string' && /^[\w-]{1,40}$/.test(k.id) ? k.id : '';
    if (!id || out.some((o) => o.id === id)) id = nextSketchId(out);
    const name = typeof k.name === 'string' && k.name.trim() ? k.name.trim().slice(0, 60) : nextSketchName(out);
    const code = typeof k.code === 'string' ? k.code.replace(/\r\n?/g, '\n').slice(0, MAX_CODE) : '';
    out.push({ id, name, code });
  }
  return out;
}

/** The sketch a surface runs (its own, else the first one), or null. */
export function sketchOf(s, doc) {
  const list = (doc && doc.sketches) || [];
  return list.find((k) => k.id === s.sketchId) || list[0] || null;
}
