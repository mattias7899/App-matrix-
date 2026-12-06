/**
 * sketchEditor.js — the p5.js code editor: your sketches, examples, the code with line numbers,
 * a live preview (click / drag = touch) and the errors with their line.
 */
import { esc } from './dom.js';
import { SKETCH_EXAMPLES, exampleCode, sketchOf } from '../interactive/sketches.js';
import { SketchHost } from '../interactive/sketchHost.js';
import { makeActivity, paintCircle } from '../interactive/mapping.js';
import { demoSound } from '../interactive/util.js';
import { canvasSize } from '../interactive/engine.js';
import { findSurface } from '../mapper/surfaces.js';

const $ = (id) => document.getElementById(id);
const AUTO_RUN_MS = 900;

export class SketchEditor {
  /**
   * @param {object} deps  { mstore, mapper, hub, toast }
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.dialog = $('sketch-editor');
    this.id = null;
    this.host = null;
    this.size = null;
    this.timer = 0;
    this.loop = 0;
    this.press = null;
    this.taps = [];
    this.last = 0;
    $('sk-example').insertAdjacentHTML('beforeend', SKETCH_EXAMPLES.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join(''));
    this.bind();
  }

  get sketches() {
    return this.mstore.doc.sketches || [];
  }

  get sketch() {
    return this.sketches.find((k) => k.id === this.id) || null;
  }

  /** Opens the editor on the selected surface's sketch (one is made when there is none). */
  open() {
    const s = findSurface(this.mstore.doc, this.mstore.ui.selectedId);
    let k = s ? sketchOf(s, this.mstore.doc) : this.sketches[0];
    if (!k) {
      const id = this.mapper.addSketch({ code: exampleCode('bubbles'), name: 'Bellen bij aanraking' });
      k = this.sketches.find((x) => x.id === id);
    }
    this.id = k ? k.id : null;
    if (!this.dialog.open) this.dialog.showModal();
    this.fill();
    this.run();
    this.tick();
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  bind() {
    const d = this.dialog;
    d.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) this.close();
    });
    d.addEventListener('close', () => this.stop());
    const code = $('sk-code');
    code.addEventListener('input', () => {
      this.mapper.updateSketch(this.id, { code: code.value });
      this.gutter();
      clearTimeout(this.timer);
      if ($('sk-auto').checked) this.timer = setTimeout(() => this.run(), AUTO_RUN_MS);
    });
    code.addEventListener('scroll', () => ($('sk-gutter').scrollTop = code.scrollTop));
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.run();
      } else if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        const { selectionStart: a, selectionEnd: b, value } = code;
        code.value = `${value.slice(0, a)}  ${value.slice(b)}`;
        code.selectionStart = code.selectionEnd = a + 2;
        code.dispatchEvent(new Event('input'));
      }
      e.stopPropagation(); // keep the app's shortcuts out of the editor
    });
    $('sk-name').addEventListener('input', (e) => this.mapper.updateSketch(this.id, { name: e.target.value }));
    $('sk-name').addEventListener('change', () => this.fill());
    $('sk-list').addEventListener('change', (e) => {
      this.id = e.target.value;
      this.fill();
      this.run();
    });
    $('sk-example').addEventListener('change', (e) => {
      const ex = SKETCH_EXAMPLES.find((x) => x.id === e.target.value);
      e.target.value = '';
      if (!ex) return;
      const id = this.mapper.addSketch({ code: ex.code, name: ex.id === 'empty' ? undefined : ex.name });
      if (id) this.select(id);
    });
    $('sk-copy').addEventListener('click', () => {
      const k = this.sketch;
      if (!k) return;
      const id = this.mapper.addSketch({ code: k.code, name: `${k.name} (kopie)` });
      if (id) this.select(id);
    });
    $('sk-delete').addEventListener('click', () => {
      const k = this.sketch;
      if (!k || !confirm(`Schets “${k.name}” verwijderen?`)) return;
      this.mapper.removeSketch(k.id);
      this.toast && this.toast('Schets verwijderd — Ctrl+Z zet hem terug.');
      const next = this.sketches[0];
      if (next) this.select(next.id);
      else this.close();
    });
    $('sk-run').addEventListener('click', () => this.run());
    $('sk-apply').addEventListener('click', () => {
      const s = findSurface(this.mstore.doc, this.mstore.ui.selectedId);
      if (!s) {
        this.toast && this.toast('Selecteer eerst een vlak.', { kind: 'warn' });
        return;
      }
      if (s.source !== 'interactive' || s.app !== 'p5') this.mapper.setSource('app:p5');
      this.mapper.setSketch(this.id);
      this.toast && this.toast(`“${this.sketch.name}” staat nu op ${s.name}.`);
    });
    // preview: click / drag = touch
    const cv = $('sk-preview');
    const at = (e) => {
      const r = cv.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * this.size.w, y: ((e.clientY - r.top) / r.height) * this.size.h };
    };
    cv.addEventListener('pointerdown', (e) => {
      if (!this.size) return;
      cv.setPointerCapture(e.pointerId);
      this.press = at(e);
      this.taps.push({ ...this.press });
    });
    cv.addEventListener('pointermove', (e) => {
      if (this.press && this.size) this.press = at(e);
    });
    const up = () => (this.press = null);
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }

  select(id) {
    this.id = id;
    this.fill();
    this.run();
  }

  /** Fills the controls from the document. */
  fill() {
    const list = this.sketches;
    $('sk-list').innerHTML = list.map((k) => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('');
    const k = this.sketch;
    if (!k) return;
    $('sk-list').value = k.id;
    if (document.activeElement !== $('sk-name')) $('sk-name').value = k.name;
    if ($('sk-code').value !== k.code) $('sk-code').value = k.code;
    this.gutter();
  }

  gutter(errLine = this.errLine) {
    const n = $('sk-code').value.split('\n').length;
    let out = '';
    for (let i = 1; i <= n; i++) out += i === errLine ? `<b>${i}</b>\n` : `${i}\n`;
    $('sk-gutter').innerHTML = out;
    $('sk-gutter').scrollTop = $('sk-code').scrollTop;
  }

  /** (Re)starts the preview with the current code. */
  run() {
    clearTimeout(this.timer);
    const k = this.sketch;
    if (!k) return;
    const s = findSurface(this.mstore.doc, this.mstore.ui.selectedId);
    const size = s ? canvasSize(s, undefined, 480) : { w: 480, h: 300 };
    if (!this.host || this.size.w !== size.w || this.size.h !== size.h) {
      if (this.host) this.host.dispose();
      this.size = size;
      this.act = makeActivity(size.w, size.h);
      this.host = new SketchHost(size.w, size.h);
      this.host.onError = () => this.showError();
      const cv = $('sk-preview');
      cv.width = size.w;
      cv.height = size.h;
    }
    this.host.load(k.code);
    this.showError();
  }

  showError() {
    const err = this.host && this.host.error;
    const el = $('sk-error');
    el.hidden = !err;
    this.errLine = err ? err.line : 0;
    if (err) el.textContent = `⚠ ${err.line ? `Regel ${err.line}: ` : ''}${err.message}`;
    this.gutter();
  }

  tick() {
    cancelAnimationFrame(this.loop);
    const step = (now) => {
      if (!this.dialog.open) return;
      this.frame(now);
      this.loop = requestAnimationFrame(step);
    };
    this.loop = requestAnimationFrame(step);
  }

  frame(now) {
    const host = this.host;
    if (!host) return;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    const act = this.act;
    for (let i = 0; i < act.data.length; i++) act.data[i] *= Math.exp(-dt * 8);
    if (this.press) paintCircle(act, this.press.x, this.press.y, Math.min(this.size.w, this.size.h) * 0.07);
    act.refresh();
    const hub = this.hub;
    const sound = hub && hub.sound && hub.sound.on ? hub.sound.state : demoSound(now / 1000);
    host.frame({ dt, taps: this.taps.splice(0), pointers: this.press ? [this.press] : [], activity: act, sound });
    const g = $('sk-preview').getContext('2d');
    if (host.bitmap) g.drawImage(host.bitmap, 0, 0, this.size.w, this.size.h);
    if (!$('sk-error').hidden !== !!host.error) this.showError();
  }

  stop() {
    cancelAnimationFrame(this.loop);
    clearTimeout(this.timer);
    if (this.host) this.host.dispose();
    this.host = null;
    this.size = null;
    this.last = 0;
  }
}
