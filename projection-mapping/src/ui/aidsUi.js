/**
 * aidsUi.js — the alignment aids in the interface:
 *
 *   ◎ focus chart   full-frame test chart over everything (both modes, Esc closes it). While
 *                   it is shown nothing behind it can be edited by accident: the mouse goes
 *                   through to nothing and only F, H, B, ? and Esc work
 *   ■ blackout (B)  the projected pictures are not shown (both modes); handles stay until H
 *   ▦ test (T), ◉ solo (S)   2D only, see mapper/aids.js
 *
 * Buttons carry data-aid="focus|blackout|testAll|solo" (side panel and floating panel).
 */

import { drawFocusChart } from '../render/focusChart.js';

const PASS_KEYS = new Set(['f', 'h', 'b', '?', 'f1']);

export class AidsUi {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store   app UI (blackout, focusChart)
   * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D UI (testAll, solo)
   * @param {ReturnType<import('./appActions.js').createAppActions>} deps.app
   * @param {ReturnType<import('./mapperActions.js').createMapperActions>} deps.mapper
   * @param {HTMLCanvasElement} deps.canvas  the chart canvas inside the frame
   */
  constructor({ store, mstore, app, mapper, canvas }) {
    this.store = store;
    this.mstore = mstore;
    this.app = app;
    this.mapper = mapper;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = { width: 1, height: 1 };
    this.chartKey = '';
    this.stateKey = '';
    this.bind();
  }

  bind() {
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('button[data-aid]');
      if (!b) return;
      const aid = b.dataset.aid;
      if (aid === 'focus') this.app.toggleFocusChart();
      else if (aid === 'blackout') this.app.toggleBlackout();
      else if (aid === 'testAll') this.mapper.toggleTestAll();
      else if (aid === 'solo') this.mapper.toggleSolo();
    });

    // Runs before the editing keys (those listen on window): while the chart covers the picture
    // nothing behind it may move by accident.
    document.addEventListener('keydown', (e) => {
      if (!this.store.ui.focusChart || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.app.toggleFocusChart(false);
        return;
      }
      const t = e.target;
      const tag = (t && t.tagName) || '';
      const typing = tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'button', 'color', 'file', 'range'].includes(t.type));
      if (typing) return; // the panels' fields keep working (the editing keys ignore them anyway)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && PASS_KEYS.has(e.key.toLowerCase())) return;
      e.stopPropagation();
      if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    });
  }

  /** Drawing-buffer size of the frame in device pixels (called by the layout). */
  setSize(deviceWidth, deviceHeight) {
    this.size = { width: deviceWidth, height: deviceHeight };
  }

  /** Reflects the aids in the page (called once per changed frame). */
  render() {
    const u = this.store.ui;
    const m = this.mstore.ui;
    const body = document.body.classList;
    body.toggle('aid-blackout', !!u.blackout);
    body.toggle('aid-focus', !!u.focusChart);
    const state = { focus: !!u.focusChart, blackout: !!u.blackout, testAll: !!m.testAll, solo: !!m.solo };
    const key = JSON.stringify(state);
    if (key !== this.stateKey) {
      this.stateKey = key;
      for (const b of document.querySelectorAll('button[data-aid]')) {
        const on = !!state[b.dataset.aid];
        b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('active', on);
      }
    }
    if (u.focusChart) this.drawChart();
  }

  drawChart() {
    const { width, height } = this.size;
    const { width: W, height: H } = this.store.doc.projector;
    const key = `${width}x${height}:${W}x${H}`;
    if (key === this.chartKey) return;
    this.chartKey = key;
    const c = this.canvas;
    c.width = width;
    c.height = height;
    this.ctx.setTransform(width / W, 0, 0, height / H, 0, 0);
    drawFocusChart(this.ctx, W, H);
  }
}
