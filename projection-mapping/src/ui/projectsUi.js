/**
 * projectsUi.js — the project manager (📁 at the top of the side panel).
 *
 * The working state — the 2D mapping and the 3D calibration — always belongs to one project,
 * "the current project", and is saved into it automatically: shortly after every change and when
 * the page is closed, with a small picture of the projection. In the project window the user
 * names it, starts a new one, opens, copies, downloads (.json) and deletes projects, or imports a
 * .json file as a new project. Opening a project also switches to the mode it was saved in.
 *
 * An uploaded 3D model is kept per project in IndexedDB under 'project:<id>' (model/modelStore.js);
 * images and videos stay in the shared media store and every project's media are kept.
 */

import { createProjectStore, cleanName, describeProject, fileNameOf } from '../storage/projects.js';
import { createDefaultDoc } from '../core/defaults.js';
import { createDefaultMapperDoc, rescaleMapperDoc } from '../mapper/surfaces.js';
import { serializeCalibration, parseCalibrationJson, downloadText } from '../storage/persistence.js';
import { storeModelFileAs, loadModelFileFrom, deleteModelFileAt } from '../model/modelStore.js';
import { setText, setHtml, setValue, esc } from './dom.js';

const $ = (id) => document.getElementById(id);
const SAVE_DELAY_MS = 800;
const THUMB_EVERY_MS = 20000;
const THUMB_WIDTH = 192;

export const modelKeyOf = (id) => `project:${id}`;

const when = (iso) => new Date(iso).toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' });

export class ProjectsUi {
  /**
   * @param {object} deps
   * @param {ReturnType<import('../core/store.js').createStore>} deps.store   3D document + app UI
   * @param {ReturnType<import('../core/store.js').createStore>} deps.mstore  2D document + its UI
   * @param {ReturnType<import('./appActions.js').createAppActions>} deps.app
   * @param {import('../model/modelRuntime.js').ModelRuntime} deps.runtime
   * @param {import('../render/sceneRenderer.js').SceneRenderer} deps.renderer        3D view
   * @param {import('../render/mapperRenderer.js').MapperRenderer} deps.mapperRenderer  2D view
   * @param {Function} deps.toast
   * @param {() => void} deps.requestFrame
   * @param {ReturnType<typeof createProjectStore>} [deps.projects]
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.projects = deps.projects || createProjectStore();
    this.saveTimer = 0;
    this.pending = false;
    this.lastThumbAt = 0;
    this.modelStored = ''; // `${projectId}|${fileKey}` of the model last copied into a project
    this.applying = false; // documents being replaced by opening a project: not a change
    this.nameId = null; // the project whose name the name field shows (see commitName)
    this.error = '';
    this.renderKey = '';
    this.ensureCurrent();
    this.watch();
    this.bind();
  }

  /* ================================================================== current project */

  /** There is always a current project; the first time, the working state becomes "Project 1". */
  ensureCurrent() {
    this.cur = this.projects.current();
    if (this.cur) return;
    try {
      this.projects.create({ name: this.projects.uniqueName(), doc: this.store.doc, mapper: this.mstore.doc, mode: this.store.ui.mode });
    } catch (err) {
      console.warn('[projects]', err); // storage blocked or full: the app keeps working without projects
      this.error = err.message;
    }
    this.cur = this.projects.current();
  }

  refresh() {
    this.cur = this.projects.current();
  }

  /** The current project for the header and the tutorial. */
  info() {
    const c = this.cur;
    return c ? { id: c.id, name: c.name, named: c.named, updatedAt: c.updatedAt } : { id: null, name: 'Project', named: false, updatedAt: null };
  }

  /** Media ids of every stored project (kept by the media garbage collector). */
  mediaIds() {
    return this.projects.mediaIds();
  }

  /* ================================================================== automatic saving */

  watch() {
    const changed = (state, ch) => {
      if (ch.doc && !this.applying) this.scheduleSave();
    };
    this.store.subscribe(changed);
    this.mstore.subscribe(changed);
    // a project opens in the mode it was last used in
    let mode = this.store.ui.mode;
    this.store.subscribe(() => {
      if (this.store.ui.mode === mode) return;
      mode = this.store.ui.mode;
      if (!this.applying) this.scheduleSave();
    });
    const flush = () => this.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
    // another tab changed the projects
    window.addEventListener('storage', (e) => {
      if (e.key && !e.key.startsWith('pmc.project')) return;
      this.refresh();
      if ($('projects').open) this.renderDialog();
      this.requestFrame();
    });
  }

  scheduleSave() {
    this.pending = true;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), SAVE_DELAY_MS);
  }

  /** Saves pending changes right away (closing the page, switching projects). */
  flush() {
    if (this.pending) this.saveNow({ thumb: 'none' });
  }

  /**
   * Writes the working state into the current project.
   * @param {{thumb?: 'auto'|'force'|'none'}} [o]  a new picture: every 20 s at most ('auto')
   */
  saveNow({ thumb = 'auto' } = {}) {
    clearTimeout(this.saveTimer);
    const cur = this.cur;
    if (!cur) {
      this.pending = false;
      return;
    }
    let pic;
    if (thumb === 'force' || (thumb === 'auto' && Date.now() - this.lastThumbAt > THUMB_EVERY_MS)) {
      pic = this.makeThumb() || undefined;
      if (pic) this.lastThumbAt = Date.now();
    }
    try {
      this.projects.save(cur.id, { doc: this.store.doc, mapper: this.mstore.doc, mode: this.store.ui.mode, thumb: pic, modelKey: this.syncModel(cur.id) });
      this.pending = false;
      if (this.error) {
        this.error = '';
        this.requestFrame();
      }
    } catch (err) {
      if (err.message !== this.error) this.toast(err.message, { kind: 'error', timeout: 12000 });
      this.error = err.message;
    }
    this.refresh();
    this.requestFrame();
  }

  /**
   * Keeps a copy of the uploaded model with the project (once per model and project).
   * @returns {string|undefined} its key, or undefined to keep what the project has
   */
  syncModel(id) {
    const file = this.runtime.file;
    const custom = this.store.doc.model.custom;
    if (!file || !custom || file.name !== custom.name) return undefined;
    const tag = `${id}|${this.runtime.fileKey}`;
    if (this.modelStored !== tag) {
      this.modelStored = tag;
      storeModelFileAs(modelKeyOf(id), file).catch(() => {});
    }
    return modelKeyOf(id);
  }

  /** Small JPEG of what the current mode shows (the 2D mapping without the T / S aids). */
  makeThumb() {
    const { width: W, height: H } = this.store.doc.projector;
    const w = THUMB_WIDTH;
    const h = Math.max(1, Math.round((w * H) / W));
    try {
      let canvas;
      if (this.store.ui.mode === '2d') {
        this.mapperRenderer.sync(this.mstore.doc);
        canvas = this.mapperRenderer.renderImage(w, h);
        this.requestFrame(); // the next frame shows the aids again
      } else {
        if (this.renderer.contextLost) return null;
        canvas = this.renderer.snapshot(w, h);
      }
      return canvas.toDataURL('image/jpeg', 0.72);
    } catch (err) {
      console.warn('[projects] thumbnail failed', err);
      return null;
    }
  }

  /* ================================================================== window */

  bind() {
    $('btn-projects').addEventListener('click', () => this.open());
    const input = $('proj-name');
    input.addEventListener('change', () => this.commitName());
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.commitName({ confirm: true });
      input.select();
    });
    $('projects').addEventListener('close', () => this.commitName());
    $('proj-new').addEventListener('click', () => this.newProject());
    $('proj-saveas').addEventListener('click', () => this.saveAsCopy());
    $('proj-download').addEventListener('click', () => this.cur && this.download(this.cur.id));
    $('proj-import').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) this.importFile(file);
    });
    $('proj-list').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-pact]');
      const li = e.target.closest('li[data-pid]');
      if (!b || !li) return;
      const id = li.dataset.pid;
      const act = b.dataset.pact;
      if (act === 'open') this.openProject(id);
      else if (act === 'duplicate') this.duplicate(id);
      else if (act === 'download') this.download(id);
      else if (act === 'remove') this.remove(id);
    });
  }

  /** Opens the project window (an unnamed project invites a name right away). */
  open() {
    const d = $('projects');
    if (d.open) return;
    this.saveNow({ thumb: 'force' });
    this.renderDialog();
    d.showModal();
    const input = $('proj-name');
    if (this.cur && !this.cur.named) {
      input.focus();
      input.select();
    }
  }

  close() {
    if ($('projects').open) $('projects').close();
  }

  /** Renames the current project from the name field. confirm: Enter also accepts the given name. */
  commitName({ confirm = false } = {}) {
    const cur = this.cur;
    const input = $('proj-name');
    // The field belongs to the project it was filled in for: opening another project closes the
    // window, and that must not give the opened project the previous one's name.
    if (!cur || cur.id !== this.nameId) return;
    const name = cleanName(input.value);
    if (!name) {
      input.value = cur.name;
      return;
    }
    if (name === cur.name && (cur.named || !confirm)) return;
    try {
      this.projects.rename(cur.id, name);
    } catch (err) {
      this.toast(err.message, { kind: 'error' });
      return;
    }
    this.refresh();
    if ($('projects').open) this.renderDialog();
    this.requestFrame();
    this.toast(`Project heet nu “${name}”.`, { kind: 'ok', timeout: 3000 });
  }

  renderDialog() {
    this.refresh();
    const cur = this.cur;
    const input = $('proj-name');
    const id = cur ? cur.id : null;
    if (id !== this.nameId) input.value = cur ? cur.name : ''; // another project: its own name, even while typing
    else setValue(input, cur ? cur.name : '');
    this.nameId = id;
    input.disabled = !cur;
    for (const id of ['proj-saveas', 'proj-download']) $(id).disabled = !cur;
    setText(
      $('proj-info'),
      cur
        ? `Wordt automatisch bewaard (laatst ${when(cur.updatedAt)}). ${cur.named ? '' : 'Typ een naam en druk Enter.'}`
        : `Projecten kunnen in deze browser niet worden bewaard: ${this.error || 'de opslag is geblokkeerd'}.`,
    );
    const list = this.projects.list();
    setHtml($('proj-list'), list.length ? list.map((m) => this.itemHtml(m, cur)).join('') : '<li class="proj-empty">Nog geen projecten.</li>');
  }

  itemHtml(m, cur) {
    const isCur = !!cur && m.id === cur.id;
    const thumb = m.hasThumb ? this.projects.thumb(m.id) : null;
    return (
      `<li data-pid="${esc(m.id)}"${isCur ? ' class="current"' : ''}>` +
      `<div class="proj-thumb">${thumb ? `<img src="${esc(thumb)}" alt="">` : 'geen voorbeeld'}</div>` +
      `<div class="proj-info"><b title="${esc(m.name)}">${esc(m.name)}</b>${isCur ? '<em>geopend — je werkt hierin</em>' : ''}` +
      `<small>${esc(describeProject(m))}</small><small>gewijzigd ${esc(when(m.updatedAt))}</small></div>` +
      '<div class="proj-acts">' +
      (isCur ? '' : '<button type="button" class="primary" data-pact="open">Openen</button>') +
      '<button type="button" data-pact="duplicate" title="Kopie maken (blijft gesloten)">⧉</button>' +
      '<button type="button" data-pact="download" title="Download als .json (back-up, ook voor een andere computer)">⬇</button>' +
      '<button type="button" data-pact="remove" title="Verwijderen">🗑</button>' +
      '</div></li>'
    );
  }

  /** Header: name of the current project and whether everything is saved. */
  render() {
    const c = this.cur;
    const name = c ? c.name : 'Geen project';
    const state = this.error ? 'error' : this.pending ? 'pending' : 'saved';
    const key = `${name}|${state}|${c ? c.updatedAt : ''}`;
    if (key === this.renderKey) return;
    this.renderKey = key;
    setText($('project-name'), name);
    $('btn-projects').title = `Project “${name}” — naam geven, nieuw, openen, kopie, back-up`;
    const el = $('project-saved');
    setText(el, state === 'error' ? '⚠ niet bewaard' : state === 'pending' ? '● bewaren…' : '✓ bewaard');
    el.classList.toggle('pending', state !== 'saved');
    el.title =
      state === 'error' ? this.error : c ? `Alles wordt automatisch in “${name}” bewaard (laatst ${when(c.updatedAt)}).` : 'Projecten zijn niet beschikbaar.';
  }

  /* ================================================================== project actions */

  /**
   * Puts a project's documents (and model) in the app: no undo back into the previous project.
   * @param {{meta:object, doc:object, mapper:object|null, modelKey:string|null}} p
   */
  async applyProject({ meta, doc, mapper, modelKey }, { keepOpen = false } = {}) {
    const { store, mstore, runtime } = this;
    // the model first, so the first frame of the project shows its own object
    const custom = doc.model.custom;
    let modelMissing = false;
    if (custom) {
      const file = await loadModelFileFrom(modelKey || modelKeyOf(meta.id));
      try {
        if (!file) throw new Error('missing');
        await runtime.loadFile(file);
        this.modelStored = `${meta.id}|${runtime.fileKey}`;
      } catch {
        runtime.clear();
        modelMissing = doc.model.kind === 'custom';
      }
    } else {
      runtime.clear();
    }
    const m = mapper || createDefaultMapperDoc(doc.projector);
    rescaleMapperDoc(m, doc.projector.width, doc.projector.height);
    clearTimeout(this.saveTimer);
    this.applying = true;
    try {
      this.projects.setCurrent(meta.id);
      this.refresh();
      store.replaceDoc(doc, { history: false });
      store.resetHistory();
      mstore.replaceDoc(m, { history: false });
      mstore.resetHistory();
      const top = m.surfaces.length ? m.surfaces[m.surfaces.length - 1].id : null;
      mstore.updateUi({ selectedId: top, selectedPoint: null, hoverSurfaceId: null, hoverPoint: null, snapTarget: null, testAll: false, solo: false });
      store.updateUi({ selectedId: null, hoverId: null, navMode: false, pickMode: false });
      this.app.setMode(meta.mode);
    } finally {
      this.applying = false;
    }
    this.pending = false;
    this.lastThumbAt = 0;
    if (modelMissing) {
      this.toast(`Het 3D-model “${custom.name}” van dit project staat niet in deze browser — upload het opnieuw (ankers en kalibratie blijven behouden).`, {
        kind: 'warn',
        timeout: 12000,
      });
    }
    if (keepOpen) this.renderDialog();
    else this.close();
    this.requestFrame();
  }

  async openProject(id) {
    if (this.cur && this.cur.id === id) {
      this.close();
      return;
    }
    this.saveNow({ thumb: 'force' });
    const p = this.projects.load(id);
    if (!p) {
      this.toast('Dit project kan niet worden geopend: de gegevens ontbreken.', { kind: 'error' });
      this.renderDialog();
      return;
    }
    await this.applyProject(p);
    this.toast(`Project “${p.meta.name}” geopend.`, { kind: 'ok' });
  }

  /** A new, empty project (same beamer resolution); the window stays open for its name. */
  async newProject() {
    this.saveNow({ thumb: 'force' });
    const projector = { ...this.store.doc.projector };
    const doc = createDefaultDoc(projector);
    const mapper = createDefaultMapperDoc(projector);
    let meta;
    try {
      meta = this.projects.create({ name: this.projects.uniqueName(), doc, mapper, mode: this.store.ui.mode, current: false });
    } catch (err) {
      this.toast(err.message, { kind: 'error', timeout: 12000 });
      return;
    }
    await this.applyProject({ meta, doc, mapper, modelKey: null }, { keepOpen: $('projects').open });
    this.toast(`Nieuw project “${meta.name}” gestart. Geef het een naam.`, { kind: 'ok' });
    if ($('projects').open) {
      $('proj-name').focus();
      $('proj-name').select();
    }
  }

  /** Continues in a copy of the current project (the original stays as it was). */
  saveAsCopy() {
    const cur = this.cur;
    if (!cur) return;
    this.saveNow({ thumb: 'force' });
    let meta;
    try {
      meta = this.projects.create({
        name: this.projects.copyName(cur.name),
        named: true,
        doc: this.store.doc,
        mapper: this.mstore.doc,
        mode: this.store.ui.mode,
        thumb: this.projects.thumb(cur.id),
        current: true,
      });
    } catch (err) {
      this.toast(err.message, { kind: 'error', timeout: 12000 });
      return;
    }
    this.refresh();
    this.saveNow({ thumb: 'none' }); // copies the model into the new project
    this.renderDialog();
    this.toast(`Kopie “${meta.name}” gemaakt — je werkt nu in de kopie.`, { kind: 'ok' });
  }

  /** A copy next to the original, not opened. */
  async duplicate(id) {
    if (this.cur && this.cur.id === id) this.saveNow({ thumb: 'force' });
    const src = this.projects.load(id);
    if (!src) return;
    let meta;
    try {
      meta = this.projects.duplicate(id, { modelKey: null });
    } catch (err) {
      this.toast(err.message, { kind: 'error', timeout: 12000 });
      return;
    }
    if (!meta) return;
    if (src.doc.model.custom) {
      const file = await loadModelFileFrom(src.modelKey || modelKeyOf(id));
      if (file) {
        await storeModelFileAs(modelKeyOf(meta.id), file); // kept in memory when IndexedDB fails
        this.projects.setModelKey(meta.id, modelKeyOf(meta.id));
      }
    }
    this.renderDialog();
    this.toast(`Kopie “${meta.name}” gemaakt.`, { kind: 'ok' });
  }

  async remove(id) {
    const meta = this.projects.get(id);
    if (!meta) return;
    if (!window.confirm(`Project “${meta.name}” verwijderen?\nDit kan niet ongedaan worden gemaakt (download het eerst als .json als je het wilt bewaren).`)) return;
    const wasCurrent = !!this.cur && this.cur.id === id;
    if (wasCurrent) {
      clearTimeout(this.saveTimer);
      this.pending = false;
    }
    this.projects.remove(id);
    deleteModelFileAt(modelKeyOf(id)).catch(() => {});
    this.refresh();
    if (wasCurrent) {
      // continue in the most recent other project, or in a new empty one
      const next = this.projects.list()[0];
      const p = next && this.projects.load(next.id);
      if (p) await this.applyProject(p, { keepOpen: true });
      else await this.newProject();
    }
    this.renderDialog();
    this.toast(`Project “${meta.name}” verwijderd.`, { kind: 'ok' });
  }

  /** Project file (.json) with both documents and an uploaded model, named after the project. */
  async download(id) {
    const meta = this.projects.get(id);
    if (!meta) return;
    let doc;
    let mapper;
    let modelFile = null;
    if (this.cur && this.cur.id === id) {
      this.saveNow({ thumb: 'none' });
      doc = this.store.doc;
      mapper = this.mstore.doc;
      if (doc.model.kind === 'custom') modelFile = this.runtime.file;
    } else {
      const p = this.projects.load(id);
      if (!p) return;
      doc = p.doc;
      mapper = p.mapper;
      if (doc.model.kind === 'custom') modelFile = await loadModelFileFrom(p.modelKey || modelKeyOf(id));
    }
    downloadText(fileNameOf(meta.name), serializeCalibration(doc, modelFile, mapper, { name: meta.name }));
    this.toast(`“${fileNameOf(meta.name)}” gedownload — video's en afbeeldingen zitten er niet in.`, { kind: 'ok' });
  }

  /** A .json project file as a NEW project (the current one is kept). */
  async importFile(file) {
    let parsed;
    try {
      parsed = parseCalibrationJson(await file.text());
    } catch (err) {
      this.toast(err.message || String(err), { kind: 'error' });
      return;
    }
    const { doc: doc3, modelFile, mapper: map2, name } = parsed;
    this.saveNow({ thumb: 'force' });
    const doc = doc3 || createDefaultDoc({ ...this.store.doc.projector });
    const mapper = map2 || createDefaultMapperDoc(doc.projector);
    const mode = map2 && !doc3 ? '2d' : doc3 && !map2 ? '3d' : this.store.ui.mode;
    let meta;
    try {
      meta = this.projects.create({ name: cleanName(name || file.name.replace(/\.json$/i, ''), this.projects.uniqueName()), named: true, doc, mapper, mode, current: false });
    } catch (err) {
      this.toast(err.message, { kind: 'error', timeout: 12000 });
      return;
    }
    if (modelFile) {
      await storeModelFileAs(modelKeyOf(meta.id), modelFile);
      this.projects.setModelKey(meta.id, modelKeyOf(meta.id));
    }
    const p = this.projects.load(meta.id);
    if (p) await this.applyProject(p);
    this.toast(`“${meta.name}” geïmporteerd als nieuw project${map2 && map2.media.length ? ' — koppel ontbrekende video’s of afbeeldingen opnieuw' : ''}.`, { kind: 'ok', timeout: 8000 });
  }
}
