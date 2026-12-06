/**
 * process.js — turning sensor pictures into "someone is here" maps (0…1 per pixel). Pure
 * functions on typed arrays, shared by the webcam and the depth camera and tested in Node.
 */

/** RGBA pixels → grey values 0…1. */
export function toGray(rgba, out) {
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114) / 255;
  return out;
}

/** Sensitivity 0…1 → the brightness difference that counts as "something there". */
export const cameraThreshold = (sensitivity) => 0.22 - 0.19 * Math.min(1, Math.max(0, sensitivity));

/**
 * Movement: difference with the previous picture. What moved stays lit for a moment (decay),
 * so a hand that waves counts as one area rather than flickering spots.
 */
export function motionStep(gray, prev, out, threshold, decay = 0.82) {
  for (let i = 0; i < gray.length; i++) {
    const d = Math.abs(gray[i] - prev[i]);
    const v = d <= threshold ? 0 : Math.min(1, (d - threshold) / threshold);
    out[i] = Math.max(out[i] * decay, v);
    prev[i] = gray[i];
  }
  return out;
}

/** Presence: difference with an empty picture of the scene (the background). */
export function presenceStep(gray, background, out, threshold) {
  for (let i = 0; i < gray.length; i++) {
    const d = Math.abs(gray[i] - background[i]);
    out[i] = d <= threshold ? 0 : Math.min(1, (d - threshold) / threshold);
  }
  return out;
}

/**
 * Depth: something that stands out from the background (floor or wall) by between minMm and
 * maxMm. Depth 0 means "no measurement" and is ignored.
 */
export function depthStep(depth, background, out, minMm, maxMm) {
  const soft = Math.max(10, minMm * 0.5);
  for (let i = 0; i < depth.length; i++) {
    const d = depth[i];
    const b = background[i];
    if (!d || !b) {
      out[i] = 0;
      continue;
    }
    const above = b - d;
    out[i] = above < minMm || above > maxMm ? 0 : Math.min(1, (above - minMm) / soft + 0.5);
  }
  return out;
}

/** Background from several depth frames: per pixel the largest valid distance seen. */
export function accumulateDepthBackground(depth, background) {
  for (let i = 0; i < depth.length; i++) if (depth[i] && depth[i] > background[i]) background[i] = depth[i];
  return background;
}

/** Removes single specks and closes small holes: 3×3 average, then a soft threshold. */
export function cleanMap(map, w, h, tmp) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += map[yy * w + xx];
          n++;
        }
      }
      tmp[y * w + x] = s / n;
    }
  }
  for (let i = 0; i < map.length; i++) map[i] = tmp[i] < 0.2 ? 0 : Math.min(1, tmp[i] * 1.6);
  return map;
}

/**
 * Microphone: loudness 0…1, low tones 0…1 and a beat (a clear jump in the low tones).
 * @param {object} st  running state { avgBass, lastBeat }
 */
export function soundStep(rms, bass, sensitivity, now, st) {
  const gain = 2 + 18 * sensitivity;
  const level = Math.min(1, rms * gain);
  const b = Math.min(1, bass * (0.6 + sensitivity));
  st.avgBass = st.avgBass === undefined ? b : st.avgBass * 0.95 + b * 0.05;
  let beat = false;
  if (b > 0.12 && b > st.avgBass * 1.35 + 0.04 && now - (st.lastBeat || -1e9) > 250) {
    beat = true;
    st.lastBeat = now;
  }
  return { level, bass: b, beat };
}

/** Parses a frame of the depth helper: "PMD1", uint16 width, uint16 height, uint16 0, depth mm. */
export function parseDepthFrame(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 10) return null;
  const head = new Uint8Array(buffer, 0, 4);
  if (String.fromCharCode(...head) !== 'PMD1') return null;
  const v = new DataView(buffer);
  const w = v.getUint16(4, true);
  const h = v.getUint16(6, true);
  if (!w || !h || buffer.byteLength < 10 + w * h * 2) return null;
  const depth = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) depth[i] = v.getUint16(10 + i * 2, true);
  return { w, h, depth };
}

export const BAND_COUNT = 16;

/**
 * Spectrum (bytes 0…255 per FFT bin) → `n` bands 0…1 on a logarithmic frequency scale from
 * 40 Hz to 12 kHz, like the bars of an equalizer. Louder with more sensitivity.
 */
export function bandsFromSpectrum(freq, sampleRate, fftSize, sensitivity = 0.5, n = BAND_COUNT, out = new Float32Array(n)) {
  const hz = sampleRate / fftSize;
  const lo = Math.log(40);
  const hi = Math.log(12000);
  const gain = 0.7 + sensitivity;
  for (let b = 0; b < n; b++) {
    const f0 = Math.exp(lo + ((hi - lo) * b) / n);
    const f1 = Math.exp(lo + ((hi - lo) * (b + 1)) / n);
    const i0 = Math.max(1, Math.floor(f0 / hz));
    const i1 = Math.min(freq.length - 1, Math.max(i0, Math.ceil(f1 / hz)));
    let m = 0;
    for (let i = i0; i <= i1; i++) if (freq[i] > m) m = freq[i];
    out[b] = Math.min(1, (m / 255) * gain);
  }
  return out;
}

/** Waveform (−1…1 samples) → `n` points, for drawing a line. */
export function waveFromSamples(samples, n = 128, out = new Float32Array(n)) {
  const step = samples.length / n;
  for (let i = 0; i < n; i++) out[i] = samples[Math.floor(i * step)] || 0;
  return out;
}
