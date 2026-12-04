/**
 * modelStore.js — keeps the uploaded .obj/.glb file in IndexedDB so a reload restores it
 * (localStorage is too small for 3D models). Falls back to memory when IndexedDB is unavailable.
 */

const DB_NAME = 'pmc-models';
const STORE = 'files';
const KEY = 'current';
let memoryFallback = null;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** @param {{name:string, data:ArrayBuffer}} file */
export async function storeModelFile(file) {
  memoryFallback = file;
  if (!(await storeModelFileAs(KEY, file))) console.warn('[modelStore] IndexedDB write failed, keeping model in memory only');
}

/** @returns {Promise<{name:string, data:ArrayBuffer}|null>} */
export async function loadModelFile() {
  return (await loadModelFileFrom(KEY)) || memoryFallback;
}

export async function clearModelFile() {
  memoryFallback = null;
  await deleteModelFileAt(KEY);
}

/*
 * Every project with an uploaded model keeps its own copy under its own key
 * ('project:<id>', see ui/projectsUi.js); 'current' is the model of the open project.
 */
const projectMemory = new Map();

/** @returns {Promise<boolean>} true when stored in IndexedDB (false: kept in memory only) */
export async function storeModelFileAs(key, file) {
  if (key !== KEY) projectMemory.set(key, file);
  try {
    await withStore('readwrite', (s) => s.put({ name: file.name, data: file.data, savedAt: Date.now() }, key));
    return true;
  } catch (err) {
    console.warn('[modelStore] IndexedDB write failed:', err);
    return false;
  }
}

/** @returns {Promise<{name:string, data:ArrayBuffer}|null>} */
export async function loadModelFileFrom(key) {
  try {
    const rec = await withStore('readonly', (s) => s.get(key));
    if (rec && rec.data) return { name: rec.name, data: rec.data };
  } catch (err) {
    console.warn('[modelStore] IndexedDB read failed:', err);
  }
  return projectMemory.get(key) || null;
}

export async function deleteModelFileAt(key) {
  projectMemory.delete(key);
  try {
    await withStore('readwrite', (s) => s.delete(key));
  } catch {
    /* ignore */
  }
}
