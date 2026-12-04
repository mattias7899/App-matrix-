/**
 * focusChart.js — a full-frame test chart for setting up the beamer itself, drawn in projector
 * pixels (crisp 1-pixel lines when the picture is shown 1:1 in Beamer Mode):
 *
 *   - Siemens stars and patches of 1, 2 and 3 pixel lines .... focus: turn the focus ring until
 *                                                               the lines and rays are sharp
 *   - square grid, big circle, centre cross ................... keystone and aspect: on a flat
 *                                                               wall the squares stay square and
 *                                                               the circle round
 *   - 1-pixel frame, coloured corner markers, edge ruler ...... overscan: is the whole picture on
 *                                                               the wall, up to the last pixel?
 *   - the resolution in the middle
 */

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

/** Corner marker colours: top-left, top-right, bottom-right, bottom-left. */
export const CHART_CORNERS = Object.freeze(['#ff3b30', '#34c759', '#0a84ff', '#ffd60a']);

function line(ctx, x0, y0, x1, y1) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

/** Siemens star: `n` black/white wedge pairs. */
function star(ctx, cx, cy, r, n = 36) {
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  for (let i = 0; i < n; i++) {
    const a0 = (i * 2 * Math.PI) / n;
    const a1 = a0 + Math.PI / n;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Square patch of alternating lines, `w` pixels wide each (horizontal or vertical). */
function linePatch(ctx, x, y, size, w, vertical) {
  ctx.fillStyle = '#000';
  ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#fff';
  for (let p = 0; p < size; p += 2 * w) {
    if (vertical) ctx.fillRect(x + p, y, Math.min(w, size - p), size);
    else ctx.fillRect(x, y + p, size, Math.min(w, size - p));
  }
  ctx.strokeStyle = '#777';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 0.5, y - 0.5, size + 1, size + 1);
}

/**
 * Draws the chart. The caller's transform maps projector pixels onto the canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} W  projector width (px)
 * @param {number} H  projector height (px)
 * @param {{note?:string}} [o]  line of text at the bottom
 */
export function drawFocusChart(ctx, W, H, { note = 'Scherpstelbeeld — stel scherp tot de fijne lijnen en stralen haarscherp zijn · Esc = sluiten' } = {}) {
  const m = Math.min(W, H);
  const cx = W / 2;
  const cy = H / 2;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = 'butt';

  // square grid, centred, on pixel centres
  const cell = Math.max(8, Math.round(m / 12));
  ctx.strokeStyle = '#3a3a3a';
  ctx.lineWidth = 1;
  const px = (v) => Math.floor(v) + 0.5;
  for (let x = cx % cell; x < W; x += cell) line(ctx, px(x), 0, px(x), H);
  for (let y = cy % cell; y < H; y += cell) line(ctx, 0, px(y), W, px(y));

  // centre cross and the big circle (keystone / aspect)
  ctx.strokeStyle = '#9a9a9a';
  line(ctx, px(cx), 0, px(cx), H);
  line(ctx, 0, px(cy), W, px(cy));
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, m * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  // Siemens stars: centre and the four quadrants
  star(ctx, cx, cy, m * 0.12);
  for (const [fx, fy] of [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]]) {
    ctx.strokeStyle = '#bdbdbd';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(W * fx, H * fy, m * 0.11, 0, Math.PI * 2);
    ctx.stroke();
    star(ctx, W * fx, H * fy, m * 0.075);
  }

  // fine line patches (1, 2, 3 px) left and right of the centre star
  const size = Math.max(12, Math.round(m * 0.06));
  const gap = Math.round(size * 0.25);
  const row = (x0, y0) => {
    [1, 2, 3].forEach((w, i) => {
      linePatch(ctx, Math.round(x0 + i * (size + gap)), Math.round(y0), size, w, true);
      linePatch(ctx, Math.round(x0 + i * (size + gap)), Math.round(y0 + size + gap), size, w, false);
    });
  };
  const blockW = 3 * size + 2 * gap;
  const blockH = 2 * size + gap;
  row(cx - m * 0.16 - blockW, cy - blockH / 2);
  row(cx + m * 0.16, cy - blockH / 2);

  // 1-pixel frame on the outermost pixels, a ruler and coloured corner markers (overscan)
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  const tick = Math.max(4, Math.round(m * 0.008));
  ctx.strokeStyle = '#d0d0d0';
  for (let d = 10; d <= 50; d += 10) {
    const t = d % 50 === 0 ? tick * 2 : tick;
    for (const x of [d, W - d]) {
      line(ctx, px(x), 0, px(x), t);
      line(ctx, px(x), H - t, px(x), H);
    }
    for (const y of [d, H - d]) {
      line(ctx, 0, px(y), t, px(y));
      line(ctx, W - t, px(y), W, px(y));
    }
  }
  const arm = Math.max(16, Math.round(m * 0.07));
  const thick = Math.max(3, Math.round(m * 0.006));
  const corners = [
    [0, 0, 1, 1],
    [W, 0, -1, 1],
    [W, H, -1, -1],
    [0, H, 1, -1],
  ];
  corners.forEach(([x, y, sx, sy], i) => {
    ctx.fillStyle = CHART_CORNERS[i];
    ctx.fillRect(sx > 0 ? x : x - arm, sy > 0 ? y : y - thick, arm, thick);
    ctx.fillRect(sx > 0 ? x : x - thick, sy > 0 ? y : y - arm, thick, arm);
    ctx.font = `600 ${Math.max(10, Math.round(m * 0.018))}px ${FONT}`;
    ctx.textAlign = sx > 0 ? 'left' : 'right';
    ctx.textBaseline = sy > 0 ? 'top' : 'bottom';
    ctx.fillText(String(i + 1), x + sx * (thick + 6), y + sy * (thick + 6));
  });

  // labels
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.max(12, Math.round(m * 0.045))}px ${FONT}`;
  const label = `${W} × ${H} px`;
  const ly = cy - m * 0.3;
  const lw = ctx.measureText(label).width + m * 0.04;
  ctx.fillStyle = '#000';
  ctx.fillRect(cx - lw / 2, ly - m * 0.035, lw, m * 0.07);
  ctx.fillStyle = '#fff';
  ctx.fillText(label, cx, ly);
  if (note) {
    ctx.font = `500 ${Math.max(10, Math.round(m * 0.02))}px ${FONT}`;
    const ny = cy + m * 0.3;
    const nw = ctx.measureText(note).width + m * 0.03;
    ctx.fillStyle = '#000';
    ctx.fillRect(cx - nw / 2, ny - m * 0.02, nw, m * 0.04);
    ctx.fillStyle = '#d8d8d8';
    ctx.fillText(note, cx, ny);
  }
  ctx.restore();
}
