/**
 * persistence.js — saving and loading the 3D calibration and the 2D mapping.
 *
 * The two modes keep separate documents (each with its own undo history), stored side by side:
 *  - autosave : every change is written to localStorage (debounced) and restored on reload, so
 *               anchors and surfaces are never lost by an accidental refresh;
 *  - explicit save slot per mode: "Sla kalibratie op" / "Laad kalibratie" (3D) and
 *    "Sla mapping op" / "Laad mapping" (2D);
 *  - JSON download / import (a project file with BOTH documents) for backups and for moving a
 *    setup to another computer. An uploaded 3D model is embedded as base64; images and videos of
 *    the 2D mapper are only referenced (they stay in IndexedDB, see mediaStore.js).
 */

import { normalizeDoc, APP_VERSION } from '../core/defaults.js';
import { normalizeMapperDoc } from '../mapper/surfaces.js';

const AUTOSAVE_KEY = 'pmc.autosave.v1';
const SAVED_KEY = 'pmc.saved.v1';
const MAPPER_AUTOSAVE_KEY = 'pmc.mapper.autosave.v1';
const MAPPER_SAVED_KEY = 'pmc.mapper.saved.v1';
const MODE_KEY = 'pmc.mode.v1';
const HELP_KEY = 'pmc.help.v1';

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null; // e.g. disabled cookies / storage
  }
}

function readKey(key) {
  const ls = storage();
  if (!ls) return null;
  try {
    const raw = ls.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeKey(key, value) {
  const ls = storage();
  if (!ls) throw new Error('localStorage is niet beschikbaar in deze browser.');
  ls.setItem(key, JSON.stringify(value));
}

/** Writes the autosave slot. Errors (quota, private mode) are swallowed but reported. */
export function writeAutosave(doc) {
  try {
    writeKey(AUTOSAVE_KEY, { savedAt: new Date().toISOString(), appVersion: APP_VERSION, doc });
    return true;
  } catch (err) {
    console.warn('[autosave] failed:', err);
    return false;
  }
}

/** @returns {{doc:object, savedAt:string}|null} */
export function readAutosave() {
  const data = readKey(AUTOSAVE_KEY);
  if (!data || !data.doc) return null;
  try {
    return { doc: normalizeDoc(data.doc), savedAt: data.savedAt };
  } catch {
    return null;
  }
}

/** Explicit save ("Sla kalibratie op"). */
export function saveCalibration(doc) {
  const savedAt = new Date().toISOString();
  writeKey(SAVED_KEY, { savedAt, appVersion: APP_VERSION, doc });
  return savedAt;
}

/** Explicit load ("Laad kalibratie"). @returns {{doc:object, savedAt:string}|null} */
export function loadCalibration() {
  const data = readKey(SAVED_KEY);
  if (!data || !data.doc) return null;
  return { doc: normalizeDoc(data.doc), savedAt: data.savedAt };
}

export function savedCalibrationInfo() {
  const data = readKey(SAVED_KEY);
  return data && data.savedAt ? { savedAt: data.savedAt } : null;
}

/* ------------------------------------------------------------------ 2D mapper */

export function writeMapperAutosave(doc) {
  try {
    writeKey(MAPPER_AUTOSAVE_KEY, { savedAt: new Date().toISOString(), appVersion: APP_VERSION, doc });
    return true;
  } catch (err) {
    console.warn('[autosave] 2D mapping failed:', err);
    return false;
  }
}

/** @returns {{doc:object, savedAt:string}|null} */
export function readMapperAutosave() {
  const data = readKey(MAPPER_AUTOSAVE_KEY);
  if (!data || !data.doc) return null;
  try {
    return { doc: normalizeMapperDoc(data.doc), savedAt: data.savedAt };
  } catch {
    return null;
  }
}

/** Explicit save ("Sla mapping op"). */
export function saveMapping(doc) {
  const savedAt = new Date().toISOString();
  writeKey(MAPPER_SAVED_KEY, { savedAt, appVersion: APP_VERSION, doc });
  return savedAt;
}

/** Explicit load ("Laad mapping"). @returns {{doc:object, savedAt:string}|null} */
export function loadMapping() {
  const data = readKey(MAPPER_SAVED_KEY);
  if (!data || !data.doc) return null;
  return { doc: normalizeMapperDoc(data.doc), savedAt: data.savedAt };
}

export function savedMappingInfo() {
  const data = readKey(MAPPER_SAVED_KEY);
  return data && data.savedAt ? { savedAt: data.savedAt } : null;
}

/** Media ids referenced by the stored 2D documents (autosave + save slot): kept in IndexedDB. */
export function storedMediaIds() {
  const ids = new Set();
  for (const key of [MAPPER_AUTOSAVE_KEY, MAPPER_SAVED_KEY]) {
    const data = readKey(key);
    const media = data && data.doc && Array.isArray(data.doc.media) ? data.doc.media : [];
    media.forEach((m) => m && typeof m.id === 'string' && ids.add(m.id));
  }
  return ids;
}

/** Last used mode ('2d' | '3d'), or null on a first visit. */
export function readMode() {
  const ls = storage();
  const v = ls ? ls.getItem(MODE_KEY) : null;
  return v === '2d' || v === '3d' ? v : null;
}

export function writeMode(mode) {
  try {
    storage()?.setItem(MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ help & tutorial */

/** Stored help state (raw — validated by help/tutorial.js normalizeHelp). */
export function readHelp() {
  return readKey(HELP_KEY);
}

export function writeHelp(help) {
  try {
    writeKey(HELP_KEY, help);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ JSON files */

/**
 * Serialises the project to a JSON string: the 3D calibration (+ optional model file) and,
 * when given, the 2D mapping.
 * @param {object} doc
 * @param {{name:string, data:ArrayBuffer}|null} modelFile
 * @param {object|null} [mapper]  2D mapper document
 * @param {{name?:string}} [project]  project name (used when the file is imported as a project)
 */
export function serializeCalibration(doc, modelFile = null, mapper = null, project = null) {
  const out = { exportedAt: new Date().toISOString(), appVersion: APP_VERSION, doc };
  if (project && project.name) out.project = { name: String(project.name).slice(0, 60) };
  if (mapper) out.mapper = mapper;
  if (modelFile && modelFile.data && modelFile.data.byteLength <= 25 * 1024 * 1024) {
    out.modelFile = { name: modelFile.name, base64: arrayBufferToBase64(modelFile.data) };
  }
  return JSON.stringify(out, null, 2);
}

/**
 * Parses a project / calibration JSON file (also the older 3D-only files).
 * @returns {{doc:object|null, modelFile:{name, data}|null, mapper:object|null, name:string|null}}
 */
export function parseCalibrationJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Het bestand is geen geldige JSON.');
  }
  if (!data || typeof data !== 'object') throw new Error('Geen geldig kalibratiebestand.');
  const mapper = data.mapper ? normalizeMapperDoc(data.mapper) : null;
  // a file with only a 2D mapping leaves the 3D calibration alone
  const doc = data.doc ? normalizeDoc(data.doc) : mapper ? null : normalizeDoc(data);
  const modelFile =
    data.modelFile && typeof data.modelFile.base64 === 'string'
      ? { name: String(data.modelFile.name || 'model'), data: base64ToArrayBuffer(data.modelFile.base64) }
      : null;
  const name = data.project && typeof data.project.name === 'string' && data.project.name.trim() ? data.project.name.trim().slice(0, 60) : null;
  return { doc, modelFile, mapper, name };
}

/** Starts a browser download of a text file. */
export function downloadText(filename, text, mime = 'application/json') {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

/** Offers a Blob as a download (PNG, ZIP …). */
export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // big packages take a moment to be saved
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export function base64ToArrayBuffer(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}
