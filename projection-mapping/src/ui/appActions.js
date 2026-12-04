/**
 * appActions.js — the few things that concern the whole app rather than one mode:
 * switching between the 2D video mapper and the 3D Blender calibrator, the H key (interface and
 * control points hidden) and the toolbar buttons that act on "the active mode" (undo / redo,
 * save / load).
 *
 * The mode lives in the UI state of the main (3D) store: store.ui.mode = '2d' | '3d'.
 * Both documents are kept and autosaved all the time, whichever mode is shown.
 */

import { writeMode } from '../storage/persistence.js';

export const MODES = Object.freeze({
  '2d': { label: '2D Video Mapper', short: '2D' },
  '3d': { label: '3D Blender Calibrator', short: '3D' },
});

/**
 * @param {object} deps
 * @param {ReturnType<import('../core/store.js').createStore>} deps.store   3D document + app UI
 * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D document + its UI
 * @param {ReturnType<import('./actions.js').createActions>} deps.actions   3D actions
 * @param {ReturnType<import('./mapperActions.js').createMapperActions>} deps.mapper  2D actions
 * @param {import('../mapper/mediaLibrary.js').MediaLibrary} deps.media
 */
export function createAppActions({ store, mstore, actions, mapper, media }) {
  const is2d = () => store.ui.mode === '2d';
  const active = () => (is2d() ? mapper : actions);

  return {
    get mode() {
      return store.ui.mode;
    },
    is2d,

    /** Shows the other mode. Videos only play while the 2D mapper is shown. */
    setMode(mode) {
      if (!(mode in MODES) || mode === store.ui.mode) return;
      const patch = { mode, hoverId: null };
      if (mode === '2d') {
        // camera / pick modes of the calibrator would otherwise linger invisibly
        patch.navMode = false;
        patch.pickMode = false;
      }
      store.updateUi(patch);
      mstore.updateUi({ hoverSurfaceId: null, hoverPoint: null, snapTarget: null });
      media.setActive(mode === '2d');
      writeMode(mode);
    },
    toggleMode() {
      this.setMode(is2d() ? '3d' : '2d');
    },

    /** H: interface and all control points (anchors, handles, outlines) hidden — in both modes. */
    toggleUi() {
      store.updateUi({ uiHidden: !store.ui.uiHidden });
    },

    /** B: the projected picture completely black (handles stay unless H) — in both modes. */
    toggleBlackout(force) {
      const on = typeof force === 'boolean' ? force : !store.ui.blackout;
      if (on !== store.ui.blackout) store.updateUi({ blackout: on });
    },
    /** The full-frame focus chart (sharpness, keystone, overscan) — in both modes. */
    toggleFocusChart(force) {
      const on = typeof force === 'boolean' ? force : !store.ui.focusChart;
      if (on !== store.ui.focusChart) store.updateUi({ focusChart: on });
    },

    undo: () => active().undo(),
    redo: () => active().redo(),
    canUndo: () => (is2d() ? mstore.canUndo() : store.canUndo()),
    canRedo: () => (is2d() ? mstore.canRedo() : store.canRedo()),
    saveLocal: () => active().saveLocal(),
    loadLocal: () => active().loadLocal(),
  };
}
