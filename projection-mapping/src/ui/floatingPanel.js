/**
 * floatingPanel.js — the small control panel shown in Beamer Mode (fullscreen).
 *
 * At the top: the mode tabs (2D Video Mapper / 3D Blender Calibrator). Below them the body of
 * the active mode; this class drives the 3D body: 1-pixel nudge buttons, next/previous anchor,
 * release, undo/redo, solve, save and export. The 2D body is rendered by mapperPanel.js.
 * The panel can be dragged by its title bar (its position is kept inside the screen) and H hides
 * it completely, together with all control points, so that only the projection remains.
 */

import { errorClass } from './panel.js';

const $ = (id) => document.getElementById(id);

export class FloatingPanel {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions
   * @param {import('./beamerMode.js').BeamerMode} deps.beamer
   */
  constructor({ store, actions, beamer }) {
    this.store = store;
    this.actions = actions;
    this.beamer = beamer;
    this.el = $('floating');
    this.bind();
    this.enableDragging();
  }

  bind() {
    const { actions, store } = this;
    this.el.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = store.ui.selectedId;
        if (!id) return;
        const [du, dv] = btn.dataset.nudge.split(',').map(Number);
        actions.nudge(id, du, dv);
      });
    });
    const on = (id, fn) => $(id).addEventListener('click', fn);
    on('fp-hide', () => actions.toggleUi());
    on('fp-prev', () => actions.selectRelative(-1));
    on('fp-next', () => actions.selectRelative(1));
    on('fp-unplace', () => store.ui.selectedId && actions.unplace(store.ui.selectedId));
    on('fp-undo', () => actions.undo());
    on('fp-redo', () => actions.redo());
    on('fp-solve', () => actions.solveNow());
    on('fp-save', () => actions.saveLocal());
    on('fp-export', () => actions.exportBlender());
    on('fp-exit', () => this.beamer.exit());
  }

  /** Drag the panel by its title bar; stays fully inside the stage. */
  enableDragging() {
    const head = $('fp-head');
    let start = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const rect = this.el.getBoundingClientRect();
      const parent = this.el.offsetParent.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: rect.left - parent.left, top: rect.top - parent.top };
      head.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    head.addEventListener('pointermove', (e) => {
      if (!start) return;
      this.moveTo(start.left + e.clientX - start.x, start.top + e.clientY - start.y);
    });
    const end = (e) => {
      start = null;
      if (head.hasPointerCapture(e.pointerId)) head.releasePointerCapture(e.pointerId);
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
    window.addEventListener('resize', () => {
      if (this.el.style.left) this.moveTo(parseFloat(this.el.style.left), parseFloat(this.el.style.top));
    });
  }

  moveTo(left, top) {
    const parent = this.el.offsetParent;
    if (!parent) return;
    const maxX = parent.clientWidth - this.el.offsetWidth;
    const maxY = parent.clientHeight - this.el.offsetHeight;
    this.el.style.left = `${Math.max(0, Math.min(maxX, left))}px`;
    this.el.style.top = `${Math.max(0, Math.min(maxY, top))}px`;
    this.el.style.right = 'auto';
  }

  /** @param {{doc:object, ui:object}} state */
  render({ doc, ui }) {
    if (!ui.beamer || ui.uiHidden || ui.mode === '2d') return; // not visible: nothing to update
    const sol = doc.solution;
    const rms = $('fp-rms');
    const rmsText = sol ? `RMS ${sol.rms.toFixed(2)} px` : '';
    if (rms.textContent !== rmsText) rms.textContent = rmsText;

    const a = doc.anchors.find((x) => x.id === ui.selectedId);
    let html;
    if (!a) {
      html = 'Geen anker geselecteerd<br><span style="color:var(--dim)">Klik een anker of druk Tab</span>';
    } else {
      const err = sol && sol.errors ? sol.errors[a.id] : undefined;
      const where = a.placed && a.uv ? `${Math.floor(a.uv[0])}, ${Math.floor(a.uv[1])} px` : 'niet geplaatst';
      const errHtml = Number.isFinite(err) ? ` · <span class="${errorClass(err)}">${err.toFixed(1)} px</span>` : '';
      html = `<b>${a.label}</b> ${escapeHtml(a.name || '')}<br>${where}${errHtml}`;
    }
    const box = $('fp-anchor');
    if (box.__html !== html) {
      box.innerHTML = html;
      box.__html = html;
    }
    const hasSel = !!a && !a.hidden;
    this.el.querySelectorAll('[data-nudge]').forEach((b) => (b.disabled = !hasSel));
    $('fp-unplace').disabled = !(a && a.placed);
    $('fp-undo').disabled = !this.store.canUndo();
    $('fp-redo').disabled = !this.store.canRedo();
    $('fp-solve').disabled = ui.cv.status !== 'ready';
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
