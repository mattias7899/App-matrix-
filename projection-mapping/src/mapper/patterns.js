/**
 * patterns.js — built-in test pictures for the 2D video mapper, drawn on a canvas (no files).
 *
 *   grid      Uitlijnraster       grid, centre cross, circle, coloured corners and the surface
 *                                 name: aligning and recognising the orientation of a surface
 *   checker   Dambord             8 × 8 squares: straight lines and perspective at a glance
 *   bars      Kleurbalken         colour bars and grey steps: colour and brightness of the beamer
 *   gradient  Kleurverloop        hue × brightness: banding and colour rendering
 *   motion    Bewegend testbeeld  moving bar and clock hand: smooth playback (animated)
 *
 * plus status pictures shown in place of media that is loading, missing or cannot be played.
 * Surface coordinates: (0,0) top-left of the canvas = top-left corner of the surface.
 */

export const PATTERN_SIZE = 1024;
export const MOTION_SIZE = 512;

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

export function createCanvas(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * Draws pattern `id` onto `canvas`.
 * @param {HTMLCanvasElement} canvas
 * @param {string} id   grid | checker | bars | gradient | motion | loading | missing | error | interactive
 * @param {{label?:string, time?:number, message?:string}} [o]
 *        label: surface or file name · time: ms (motion) · message: extra text (error)
 */
export function drawPattern(canvas, id, { label = '', time = 0, message = '' } = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  switch (id) {
    case 'checker':
      return checker(ctx, W, H);
    case 'bars':
      return bars(ctx, W, H);
    case 'gradient':
      return gradient(ctx, W, H);
    case 'motion':
      return motion(ctx, W, H, time);
    case 'loading':
      return status(ctx, W, H, '#101318', 'Laden…', label, '');
    case 'missing':
      return status(ctx, W, H, '#3a0b0b', 'Media ontbreekt', label, 'Kies het bestand opnieuw');
    case 'error':
      return status(ctx, W, H, '#3a0b0b', 'Kan niet afspelen', label, message);
    case 'interactive':
      return status(ctx, W, H, '#0b2a3a', 'Interactief', label, message || 'Speelt live in de app');
    case 'grid':
    default:
      return grid(ctx, W, H, label);
  }
}

function text(ctx, str, x, y, size, color = '#fff', weight = 700) {
  ctx.font = `${weight} ${Math.round(size)}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2, size * 0.16);
  ctx.strokeStyle = '#000';
  ctx.strokeText(str, x, y);
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function grid(ctx, W, H, label) {
  const line = (x0, y0, x1, y1) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  // fine grid (1/16), main grid (1/4), centre cross
  ctx.strokeStyle = '#3c3c3c';
  ctx.lineWidth = 2;
  for (let i = 1; i < 16; i++) {
    line((i * W) / 16, 0, (i * W) / 16, H);
    line(0, (i * H) / 16, W, (i * H) / 16);
  }
  ctx.strokeStyle = '#b0b0b0';
  ctx.lineWidth = 3;
  for (let i = 1; i < 4; i++) {
    line((i * W) / 4, 0, (i * W) / 4, H);
    line(0, (i * H) / 4, W, (i * H) / 4);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  line(W / 2, 0, W / 2, H);
  line(0, H / 2, W, H / 2);
  // circle: a circle on the real object means the aspect ratio is right
  ctx.beginPath();
  ctx.ellipse(W / 2, H / 2, W * 0.375, H * 0.375, 0, 0, Math.PI * 2);
  ctx.stroke();
  // border
  ctx.lineWidth = Math.max(6, W * 0.012);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, W - ctx.lineWidth, H - ctx.lineWidth);
  // coloured corner triangles: top-left red, top-right green, bottom-right blue, bottom-left yellow
  const s = Math.min(W, H) * 0.11;
  const tri = (x, y, dx, dy, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx * s, y);
    ctx.lineTo(x, y + dy * s);
    ctx.closePath();
    ctx.fill();
  };
  tri(0, 0, 1, 1, '#ff2d2d');
  tri(W, 0, -1, 1, '#2dff5a');
  tri(W, H, -1, -1, '#2d7dff');
  tri(0, H, 1, -1, '#ffe02d');
  // orientation arrow + name
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(W / 2, H * 0.045);
  ctx.lineTo(W / 2 + W * 0.04, H * 0.11);
  ctx.lineTo(W / 2 - W * 0.04, H * 0.11);
  ctx.closePath();
  ctx.fill();
  text(ctx, 'BOVEN', W / 2, H * 0.15, Math.min(W, H) * 0.045);
  if (label) text(ctx, label, W / 2, H * 0.34, Math.min(W, H) * 0.085, '#ffd400');
}

function checker(ctx, W, H) {
  const n = 8;
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((r + c) % 2 === 1) ctx.fillRect(Math.round((c * W) / n), Math.round((r * H) / n), Math.round(((c + 1) * W) / n) - Math.round((c * W) / n), Math.round(((r + 1) * H) / n) - Math.round((r * H) / n));
    }
  }
}

function bars(ctx, W, H) {
  const colors = ['#ffffff', '#ffff00', '#00ffff', '#00ff00', '#ff00ff', '#ff0000', '#0000ff'];
  const top = Math.round(H * 0.72);
  colors.forEach((c, i) => {
    ctx.fillStyle = c;
    const x0 = Math.round((i * W) / colors.length);
    ctx.fillRect(x0, 0, Math.round(((i + 1) * W) / colors.length) - x0, top);
  });
  const steps = 11;
  for (let i = 0; i < steps; i++) {
    const g = Math.round((i / (steps - 1)) * 255);
    ctx.fillStyle = `rgb(${g},${g},${g})`;
    const x0 = Math.round((i * W) / steps);
    ctx.fillRect(x0, top, Math.round(((i + 1) * W) / steps) - x0, H - top);
    text(ctx, `${i * 10}%`, x0 + W / steps / 2, top + (H - top) * 0.5, Math.min(W, H) * 0.028, i < 6 ? '#ffffff' : '#000000', 600);
  }
}

function gradient(ctx, W, H) {
  const hue = ctx.createLinearGradient(0, 0, W, 0);
  for (let i = 0; i <= 6; i++) hue.addColorStop(i / 6, `hsl(${i * 60}, 100%, 50%)`);
  ctx.fillStyle = hue;
  ctx.fillRect(0, 0, W, H);
  const light = ctx.createLinearGradient(0, 0, 0, H);
  light.addColorStop(0, 'rgba(255,255,255,1)');
  light.addColorStop(0.5, 'rgba(255,255,255,0)');
  light.addColorStop(0.5, 'rgba(0,0,0,0)');
  light.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, W, H);
}

function motion(ctx, W, H, time) {
  ctx.strokeStyle = '#262626';
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo((i * W) / 8, 0);
    ctx.lineTo((i * W) / 8, H);
    ctx.moveTo(0, (i * H) / 8);
    ctx.lineTo(W, (i * H) / 8);
    ctx.stroke();
  }
  // sweeping bar (2 s per pass)
  const phase = (time / 2000) % 1;
  const bw = W * 0.06;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-bw + phase * (W + bw), 0, bw, H);
  // clock hand (1 turn per second)
  const r = Math.min(W, H) * 0.28;
  ctx.strokeStyle = '#ffd400';
  ctx.lineWidth = Math.max(3, W * 0.012);
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
  ctx.stroke();
  const a = ((time / 1000) % 1) * Math.PI * 2 - Math.PI / 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, H / 2);
  ctx.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
  ctx.stroke();
  text(ctx, `${(time / 1000).toFixed(1)} s`, W / 2, H * 0.88, Math.min(W, H) * 0.07);
}

function status(ctx, W, H, bg, title, label, sub) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#ff5a4f';
  ctx.lineWidth = W * 0.01;
  if (bg !== '#101318') {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, H);
    ctx.moveTo(W, 0);
    ctx.lineTo(0, H);
    ctx.globalAlpha = 0.35;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  const m = Math.min(W, H);
  text(ctx, title, W / 2, H * 0.42, m * 0.08);
  if (label) text(ctx, label.length > 34 ? `${label.slice(0, 32)}…` : label, W / 2, H * 0.55, m * 0.05, '#ffd400', 600);
  if (sub) text(ctx, sub.length > 48 ? `${sub.slice(0, 46)}…` : sub, W / 2, H * 0.65, m * 0.04, '#d8dee7', 500);
}
