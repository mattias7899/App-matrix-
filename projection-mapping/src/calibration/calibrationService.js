/**
 * calibrationService.js — connects the calibration engine to the app state.
 *
 *  - watches the placed anchors; whenever they change (and auto-solve is on) it re-solves:
 *      while dragging : a 'fast' warm-started solve once per animation frame (real-time wireframe)
 *      otherwise      : a 'full' multi-start solve (debounced)
 *  - writes the resulting camera + a solution summary into the document (not undoable: it is
 *    derived data that is recomputed from the anchors).
 */

import { calibrate, MIN_POINTS_POSE, MIN_POINTS_INTRINSICS } from './solver.js';
import { activeAnchors } from '../core/anchors.js';

export class CalibrationService {
  /** @param {ReturnType<import('../core/store.js').createStore>} store */
  constructor(store) {
    this.store = store;
    this.bridge = null;
    this.lastKey = null;
    this.lastQuality = null;
    this.frame = 0;
    this.timer = 0;
    store.subscribe((state, changes) => this.onChange(state, changes));
  }

  /** @param {import('./opencvBridge.js').OpenCvBridge} bridge */
  setBridge(bridge) {
    this.bridge = bridge;
    this.lastKey = null;
    this.schedule('full');
  }

  get ready() {
    return !!this.bridge;
  }

  /** Everything the solution depends on, as a string. */
  inputKey(doc) {
    const anchors = activeAnchors(doc.anchors).map((a) => [a.id, a.position, a.uv]);
    const { focalMode, throwRatio, principalPoint, pnpMethod } = doc.solver;
    return JSON.stringify([anchors, doc.projector, focalMode, focalMode === 'fixed' ? throwRatio : 0, principalPoint, pnpMethod]);
  }

  isStale(doc) {
    return !!doc.solution && doc.solution.key !== this.inputKey(doc);
  }

  onChange(state, changes) {
    const { doc, ui } = state;
    if (!this.bridge || !doc.solver.autoSolve || ui.navMode) return;
    if (changes.ui && !ui.dragging && this.lastQuality === 'fast') {
      this.schedule('full');
      return;
    }
    if (!changes.doc || changes.reason === 'solve') return;
    if (this.inputKey(doc) === this.lastKey) return;
    this.schedule(ui.dragging ? 'fast' : 'full');
  }

  schedule(quality) {
    if (quality === 'fast') {
      if (this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.solveNow('fast');
      });
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.solveNow('full'), 40);
  }

  /**
   * Runs the solver on the current document.
   * @param {'fast'|'full'} quality
   * @returns {object|null} the solver result
   */
  solveNow(quality = 'full') {
    const { store } = this;
    const doc = store.doc;
    const key = this.inputKey(doc);
    this.lastKey = key;
    this.lastQuality = quality;
    if (!this.bridge) {
      store.updateUi({ solveStatus: { kind: 'info', text: 'Wachten op OpenCV.js…' } });
      return null;
    }
    const active = activeAnchors(doc.anchors);
    if (active.length < MIN_POINTS_POSE) {
      if (doc.solution) store.updateDoc((d) => void (d.solution = null), { history: 'none', reason: 'solve' });
      store.updateUi({
        solveStatus: { kind: 'info', text: `Plaats nog ${MIN_POINTS_POSE - active.length} anker(s) voor een eerste oplossing (minimaal ${MIN_POINTS_POSE}, ${MIN_POINTS_INTRINSICS}+ voor FOV/lens shift).` },
      });
      return null;
    }

    const res = calibrate(this.bridge, {
      objectPoints: active.map((a) => a.position),
      imagePoints: active.map((a) => a.uv),
      imageSize: doc.projector,
      options: {
        focalMode: doc.solver.focalMode,
        fixedFocalPx: doc.solver.throwRatio * doc.projector.width,
        principalPoint: doc.solver.principalPoint,
        pnpMethod: doc.solver.pnpMethod,
      },
      previous: doc.camera,
      quality,
    });

    if (!res.ok) {
      const text =
        res.reason === 'collinear'
          ? 'De geplaatste ankers liggen op één lijn — kies punten verspreid over het object.'
          : 'Geen oplossing gevonden. Controleer of de ankers bij de juiste hoekpunten staan.';
      store.updateUi({ solveStatus: { kind: 'error', text } });
      return res;
    }

    store.updateDoc(
      (d) => {
        d.camera = res.camera;
        d.solution = {
          key,
          quality,
          rms: res.rms,
          maxError: res.maxError,
          mode: res.mode,
          free: res.free,
          stdDev: res.stdDev,
          warnings: res.warnings,
          poseSource: res.stats.poseSource,
          count: active.length,
          errors: Object.fromEntries(active.map((a, i) => [a.id, res.errors[i]])),
          solvedAt: new Date().toISOString(),
          ms: res.stats.ms,
        };
      },
      { history: 'none', reason: 'solve' },
    );
    store.updateUi({ solveStatus: null });
    return res;
  }
}
