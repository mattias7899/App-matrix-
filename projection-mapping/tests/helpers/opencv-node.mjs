/**
 * Loads the vendored OpenCV.js build in Node.js (for unit tests).
 *
 * Note: the emscripten Module object exposes a `then` method. Resolving a Promise with such a
 * "thenable" makes the Promise call `then` again forever, so it is removed before resolving.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
let cached = null;

export function loadOpenCvNode() {
  if (cached) return cached;
  cached = new Promise((resolve, reject) => {
    const require = createRequire(import.meta.url);
    const cv = require(path.join(here, '../../vendor/opencv/opencv.js'));
    const done = () => {
      if (typeof cv.then === 'function') delete cv.then;
      resolve(cv);
    };
    const timer = setTimeout(() => reject(new Error('OpenCV.js init timeout')), 60000);
    if (cv.Mat) {
      clearTimeout(timer);
      done();
      return;
    }
    const previous = cv.onRuntimeInitialized;
    cv.onRuntimeInitialized = () => {
      clearTimeout(timer);
      if (previous) previous();
      done();
    };
  });
  return cached;
}
