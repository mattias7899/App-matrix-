/**
 * beamerMode.js — fullscreen "Beamer Mode" and screen detection.
 *
 *  - Fullscreen API on the whole page; the side panel is hidden and a small floating panel is
 *    shown instead (H hides/shows it, so only the calibration lines are projected).
 *  - Window Management API (Chromium): lists all screens and can open fullscreen directly on
 *    the beamer, even when the browser window is still on the laptop screen.
 *  - After entering fullscreen the real screen size is compared with the configured beamer
 *    resolution; on a mismatch the app offers to adopt the screen resolution.
 */

export class BeamerMode {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions
   * @param {Function} deps.toast
   */
  constructor({ store, actions, toast }) {
    this.store = store;
    this.actions = actions;
    this.toast = toast;
    this.screens = [];
    this.selectedScreen = null;
    const onChange = () => this.onFullscreenChange();
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
  }

  get supported() {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen);
  }

  get multiScreenSupported() {
    return typeof window.getScreenDetails === 'function';
  }

  get active() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  async toggle() {
    if (this.active) await this.exit();
    else await this.enter();
  }

  async enter() {
    const el = document.documentElement;
    try {
      if (el.requestFullscreen) {
        const opts = { navigationUI: 'hide' };
        if (this.selectedScreen) opts.screen = this.selectedScreen;
        await el.requestFullscreen(opts);
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      } else {
        this.toast('Fullscreen wordt niet ondersteund — gebruik F11 en verberg de interface met H.', { kind: 'warn' });
        this.store.updateUi({ beamer: true });
      }
    } catch (err) {
      this.toast(`Fullscreen mislukt: ${err.message}`, { kind: 'error' });
    }
  }

  async exit() {
    try {
      if (document.exitFullscreen && document.fullscreenElement) await document.exitFullscreen();
      else if (document.webkitExitFullscreen && document.webkitFullscreenElement) document.webkitExitFullscreen();
      else this.store.updateUi({ beamer: false });
    } catch {
      this.store.updateUi({ beamer: false });
    }
  }

  onFullscreenChange() {
    const active = this.active;
    this.store.updateUi({ beamer: active, uiHidden: false });
    if (active) setTimeout(() => this.checkResolution(), 400);
  }

  /** Physical pixel size of the screen this window is on. */
  currentScreenPixels() {
    const dpr = window.devicePixelRatio || 1;
    return { width: Math.round(window.screen.width * dpr), height: Math.round(window.screen.height * dpr) };
  }

  checkResolution() {
    if (!this.active) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.round(window.innerWidth * dpr);
    const h = Math.round(window.innerHeight * dpr);
    const { width, height } = this.store.doc.projector;
    if (Math.abs(w - width) > 1 || Math.abs(h - height) > 1) {
      this.toast(`Dit scherm is ${w} × ${h} px, de ingestelde beamer-resolutie is ${width} × ${height} px.`, {
        kind: 'warn',
        action: { label: 'Overnemen', onClick: () => this.actions.setProjector(w, h) },
      });
    }
  }

  /** Lists screens via the Window Management API (asks the user for permission once). */
  async detectScreens() {
    if (!this.multiScreenSupported) return [];
    const details = await window.getScreenDetails();
    this.screens = details.screens.map((s, i) => ({
      index: i,
      label: s.label || `Scherm ${i + 1}`,
      width: Math.round(s.width * (s.devicePixelRatio || 1)),
      height: Math.round(s.height * (s.devicePixelRatio || 1)),
      isPrimary: s.isPrimary,
      isInternal: s.isInternal,
      screen: s,
    }));
    // Default target: the first external, non-primary screen (usually the beamer).
    const guess = this.screens.find((s) => !s.isPrimary && !s.isInternal) || this.screens.find((s) => !s.isPrimary) || null;
    this.selectedScreen = guess ? guess.screen : null;
    return this.screens;
  }

  selectScreen(index) {
    const s = this.screens.find((x) => x.index === Number(index));
    this.selectedScreen = s ? s.screen : null;
    return s || null;
  }
}
