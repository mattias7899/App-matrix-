/**
 * overlay.js — 2D canvas on top of the WebGL view with the calibration anchors.
 *
 * Everything is drawn in DEVICE pixels. In beamer mode the frame maps 1:1 onto projector pixels,
 * and anchors sit on pixel centres, so a 1-px crosshair lights exactly one projector pixel row and
 * column — that is what makes 1-pixel alignment with the arrow keys possible.
 *
 *  placed anchor    : full crosshair + ring + number (selected = highlight colour)
 *  unplaced anchor  : dashed ring at the position predicted by the current camera
 *  residual         : red line from the anchor to where the solved camera projects the 3D point
 * While the interface is hidden (H) no anchors are drawn: only the wireframe is projected.
 */

export class AnchorOverlay {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
  }

  setSize(cssWidth, cssHeight, dpr) {
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
  }

  /**
   * @param {object} p
   * @param {object} p.doc
   * @param {object} p.ui
   * @param {Map<string, number[]>} p.projected  anchor id → [u, v, depth] with the current camera
   * @param {string[]} p.hud                    status lines (top-left)
   * @param {string|null} p.hint                hint line (bottom-left)
   */
  draw({ doc, ui, projected, hud, hint }) {
    const { ctx, canvas, dpr } = this;
    const { display, projector } = doc;
    const k = canvas.width / projector.width; // device px per projector px
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!ui.beamer || display.showFrame) {
      ctx.strokeStyle = ui.beamer ? display.lineColor : '#3a4350';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);
    }

    if (ui.uiHidden) return; // H: interface and control points hidden

    // Crosshair lines are exactly one projector pixel wide (one device pixel in the preview), so
    // in Beamer Mode they light precisely the pixel row/column the anchor sits on. Odd line widths
    // are centred on a half device pixel, even widths on a whole one: both stay crisp.
    const hair = Math.max(1, Math.round(k));
    const toDev = hair % 2 === 1 ? (u) => Math.floor(u * k) + 0.5 : (u) => Math.round(u * k);
    const size = display.crosshairSize * dpr;
    const font = `600 ${Math.round(display.labelSize * dpr)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const errors = doc.solution && doc.solution.errors ? doc.solution.errors : {};

    // Unplaced anchors first, so placed/selected ones are drawn on top.
    const order = [...doc.anchors].sort((a, b) => Number(a.placed) - Number(b.placed) || Number(a.id === ui.selectedId) - Number(b.id === ui.selectedId));
    for (const a of order) {
      if (a.hidden) continue;
      const pred = projected.get(a.id);
      const selected = a.id === ui.selectedId;
      const hovered = a.id === ui.hoverId;
      if (!a.placed) {
        if (!display.showUnplaced && !selected) continue;
        if (!pred || pred[2] <= 0) continue;
        const x = toDev(pred[0]);
        const y = toDev(pred[1]);
        ctx.globalAlpha = selected || hovered ? 1 : 0.6;
        ctx.strokeStyle = selected ? display.selectedColor : display.anchorColor;
        ctx.lineWidth = Math.max(1, Math.round(dpr));
        ctx.setLineDash([4 * dpr, 4 * dpr]);
        ctx.beginPath();
        ctx.arc(x, y, size * 0.55, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        if (selected) this.crosshair(x, y, size * 0.5, display.selectedColor, hair);
        if (display.showLabels) this.label(a.label, x, y, size, font, ctx.strokeStyle);
        ctx.globalAlpha = 1;
        continue;
      }

      const x = toDev(a.uv[0]);
      const y = toDev(a.uv[1]);
      if (display.showResiduals && pred && pred[2] > 0) {
        const px = pred[0] * k;
        const py = pred[1] * k;
        if (Math.hypot(px - x, py - y) > 0.75) {
          ctx.strokeStyle = '#ff3b30';
          ctx.lineWidth = Math.max(1, Math.round(dpr));
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.fillStyle = '#ff3b30';
          ctx.fillRect(px - dpr, py - dpr, 2 * dpr, 2 * dpr);
        }
      }
      const color = selected ? display.selectedColor : display.anchorColor;
      this.crosshair(x, y, size, color, hair);
      ctx.strokeStyle = color;
      ctx.lineWidth = selected || hovered ? Math.max(2, Math.round(2 * dpr)) : Math.max(1, Math.round(dpr));
      ctx.beginPath();
      ctx.arc(x, y, size * 0.45, 0, Math.PI * 2);
      ctx.stroke();
      if (display.showLabels) {
        const err = errors[a.id];
        const text = selected
          ? `${a.label}  ${Math.floor(a.uv[0])},${Math.floor(a.uv[1])}${Number.isFinite(err) ? `  ${err.toFixed(1)}px` : ''}`
          : a.label;
        this.label(text, x, y, size, font, color);
      }
    }

    if (display.showHud && hud && hud.length) {
      ctx.font = `${Math.round(13 * dpr)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#8b95a3';
      hud.forEach((line, i) => ctx.fillText(line, 10 * dpr, (8 + i * 18) * dpr));
    }
    if (hint) {
      ctx.font = `${Math.round(13 * dpr)}px system-ui, sans-serif`;
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#ffd400';
      ctx.fillText(hint, 10 * dpr, canvas.height - 10 * dpr);
    }
  }

  crosshair(x, y, size, color, width) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x - size, y);
    ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size);
    ctx.lineTo(x, y + size);
    ctx.stroke();
  }

  label(text, x, y, size, font, color) {
    const { ctx, dpr } = this;
    ctx.font = font;
    ctx.textBaseline = 'bottom';
    const tx = x + size * 0.45 + 4 * dpr;
    const ty = y - size * 0.45 - 2 * dpr;
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = '#000';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, tx, ty);
    ctx.fillStyle = color;
    ctx.fillText(text, tx, ty);
  }
}
