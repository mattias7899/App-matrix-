/**
 * projects.js — named projects in this browser (localStorage).
 *
 * A project holds both documents — the 2D mapping and the 3D calibration — plus a small picture
 * of the projection, so that several setups (per venue, per object …) can be kept side by side.
 * The working state of the app is always one of these projects ("the current project") and is
 * saved into it automatically (see ui/projectsUi.js).
 *
 *   pmc.projects.v1        index { v: 1, current: id | null, list: [meta] }
 *   pmc.project.<id>       data  { v: 1, savedAt, doc (3D), mapper (2D), modelKey }
 *   pmc.thumb.<id>         small JPEG of the projection (data URL), kept out of the index so the
 *                          index stays small (it is rewritten on every automatic save)
 *
 *   meta { id, name, named, createdAt, updatedAt, mode: '2d' | '3d', hasThumb,
 *          summary: { surfaces, masks, media, anchors, rms, model } }
 *
 * `named` is false for an automatic name ("Project 1") until the user types one. Images and
 * videos are not in here (they live in IndexedDB, see mediaStore.js); an uploaded 3D model is
 * kept in IndexedDB under `modelKey` (see model/modelStore.js).
 */

import { normalizeDoc, createDefaultDoc, APP_VERSION } from '../core/defaults.js';
import { normalizeMapperDoc } from '../mapper/surfaces.js';
import { activeAnchors } from '../core/anchors.js';

export const PROJECTS_INDEX_KEY = 'pmc.projects.v1';
export const PROJECT_DATA_PREFIX = 'pmc.project.';
export const PROJECT_THUMB_PREFIX = 'pmc.thumb.';
const MAX_NAME = 60;
const MAX_THUMB = 200 * 1024;

const FULL_MESSAGE = 'De opslag van deze browser is vol. Verwijder oude projecten of download ze als back-up (.json).';

/** In-memory stand-in when localStorage is not available (private mode, blocked storage). */
function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

function defaultStorage() {
  try {
    const ls = window.localStorage;
    if (ls) return ls;
  } catch {
    /* fall through */
  }
  return memoryStorage();
}

export function cleanName(v, fallback = '') {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '';
  return s || fallback;
}

const isoOr = (v, f) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : f);

/** Counts shown in the project list. */
export function summarize(doc, mapper) {
  const surfaces = mapper ? mapper.surfaces : [];
  return {
    surfaces: surfaces.filter((s) => !s.mask).length,
    masks: surfaces.filter((s) => s.mask).length,
    media: mapper ? mapper.media.length : 0,
    anchors: doc ? activeAnchors(doc.anchors).length : 0,
    rms: doc && doc.solution && Number.isFinite(doc.solution.rms) ? doc.solution.rms : null,
    model: doc && doc.model.kind === 'custom' && doc.model.custom ? doc.model.custom.name : null,
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** One line about what is in a project, e.g. "2D · 3 vlakken · 1 masker · 2 media · 3D: 6 ankers, RMS 0.42 px". */
export function describeProject(meta) {
  const s = meta.summary;
  const parts = [meta.mode === '3d' ? 'opent in 3D' : 'opent in 2D'];
  const two = [plural(s.surfaces, 'vlak', 'vlakken')];
  if (s.masks) two.push(plural(s.masks, 'masker', 'maskers'));
  if (s.media) two.push(`${s.media} media`);
  parts.push(`2D: ${two.join(', ')}`);
  const three = [];
  if (s.model) three.push(s.model);
  three.push(plural(s.anchors, 'anker', 'ankers'));
  if (s.rms !== null) three.push(`RMS ${s.rms.toFixed(2)} px`);
  parts.push(`3D: ${three.join(', ')}`);
  return parts.join(' · ');
}

/** A safe download file name for a project: "<name>.json". */
export function fileNameOf(name) {
  const base = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '')
    .slice(0, 60);
  return `${base || 'project'}.json`;
}

function normalizeMeta(m) {
  if (!m || typeof m !== 'object' || typeof m.id !== 'string' || !/^p[\w-]{1,40}$/.test(m.id)) return null;
  const now = new Date().toISOString();
  const s = m.summary && typeof m.summary === 'object' ? m.summary : {};
  const n = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
  return {
    id: m.id,
    name: cleanName(m.name, 'Project'),
    named: m.named === true,
    createdAt: isoOr(m.createdAt, now),
    updatedAt: isoOr(m.updatedAt, isoOr(m.createdAt, now)),
    mode: m.mode === '3d' ? '3d' : '2d',
    hasThumb: m.hasThumb === true,
    summary: {
      surfaces: n(s.surfaces),
      masks: n(s.masks),
      media: n(s.media),
      anchors: n(s.anchors),
      rms: Number.isFinite(s.rms) ? s.rms : null,
      model: typeof s.model === 'string' ? s.model.slice(0, 200) : null,
    },
  };
}

/**
 * @param {Storage} [storage]  localStorage (or anything with getItem / setItem / removeItem)
 */
export function createProjectStore(storage = defaultStorage()) {
  const read = (key) => {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const write = (key, value) => {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch (err) {
      const full = err && (err.name === 'QuotaExceededError' || err.code === 22 || /quota/i.test(String(err.message)));
      throw new Error(full ? FULL_MESSAGE : `Opslaan mislukt: ${err && err.message ? err.message : err}`);
    }
  };
  const dataKey = (id) => PROJECT_DATA_PREFIX + id;
  const thumbKey = (id) => PROJECT_THUMB_PREFIX + id;
  const validThumb = (t) => typeof t === 'string' && t.startsWith('data:image/') && t.length <= MAX_THUMB;
  /** Stores a picture; false when it is not a usable data URL (nothing written then). */
  const writeThumb = (id, t) => {
    if (!validThumb(t)) return false;
    try {
      storage.setItem(thumbKey(id), t);
      return true;
    } catch {
      return false; // a missing picture is no reason to fail a save
    }
  };

  function index() {
    const raw = read(PROJECTS_INDEX_KEY);
    const seen = new Set();
    const list = [];
    for (const m of raw && Array.isArray(raw.list) ? raw.list : []) {
      const meta = normalizeMeta(m);
      if (meta && !seen.has(meta.id)) {
        seen.add(meta.id);
        list.push(meta);
      }
    }
    const current = raw && seen.has(raw.current) ? raw.current : null;
    return { v: 1, current, list };
  }
  const saveIndex = (idx) => write(PROJECTS_INDEX_KEY, idx);

  function newId(idx) {
    let id;
    do id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    while (idx.list.some((m) => m.id === id));
    return id;
  }

  function writeData(id, { doc, mapper, modelKey = null }) {
    write(dataKey(id), { v: 1, savedAt: new Date().toISOString(), appVersion: APP_VERSION, doc, mapper, modelKey });
  }

  const api = {
    /** All projects, most recently changed first. */
    list() {
      return index().list.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
    },
    get(id) {
      return index().list.find((m) => m.id === id) || null;
    },
    current() {
      const idx = index();
      return idx.list.find((m) => m.id === idx.current) || null;
    },
    setCurrent(id) {
      const idx = index();
      if (!idx.list.some((m) => m.id === id) || idx.current === id) return;
      idx.current = id;
      saveIndex(idx);
    },

    /** A free automatic name: "Project 1", "Project 2" … */
    uniqueName(base = 'Project') {
      const names = new Set(index().list.map((m) => m.name.toLowerCase()));
      let n = 1;
      while (names.has(`${base} ${n}`.toLowerCase())) n++;
      return `${base} ${n}`;
    },
    /** "Naam (kopie)", "Naam (kopie 2)" … */
    copyName(name) {
      const names = new Set(index().list.map((m) => m.name.toLowerCase()));
      const base = cleanName(name, 'Project').replace(/ \(kopie(?: \d+)?\)$/, '').slice(0, MAX_NAME - 10);
      let candidate = `${base} (kopie)`;
      for (let n = 2; names.has(candidate.toLowerCase()); n++) candidate = `${base} (kopie ${n})`;
      return candidate;
    },

    /**
     * New project from documents. @returns {object} its meta
     * @param {{name?:string, named?:boolean, doc:object, mapper:object, mode?:string, thumb?:string|null,
     *          modelKey?:string|null, current?:boolean}} p
     */
    create({ name, named = false, doc, mapper, mode = '2d', thumb = null, modelKey = null, current = true }) {
      const idx = index();
      const now = new Date().toISOString();
      const id = newId(idx);
      const meta = normalizeMeta({ id, name: cleanName(name, api.uniqueName()), named, createdAt: now, updatedAt: now, mode, summary: summarize(doc, mapper) });
      writeData(id, { doc, mapper, modelKey });
      meta.hasThumb = writeThumb(id, thumb);
      idx.list.push(meta);
      if (current) idx.current = id;
      try {
        saveIndex(idx);
      } catch (err) {
        storage.removeItem(dataKey(id));
        storage.removeItem(thumbKey(id));
        throw err;
      }
      return meta;
    },

    /** Saves documents into a project (thumb / modelKey: undefined keeps the stored one). */
    save(id, { doc, mapper, mode, thumb, modelKey }) {
      const idx = index();
      const meta = idx.list.find((m) => m.id === id);
      if (!meta) return null;
      const old = read(dataKey(id)) || {};
      writeData(id, { doc, mapper, modelKey: modelKey === undefined ? old.modelKey || null : modelKey });
      meta.updatedAt = new Date().toISOString();
      if (mode === '2d' || mode === '3d') meta.mode = mode;
      if (thumb !== undefined && writeThumb(id, thumb)) meta.hasThumb = true;
      meta.summary = summarize(doc, mapper);
      saveIndex(idx);
      return meta;
    },

    /** The documents of a project, validated. @returns {{meta, doc, mapper, modelKey}|null} */
    load(id) {
      const meta = api.get(id);
      const data = meta ? read(dataKey(id)) : null;
      if (!data) return null;
      let doc;
      let mapper = null;
      try {
        doc = data.doc ? normalizeDoc(data.doc) : createDefaultDoc();
      } catch {
        doc = createDefaultDoc();
      }
      try {
        mapper = data.mapper ? normalizeMapperDoc(data.mapper) : null;
      } catch {
        mapper = null;
      }
      return { meta, doc, mapper, modelKey: typeof data.modelKey === 'string' ? data.modelKey : null };
    },

    /** The picture of a project (data URL) or null. */
    thumb(id) {
      try {
        const t = storage.getItem(thumbKey(id));
        return validThumb(t) ? t : null;
      } catch {
        return null;
      }
    },

    rename(id, name) {
      const v = cleanName(name);
      const idx = index();
      const meta = idx.list.find((m) => m.id === id);
      if (!meta || !v) return meta || null;
      meta.name = v;
      meta.named = true;
      saveIndex(idx);
      return meta;
    },

    /** A copy next to the original (not opened). @returns {object|null} the new meta */
    duplicate(id, { name, modelKey } = {}) {
      const src = api.load(id);
      if (!src) return null;
      return api.create({
        name: name || api.copyName(src.meta.name),
        named: true,
        doc: src.doc,
        mapper: src.mapper,
        mode: src.meta.mode,
        thumb: api.thumb(id),
        modelKey: modelKey === undefined ? src.modelKey : modelKey,
        current: false,
      });
    },

    remove(id) {
      const idx = index();
      const i = idx.list.findIndex((m) => m.id === id);
      if (i < 0) return false;
      idx.list.splice(i, 1);
      if (idx.current === id) idx.current = null;
      saveIndex(idx);
      storage.removeItem(dataKey(id));
      storage.removeItem(thumbKey(id));
      return true;
    },

    /** Points a project at the copy of its uploaded 3D model (does not count as a change). */
    setModelKey(id, modelKey) {
      const data = read(dataKey(id));
      if (!data || !api.get(id)) return false;
      write(dataKey(id), { ...data, modelKey: typeof modelKey === 'string' ? modelKey : null });
      return true;
    },

    /** Ids of the images and videos used by any stored project (kept in IndexedDB). */
    mediaIds() {
      const ids = new Set();
      for (const m of index().list) {
        const data = read(dataKey(m.id));
        const media = data && data.mapper && Array.isArray(data.mapper.media) ? data.mapper.media : [];
        media.forEach((x) => x && typeof x.id === 'string' && ids.add(x.id));
      }
      return ids;
    },
  };
  return api;
}
