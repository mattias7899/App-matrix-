/**
 * zip.js — a small ZIP writer for the export packages (no compression: the pictures and videos
 * inside are compressed already, and storing keeps big videos cheap to pack).
 *
 *  - file data may be a Blob (e.g. a video from IndexedDB), a Uint8Array or a string (UTF-8);
 *    Blobs are not copied: the archive is assembled as a Blob of the original parts, and the
 *    CRC-32 is computed by reading each Blob in chunks;
 *  - file names are stored as UTF-8 (general purpose flag bit 11), so "Vlak één.png" survives;
 *  - limits of the classic ZIP format: < 4 GB per file and in total, ≤ 65535 files.
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** Continues a CRC-32 over `bytes` (start with crc = 0). */
export function crc32(bytes, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const CHUNK = 1 << 20;
const LIMIT = 0xffffffff;

async function blobCrc(blob) {
  let crc = 0;
  for (let off = 0; off < blob.size; off += CHUNK) {
    const part = new Uint8Array(await blob.slice(off, Math.min(blob.size, off + CHUNK)).arrayBuffer());
    crc = crc32(part, crc);
  }
  return crc;
}

function dosDateTime(d) {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const encoder = new TextEncoder();

/**
 * @param {{name:string, data:Blob|Uint8Array|ArrayBuffer|string}[]} files  paths with '/' separators
 * @param {{date?:Date}} [o]
 * @returns {Promise<Blob>}  application/zip
 */
export async function createZip(files, { date = new Date() } = {}) {
  if (files.length > 0xffff) throw new Error('Te veel bestanden voor één ZIP-bestand.');
  const { time, date: dosDate } = dosDateTime(date);
  const parts = [];
  const central = [];
  let offset = 0;
  const seen = new Set();
  for (const f of files) {
    const name = String(f.name).replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name || seen.has(name)) throw new Error(`Ongeldige of dubbele bestandsnaam in ZIP: “${name}”`);
    seen.add(name);
    let data = f.data;
    if (typeof data === 'string') data = encoder.encode(data);
    else if (data instanceof ArrayBuffer) data = new Uint8Array(data);
    const isBlob = typeof Blob !== 'undefined' && data instanceof Blob;
    const size = isBlob ? data.size : data.length;
    const crc = isBlob ? await blobCrc(data) : crc32(data);
    if (size >= LIMIT || offset >= LIMIT) throw new Error('De export is groter dan 4 GB; dat past niet in een gewoon ZIP-bestand.');
    const nameBytes = encoder.encode(name);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); // local file header signature
    local.setUint16(4, 20, true); // version needed (2.0)
    local.setUint16(6, 0x0800, true); // flags: UTF-8 names
    local.setUint16(8, 0, true); // method: stored
    local.setUint16(10, time, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true); // compressed size
    local.setUint32(22, size, true); // uncompressed size
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true); // extra field length
    parts.push(new Uint8Array(local.buffer), nameBytes, data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); // central directory header signature
    cd.setUint16(4, 20, true); // version made by (2.0, MS-DOS attributes)
    cd.setUint16(6, 20, true); // version needed
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, size, true);
    cd.setUint32(24, size, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint16(30, 0, true); // extra
    cd.setUint16(32, 0, true); // comment
    cd.setUint16(34, 0, true); // disk number
    cd.setUint16(36, 0, true); // internal attributes
    cd.setUint32(38, 0, true); // external attributes
    cd.setUint32(42, offset, true); // offset of the local header
    central.push(new Uint8Array(cd.buffer), nameBytes);

    offset += 30 + nameBytes.length + size;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  if (offset + cdSize >= LIMIT) throw new Error('De export is groter dan 4 GB; dat past niet in een gewoon ZIP-bestand.');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // end of central directory signature
  end.setUint16(4, 0, true);
  end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  end.setUint16(20, 0, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
