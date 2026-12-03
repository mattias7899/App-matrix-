/**
 * persistence.js — saving and loading calibrations.
 *
 *  - autosave : every change is written to localStorage (debounced) and restored on reload, so
 *               anchors are never lost by an accidental refresh;
 *  - "Sla kalibratie op (JSON)" / "Laad kalibratie": an explicit save slot in localStorage;
 *  - JSON download / import for backups and moving a calibration to another computer
 *    (an uploaded 3D model is embedded as base64 so the file is self-contained).
 */

import { normalizeDoc, APP_VERSION } from '../core/defaults.js';

const AUTOSAVE_KEY = 'pmc.autosave.v1';
const SAVED_KEY = 'pmc.saved.v1';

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

/* ------------------------------------------------------------------ JSON files */

/**
 * Serialises the doc (+ optional model file) to a JSON string.
 * @param {object} doc
 * @param {{name:string, data:ArrayBuffer}|null} modelFile
 */
export function serializeCalibration(doc, modelFile = null) {
  const out = { exportedAt: new Date().toISOString(), appVersion: APP_VERSION, doc };
  if (modelFile && modelFile.data && modelFile.data.byteLength <= 25 * 1024 * 1024) {
    out.modelFile = { name: modelFile.name, base64: arrayBufferToBase64(modelFile.data) };
  }
  return JSON.stringify(out, null, 2);
}

/** Parses a JSON calibration file. @returns {{doc:object, modelFile:{name, data}|null}} */
export function parseCalibrationJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Het bestand is geen geldige JSON.');
  }
  const doc = normalizeDoc(data.doc || data);
  const modelFile =
    data.modelFile && typeof data.modelFile.base64 === 'string'
      ? { name: String(data.modelFile.name || 'model'), data: base64ToArrayBuffer(data.modelFile.base64) }
      : null;
  return { doc, modelFile };
}

/** Starts a browser download of a text file. */
export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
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
