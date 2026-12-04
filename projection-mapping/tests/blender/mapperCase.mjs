/**
 * mapperCase.mjs — a 2D mapping export for the real-Blender check (run-blender-check.mjs):
 * the script exactly as the app generates it, the pictures it refers to, and witness points whose
 * colour in the rendered beamer image is known from the app's own maths (warp + picture
 * transform): perspective quad with a cropped, mirrored, turned picture; a bent grid; a colour
 * with a soft edge; a hidden surface; a half transparent surface; a looping video.
 */
import fs from 'node:fs';
import path from 'node:path';

import { createDefaultMapperDoc, makeSurface } from '../../src/mapper/surfaces.js';
import { outlinePolygon, pointInPolygon } from '../../src/mapper/warp.js';
import { pictureMatrix } from '../../src/mapper/pictureTransform.js';
import { planMapperExport } from '../../src/export/mapperExportPlan.js';
import { generateBlenderMapperScript, blenderData, BLENDER_SCRIPT_NAME } from '../../src/export/blenderMapperExport.js';
import { encodePng } from '../helpers/png.mjs';

const QUAD_A = { tl: [255, 0, 0], tr: [0, 255, 0], bl: [0, 0, 255], br: [255, 255, 0] };
const QUAD_B = { tl: [255, 255, 255], tr: [255, 0, 255], bl: [0, 255, 255], br: [255, 128, 0] };
const quadrant = (q, a, b) => (b < 0.5 ? (a < 0.5 ? q.tl : q.tr) : a < 0.5 ? q.bl : q.br);
const smoothstep = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export function buildMapperCase(outDir) {
  const dir = path.join(outDir, 'mapper2d');
  fs.mkdirSync(path.join(dir, 'bestanden'), { recursive: true });
  const doc = createDefaultMapperDoc();
  doc.media.push(
    { id: 'm1', name: 'kwadranten.png', kind: 'image', mime: 'image/png', size: 1, width: 64, height: 48, duration: 0, muted: true },
    { id: 'm2', name: 'kwadranten twee.png', kind: 'image', mime: 'image/png', size: 1, width: 64, height: 48, duration: 0, muted: true },
    { id: 'm3', name: 'clip.mp4', kind: 'video', mime: 'video/mp4', size: 1, width: 64, height: 48, duration: 0.24, muted: true },
  );
  const s1 = doc.surfaces[0];
  Object.assign(s1, {
    name: 'Gevel',
    points: [[640.5, 230.5], [1250.5, 180.5], [380.5, 880.5], [1530.5, 930.5]],
    source: 'media',
    mediaId: 'm1',
    rotation: 90,
    flipX: true,
    crop: [0.1, 0.05, 0.8, 0.9],
  });
  const s2 = makeSurface(doc, { cols: 3, rows: 3, rect: [60, 60, 560, 460], name: 'Raster' });
  s2.points[4] = [s2.points[4][0] + 30, s2.points[4][1] + 18];
  Object.assign(s2, { source: 'media', mediaId: 'm2', flipY: true });
  doc.surfaces.push(s2);
  const s3 = makeSurface(doc, { rect: [1600, 80, 1880, 300], name: 'Kleur' });
  Object.assign(s3, { source: 'color', color: '#20c0ff', feather: 0.25 });
  doc.surfaces.push(s3);
  const s4 = makeSurface(doc, { rect: [1600, 600, 1880, 900], name: 'Verborgen' });
  Object.assign(s4, { source: 'color', color: '#ffffff', visible: false });
  doc.surfaces.push(s4);
  const s5 = makeSurface(doc, { rect: [100, 700, 300, 1000], name: 'Half' });
  Object.assign(s5, { source: 'color', color: '#ff8000', opacity: 0.5 });
  doc.surfaces.push(s5);
  const s6 = makeSurface(doc, { rect: [1300, 30, 1550, 170], name: 'Video' });
  Object.assign(s6, { source: 'media', mediaId: 'm3' });
  doc.surfaces.push(s6);

  const plan = planMapperExport(doc);
  fs.writeFileSync(path.join(dir, BLENDER_SCRIPT_NAME), generateBlenderMapperScript(plan));
  const png = (q) => encodePng(64, 48, (x, y) => [...quadrant(q, x / 64, y / 48), 255]);
  fs.writeFileSync(path.join(dir, 'bestanden', 'kwadranten.png'), png(QUAD_A));
  fs.writeFileSync(path.join(dir, 'bestanden', 'kwadranten_twee.png'), png(QUAD_B));
  fs.writeFileSync(path.join(dir, plan.template), encodePng(64, 36, () => [0, 0, 0, 0]));
  fs.writeFileSync(path.join(dir, plan.reference), encodePng(64, 36, () => [0, 0, 0, 255]));
  const files = plan.files.map((f) => f.path).sort();
  if (files.join() !== 'bestanden/clip.mp4,bestanden/kwadranten.png,bestanden/kwadranten_twee.png') throw new Error(`unexpected files ${files}`);

  // witnesses: what the app shows at these beamer pixels
  const polys = plan.surfaces.map((sd) => outlinePolygon(sd.warp, sd.surface));
  const coveredAbove = (k, p) => plan.surfaces.some((sd, j) => j > k && sd.visible && pointInPolygon(p, polys[j]));
  const witnesses = [];
  const add = (k, u, v, rgb, tol, what, frame = 1) => {
    const p = plan.surfaces[k].warp.map(u, v);
    if (coveredAbove(k, p)) return;
    witnesses.push({ x: Math.floor(p[0]), y: Math.floor(p[1]), rgb, tol, what, frame });
  };
  for (const [k, q] of [[0, QUAD_A], [1, QUAD_B]]) {
    const M = pictureMatrix(plan.surfaces[k].pictureSettings);
    for (let u = 0.1; u < 0.91; u += 0.08) {
      for (let v = 0.1; v < 0.91; v += 0.08) {
        const a = M[0] * u + M[1] * v + M[2];
        const b = M[3] * u + M[4] * v + M[5];
        if (Math.abs(a - 0.5) < 0.1 || Math.abs(b - 0.5) < 0.1) continue; // texture blur at the quadrant borders
        add(k, u, v, quadrant(q, a, b), 3, `${plan.surfaces[k].name} (${u.toFixed(2)}, ${v.toFixed(2)})`);
      }
    }
  }
  const c3 = [0x20, 0xc0, 0xff];
  add(2, 0.5, 0.5, c3, 3, 'Kleur, midden');
  const edge = smoothstep(0, 0.25, 0.1);
  add(2, 0.1, 0.5, c3.map((c) => Math.round(c * edge)), 6, 'Kleur, zachte rand');
  add(3, 0.5, 0.5, [0, 0, 0], 2, 'Verborgen vlak');
  add(4, 0.5, 0.5, [128, 64, 0], 6, 'Half doorzichtig');
  add(5, 0.5, 0.5, [255, 0, 0], 14, 'Video beeld 1', 1);
  add(5, 0.5, 0.5, [0, 255, 0], 14, 'Video beeld 4', 4);
  add(5, 0.5, 0.5, [0, 0, 255], 14, 'Video beeld 6', 6);
  add(5, 0.5, 0.5, [255, 0, 0], 14, 'Video beeld 7 = beeld 1 (herhalen)', 7);
  witnesses.push({ x: 1900, y: 1060, rgb: [0, 0, 0], tol: 1, what: 'zwarte achtergrond', frame: 1 });

  const data = blenderData(plan);
  const expected = {
    script: BLENDER_SCRIPT_NAME,
    width: 1920,
    height: 1080,
    fps: 25,
    frame_end: 6,
    samples: 16,
    missing: [],
    movies: [{ file: 'bestanden/clip.mp4', fps: 25, width: 64, height: 48, frames_per_color: 2, colors: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }],
    surfaces: data.surfaces.map((s) => ({ name: s.name, visible: s.visible, segU: s.segU, segV: s.segV })),
    witnesses,
  };
  const expectedPath = path.join(dir, 'expected.json');
  fs.writeFileSync(expectedPath, JSON.stringify(expected, null, 1));
  return { name: 'mapper_2d_export', dir, expectedPath, witnesses: witnesses.length };
}
