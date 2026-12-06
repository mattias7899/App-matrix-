/**
 * mapperPanel.js — the controls of the 2D video mapper, in the side panel AND in the floating
 * panel of Beamer Mode, plus the mode tabs at the top of both panels.
 *
 * The controls are plain HTML (index.html) marked with data attributes, so one control type can
 * appear in both panels and is bound and rendered in one place:
 *
 *   data-mode-tab="2d|3d"      mode tab                       data-app="undo|redo|save|exit|beamer"
 *   data-m-act="<name>"        button → ACTIONS[name]         data-m-nudge="dx,dy"  (Shift+klik ×10)
 *   data-m-prop="<key>"        surface setting (opacity, feather, color, interpolation, visible, locked)
 *   data-m-source              picture source <select>        data-m-file="add|relink|import"
 *   data-m-grid="cols|rows"    grid density                   data-m-crop="x|y|w|h"  (percent)
 *   data-m-disp="<key>"        display option                 data-m-select="surface"  surface picker
 *   data-m-out="<key>"         value read-out next to a slider
 *   data-m-when="color|content|mask"  only shown for a plain colour / a picture surface / a mask
 *
 * As in panel.js, bind() only calls actions and render() only reflects state, touching the DOM
 * only where something changed.
 */

import { PATTERNS, MAX_GRID, surfaceKind } from '../mapper/surfaces.js';
import { APPS, KINDS, findApp } from '../interactive/catalog.js';
import { InteractivePanel } from './interactivePanel.js';
import { warpOf } from '../mapper/warp.js';
import { MEDIA_ACCEPT } from '../mapper/mediaLibrary.js';
import { SHORTCUTS_2D } from './mapperInteraction.js';
import { MODES } from './appActions.js';
import { savedMappingInfo } from '../storage/persistence.js';
import { setValue, setChecked, setText, setHtml, esc } from './dom.js';

const $ = (id) => document.getElementById(id);
const CORNER_NAMES = ['linksboven', 'rechtsboven', 'linksonder', 'rechtsonder'];

/** Readable name of point i of a surface: corners by position, inner points by row / column. */
export function pointName(s, i) {
  const r = Math.floor(i / s.cols);
  const c = i % s.cols;
  const corner = [0, s.cols - 1, (s.rows - 1) * s.cols, s.rows * s.cols - 1].indexOf(i);
  if (corner >= 0) return `hoek ${CORNER_NAMES[corner]}`;
  return `rij ${r + 1}, kolom ${c + 1}`;
}

export function sourceValue(s) {
  if (s.source === 'media' && s.mediaId) return `media:${s.mediaId}`;
  if (s.source === 'interactive') return `app:${s.app}`;
  if (s.source === 'color') return 'color';
  return `pattern:${s.pattern}`;
}

export function sourceLabel(s, doc) {
  if (s.mask) return 'masker (zwart)';
  if (s.source === 'media') {
    const m = doc.media.find((x) => x.id === s.mediaId);
    return m ? `${m.kind === 'video' ? '▶' : '▣'} ${m.name}` : 'media ontbreekt';
  }
  if (s.source === 'color') return `kleur ${s.color}`;
  if (s.source === 'interactive') {
    const app = findApp(s.app);
    return app ? `${app.icon} ${app.name}` : s.app;
  }
  const p = PATTERNS.find((x) => x.id === s.pattern);
  return p ? p.name : s.pattern;
}

export class MapperPanel {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store   3D store (app UI: mode, beamer, H)
   * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D store
   * @param {ReturnType<import('./mapperActions.js').createMapperActions>} deps.mapper
   * @param {ReturnType<import('./actions.js').createActions>} deps.actions   3D actions (project JSON)
   * @param {ReturnType<import('./appActions.js').createAppActions>} deps.app
   * @param {import('../mapper/mediaLibrary.js').MediaLibrary} deps.media
   * @param {import('./beamerMode.js').BeamerMode} deps.beamer
   * @param {ReturnType<import('./mapperExport.js').createMapperExport>} deps.exporter
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.roots = [$('panel'), $('floating')];
    this.listKey = '';
    this.rows = new Map();
    this.sourceKey = null; // options of the picture-source dropdowns not built yet
    this.surfaceOptionsKey = null;
    this.bind();
    this.interactive = new InteractivePanel({ mstore: this.mstore, mapper: this.mapper, hub: this.hub, openSensors: (k) => this.sensorDialog && this.sensorDialog.open(k) });
    $('m-shortcuts').innerHTML = SHORTCUTS_2D.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('');
    const info = savedMappingInfo();
    if (info) this.mstore.updateUi({ savedAt: info.savedAt });
  }

  /** All elements matching a selector in both panels. */
  all(selector) {
    return this.roots.flatMap((r) => [...r.querySelectorAll(selector)]);
  }

  /* ================================================================== bindings */

  bind() {
    const { mapper: m, mstore, app } = this;
    const selected = () => mstore.doc.surfaces.find((s) => s.id === mstore.ui.selectedId) || null;
    const ACTIONS = {
      addQuad: () => m.addQuad(),
      addGrid: () => m.addGrid(3, 3),
      addMask: () => m.addMask(),
      duplicate: () => m.duplicate(),
      bringForward: () => m.bringForward(),
      sendBackward: () => m.sendBackward(),
      remove: () => m.remove(),
      prevSurface: () => m.selectRelativeSurface(-1),
      nextSurface: () => m.selectRelativeSurface(1),
      prevPoint: () => m.selectRelativePoint(-1),
      nextPoint: () => m.selectRelativePoint(1),
      selectWhole: () => m.selectWhole(),
      flipX: () => m.flip('x'),
      flipY: () => m.flip('y'),
      rotate: () => m.rotate(),
      flatten: () => m.flatten(),
      fitFrame: () => m.fitFrame(),
      resetCrop: () => m.resetCrop(),
      togglePlay: () => m.togglePlay(),
      togglePlayMode: () => m.togglePlayMode(),
      restartApp: () => {
        const s = selected();
        if (s && this.engine) this.engine.restart(s.id);
      },
      openSensors: () => this.sensorDialog && this.sensorDialog.open('camera'),
      restartVideos: () => m.restartVideos(),
      toggleMute: () => m.toggleMute(),
      toggleDiagonals: () => m.setDisplay({ showDiagonals: !mstore.doc.display.showDiagonals }),
      save: () => m.saveLocal(),
      load: () => m.loadLocal(),
      download: () => this.actions.downloadJson(),
      exportTemplate: () => this.exporter.exportTemplate(),
      exportAfterEffects: () => this.exporter.exportAfterEffects(),
      exportBlender: () => this.exporter.exportBlender(),
      reset: () => {
        if (window.confirm('Alle 2D-vlakken verwijderen en met één nieuw vlak beginnen?\n(Ctrl+Z maakt dit ongedaan.)')) m.reset();
      },
    };
    const APP = {
      undo: () => app.undo(),
      redo: () => app.redo(),
      save: () => app.saveLocal(),
      exit: () => this.beamer.exit(),
      beamer: () => this.beamer.toggle(),
    };

    for (const file of this.all('input[type="file"][data-m-file="add"], input[type="file"][data-m-file="relink"]')) file.accept = MEDIA_ACCEPT;

    for (const root of this.roots) {
      root.addEventListener('click', (e) => {
        const t = e.target;
        const tab = t.closest('[data-mode-tab]');
        if (tab) {
          app.setMode(tab.dataset.modeTab);
          return;
        }
        const appBtn = t.closest('button[data-app]');
        if (appBtn && APP[appBtn.dataset.app]) {
          APP[appBtn.dataset.app]();
          return;
        }
        const nudge = t.closest('button[data-m-nudge]');
        if (nudge) {
          const k = e.shiftKey ? 10 : 1;
          const [dx, dy] = nudge.dataset.mNudge.split(',').map(Number);
          m.nudge(dx * k, dy * k);
          return;
        }
        const act = t.closest('button[data-m-act]');
        if (act && ACTIONS[act.dataset.mAct]) {
          ACTIONS[act.dataset.mAct]();
          return;
        }
        // surface list: row = select (whole surface), eye / lock buttons
        const row = t.closest('li[data-sid]');
        if (row) {
          const id = row.dataset.sid;
          const sact = t.closest('button[data-sact]');
          if (sact) {
            if (sact.dataset.sact === 'visible') m.toggleVisible(id);
            else if (sact.dataset.sact === 'locked') m.toggleLocked(id);
          } else {
            m.selectSurface(id, null);
          }
        }
      });

      // continuous controls (sliders, colour pickers): live while dragging, one undo step
      root.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.mProp && (t.type === 'range' || t.type === 'color')) {
          m.setProp({ [t.dataset.mProp]: t.type === 'range' ? parseFloat(t.value) : t.value });
        } else if (t.dataset.mDisp && t.type === 'color') {
          m.setDisplay({ [t.dataset.mDisp]: t.value });
        }
      });

      root.addEventListener('change', async (e) => {
        const t = e.target;
        const d = t.dataset;
        if (d.mFile) {
          const file = t.files && t.files[0];
          t.value = '';
          if (!file) return;
          if (d.mFile === 'add') await m.loadMediaFile(file);
          else if (d.mFile === 'relink') await m.relinkMedia(file);
          else if (d.mFile === 'import') await this.actions.importJson(file);
          return;
        }
        if (d.mSource !== undefined) m.setSource(t.value);
        else if (d.mSelect === 'surface') m.selectSurface(t.value || null, null);
        else if (d.mProp && t.type === 'checkbox') m.setProp({ [d.mProp]: t.checked });
        else if (d.mProp && t.tagName === 'SELECT') m.setProp({ [d.mProp]: t.value });
        else if (d.mDisp && t.type === 'checkbox') m.setDisplay({ [d.mDisp]: t.checked });
        else if (d.mGrid) {
          const s = selected();
          const v = parseInt(t.value, 10);
          if (s && Number.isFinite(v)) m.setGridSize(d.mGrid === 'cols' ? v : s.cols, d.mGrid === 'rows' ? v : s.rows);
          this.refreshSoon(); // shows the clamped value even when nothing changed
        } else if (d.mCrop) {
          const v = parseFloat(t.value);
          if (Number.isFinite(v)) m.setCrop({ [d.mCrop]: v });
          this.refreshSoon();
        } else if (t.id === 'm-name') {
          m.rename(t.value);
          this.refreshSoon();
        }
      });
    }

    // The floating panel gives keyboard focus back to the projection like the side panel does
    // (panel.js), so the arrow keys move the selected point again after using a control.
    const fl = $('floating');
    fl.addEventListener('change', (e) => {
      const t = e.target;
      if (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && ['range', 'checkbox', 'color', 'file'].includes(t.type))) t.blur();
    });
    fl.addEventListener('keydown', (e) => {
      const t = e.target;
      if (t.tagName === 'INPUT' && ['number', 'text'].includes(t.type) && (e.key === 'Enter' || e.key === 'Escape')) {
        t.blur();
        e.stopPropagation();
      }
    });

    window.addEventListener('storage', () => {
      const info = savedMappingInfo();
      mstore.updateUi({ savedAt: info ? info.savedAt : null });
    });
  }

  /* ================================================================== render */

  /** Re-renders after the field lost focus (a rejected or clamped input shows the real value). */
  refreshSoon() {
    requestAnimationFrame(() => this.render());
  }

  render() {
    const { store, mstore } = this;
    const mode = store.ui.mode;
    this.renderTabs(mode);
    if (mode !== '2d') return;
    const { doc, ui } = mstore;
    const s = doc.surfaces.find((x) => x.id === ui.selectedId) || null;
    this.renderList(doc, ui);
    this.renderSelected(doc, ui, s);
    this.renderVideo(doc, s);
    this.renderDisplay(doc);
    this.renderSave(ui);
    if (store.ui.beamer && !store.ui.uiHidden) this.renderFloating(doc, ui, s);
  }

  renderTabs(mode) {
    if (this.lastMode === mode) return;
    this.lastMode = mode;
    for (const tab of this.all('[data-mode-tab]')) {
      const on = tab.dataset.modeTab === mode;
      tab.classList.toggle('active', on);
      tab.setAttribute('aria-selected', String(on));
    }
    document.title = `${MODES[mode].label} — Projection Mapping`;
  }

  renderList(doc, ui) {
    const list = $('m-surface-list');
    const order = [...doc.surfaces].reverse(); // top of the list = front layer
    const key = order.map((s) => s.id).join('|');
    if (key !== this.listKey) {
      this.listKey = key;
      this.rows.clear();
      list.innerHTML = '';
      for (const s of order) {
        const li = document.createElement('li');
        li.className = 'surface';
        li.dataset.sid = s.id;
        li.innerHTML =
          '<span class="badge"></span><span class="name"><span class="nm"></span><small></small></span>' +
          '<span class="acts">' +
          '<button type="button" data-sact="visible" title="Zichtbaar / verborgen">👁</button>' +
          '<button type="button" data-sact="locked" title="Vergrendelen (niet meer verplaatsbaar)">🔒</button>' +
          '</span>';
        list.appendChild(li);
        this.rows.set(s.id, {
          li,
          badge: li.querySelector('.badge'),
          nm: li.querySelector('.nm'),
          sub: li.querySelector('small'),
          vis: li.querySelector('[data-sact="visible"]'),
          lock: li.querySelector('[data-sact="locked"]'),
        });
      }
    }
    order.forEach((s, i) => {
      const r = this.rows.get(s.id);
      if (!r) return;
      const warp = warpOf(s);
      const cls = `surface${s.id === ui.selectedId ? ' selected' : ''}${s.visible ? '' : ' is-hidden'}${s.locked ? ' is-locked' : ''}${s.mask ? ' is-mask' : ''}${warp.convex ? '' : ' warn'}`;
      if (r.li.className !== cls) r.li.className = cls;
      setText(r.badge, String(i + 1));
      setText(r.nm, s.name);
      setText(r.sub, `${surfaceKind(s)} · ${sourceLabel(s, doc)}${warp.convex ? '' : ' · ⚠ niet convex'}`);
      r.vis.classList.toggle('off', !s.visible);
      r.lock.classList.toggle('on', s.locked);
    });
    if (ui.selectedId !== this.lastSelected) {
      this.lastSelected = ui.selectedId;
      const r = this.rows.get(ui.selectedId);
      if (r) r.li.scrollIntoView({ block: 'nearest' });
    }
    const none = !doc.surfaces.length;
    $('m-list-empty').hidden = !none;
    const sel = !!ui.selectedId;
    for (const b of this.all('button[data-m-act="duplicate"], button[data-m-act="remove"]')) b.disabled = !sel;
    const idx = doc.surfaces.findIndex((x) => x.id === ui.selectedId);
    for (const b of this.all('button[data-m-act="bringForward"]')) b.disabled = idx < 0 || idx === doc.surfaces.length - 1;
    for (const b of this.all('button[data-m-act="sendBackward"]')) b.disabled = idx <= 0;
  }

  renderSelected(doc, ui, s) {
    $('m-sel-empty').hidden = !!s;
    $('m-sel-body').hidden = !s;
    // controls that need a selected surface (both panels)
    for (const el of this.all('[data-m-prop], [data-m-source], [data-m-grid], [data-m-crop], button[data-m-nudge], [data-m-needs-sel]')) {
      const locked = s && s.locked && (el.matches('button[data-m-nudge]') || el.matches('[data-m-move]'));
      el.disabled = !s || !!locked;
    }
    // the visible / locked toggles stay usable on a locked surface
    for (const el of this.all('[data-m-prop="visible"], [data-m-prop="locked"]')) el.disabled = !s;
    // uploading without a selection makes a new quad; a mask is always black (no picture)
    for (const el of this.all('input[type="file"][data-m-file="add"]')) el.disabled = !!(s && s.mask);
    if (!s) {
      for (const el of this.all('[data-m-when="interactive"]')) el.hidden = true;
      return;
    }

    setValue($('m-name'), s.name);

    const warp = warpOf(s);
    const p = ui.selectedPoint;
    const where =
      p === null || p === undefined
        ? 'Heel vlak geselecteerd — pijltjes verplaatsen alle punten'
        : `Punt ${p + 1} van ${s.points.length} (${pointName(s, p)}): <b>${Math.floor(s.points[p][0])}, ${Math.floor(s.points[p][1])}</b> px`;
    let warn = '';
    if (!warp.convex) warn = '<div class="warn-line">⚠ De hoeken vormen geen bolle vierhoek: het vlak wordt zonder perspectief getekend. Sleep de hoeken terug.</div>';
    else if (warp.mode === 'flat') warn = '<div class="warn-line">⚠ Een rasterpunt ligt voorbij de horizon van het perspectief: het vlak wordt zonder perspectief getekend.</div>';
    const lock = s.locked ? '<div class="warn-line">🔒 Vergrendeld — ontgrendel om te verplaatsen.</div>' : '';
    setHtml($('m-surface-info'), `${esc(surfaceKind(s))} · ${s.points.length} punten · ${warp.mode === 'perspective' ? 'perspectief' : 'vlak (zonder perspectief)'}<br>${where}${warn}${lock}`);

    this.renderSourceSelects(doc, s);
    const mask = !!s.mask;
    const live = s.source === 'interactive' && !mask;
    const when = { color: s.source === 'color' && !mask, content: !mask, mask, interactive: live, picture: !live };
    for (const el of this.all('[data-m-when]')) el.hidden = !when[el.dataset.mWhen];
    // a mask is always black: no picture to choose
    for (const el of this.all('select[data-m-source]')) el.disabled = mask;
    for (const el of this.all('[data-m-prop="mask"]')) setChecked(el, mask);

    for (const el of this.all('[data-m-prop="opacity"]')) setValue(el, s.opacity);
    for (const el of this.all('[data-m-prop="feather"]')) setValue(el, s.feather);
    for (const el of this.all('[data-m-prop="color"]')) setValue(el, s.color);
    for (const el of this.all('[data-m-prop="interpolation"]')) setValue(el, s.interpolation);
    for (const el of this.all('[data-m-prop="visible"]')) setChecked(el, s.visible);
    for (const el of this.all('[data-m-prop="locked"]')) setChecked(el, s.locked);
    for (const el of this.all('[data-m-out="opacity"]')) setText(el, `${Math.round(s.opacity * 100)} %`);
    for (const el of this.all('[data-m-out="feather"]')) setText(el, `${Math.round(s.feather * 100)} %`);
    for (const el of this.all('[data-m-prop="interpolation"]')) el.disabled = s.points.length <= 4;
    for (const el of this.all('input[data-m-grid]')) {
      el.max = String(MAX_GRID);
      setValue(el, el.dataset.mGrid === 'cols' ? s.cols : s.rows);
    }
    const crop = { x: s.crop[0], y: s.crop[1], w: s.crop[2], h: s.crop[3] };
    for (const el of this.all('input[data-m-crop]')) setValue(el, Math.round(crop[el.dataset.mCrop] * 1000) / 10);
    for (const b of this.all('button[data-m-act="flatten"]')) b.disabled = s.points.length <= 4 || s.locked;
    for (const b of this.all('button[data-m-act="fitFrame"]')) b.disabled = s.locked;
    for (const b of this.all('button[data-m-act="flipX"]')) b.classList.toggle('active', s.flipX);
    for (const b of this.all('button[data-m-act="flipY"]')) b.classList.toggle('active', s.flipY);
    for (const b of this.all('button[data-m-act="rotate"]')) setText(b, `⟳ ${s.rotation}°`);

    this.renderMediaInfo(doc, s);
    this.interactive.render(s);
    for (const b of this.all('button[data-m-act="togglePlayMode"]')) {
      b.classList.toggle('active', !!ui.play);
      b.setAttribute('aria-pressed', String(!!ui.play));
    }
  }

  /** The picture-source dropdowns: test patterns, plain colour and the uploaded media. */
  renderSourceSelects(doc, s) {
    const key = doc.media.map((m) => `${m.id}:${m.name}:${m.kind}`).join('|');
    if (key !== this.sourceKey) {
      this.sourceKey = key;
      const pats = PATTERNS.map((p) => `<option value="pattern:${p.id}">${esc(p.name)}</option>`).join('');
      const media = doc.media.map((m) => `<option value="media:${esc(m.id)}">${m.kind === 'video' ? '▶ ' : '▣ '}${esc(m.name)}</option>`).join('');
      const apps = Object.entries(KINDS)
        .map(([kind, label]) => `<optgroup label="Interactief — ${label}">${APPS.filter((a) => a.kind === kind).map((a) => `<option value="app:${a.id}">${a.icon} ${esc(a.name)}</option>`).join('')}</optgroup>`)
        .join('');
      const html =
        apps +
        `<optgroup label="Ingebouwde testbeelden">${pats}</optgroup>` +
        '<optgroup label="Effen"><option value="color">Effen kleur</option></optgroup>' +
        (media ? `<optgroup label="Media (geüpload)">${media}</optgroup>` : '');
      for (const sel of this.all('select[data-m-source]')) sel.innerHTML = html;
    }
    for (const sel of this.all('select[data-m-source]')) {
      if (document.activeElement !== sel) sel.value = sourceValue(s);
    }
  }

  renderMediaInfo(doc, s) {
    const box = $('m-media-info');
    const relink = $('m-relink');
    const meta = s.source === 'media' ? doc.media.find((m) => m.id === s.mediaId) : null;
    if (!meta) {
      box.hidden = true;
      relink.hidden = true;
      return;
    }
    const entry = this.media.get(meta.id);
    const status = entry ? entry.status : 'loading';
    const size = meta.width && meta.height ? `${meta.width} × ${meta.height}` : '';
    const duration = (entry && entry.duration) || meta.duration || 0;
    const what =
      meta.kind === 'video'
        ? `Video ${size}${duration > 0 ? ` · ${duration.toFixed(1)} s` : ''} · herhalen · geluid ${meta.muted === false ? 'aan' : 'uit'}`
        : `Afbeelding ${size}`;
    let line = '';
    if (status === 'loading') line = '<div>Laden…</div>';
    else if (status === 'missing') line = '<div class="warn-line">⚠ Dit bestand staat niet (meer) in deze browser. Kies het opnieuw om het te koppelen.</div>';
    else if (status === 'error') line = `<div class="warn-line">⚠ ${esc(entry.error || 'Kan niet worden afgespeeld.')}</div>`;
    box.hidden = false;
    setHtml(box, `<b>${esc(meta.name)}</b><br>${what}${line}`);
    relink.hidden = !(status === 'missing' || status === 'error');
  }

  renderVideo(doc, s) {
    const st = this.media.status();
    const playing = this.media.playing;
    for (const b of this.all('button[data-m-act="togglePlay"]')) {
      setText(b, b.dataset.short !== undefined ? (playing ? '⏸' : '▶') : playing ? "⏸ Pauzeer alle video's" : "▶ Speel alle video's");
      b.title = playing ? "Alle video's pauzeren (spatie)" : "Alle video's afspelen (spatie)";
    }
    for (const b of this.all('button[data-m-act="restartVideos"]')) b.disabled = !st.videos;
    const meta = s && s.source === 'media' ? doc.media.find((m) => m.id === s.mediaId) : null;
    const isVideo = !!meta && meta.kind === 'video';
    const soundOn = isVideo && meta.muted === false;
    for (const b of this.all('button[data-m-act="toggleMute"]')) {
      b.disabled = !isVideo;
      b.classList.toggle('active', soundOn);
      setText(b, b.dataset.short !== undefined ? (soundOn ? '🔊' : '🔇') : soundOn ? '🔊 Geluid: aan' : '🔇 Geluid: uit');
      b.title = isVideo ? `Geluid van “${meta.name}” ${soundOn ? 'uitzetten' : 'aanzetten'}` : 'Selecteer een vlak met een video';
    }
    let text;
    if (!st.videos) text = "Nog geen video's in gebruik. Kies een vlak en upload een .mp4 of .webm.";
    else text = `${st.videos} ${st.videos === 1 ? 'video' : "video's"} · ${playing ? 'spelen af (herhalen, synchroon gestart)' : 'gepauzeerd'}.`;
    setText($('m-video-status'), text);
  }

  renderDisplay(doc) {
    const d = doc.display;
    for (const el of this.all('[data-m-disp]')) {
      const v = d[el.dataset.mDisp];
      if (el.type === 'checkbox') setChecked(el, v);
      else setValue(el, v);
    }
    for (const b of this.all('button[data-m-act="toggleDiagonals"]')) b.classList.toggle('active', !!d.showDiagonals);
  }

  renderSave(ui) {
    $('m-load').disabled = !ui.savedAt;
    setText(
      $('m-saved-info'),
      ui.savedAt
        ? `Opgeslagen mapping: ${new Date(ui.savedAt).toLocaleString('nl-NL')}. Wijzigingen worden daarnaast automatisch bewaard.`
        : 'Nog geen opgeslagen mapping. Wijzigingen worden wel automatisch bewaard (herladen is veilig).',
    );
    const busy = $('m-busy');
    busy.hidden = !ui.busy;
    setText(busy, ui.busy || '');
    for (const b of this.all('button[data-m-act^="export"]')) b.disabled = !!ui.busy;
  }

  /** Floating panel (Beamer Mode): surface picker, point read-out, undo state. */
  renderFloating(doc, ui, s) {
    const key = doc.surfaces.map((x) => `${x.id}:${x.name}`).join('|');
    const sel = $('fp-surface');
    if (key !== this.surfaceOptionsKey) {
      this.surfaceOptionsKey = key;
      sel.innerHTML =
        '<option value="">— geen vlak —</option>' + [...doc.surfaces].reverse().map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    }
    if (document.activeElement !== sel && sel.value !== (ui.selectedId || '')) sel.value = ui.selectedId || '';

    let html;
    if (!s) {
      html = 'Geen vlak geselecteerd<br><span class="dim">Klik een vlak of druk PageDown</span>';
    } else if (ui.selectedPoint === null || ui.selectedPoint === undefined) {
      html = `<b>${esc(s.name)}</b> · heel vlak<br><span class="dim">${s.locked ? '🔒 vergrendeld' : 'pijlen verplaatsen alle punten'}</span>`;
    } else {
      const [x, y] = s.points[ui.selectedPoint];
      html = `<b>${esc(s.name)}</b> · punt ${ui.selectedPoint + 1}/${s.points.length}<br>${Math.floor(x)}, ${Math.floor(y)} px <span class="dim">${pointName(s, ui.selectedPoint)}</span>`;
    }
    setHtml($('fp-point'), html);
    const st = this.media.status();
    setText($('fp-mstatus'), `${doc.surfaces.length} ${doc.surfaces.length === 1 ? 'vlak' : 'vlakken'}${st.videos ? ` · ${this.media.playing ? '▶' : '⏸'}` : ''}`);
    const fl = $('floating');
    const each = (sel, fn) => fl.querySelectorAll(sel).forEach(fn);
    each('button[data-app="undo"]', (b) => (b.disabled = !this.app.canUndo()));
    each('button[data-app="redo"]', (b) => (b.disabled = !this.app.canRedo()));
    const many = doc.surfaces.length > 1;
    each('button[data-m-act="prevSurface"], button[data-m-act="nextSurface"]', (b) => (b.disabled = !doc.surfaces.length || (!!s && !many)));
    each('button[data-m-act="prevPoint"], button[data-m-act="nextPoint"], button[data-m-act="selectWhole"]', (b) => (b.disabled = !s));
  }
}
