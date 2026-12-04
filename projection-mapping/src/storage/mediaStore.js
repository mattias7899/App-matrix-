/**
 * mediaStore.js — keeps uploaded images and videos of the 2D mapper in IndexedDB, so a reload
 * restores them (localStorage holds only a few MB of text). Each file is stored as a Blob under
 * its media id. Falls back to memory when IndexedDB is unavailable (private mode, quota …).
 */

const DB_NAME = 'pmc-media';
const STORE = 'files';
const memory = new Map();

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

/**
 * Stores a file. Resolves to true when it is persistent (IndexedDB), false when it is only kept
 * in memory for this session (e.g. the storage quota is exceeded).
 * @param {string} id
 * @param {Blob} blob
 * @param {{name:string, type:string}} meta
 */
export async function putMedia(id, blob, meta) {
  const rec = { id, name: meta.name, type: meta.type || blob.type || '', size: blob.size, savedAt: Date.now(), blob };
  memory.set(id, rec);
  try {
    await withStore('readwrite', (s) => s.put(rec, id));
    return true;
  } catch (err) {
    console.warn('[mediaStore] IndexedDB write failed, keeping the file in memory only:', err);
    return false;
  }
}

/** @returns {Promise<{id:string, name:string, type:string, size:number, blob:Blob}|null>} */
export async function getMedia(id) {
  if (memory.has(id)) return memory.get(id);
  try {
    const rec = await withStore('readonly', (s) => s.get(id));
    if (rec && rec.blob) return rec;
  } catch (err) {
    console.warn('[mediaStore] IndexedDB read failed:', err);
  }
  return null;
}

/**
 * Deletes stored files that no saved document refers to any more. Files younger than `minAgeMs`
 * are kept (another tab may have just added them).
 * @param {Set<string>} keep
 */
export async function collectGarbage(keep, minAgeMs = 10 * 60 * 1000) {
  try {
    const records = await withStore('readonly', (s) => s.getAll());
    const old = (records || []).filter((r) => r && !keep.has(r.id) && Date.now() - (r.savedAt || 0) > minAgeMs).map((r) => r.id);
    if (old.length) await withStore('readwrite', (s) => old.forEach((id) => s.delete(id)));
    return old.length;
  } catch {
    return 0;
  }
}
