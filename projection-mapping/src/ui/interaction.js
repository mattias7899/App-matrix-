/**
 * interaction.js — mouse and keyboard handling on the projection view.
 *
 * Mouse
 *   drag an anchor ............ move it (snaps to projector pixels); hold Shift for 5× finer
 *   right-click an anchor ..... release it (back to the predicted position, not used)
 *   double-click (unplaced) ... accept its predicted position
 *   camera mode (V) ........... drag = orbit, Shift/right-drag = pan, wheel = zoom
 *   pick mode (P) ............. click a model vertex to add it as an anchor
 * Keyboard: see SHORTCUTS below (also listed in the side panel).
 * Only active in the 3D calibrator mode (the 2D mapper has mapperInteraction.js). While the
 * interface and anchors are hidden (H) the mouse edits nothing — you would be editing blind.
 */

import { orbit, pan, dolly, distanceTo } from '../calibration/cameraNav.js';

export const SHORTCUTS = [
  ['Pijltjestoetsen', 'Geselecteerd anker 1 px verschuiven'],
  ['Shift + pijl', '10 px verschuiven'],
  ['Tab / Shift+Tab', 'Volgend / vorig anker'],
  ['1 … 9', 'Anker kiezen op nummer'],
  ['Enter', 'Voorspelde positie als plaatsing accepteren'],
  ['Delete / Backspace', 'Anker loslaten'],
  ['Shift + slepen', 'Fijn slepen (1/5 snelheid)'],
  ['Rechtermuisklik', 'Anker loslaten'],
  ['H', 'Interface en ankers verbergen / tonen'],
  ['F', 'Fullscreen (Beamer Mode) aan/uit'],
  ['V', 'Camera vrij bewegen (grove uitlijning)'],
  ['P', 'Ankers kiezen op eigen model'],
  ['R', 'Kalibratie nu berekenen'],
  ['B', 'Blackout: hele beeld zwart aan/uit'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Ongedaan maken / opnieuw'],
  ['Ctrl+S', 'Kalibratie opslaan (localStorage)'],
  ['Esc', 'Selectie / modus opheffen'],
];

const HIT_RADIUS_CSS = 18;

export class Interaction {
  /**
   * @param {object} deps
   * @param {HTMLCanvasElement} deps.surface   overlay canvas that receives pointer events
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions
   * @param {() => Map<string, number[]>} deps.getProjected
   * @param {import('../render/sceneRenderer.js').SceneRenderer} deps.renderer
   * @param {import('../model/modelRuntime.js').ModelRuntime} deps.runtime
   * @param {() => void} deps.toggleBeamer
   * @param {() => void} [deps.toggleBlackout]
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.drag = null;
    this.nav = null;
    const s = this.surface;
    s.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    s.addEventListener('pointermove', (e) => this.onPointerMove(e));
    s.addEventListener('pointerup', (e) => this.onPointerUp(e));
    s.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    s.addEventListener('pointerleave', () => this.active && this.store.ui.hoverId && this.store.updateUi({ hoverId: null }));
    s.addEventListener('contextmenu', (e) => this.onContextMenu(e));
    s.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    s.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  get active() {
    return this.store.ui.mode !== '2d';
  }

  /* ------------------------------------------------------------------ coordinates */

  /** Pointer position in projector pixels (continuous). */
  toProjector(e) {
    const rect = this.surface.getBoundingClientRect();
    const { width, height } = this.store.doc.projector;
    return [((e.clientX - rect.left) * width) / rect.width, ((e.clientY - rect.top) * height) / rect.height];
  }

  pxPerCss() {
    const rect = this.surface.getBoundingClientRect();
    return this.store.doc.projector.width / Math.max(rect.width, 1);
  }

  /** Current on-screen position of an anchor (placed uv or predicted). */
  anchorPosition(a, projected) {
    if (a.placed && a.uv) return a.uv;
    const p = projected.get(a.id);
    return p && p[2] > 0 ? p : null;
  }

  hitTest(uv) {
    const { doc, ui } = this.store;
    const projected = this.getProjected();
    const radius = HIT_RADIUS_CSS * this.pxPerCss();
    let best = null;
    let bestD = radius;
    for (const a of doc.anchors) {
      if (a.hidden || (!a.placed && !doc.display.showUnplaced && a.id !== ui.selectedId)) continue;
      const p = this.anchorPosition(a, projected);
      if (!p) continue;
      // Selected anchor wins ties so overlapping anchors stay controllable.
      const d = Math.hypot(p[0] - uv[0], p[1] - uv[1]) - (a.id === ui.selectedId ? 2 * this.pxPerCss() : 0);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  /* ------------------------------------------------------------------ pointer */

  onPointerDown(e) {
    const { ui } = this.store;
    if (!this.active || ui.uiHidden) return;
    const uv = this.toProjector(e);
    if (ui.navMode) {
      this.nav = { last: [e.clientX, e.clientY], mode: e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'orbit' };
      this.surface.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    if (ui.pickMode) {
      const mesh = this.runtime.current;
      if (!mesh) return;
      const projected = this.projectMesh(mesh);
      const idx = this.renderer.pickVertex(uv[0], uv[1], 25 * this.pxPerCss(), projected);
      if (idx >= 0) this.actions.addVertexAnchor(idx);
      return;
    }
    const hit = this.hitTest(uv);
    if (!hit) {
      this.actions.select(null);
      return;
    }
    const start = this.anchorPosition(hit, this.getProjected());
    this.actions.beginDrag(hit.id);
    this.drag = { id: hit.id, pointer: uv, anchor: start.slice(0, 2), fine: e.shiftKey };
    this.surface.setPointerCapture(e.pointerId);
    this.surface.classList.add('dragging');
    e.preventDefault();
  }

  onPointerMove(e) {
    if (!this.active) return;
    const uv = this.toProjector(e);
    if (this.drag) {
      const d = this.drag;
      const a = this.store.doc.anchors.find((x) => x.id === d.id);
      if (e.shiftKey !== d.fine && a && a.uv) {
        // Re-base when Shift is pressed/released mid-drag so the anchor does not jump.
        d.pointer = uv;
        d.anchor = a.uv.slice();
        d.fine = e.shiftKey;
      }
      const f = d.fine ? 0.2 : 1;
      this.actions.dragTo(d.id, [d.anchor[0] + (uv[0] - d.pointer[0]) * f, d.anchor[1] + (uv[1] - d.pointer[1]) * f]);
      return;
    }
    if (this.nav) {
      this.navigate(e);
      return;
    }
    const { ui } = this.store;
    if (ui.navMode || ui.pickMode || ui.uiHidden) return;
    const hit = this.hitTest(uv);
    const id = hit ? hit.id : null;
    if (id !== ui.hoverId) this.store.updateUi({ hoverId: id });
    this.surface.style.cursor = hit ? 'grab' : '';
  }

  onPointerUp(e) {
    if (this.drag) {
      this.drag = null;
      this.surface.classList.remove('dragging');
      this.actions.endDrag();
    }
    if (this.nav) this.nav = null;
    if (this.surface.hasPointerCapture?.(e.pointerId)) this.surface.releasePointerCapture(e.pointerId);
  }

  onContextMenu(e) {
    if (!this.active) return;
    e.preventDefault();
    if (this.store.ui.navMode || this.store.ui.uiHidden) return;
    const hit = this.hitTest(this.toProjector(e));
    if (hit) {
      this.actions.select(hit.id);
      this.actions.unplace(hit.id);
    }
  }

  onDoubleClick(e) {
    if (!this.active || this.store.ui.navMode || this.store.ui.pickMode || this.store.ui.uiHidden) return;
    const hit = this.hitTest(this.toProjector(e));
    if (hit && !hit.placed) this.actions.placeAtPrediction(hit.id);
  }

  onWheel(e) {
    if (!this.active || !this.store.ui.navMode || this.store.ui.uiHidden) return;
    e.preventDefault();
    const target = this.target();
    const factor = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 200) * 0.0015);
    this.actions.setCamera(dolly(this.store.doc.camera, target, factor));
  }

  navigate(e) {
    const dx = e.clientX - this.nav.last[0];
    const dy = e.clientY - this.nav.last[1];
    this.nav.last = [e.clientX, e.clientY];
    const cam = this.store.doc.camera;
    const target = this.target();
    if (this.nav.mode === 'orbit') {
      this.actions.setCamera(orbit(cam, target, -dx * 0.005, -dy * 0.005));
    } else {
      // pan so the model follows the cursor: metres per screen pixel at the target distance
      const mPerPx = (distanceTo(cam, target) / cam.fx) * this.pxPerCss();
      this.actions.setCamera(pan(cam, dx * mPerPx, dy * mPerPx));
    }
  }

  target() {
    const b = this.runtime.current ? this.runtime.current.bounds : { min: [0, 0, 0], max: [0, 0, 0] };
    return [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2);
  }

  projectMesh(mesh) {
    const cam = this.renderer.camera;
    cam.updateMatrixWorld(true);
    return mesh.vertices.map((v) => {
      const [u, w] = cam.projectToPixels(v);
      const view = cam.matrixWorldInverse.elements;
      const depth = -(view[2] * v[0] + view[6] * v[1] + view[10] * v[2] + view[14]);
      return [u, w, depth];
    });
  }

  /* ------------------------------------------------------------------ keyboard */

  onKeyDown(e) {
    if (!this.active) return;
    const t = e.target;
    const tag = (t && t.tagName) || '';
    // Form fields keep their own keys (typing, arrow keys in selects and sliders …).
    const typing =
      tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !['checkbox', 'button', 'color', 'file'].includes(t.type));
    // Inside the panels Tab / Enter / Space keep their normal meaning (keyboard navigation).
    const inControls = !!(t && typeof t.closest === 'function' && t.closest('#panel, #floating'));
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const { ui } = this.store;

    if (mod && (key === 'z' || key === 'Z') && !typing) {
      e.preventDefault();
      if (e.shiftKey) this.actions.redo();
      else this.actions.undo();
      return;
    }
    if (mod && (key === 'y' || key === 'Y') && !typing) {
      e.preventDefault();
      this.actions.redo();
      return;
    }
    if (mod && (key === 's' || key === 'S')) {
      e.preventDefault();
      this.actions.saveLocal();
      return;
    }
    if (typing || mod || e.altKey) return;

    const step = e.shiftKey ? 10 : 1;
    const sel = ui.selectedId;
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!sel) return;
        e.preventDefault();
        const du = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
        const dv = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
        this.actions.nudge(sel, du, dv);
        return;
      }
      case 'Tab':
        if (inControls) return;
        e.preventDefault();
        this.actions.selectRelative(e.shiftKey ? -1 : 1);
        return;
      case 'Enter':
        if (sel && !inControls) {
          e.preventDefault();
          this.actions.placeAtPrediction(sel);
        }
        return;
      case 'Delete':
      case 'Backspace':
        if (sel) {
          e.preventDefault();
          this.actions.unplace(sel);
        }
        return;
      case 'Escape':
        if (ui.navMode) this.actions.toggleNavMode(false);
        else if (ui.pickMode) this.actions.togglePickMode(false);
        else this.actions.select(null);
        return;
      default:
        break;
    }
    switch (key.toLowerCase()) {
      case 'h':
        this.actions.toggleUi();
        return;
      case 'f':
        this.toggleBeamer();
        return;
      case 'v':
        this.actions.toggleNavMode();
        return;
      case 'p':
        this.actions.togglePickMode();
        return;
      case 'r':
        this.actions.solveNow();
        return;
      case 'b':
        if (this.toggleBlackout) this.toggleBlackout();
        return;
      default:
        if (/^[1-9]$/.test(key)) this.actions.selectByLabel(key);
    }
  }
}
