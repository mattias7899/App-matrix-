/**
 * mapperOverlay.js — the editing layer of the 2D video mapper: a 2D canvas above the WebGL
 * picture with the outlines of all surfaces and, on the selected surface, the diagonal cross,
 * the inner grid lines and a handle on every corner / grid point.
 *
 * Same pixel rules as the 3D anchors (overlay.js): everything is drawn in device pixels and a
 * handle sits on a pixel centre with a crosshair exactly one projector pixel wide, so in Beamer
 * Mode it lights precisely the pixel row and column the point is on.
 * While the interface is hidden (H) nothing is drawn: only the mapped pictures are projected.
 */

import { warpOf, outlinePolygon, diagonals, gridLines } from '../mapper/warp.js';

const WARN = '#ff3b30';

export class MapperOverlay {
  /** @param {HTMLCanvasElement} canvas  the shared overlay canvas (sized by the layout) */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
  }

  /**
   * @param {object} p
   * @param {object} p.doc   mapper document
   * @param {object} p.mui   mapper UI state (selection, hover, snap target)
   * @param {object} p.ui    app UI state (beamer, uiHidden)
   * @param {string[]} p.hud status lines (top-left)
   */
  draw({ doc, mui, ui, hud }) {
    const { ctx, canvas } = this;
    const dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!ui.beamer) {
      // edge of the projector image in the window preview (never projected)
      ctx.strokeStyle = '#3a4350';
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);
    }
    if (ui.uiHidden) return; // H: only the pictures

    const k = canvas.width / doc.projector.width; // device px per projector px
    this.k = k;
    this.hair = Math.max(1, Math.round(k));
    this.toDev = this.hair % 2 === 1 ? (u) => Math.floor(u * k) + 0.5 : (u) => Math.round(u * k);
    const disp = doc.display;

    const selected = doc.surfaces.find((s) => s.id === mui.selectedId) || null;
    const thin = Math.max(1, Math.round(dpr));
    for (const s of doc.surfaces) {
      if (!s.visible || s === selected) continue;
      const warp = warpOf(s);
      const hovered = s.id === mui.hoverSurfaceId;
      if (!disp.showOutlines && !hovered && warp.convex) continue;
      const color = warp.convex ? disp.outlineColor : WARN;
      // locked: long dashes, mask: short dashes
      const dash = s.locked ? [6 * dpr, 4 * dpr] : s.mask ? [2 * dpr, 3 * dpr] : [];
      this.path(outlinePolygon(warp, s), true, color, thin, hovered ? 0.95 : 0.5, dash);
      if (disp.showLabels) this.text(s.name, warp.map(0.5, 0.56), color, 0.75, 12);
    }
    if (selected) this.drawSelected(selected, mui, disp);

    if (mui.snapTarget) {
      const [x, y] = [this.toDev(mui.snapTarget[0]), this.toDev(mui.snapTarget[1])];
      const r = 9 * dpr;
      ctx.setLineDash([]);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = Math.max(2, Math.round(2 * dpr));
      ctx.strokeRect(x - r, y - r, 2 * r, 2 * r);
    }

    if (disp.showHud && hud && hud.length) {
      ctx.font = `${Math.round(13 * dpr)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      hud.forEach((line, i) => {
        ctx.fillStyle = line.startsWith('⚠') ? '#fbbf24' : '#8b95a3';
        ctx.fillText(line, 10 * dpr, (8 + i * 18) * dpr);
      });
    }
  }

  drawSelected(s, mui, disp) {
    const { ctx, dpr } = this;
    const warp = warpOf(s);
    const color = warp.convex ? disp.selectedColor : WARN;
    const thin = Math.max(1, Math.round(dpr));
    if (s.visible) {
      if (disp.showGridLines && (s.cols > 2 || s.rows > 2)) {
        for (const line of gridLines(warp, s)) this.path(line, false, disp.outlineColor, thin, 0.7);
      }
      if (disp.showDiagonals) {
        for (const line of diagonals(warp)) this.path(line, false, color, thin, 0.7);
      }
    }
    // whole surface selected (no point): thicker outline — the arrow keys then move everything
    const whole = mui.selectedPoint === null || mui.selectedPoint === undefined;
    this.path(outlinePolygon(warp, s), true, color, whole ? Math.max(2, Math.round(2 * dpr)) : thin, 1, s.visible ? [] : [5 * dpr, 5 * dpr]);

    const labels = disp.showLabels;
    s.points.forEach((p, i) => {
      const x = this.toDev(p[0]);
      const y = this.toDev(p[1]);
      const isSel = mui.selectedPoint === i;
      const isHover = mui.hoverPoint === i;
      if (s.locked) {
        ctx.fillStyle = disp.outlineColor;
        ctx.globalAlpha = 0.6;
        ctx.fillRect(x - 2 * dpr, y - 2 * dpr, 4 * dpr, 4 * dpr);
        ctx.globalAlpha = 1;
        return;
      }
      const c = isSel ? disp.selectedColor : disp.outlineColor;
      const size = (isSel ? 18 : 10) * dpr;
      this.crosshair(x, y, size, c);
      ctx.strokeStyle = c;
      ctx.lineWidth = isSel || isHover ? Math.max(2, Math.round(2 * dpr)) : thin;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.55, 0, Math.PI * 2);
      ctx.stroke();
      if (labels || isSel) {
        const t = isSel ? `${i + 1}  ${Math.floor(p[0])},${Math.floor(p[1])}` : String(i + 1);
        this.tag(t, x + size * 0.55 + 3 * dpr, y - size * 0.55 - 2 * dpr, c);
      }
    });
    if (labels) {
      const name = `${s.name}${s.locked ? ' (vergrendeld)' : ''}${s.visible ? '' : ' (verborgen)'}`;
      this.text(name, warp.map(0.5, 0.56), color, 1, 14);
    }
    if (!warp.convex) this.text('⚠ hoeken niet convex — geen perspectief', warp.map(0.5, 0.66), WARN, 1, 13);
  }

  /* ------------------------------------------------------------------ primitives */

  /** Polyline in projector pixels. Straight lines between pixel centres stay crisp. */
  path(points, closed, color, width, alpha = 1, dash = []) {
    if (!points.length) return;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    const crisp = points.length <= 5 ? this.toDev : (u) => u * this.k;
    points.forEach(([x, y], i) => (i ? ctx.lineTo(crisp(x), crisp(y)) : ctx.moveTo(crisp(x), crisp(y))));
    if (closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  crosshair(x, y, size, color) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = this.hair;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(x - size, y);
    ctx.lineTo(x + size, y);
    ctx.moveTo(x, y - size);
    ctx.lineTo(x, y + size);
    ctx.stroke();
  }

  /** Small label next to a handle (device pixels). */
  tag(text, x, y, color) {
    const { ctx, dpr } = this;
    ctx.font = `600 ${Math.round(13 * dpr)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = '#000';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** Centred text at a position in projector pixels. */
  text(str, [px, py], color, alpha, sizeCss) {
    const { ctx, dpr } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${Math.round(sizeCss * dpr)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4 * dpr;
    ctx.strokeStyle = '#000';
    ctx.lineJoin = 'round';
    ctx.strokeText(str, px * this.k, py * this.k);
    ctx.fillStyle = color;
    ctx.fillText(str, px * this.k, py * this.k);
    ctx.restore();
  }
}
