/**
 * mapperExportPlan.js — what a 2D export contains, decided once for After Effects and Blender.
 *
 * planMapperExport(doc) lists the files of the package (media, test patterns, status pictures,
 * template, projected image) under fixed, ASCII-only names in the folder "bestanden/", and per
 * surface: what it shows, its content size, its picture settings and its warp. The scripts are
 * generated from this plan (afterEffectsExport.js, blenderMapperExport.js); the browser side
 * (ui/mapperExport.js) fills in the file contents. Pure: runs in Node for the tests.
 */

import { PATTERNS } from '../mapper/surfaces.js';
import { findApp } from '../interactive/catalog.js';
import { warpOf } from '../mapper/warp.js';
import { contentSize } from '../mapper/exportGeometry.js';
import { PLAIN_PICTURE } from '../mapper/pictureTransform.js';

export const EXPORT_DIR = 'bestanden';
export const TEMPLATE_FILE = `${EXPORT_DIR}/sjabloon.png`;
export const REFERENCE_FILE = `${EXPORT_DIR}/projectiebeeld.png`;
export const DEFAULT_FPS = 30;
export const STILL_DURATION = 10; // seconds, when no video is used

const PATTERN_FILES = { grid: 'raster', checker: 'dambord', bars: 'kleurbalken', gradient: 'kleurverloop', motion: 'bewegend-testbeeld' };

/** ASCII file name part: accents removed, everything else that is not [A-Za-z0-9._-] → "_". */
export function safeName(name, fallback = 'bestand') {
  const s = String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 60);
  return s || fallback;
}

function splitExt(name) {
  const m = /^(.*?)(\.[A-Za-z0-9]{1,5})?$/.exec(String(name || ''));
  return { base: m[1], ext: (m[2] || '').toLowerCase() };
}

/**
 * @param {object} doc  mapper document
 * @param {{hasMedia?:(id:string)=>boolean, fps?:number}} [o]
 *        hasMedia: whether the file of a media id is available (IndexedDB) — else the export
 *        shows the same "media ontbreekt" picture as the app
 * @returns {{
 *   projector:{width:number,height:number}, fps:number, duration:number,
 *   template:string, reference:string,
 *   files:object[],      {path, role:'media'|'pattern'|'status', mediaId?, name?, pattern?, label?, kind?}
 *   surfaces:object[]    {id, name, index, visible, opacity, feather, cols, rows, mode, content,
 *                         picture, pictureSettings, surface, warp}
 * }}
 */
export function planMapperExport(doc, { hasMedia = () => true, fps = DEFAULT_FPS } = {}) {
  const files = [];
  const taken = new Set([TEMPLATE_FILE.toLowerCase(), REFERENCE_FILE.toLowerCase()]);
  const byKey = new Map();
  const unique = (base, ext) => {
    let path = `${EXPORT_DIR}/${base}${ext}`;
    for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${EXPORT_DIR}/${base}-${n}${ext}`;
    taken.add(path.toLowerCase());
    return path;
  };
  const file = (key, make) => {
    let f = byKey.get(key);
    if (!f) {
      f = make();
      byKey.set(key, f);
      files.push(f);
    }
    return f;
  };

  const surfaces = doc.surfaces.map((s, index) => {
    const warp = warpOf(s);
    let picture;
    let plain = false;
    if (s.source === 'color') {
      picture = { type: 'color', color: s.color };
    } else if (s.source === 'media' && s.mediaId) {
      const meta = doc.media.find((m) => m.id === s.mediaId) || null;
      if (meta && hasMedia(meta.id)) {
        const f = file(`media|${meta.id}`, () => {
          const { base, ext } = splitExt(meta.name);
          return { path: unique(safeName(base, 'media'), ext || (meta.kind === 'video' ? '.mp4' : '.png')), role: 'media', mediaId: meta.id, name: meta.name, kind: meta.kind };
        });
        picture = { type: 'file', file: f.path, kind: meta.kind, muted: meta.muted !== false, duration: meta.kind === 'video' ? Number(meta.duration) || 0 : 0 };
      } else {
        plain = true; // status pictures are shown uncropped and unrotated, like in the app
        const name = meta ? meta.name : '';
        const f = file(`missing|${s.mediaId}`, () => ({ path: unique(`ontbreekt-${safeName(splitExt(name).base, 'media')}`, '.png'), role: 'status', status: 'missing', label: name, kind: 'image' }));
        picture = { type: 'file', file: f.path, kind: 'image', missing: name || '?' };
      }
    } else if (s.source === 'interactive') {
      // live content cannot be exported: a still with its name marks the surface
      plain = true;
      const app = findApp(s.app);
      const name = app ? app.name : s.app;
      const f = file(`interactive|${name}`, () => ({ path: unique(`interactief-${safeName(name, 'inhoud')}`, '.png'), role: 'status', status: 'interactive', label: name, kind: 'image' }));
      picture = { type: 'file', file: f.path, kind: 'image', interactive: name };
    } else {
      const p = PATTERNS.find((x) => x.id === s.pattern) || PATTERNS[0];
      const label = p.id === 'grid' ? s.name : '';
      const f = file(`pattern|${p.id}|${label}`, () => ({
        path: unique(p.id === 'grid' ? `patroon-raster-${safeName(s.name, s.id)}` : `patroon-${PATTERN_FILES[p.id] || p.id}`, '.png'),
        role: 'pattern',
        pattern: p.id,
        label,
        kind: 'image',
      }));
      picture = { type: 'file', file: f.path, kind: 'image', pattern: p.id };
    }
    return {
      id: s.id,
      name: s.name,
      index,
      visible: !!s.visible,
      opacity: s.opacity,
      feather: s.feather,
      cols: s.cols,
      rows: s.rows,
      mode: warp.mode,
      content: contentSize(s, warp),
      picture,
      pictureSettings: plain ? PLAIN_PICTURE : { flipX: !!s.flipX, flipY: !!s.flipY, rotation: s.rotation, crop: s.crop.slice() },
      surface: s,
      warp,
    };
  });

  const videoLengths = surfaces.filter((x) => x.picture.kind === 'video' && x.picture.duration > 0).map((x) => x.picture.duration);
  const seconds = videoLengths.length ? Math.max(...videoLengths) : STILL_DURATION;
  const duration = Math.max(1, Math.ceil(seconds * fps - 1e-6)) / fps;
  return {
    projector: { width: doc.projector.width, height: doc.projector.height },
    fps,
    duration,
    template: TEMPLATE_FILE,
    reference: REFERENCE_FILE,
    files,
    surfaces,
  };
}

/** "#rrggbb" → [r, g, b] in 0…1 */
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Time stamp for file names: 20261204-1530 */
export function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}
