/**
 * opencvLoader.js — reliable loading of OpenCV.js (≈ 11 MB, WebAssembly embedded).
 *
 *  - tries several sources in order: the copy inlined in the standalone build, the local
 *    vendor/ copy, then two CDNs;
 *  - over http(s) the file is fetched as a stream so a real download percentage can be shown;
 *    on file:// (double-clicked HTML) it falls back to a plain <script> tag;
 *  - waits until the WebAssembly runtime is initialised (cv.Mat exists) before resolving;
 *  - removes the emscripten `then` method: resolving a Promise with that "thenable" object would
 *    otherwise loop forever.
 */

export const OPENCV_SOURCES = [
  { kind: 'inline', id: 'opencv-js-inline' },
  { kind: 'url', url: 'vendor/opencv/opencv.js' },
  { kind: 'url', url: 'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.12.0-release.1/dist/opencv.js' },
  { kind: 'url', url: 'https://docs.opencv.org/4.12.0/opencv.js' },
];

/**
 * @param {object} [o]
 * @param {(p:{phase:string, loaded?:number, total?:number, source?:string})=>void} [o.onProgress]
 * @param {number} [o.timeoutMs=120000] per source
 * @returns {Promise<any>} the initialised `cv` module
 */
export async function loadOpenCV({ onProgress = () => {}, timeoutMs = 120000, sources = OPENCV_SOURCES } = {}) {
  if (isReady(window.cv)) return finish(window.cv);
  const errors = [];
  for (const src of sources) {
    try {
      if (src.kind === 'inline') {
        const el = document.getElementById(src.id);
        if (!el || !el.textContent.trim()) continue;
        onProgress({ phase: 'init', source: 'ingebouwd' });
        const url = URL.createObjectURL(new Blob([el.textContent], { type: 'text/javascript' }));
        await injectScript(url);
        el.textContent = ''; // free ~11 MB of DOM text
      } else {
        await loadUrl(src.url, onProgress);
      }
      onProgress({ phase: 'init', source: src.url || 'ingebouwd' });
      const cv = await waitForRuntime(timeoutMs);
      return finish(cv);
    } catch (err) {
      errors.push(`${src.url || src.id}: ${err.message}`);
      console.warn('[opencv] source failed', src, err);
    }
  }
  throw new Error(`OpenCV.js kon niet geladen worden.\n${errors.join('\n')}`);
}

function isReady(cv) {
  return !!cv && typeof cv === 'object' && typeof cv.Mat === 'function' && typeof cv.solvePnP === 'function';
}

function finish(cv) {
  if (typeof cv.then === 'function') delete cv.then;
  return cv;
}

async function loadUrl(url, onProgress) {
  const isHttp = /^https?:$/.test(location.protocol) || /^https?:/.test(url);
  if (isHttp && typeof fetch === 'function' && 'ReadableStream' in window) {
    try {
      const res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length')) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        onProgress({ phase: 'download', loaded, total, source: url });
      }
      const blobUrl = URL.createObjectURL(new Blob(chunks, { type: 'text/javascript' }));
      try {
        await injectScript(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      return;
    } catch (err) {
      // CORS or network error: retry below with a classic script tag.
      console.info('[opencv] streaming download failed, using <script> fallback:', err.message);
    }
  }
  onProgress({ phase: 'download', source: url });
  await injectScript(url);
}

function injectScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.async = true;
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('script kon niet geladen worden'));
    document.head.appendChild(s);
  });
}

/** Resolves once window.cv is initialised (hook + polling, whichever comes first). */
function waitForRuntime(timeoutMs) {
  return new Promise((resolve, reject) => {
    const cv = window.cv;
    if (!cv) {
      reject(new Error('cv-object ontbreekt na laden'));
      return;
    }
    let settled = false;
    let poll = 0;
    let timer = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(timer);
      // finish() removes the thenable `then` BEFORE the object reaches resolve() — resolving a
      // Promise with the raw emscripten Module would call Module.then forever (frozen page).
      resolve(finish(window.cv));
    };
    if (isReady(cv)) {
      done();
      return;
    }
    const previous = cv.onRuntimeInitialized;
    cv.onRuntimeInitialized = () => {
      if (typeof previous === 'function') previous();
      done();
    };
    poll = setInterval(() => isReady(window.cv) && done(), 100);
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      reject(new Error('time-out bij initialiseren van WebAssembly'));
    }, timeoutMs);
  });
}
