/**
 * templateImage.js — the mapping template: an image of exactly the projector's size that shows
 * where every surface lands, for whoever makes the animation.
 *
 * Per visible surface: its outline (and inner grid lines) in its own colour, the corner numbers
 * 1 2 3 4 (top-left, top-right, bottom-right, bottom-left of the picture) and a label with the
 * name and the size of its content picture in pixels. Drawn over a transparent background (a
 * guide layer in After Effects, a camera background in Blender) or over the projected picture.
 */

import { warpOf, outlinePolygon, gridLines } from './warp.js';

export const TEMPLATE_COLORS = Object.freeze(['#00e5ff', '#ffd400', '#ff4fd8', '#6dff4f', '#ff8a1f', '#5c8cff', '#ff5252', '#c07bff']);

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Colour of a surface in the template (by drawing order). */
export const templateColor = (index) => TEMPLATE_COLORS[index % TEMPLATE_COLORS.length];

function path(ctx, pts, close) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
}

function strokeTwice(ctx, k, color, width, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = width + 2 * k;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** Size of a label box (name + content size). */
function labelSize(ctx, k, lines) {
  const size = Math.round(15 * k);
  const lh = Math.round(size * 1.3);
  const w = Math.max(
    ...lines.map((l, i) => {
      ctx.font = `${i ? 400 : 600} ${i ? Math.round(size * 0.85) : size}px ${FONT}`;
      return ctx.measureText(l).width;
    }),
  );
  return { w: Math.round(w + 14 * k), h: Math.round(lines.length * lh + 8 * k), size, lh };
}

function drawLabel(ctx, k, box, lines, color) {
  const { x, y, w, h, size, lh } = box;
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * k;
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.font = `${i ? 400 : 600} ${i ? Math.round(size * 0.85) : size}px ${FONT}`;
    ctx.fillStyle = i ? '#d8dde6' : '#fff';
    ctx.fillText(l, x + w / 2, y + 4 * k + lh * (i + 0.5));
  });
}

/**
 * Puts a label box at (cx, cy), or as close as possible above / below / beside it where it does
 * not cover a label placed before it (surfaces on top of each other share their middle).
 */
function placeLabel(placed, cx, cy, w, h, W, H, gap) {
  const offsets = [[0, 0]];
  for (let n = 1; n <= 8; n++) offsets.push([0, n * (h + gap)], [0, -n * (h + gap)]);
  for (let n = 1; n <= 3; n++) offsets.push([n * (w + gap), 0], [-n * (w + gap), 0]);
  const free = (r) => placed.every((q) => r.x + r.w + gap <= q.x || q.x + q.w + gap <= r.x || r.y + r.h + gap <= q.y || q.y + q.h + gap <= r.y);
  const at = ([dx, dy]) => ({
    x: Math.round(Math.min(W - w - 1, Math.max(1, cx + dx - w / 2))),
    y: Math.round(Math.min(H - h - 1, Math.max(1, cy + dy - h / 2))),
    w,
    h,
  });
  for (const o of offsets) {
    const r = at(o);
    if (free(r)) return r;
  }
  return at([0, 0]);
}

/**
 * Draws the template onto a canvas of exactly the projector size.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} doc  mapper document
 * @param {{background?:CanvasImageSource|null, sizes?:Map<string,{width:number,height:number}>, caption?:string}} [o]
 *        background: projected picture to draw underneath (else transparent)
 *        sizes: content size per surface id (shown in the label)
 * @returns {{surfaces:{id:string, color:string, badges:number[][], label:{x:number,y:number,w:number,h:number}}[],
 *            caption:{x:number,y:number,w:number,h:number}|null, badgeRadius:number}}
 *          where everything was drawn (projector pixels)
 */
export function drawTemplate(ctx, doc, { background = null, sizes = null, caption = '' } = {}) {
  const { width: W, height: H } = doc.projector;
  const k = Math.max(1, Math.min(W, H * (16 / 9)) / 1920);
  const r = 11 * k;
  const layout = { surfaces: [], caption: null, badgeRadius: r };
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (background) ctx.drawImage(background, 0, 0, W, H);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const labels = [];
  doc.surfaces.forEach((s, index) => {
    if (!s.visible) return;
    const color = templateColor(index);
    const warp = warpOf(s);
    for (const line of gridLines(warp, s)) {
      path(ctx, line, false);
      strokeTwice(ctx, k, color, 1 * k, 0.75);
    }
    path(ctx, outlinePolygon(warp, s), true);
    strokeTwice(ctx, k, color, 2.5 * k);

    // corner numbers, slightly inside the surface
    const centre = warp.map(0.5, 0.5);
    const badges = [warp.map(0, 0), warp.map(1, 0), warp.map(1, 1), warp.map(0, 1)].map(([x, y]) => {
      const dx = centre[0] - x;
      const dy = centre[1] - y;
      const d = Math.hypot(dx, dy) || 1;
      const off = Math.min(r * 1.9, d * 0.35);
      return [x + (dx / d) * off, y + (dy / d) * off];
    });
    badges.forEach(([cx, cy], i) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 1.5 * k;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.stroke();
      ctx.fillStyle = '#000';
      ctx.font = `700 ${Math.round(13 * k)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), cx, cy + 0.5 * k);
    });
    const size = sizes && sizes.get(s.id);
    const entry = { id: s.id, color, badges, label: null };
    layout.surfaces.push(entry);
    labels.push({ entry, x: centre[0], y: centre[1], lines: size ? [s.name, `${size.width} × ${size.height} px`] : [s.name], color });
  });
  // labels last, so no outline runs through them; the front surface's label keeps the middle
  const placed = [];
  for (const l of labels.reverse()) {
    const m = labelSize(ctx, k, l.lines);
    const box = placeLabel(placed, l.x, l.y, m.w, m.h, W, H, 4 * k);
    placed.push(box);
    l.entry.label = box;
    drawLabel(ctx, k, { ...box, size: m.size, lh: m.lh }, l.lines, l.color);
  }

  if (caption) {
    ctx.font = `500 ${Math.round(13 * k)}px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    const w = ctx.measureText(caption).width + 14 * k;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(0, H - 24 * k, w, 24 * k);
    ctx.fillStyle = '#cfd6e0';
    ctx.fillText(caption, 7 * k, H - 6 * k);
    layout.caption = { x: 0, y: H - 24 * k, w, h: 24 * k };
  }
  ctx.restore();
  return layout;
}
