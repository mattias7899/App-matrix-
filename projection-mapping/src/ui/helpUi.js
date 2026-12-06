/**
 * helpUi.js — guidance in the interface:
 *
 *   tutorial card    bottom-left of the stage (draggable): the current step, its progress,
 *                    buttons that do the step for you, ◀ Vorige / Overslaan / Volgende ▶;
 *                    – makes it a small pill, ✕ or 🎓 switches it off (and on again)
 *   highlights       a pulsing outline on the controls the step is about (side panel, or the
 *                    floating panel in Beamer Mode)
 *   ring             a pulsing ring on the projection at the point to drag next; hidden with H
 *                    like every other aid, so it is never in the final projection
 *   welcome window   on the first visit: 2D or 3D, with or without the tutorial
 *   help window (?)  tutorial on/off and its steps, panel explanations on/off, the work flow,
 *                    every shortcut and answers to frequent problems
 *
 * It watches the stores to learn what the user does (help/tutorial.js decides when a step is
 * done) and remembers the help state in localStorage.
 */

import {
  normalizeHelp,
  latchDone,
  tutorialView,
  goNext,
  goPrev,
  goTo,
  markDone,
  restartTutorial,
  finishTutorial,
  setTutorialOn,
  stepsOf,
  cornerSurface,
  AUTO_ADVANCE_MS,
} from '../help/tutorial.js';
import { WORKFLOW, FAQ, GLOBAL_SHORTCUTS } from '../help/helpContent.js';
import { SHORTCUTS } from './interaction.js';
import { SHORTCUTS_2D } from './mapperInteraction.js';
import { MODES } from './appActions.js';
import { readHelp, writeHelp } from '../storage/persistence.js';
import { setText, setHtml, esc } from './dom.js';

const $ = (id) => document.getElementById(id);

export class HelpUi {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store   3D document + app UI
   * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D document + its UI
   * @param {ReturnType<import('./appActions.js').createAppActions>} deps.app
   * @param {ReturnType<import('./mapperActions.js').createMapperActions>} deps.mapper
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions  3D actions
   * @param {import('./beamerMode.js').BeamerMode} deps.beamer
   * @param {ReturnType<import('./mapperExport.js').createMapperExport>} deps.exporter
   * @param {import('./projectsUi.js').ProjectsUi} deps.projects
   * @param {() => Map<string, number[]>} deps.getProjected  predicted anchor positions (3D)
   * @param {() => void} deps.requestFrame
   * @param {Function} deps.toast
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.help = normalizeHelp(readHelp());
    this.events = new Set(); // what happened this session ('projector', 'nudge2d' …)
    this.moved = new Map(); // 2D surface id → indices of the points the user moved
    this.advanceTimer = 0;
    this.highlighted = [];
    this.highlightKey = '';
    this.stepKey = '';
    this.watch();
    this.bind();
    this.enableDragging();
  }

  /* ================================================================== state */

  setHelp(help) {
    this.help = help;
    writeHelp(help);
    this.requestFrame();
  }

  get mode() {
    return this.store.ui.mode;
  }

  /** The start tips (toasts) are only useful without welcome window and tutorial. */
  showStartTips() {
    return this.help.welcomeSeen && !this.help.tutorial.on;
  }

  emit(event) {
    if (this.events.has(event)) return;
    this.events.add(event);
    this.requestFrame();
  }

  /** Wraps methods of an object so that calling them records an event. */
  track(obj, names, event) {
    for (const name of names) {
      const orig = obj && obj[name];
      if (typeof orig !== 'function') continue;
      obj[name] = (...args) => {
        this.emit(event);
        return orig.apply(obj, args);
      };
    }
  }

  /** Learns from the stores what the user does. */
  watch() {
    const { store, mstore } = this;
    const projectorKey = () => `${store.doc.projector.width}x${store.doc.projector.height}`;
    let projector = projectorKey();
    let model = JSON.stringify(store.doc.model);
    let hidden = store.ui.uiHidden;
    let focus = store.ui.focusChart;
    store.subscribe((state, ch) => {
      if (ch.doc) {
        // loading, opening a project or undo is not something the user set up by hand
        const byHand = !['undo', 'redo', 'replace'].includes(ch.reason);
        if (ch.reason === 'nudge') this.emit('nudge3d');
        const p = projectorKey();
        if (p !== projector) {
          projector = p;
          if (byHand) this.emit('projector');
        }
        const mdl = JSON.stringify(store.doc.model);
        if (mdl !== model) {
          model = mdl;
          if (byHand) this.emit('object3d');
        }
      }
      if (ch.ui) {
        if (store.ui.uiHidden && !hidden) this.emit('hidden');
        hidden = store.ui.uiHidden;
        if (store.ui.focusChart && !focus) this.emit('focusChart');
        focus = store.ui.focusChart;
      }
    });
    mstore.subscribe((state, ch) => {
      if (!ch.doc || (ch.reason !== 'drag' && ch.reason !== 'nudge')) return;
      const { selectedId, selectedPoint } = mstore.ui;
      if (selectedId && selectedPoint !== null && selectedPoint !== undefined) {
        let set = this.moved.get(selectedId);
        if (!set) this.moved.set(selectedId, (set = new Set()));
        set.add(selectedPoint);
      }
      if (ch.reason === 'nudge') this.emit('nudge2d');
    });
    // things that leave no trace in the documents
    this.track(this.exporter, ['exportTemplate', 'exportAfterEffects', 'exportBlender'], 'export2d');
    this.track(this.actions, ['exportBlender'], 'export3d');
    $('proj-detect').addEventListener('click', () => this.emit('projector'));
  }

  context() {
    const { store, mstore } = this;
    let projected = null;
    return {
      mode: store.ui.mode,
      ui: store.ui,
      doc3d: store.doc,
      doc2d: mstore.doc,
      mui: mstore.ui,
      events: this.events,
      moved: this.moved,
      project: this.projects ? this.projects.info() : { named: false },
      predict: (id) => {
        if (!projected) projected = this.getProjected();
        return projected.get(id) || null;
      },
    };
  }

  /* ================================================================== bindings */

  bind() {
    const on = (id, fn, event = 'click') => $(id).addEventListener(event, fn);

    // tutorial on / off (side panel, floating panel, card)
    on('btn-tutorial', () => this.toggleTutorial());
    on('fp-tutorial', () => this.toggleTutorial());
    on('tut-close', () => this.setTutorial(false));
    on('tut-min', () => this.setMinimized(true));
    on('tut-pill', () => this.setMinimized(false));
    on('tut-prev', () => this.setHelp(goPrev(this.help, this.mode)));
    on('tut-next', () => this.next());
    on('tut-actions', (e) => {
      const b = e.target.closest('button[data-tut-act]');
      if (b) this.runAction(b.dataset.tutAct);
    });

    // help window
    on('btn-help', () => this.openHelp());
    on('fp-help', () => this.openHelp());
    on('help-tut-toggle', () => {
      this.toggleTutorial();
      this.renderHelp();
    });
    on('help-tut-restart', () => {
      this.restart();
      $('help').close();
    });
    on('help-hints', (e) => this.setHelp({ ...this.help, hints: e.target.checked }), 'change');
    on('help-steps', (e) => {
      const b = e.target.closest('button[data-step]');
      if (!b) return;
      const h = goTo(this.help, this.mode, b.dataset.step);
      this.setHelp({ ...h, tutorial: { ...h.tutorial, on: true, minimized: false } });
      $('help').close();
    });
    for (const d of document.querySelectorAll('dialog')) {
      d.addEventListener('click', (e) => {
        if (e.target.closest('[data-close]')) d.close();
        else if (e.target === d) d.close(); // click on the backdrop
      });
    }

    // welcome window
    for (const b of document.querySelectorAll('[data-welcome-mode]')) b.addEventListener('click', () => this.finishWelcome(b.dataset.welcomeMode));
    on('welcome-skip', () => {
      $('welcome-tutorial').checked = false;
      this.finishWelcome(null);
    });
    // Esc closes the window: keep the choice of the checkbox, stay in the current mode
    $('welcome').addEventListener('close', () => {
      if (!this.help.welcomeSeen) this.finishWelcome(null);
    });
    $('welcome').addEventListener('click', (e) => e.target === $('welcome') && e.stopImmediatePropagation(), true);

    // keys: ? / F1 = help. While a window is open nothing behind it reacts to keys.
    document.addEventListener('keydown', (e) => {
      if (document.querySelector('dialog[open]')) {
        e.stopPropagation(); // the window keeps its own keys (Esc closes it)
        return;
      }
      const t = e.target;
      const tag = (t && t.tagName) || '';
      const typing = tag === 'TEXTAREA' || (tag === 'INPUT' && !['checkbox', 'button', 'color', 'file', 'range'].includes(t.type));
      if (e.key === 'F1' || (e.key === '?' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        e.stopPropagation();
        this.openHelp();
      }
    });
  }

  /** Drag the card by its title bar; it stays inside the stage. */
  enableDragging() {
    const card = $('tutorial');
    const head = $('tut-head');
    let start = null;
    head.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const rect = card.getBoundingClientRect();
      const parent = card.offsetParent.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: rect.left - parent.left, top: rect.top - parent.top };
      head.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    head.addEventListener('pointermove', (e) => {
      if (!start) return;
      const parent = card.offsetParent;
      const left = Math.max(0, Math.min(parent.clientWidth - card.offsetWidth, start.left + e.clientX - start.x));
      const top = Math.max(0, Math.min(parent.clientHeight - card.offsetHeight, start.top + e.clientY - start.y));
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
      card.style.bottom = 'auto';
      card.style.right = 'auto';
      this.dragged = true; // from now on the card stays where the user put it
    });
    const end = (e) => {
      start = null;
      if (head.hasPointerCapture(e.pointerId)) head.releasePointerCapture(e.pointerId);
    };
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  }

  /* ================================================================== tutorial actions */

  toggleTutorial() {
    this.setTutorial(!this.help.tutorial.on);
  }

  setTutorial(on) {
    if (on === this.help.tutorial.on) return;
    this.setHelp(setTutorialOn(this.help, on, this.mode));
    if (!on) this.toast('Tutorial uit — zet hem weer aan met 🎓 (bovenaan of in het zwevende paneel).');
  }

  setMinimized(minimized) {
    this.setHelp({ ...this.help, tutorial: { ...this.help.tutorial, minimized } });
  }

  restart() {
    this.events.clear();
    this.moved.clear();
    this.setHelp(restartTutorial(this.help, this.mode));
  }

  next() {
    const mode = this.mode;
    const steps = stepsOf(mode);
    const step = steps.find((s) => s.id === this.help.tutorial.step[mode]) || steps[0];
    if (step.final) {
      this.setHelp(finishTutorial(this.help, mode));
      this.toast('Tutorial afgerond. Opnieuw doen? Open de hulp met ? of zet hem aan met 🎓.', { kind: 'ok' });
      return;
    }
    this.setHelp(goNext(this.help, mode));
  }

  /** Moves on a moment after the current step was done, so the ✓ can be seen. */
  scheduleAdvance(mode, id) {
    clearTimeout(this.advanceTimer);
    this.advanceTimer = setTimeout(() => {
      const t = this.help.tutorial;
      if (!t.on || this.mode !== mode || t.step[mode] !== id) return;
      this.setHelp(goNext(this.help, mode));
    }, AUTO_ADVANCE_MS);
  }

  /** The buttons on the card ("do it for me"). */
  runAction(id) {
    const { app, mapper, actions } = this;
    const mode = this.mode;
    switch (id) {
      case 'confirm': {
        const stepId = this.help.tutorial.step[mode];
        this.setHelp(markDone(this.help, mode, stepId));
        this.scheduleAdvance(mode, stepId);
        break;
      }
      case 'detect':
        $('proj-detect').click();
        break;
      case 'focusChart':
        app.toggleFocusChart();
        break;
      case 'beamer':
        this.beamer.toggle();
        break;
      case 'addQuad':
        mapper.addQuad();
        break;
      case 'addGrid':
        mapper.addGrid(3, 3);
        break;
      case 'addMask':
        mapper.addMask();
        break;
      case 'upload': {
        const s = cornerSurface(this.context());
        if (s) mapper.selectSurface(s.id, null);
        $('m-media-file').click();
        break;
      }
      case 'checker': {
        let s = cornerSurface(this.context());
        if (!s) mapper.addQuad();
        else mapper.selectSurface(s.id, null);
        mapper.setSource('pattern:checker');
        break;
      }
      case 'interactive': {
        const s = cornerSurface(this.context());
        if (!s) mapper.addQuad();
        else mapper.selectSurface(s.id, null);
        mapper.setSource('app:water');
        break;
      }
      case 'hide':
        app.toggleUi();
        break;
      case 'projects':
        if (this.projects) this.projects.open();
        break;
      case 'template':
        this.exporter.exportTemplate();
        break;
      case 'solve':
        actions.solveNow();
        break;
      case 'export3d':
        actions.exportBlender();
        break;
      case 'restart':
        this.restart();
        break;
      default:
        break;
    }
  }

  /* ================================================================== welcome */

  /** Shows the welcome window on the first visit. @returns {boolean} shown */
  maybeWelcome() {
    if (this.help.welcomeSeen) return false;
    $('welcome-tutorial').checked = this.help.tutorial.on;
    $('welcome').showModal();
    $('welcome-2d').focus();
    return true;
  }

  finishWelcome(mode) {
    if (mode) this.app.setMode(mode);
    const withTutorial = $('welcome-tutorial').checked;
    const h = setTutorialOn({ ...this.help, welcomeSeen: true }, withTutorial, this.mode);
    this.setHelp(h);
    if ($('welcome').open) $('welcome').close();
    if (!withTutorial) this.toast('Zonder tutorial verder. Hulp en sneltoetsen vind je onder ? — de tutorial staat onder 🎓.', { timeout: 7000 });
  }

  /* ================================================================== help window */

  openHelp() {
    const d = $('help');
    if (d.open) return;
    this.renderHelp();
    d.showModal();
  }

  renderHelp() {
    const mode = this.mode;
    const t = this.help.tutorial;
    setText($('help-title'), `Hulp — ${MODES[mode].label}`);
    setText($('help-tut-toggle'), t.on ? '🎓 Tutorial uitzetten' : '🎓 Tutorial aanzetten');
    $('help-tut-toggle').classList.toggle('primary', !t.on);
    setText($('help-tut-restart'), `↺ Tutorial ${MODES[mode].short} opnieuw beginnen`);
    const done = new Set(t.done[mode]);
    setHtml(
      $('help-steps'),
      stepsOf(mode)
        .map((s, i) => {
          const cls = [done.has(s.id) ? 'done' : '', t.on && t.step[mode] === s.id ? 'current' : ''].filter(Boolean).join(' ');
          return `<li class="${cls}"><button type="button" data-step="${esc(s.id)}">${done.has(s.id) ? '✓' : `${i + 1}.`} ${esc(s.title)}${s.optional ? ' <small>(optioneel)</small>' : ''}</button></li>`;
        })
        .join(''),
    );
    $('help-hints').checked = this.help.hints;
    setHtml($('help-workflow'), WORKFLOW[mode].map((x) => `<li>${x}</li>`).join(''));
    const keys = [...(mode === '2d' ? SHORTCUTS_2D : SHORTCUTS)];
    for (const k of GLOBAL_SHORTCUTS) if (!keys.some(([key]) => key === k[0])) keys.push(k);
    setHtml($('help-keys'), keys.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join(''));
    setHtml(
      $('help-faq'),
      FAQ.filter((f) => !f.mode || f.mode === mode)
        .map((f) => `<details><summary>${esc(f.q)}</summary><p>${f.a}</p></details>`)
        .join(''),
    );
  }

  /* ================================================================== render (each changed frame) */

  render() {
    const mode = this.mode;
    document.body.classList.toggle('no-hints', !this.help.hints);
    this.renderToggles();
    const t = this.help.tutorial;
    const card = $('tutorial');
    const pill = $('tut-pill');
    const ring = $('tut-ring');
    if (!t.on || !this.help.welcomeSeen) {
      card.hidden = true;
      pill.hidden = true;
      ring.hidden = true;
      this.setHighlights([], '');
      clearTimeout(this.advanceTimer);
      return;
    }
    const ctx = this.context();
    const { help, newlyDone } = latchDone(this.help, mode, ctx);
    if (help !== this.help) {
      this.help = help;
      writeHelp(help);
    }
    const view = tutorialView(this.help, mode, ctx);
    if (newlyDone.includes(view.step.id)) this.scheduleAdvance(mode, view.step.id);

    card.hidden = t.minimized;
    pill.hidden = !t.minimized;
    const step = view.step;
    const stepKey = `${mode}|${step.id}`;
    const stepChanged = stepKey !== this.stepKey;
    this.stepKey = stepKey;

    setText($('tut-pill-text'), `Stap ${view.index + 1}/${view.total} · ${step.title}`);
    if (!t.minimized) {
      setText($('tut-mode'), MODES[mode].short);
      setText($('tut-count'), `Stap ${view.index + 1} van ${view.total}`);
      const pct = `${Math.round((view.doneCount / view.total) * 100)}%`;
      if ($('tut-bar').style.width !== pct) $('tut-bar').style.width = pct;
      setHtml($('tut-title'), `${esc(step.title)}${step.optional ? '<span class="opt">optioneel</span>' : ''}`);
      setHtml($('tut-body'), view.body);
      setHtml($('tut-status'), this.statusHtml(view));
      const buttons = (view.done ? [] : view.actions).map((a) => `<button type="button" data-tut-act="${esc(a.id)}">${esc(a.label)}</button>`);
      if (step.final) buttons.push(...view.actions.map((a) => `<button type="button" data-tut-act="${esc(a.id)}">${esc(a.label)}</button>`));
      if (step.confirm && !view.done) buttons.push(`<button type="button" class="confirm" data-tut-act="confirm">${esc(step.confirm)}</button>`);
      setHtml($('tut-actions'), [...new Set(buttons)].join(''));
      $('tut-prev').disabled = view.index === 0;
      const next = $('tut-next');
      const ready = step.manual || view.done;
      setText(next, step.final ? 'Afsluiten ✓' : ready ? 'Volgende ▶' : 'Overslaan ▶');
      next.classList.toggle('primary', ready);
      next.title = ready ? '' : 'Deze stap overslaan';
      if (stepChanged) card.querySelector('.tut-scroll').scrollTop = 0;
    }

    const beamer = !!this.store.ui.beamer;
    const targets = t.minimized ? [] : (beamer ? step.beamerTarget : step.target) || [];
    this.setHighlights(targets, `${stepKey}|${beamer}|${t.minimized}`, stepChanged && !beamer);

    const p = view.ring;
    if (p && !t.minimized) {
      const { width: W, height: H } = this.store.doc.projector;
      ring.style.left = `${(p[0] / W) * 100}%`;
      ring.style.top = `${(p[1] / H) * 100}%`;
      ring.hidden = false;
    } else {
      ring.hidden = true;
    }
    if (!t.minimized) this.placeCard(this.obstacles(view, ctx));
  }

  /** What the card must leave free: the point to drag now (the ring) and the other handles. */
  obstacles(view, ctx) {
    const points = [];
    if (this.mode === '2d') {
      const s = cornerSurface(ctx);
      if (s) for (const i of [0, s.cols - 1, (s.rows - 1) * s.cols, s.rows * s.cols - 1]) points.push(s.points[i]);
    } else {
      const a = this.store.doc.anchors.find((x) => x.id === this.store.ui.selectedId);
      const uv = a && (a.placed ? a.uv : ctx.predict(a.id));
      if (uv && (a.placed || uv[2] > 0)) points.push(uv);
    }
    return { target: view.ring || null, points };
  }

  /**
   * Docks the card in the corner of the stage where it is least in the way: bottom-left (the
   * default), bottom-right, top-left or top-right. Covering the point to drag now weighs most;
   * the floating panel is never covered. Only while the user has not moved the card by hand,
   * and only when its current place covers something (so it does not jump around).
   */
  placeCard({ target, points }) {
    const card = $('tutorial');
    const stage = card.offsetParent;
    if (this.dragged || card.hidden || !stage || (!target && !points.length)) return;
    const frame = $('frame').getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const { width: W, height: H } = this.store.doc.projector;
    const toStage = ([x, y]) => [frame.left - sr.left + (x / W) * frame.width, frame.top - sr.top + (y / H) * frame.height];
    const goal = target && toStage(target);
    const pts = points.map(toStage);
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    const MARGIN = 16;
    const PAD = 30; // a handle this close to the card is hard to grab
    const fl = $('floating').getBoundingClientRect();
    const panel = fl.width && fl.height ? { l: fl.left - sr.left - 8, t: fl.top - sr.top - 8, r: fl.right - sr.left + 8, b: fl.bottom - sr.top + 8 } : null;
    const cost = (right, top) => {
      const l = right ? sr.width - MARGIN - w : MARGIN;
      const t = top ? MARGIN : sr.height - MARGIN - h;
      const r = l + w;
      const b = t + h;
      if (panel && l < panel.r && r > panel.l && t < panel.b && b > panel.t) return Infinity;
      const hit = ([x, y], pad) => x > l - pad && x < r + pad && y > t - pad && y < b + pad;
      let c = goal ? (hit(goal, 0) ? 100 : hit(goal, PAD) ? 10 : 0) : 0;
      for (const p of pts) c += hit(p, 0) ? 2 : hit(p, PAD) ? 1 : 0;
      return c;
    };
    const cl = card.classList;
    const here = cost(cl.contains('dock-right'), cl.contains('dock-top'));
    if (here === 0) return;
    let best = null;
    for (const [right, top] of [[false, false], [true, false], [false, true], [true, true]]) {
      const c = cost(right, top);
      const rank = c + (top ? 0.5 : 0) + (right ? 0.25 : 0); // equal: bottom-left, then bottom-right
      if (!best || rank < best.rank) best = { right, top, c, rank };
    }
    if (best.c < here) {
      cl.toggle('dock-right', best.right);
      cl.toggle('dock-top', best.top);
    }
  }

  statusHtml(view) {
    const parts = [];
    if (view.done && !view.step.manual) parts.push('<div class="tut-ok">✓ Gelukt!</div>');
    else if (view.progress) {
      const { n, of, text } = view.progress;
      const pct = Math.round((Math.min(n, of) / Math.max(1, of)) * 100);
      parts.push(`<div>${esc(text)}</div><div class="tut-progress"><div style="width:${pct}%"></div></div>`);
    }
    if (view.detail) parts.push(`<div class="tut-detail">${esc(view.detail)}</div>`);
    return parts.join('');
  }

  setHighlights(selectors, key, scroll = false) {
    if (key === this.highlightKey) return;
    this.highlightKey = key;
    for (const el of this.highlighted) el.classList.remove('tut-target');
    this.highlighted = [];
    for (const sel of selectors) {
      for (const el of document.querySelectorAll(sel)) {
        el.classList.add('tut-target');
        this.highlighted.push(el);
      }
    }
    if (scroll) {
      const first = this.highlighted.find((el) => el.offsetParent !== null);
      if (first) first.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  renderToggles() {
    const on = !!this.help.tutorial.on;
    for (const b of [$('btn-tutorial'), $('fp-tutorial')]) {
      if (b.getAttribute('aria-pressed') !== String(on)) b.setAttribute('aria-pressed', String(on));
    }
    setText($('btn-tutorial'), on ? '🎓 Tutorial: aan' : '🎓 Tutorial: uit');
    $('fp-tutorial').title = on ? 'Tutorial uitzetten' : 'Tutorial aanzetten';
  }
}
