/**
 * png.mjs — a tiny PNG encoder for test images (RGBA, no dependencies besides node:zlib).
 */

import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** @param {number} width @param {number} height @param {(x:number, y:number)=>number[]} pixel  → [r, g, b, a] */
export function encodePng(width, height, pixel) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: none
    for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * stride + 1 + x * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bit, RGBA, deflate, no filter, no interlace
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export const QUADRANT_COLORS = Object.freeze({
  tl: [255, 0, 0], // red
  tr: [0, 255, 0], // green
  bl: [0, 0, 255], // blue
  br: [255, 255, 0], // yellow
});

/** Square image with four coloured quadrants: shows where the picture's centre and corners end up. */
export function quadrantPng(size = 256) {
  const h = size / 2;
  return encodePng(size, size, (x, y) => [...QUADRANT_COLORS[`${y < h ? 't' : 'b'}${x < h ? 'l' : 'r'}`], 255]);
}

/** Name of the quadrant colour closest to an RGB(A) sample, or null when nothing is close. */
export function quadrantOf(rgb, tolerance = 60) {
  let best = null;
  let bestD = tolerance;
  for (const [k, c] of Object.entries(QUADRANT_COLORS)) {
    const d = Math.max(...c.map((v, i) => Math.abs(v - rgb[i])));
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}
