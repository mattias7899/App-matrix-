/**
 * mapperInteraction.js — mouse and keyboard on the projection view in the 2D video mapper.
 * (The 3D calibrator has its own handler, interaction.js; each one only acts in its own mode.)
 *
 * Mouse
 *   drag a handle ............. move that corner / grid point (snaps to projector pixels and,
 *                               magnetically, onto points of other surfaces and the image corners)
 *   drag inside a surface ..... move the whole surface
 *   Shift + drag .............. 5× finer
 *   click on empty space ...... deselect
 * Nothing is edited with the mouse while the interface is hidden (H) or in play mode (I): then
 * mouse and touch go to the interactive content on the picture (deps.playPointer).
 */

import { warpOf, outlinePolygon, pointInPolygon, snapPx } from '../mapper/warp.js';

export const SHORTCUTS_2D = [
  ['Slepen (hendel)', 'Hoekpunt / rasterpunt verplaatsen'],
  ['Slepen (binnen een vlak)', 'Heel vlak verplaatsen'],
  ['Shift + slepen', 'Fijn slepen (1/5 snelheid)'],
  ['Pijltjestoetsen', 'Geselecteerd punt 1 px (geen punt gekozen: heel vlak)'],
  ['Shift + pijl', '10 px verschuiven'],
  ['Tab / Shift+Tab', 'Volgend / vorig punt'],
  ['1 … 9', 'Punt kiezen op nummer'],
  ['PageDown / PageUp', 'Volgend / vorig vlak'],
  ['Esc', 'Puntselectie opheffen (heel vlak), nogmaals: deselecteren'],
  ['N / G', 'Nieuwe quad / nieuw 3×3-raster'],
  ['M', 'Nieuw masker (zwart vlak bovenop)'],
  ['Ctrl+D', 'Vlak dupliceren'],
  ['Delete / Backspace', 'Vlak verwijderen'],
  ['Spatie', "Alle video's afspelen / pauzeren"],
  ['T', 'Testbeeld op alle vlakken aan/uit'],
  ['S', 'Solo: alleen het geselecteerde vlak projecteren'],
  ['B', 'Blackout: hele beeld zwart aan/uit'],
  ['I', 'Speelmodus: met muis / aanraking spelen met interactieve inhoud'],
  ['H', 'Interface en hendels verbergen / tonen (muis speelt dan mee)'],
  ['F', 'Fullscreen (Beamer Mode) aan/uit'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Ongedaan maken / opnieuw'],
  ['Ctrl+S', 'Mapping opslaan (localStorage)'],
];

const HANDLE_RADIUS_CSS = 14;
const SNAP_RADIUS_CSS = 10;

export class MapperInteraction {
  /**
   * @param {object} deps
   * @param {HTMLCanvasElement} deps.surface  overlay canvas that receives pointer events
   * @param {ReturnType<import('../core/store.js').createStore>} deps.appStore  shared UI (mode, H, beamer)
   * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore    2D document + selection
   * @param {ReturnType<import('./mapperActions.js').createMapperActions>} deps.actions
   * @param {() => void} deps.toggleUi
   * @param {() => void} deps.toggleBeamer
   * @param {() => void} [deps.toggleBlackout]
   * @param {(kind:string, x:number, y:number, id:number) => boolean} [deps.playPointer]
   *        mouse / touch for interactive content (projector px); true when it was taken
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.drag = null;
    const s = this.surface;
    s.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    s.addEventListener('pointermove', (e) => this.onPointerMove(e));
    s.addEventListener('pointerup', (e) => this.onPointerUp(e));
    s.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    s.addEventListener('pointerleave', () => this.active && this.setHover(null, null));
    s.addEventListener('contextmenu', (e) => this.active && e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  get active() {
    return this.appStore.ui.mode === '2d';
  }

  /** Mouse and touch play with the content instead of editing (H or play mode). */
  get playing() {
    return !!(this.appStore.ui.uiHidden || this.mstore.ui.play);
  }

  play(kind, e) {
    if (!this.playPointer) return false;
    const [x, y] = this.toProjector(e);
    return this.playPointer(kind, x, y, e.pointerId);
  }

  /* ------------------------------------------------------------------ coordinates & hits */

  toProjector(e) {
    const rect = this.surface.getBoundingClientRect();
    const { width, height } = this.mstore.doc.projector;
    return [((e.clientX - rect.left) * width) / rect.width, ((e.clientY - rect.top) * height) / rect.height];
  }

  pxPerCss() {
    const rect = this.surface.getBoundingClientRect();
    return this.mstore.doc.projector.width / Math.max(rect.width, 1);
  }

  /** Handle of the selected surface under the pointer → point index, or null. */
  hitHandle(p) {
    const s = this.mstore.doc.surfaces.find((x) => x.id === this.mstore.ui.selectedId);
    if (!s || s.locked) return null;
    let best = null;
    let bestD = HANDLE_RADIUS_CSS * this.pxPerCss();
    s.points.forEach(([x, y], i) => {
      const d = Math.hypot(x - p[0], y - p[1]) - (i === this.mstore.ui.selectedPoint ? 0.5 : 0);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  /** Surface under the pointer: the selected one when inside it, otherwise the top-most. */
  hitSurface(p) {
    const { doc, ui } = this.mstore;
    const inside = (s) => s.visible && pointInPolygon(p, outlinePolygon(warpOf(s), s));
    const sel = doc.surfaces.find((s) => s.id === ui.selectedId);
    if (sel && inside(sel)) return sel;
    for (let i = doc.surfaces.length - 1; i >= 0; i--) if (inside(doc.surfaces[i])) return doc.surfaces[i];
    return null;
  }

  /** Magnetic snapping onto points of other visible surfaces and onto the image corners. */
  snap(p, surfaceId) {
    const { doc } = this.mstore;
    if (!doc.display.snap) return { p, target: null };
    const { width: W, height: H } = doc.projector;
    let best = null;
    let bestD = SNAP_RADIUS_CSS * this.pxPerCss();
    const consider = (q) => {
      const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    };
    for (const s of doc.surfaces) if (s.visible && s.id !== surfaceId) s.points.forEach(consider);
    [[0, 0], [W, 0], [0, H], [W, H]].forEach(consider);
    return best ? { p: best.slice(), target: best.slice() } : { p, target: null };
  }

  setHover(surfaceId, point) {
    const ui = this.mstore.ui;
    if (ui.hoverSurfaceId !== surfaceId || ui.hoverPoint !== point) this.mstore.updateUi({ hoverSurfaceId: surfaceId, hoverPoint: point });
  }

  /* ------------------------------------------------------------------ pointer */

  onPointerDown(e) {
    if (!this.active || e.button !== 0) return;
    if (this.playing) {
      if (this.play('down', e)) {
        this.surface.setPointerCapture(e.pointerId);
        e.preventDefault();
      }
      return;
    }
    const p = this.toProjector(e);
    const handle = this.hitHandle(p);
    const sid = this.mstore.ui.selectedId;
    if (handle !== null) {
      this.actions.selectSurface(sid, handle);
      const s = this.mstore.doc.surfaces.find((x) => x.id === sid);
      this.drag = { kind: 'point', id: sid, index: handle, pointer: p, start: s.points[handle].slice(), fine: e.shiftKey };
    } else {
      const s = this.hitSurface(p);
      if (!s) {
        this.actions.selectSurface(null, null);
        return;
      }
      if (s.id !== sid) this.actions.selectSurface(s.id, null);
      else this.actions.selectWhole();
      if (s.locked) return;
      this.drag = { kind: 'surface', id: s.id, pointer: p, start: s.points.map((q) => q.slice()), fine: e.shiftKey, offset: [0, 0] };
    }
    this.actions.beginDrag(this.drag.id);
    this.surface.setPointerCapture(e.pointerId);
    this.surface.classList.add('dragging');
    e.preventDefault();
  }

  onPointerMove(e) {
    if (!this.active) return;
    if (this.playing && !this.drag) {
      this.play('move', e);
      if (this.surface.style.cursor) this.surface.style.cursor = '';
      return;
    }
    const p = this.toProjector(e);
    const d = this.drag;
    if (d) {
      if (e.shiftKey !== d.fine) {
        // re-base when Shift is pressed / released mid-drag, so nothing jumps
        const s = this.mstore.doc.surfaces.find((x) => x.id === d.id);
        if (s) {
          d.pointer = p;
          if (d.kind === 'point') d.start = s.points[d.index].slice();
          else d.start = s.points.map((q) => q.slice());
        }
        d.fine = e.shiftKey;
      }
      const f = d.fine ? 0.2 : 1;
      const dx = (p[0] - d.pointer[0]) * f;
      const dy = (p[1] - d.pointer[1]) * f;
      if (d.kind === 'point') {
        const raw = [snapPx(d.start[0] + dx), snapPx(d.start[1] + dy)]; // onto a pixel centre
        const { p: pos, target } = this.snap(raw, d.id);
        this.actions.dragPoint(d.id, d.index, pos, target);
      } else {
        this.actions.dragSurface(d.id, d.start, Math.round(dx), Math.round(dy));
      }
      return;
    }
    if (this.appStore.ui.uiHidden) return;
    const handle = this.hitHandle(p);
    const s = handle === null ? this.hitSurface(p) : null;
    this.setHover(handle !== null ? this.mstore.ui.selectedId : s ? s.id : null, handle);
    this.surface.style.cursor = handle !== null ? 'grab' : s && !s.locked ? 'move' : '';
  }

  onPointerUp(e) {
    if (this.active) this.play('up', e);
    if (this.drag) {
      this.drag = null;
      this.surface.classList.remove('dragging');
      this.actions.endDrag();
    }
    if (this.surface.hasPointerCapture?.(e.pointerId)) this.surface.releasePointerCapture(e.pointerId);
  }

  /* ------------------------------------------------------------------ keyboard */

  onKeyDown(e) {
    if (!this.active) return;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    // form fields keep their own keys; inside the panels Tab / Enter / Space keep their meaning
    const typing =
      tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'button', 'color', 'file', 'range'].includes(t.type));
    const inControls = !!(t && typeof t.closest === 'function' && t.closest('#panel, #floating'));
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const a = this.actions;

    if (mod && (key === 'z' || key === 'Z') && !typing) {
      e.preventDefault();
      if (e.shiftKey) a.redo();
      else a.undo();
      return;
    }
    if (mod && (key === 'y' || key === 'Y') && !typing) {
      e.preventDefault();
      a.redo();
      return;
    }
    if (mod && (key === 's' || key === 'S')) {
      e.preventDefault();
      a.saveLocal();
      return;
    }
    if (mod && (key === 'd' || key === 'D') && !typing) {
      e.preventDefault(); // (browser: bookmark)
      a.duplicate();
      return;
    }
    if (typing || mod || e.altKey) return;
    // range sliders keep their arrow keys
    if (tag === 'INPUT' && t.type === 'range' && key.startsWith('Arrow')) return;

    const step = e.shiftKey ? 10 : 1;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!this.mstore.ui.selectedId) return;
        e.preventDefault();
        a.nudge(key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0, key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0);
        return;
      }
      case 'Tab':
        if (inControls) return;
        e.preventDefault();
        a.selectRelativePoint(e.shiftKey ? -1 : 1);
        return;
      case 'PageDown':
      case 'PageUp':
        e.preventDefault();
        a.selectRelativeSurface(key === 'PageDown' ? 1 : -1);
        return;
      case 'Escape':
        if (this.mstore.ui.play) a.togglePlayMode(false);
        else a.deselect();
        return;
      case 'Delete':
      case 'Backspace':
        if (inControls) return;
        e.preventDefault();
        a.remove();
        return;
      case ' ':
        if (inControls) return;
        e.preventDefault();
        a.togglePlay();
        return;
      default:
        break;
    }
    switch (key.toLowerCase()) {
      case 'h':
        this.toggleUi();
        return;
      case 'i':
        a.togglePlayMode();
        return;
      case 'f':
        this.toggleBeamer();
        return;
      case 'n':
        a.addQuad();
        return;
      case 'g':
        a.addGrid(3, 3);
        return;
      case 'm':
        a.addMask();
        return;
      case 't':
        a.toggleTestAll();
        return;
      case 's':
        a.toggleSolo();
        return;
      case 'b':
        if (this.toggleBlackout) this.toggleBlackout();
        return;
      default:
        if (/^[1-9]$/.test(key)) a.selectPointByNumber(Number(key));
    }
  }
}
