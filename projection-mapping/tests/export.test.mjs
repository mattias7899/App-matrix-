/**
 * 2D exports (run with `npm test`): picture transform, export geometry, ZIP writer, export plan,
 * the After Effects script (run in a mock After Effects with ExtendScript's ES3 limits) and the
 * Blender script (syntax; the real Blender run is `npm run test:blender`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { squareToQuad, apply } from '../src/mapper/homography.js';
import { warpOf, createWarp } from '../src/mapper/warp.js';
import { createDefaultMapperDoc, makeSurface } from '../src/mapper/surfaces.js';
import { uvMatrix, pictureMatrix, layerTransform, PLAIN_PICTURE } from '../src/mapper/pictureTransform.js';
import { contentSize, cornerPinCells, meshTessellation } from '../src/mapper/exportGeometry.js';
import { createZip, crc32 } from '../src/export/zip.js';
import { planMapperExport, safeName, TEMPLATE_FILE, REFERENCE_FILE } from '../src/export/mapperExportPlan.js';
import { generateAfterEffectsScript, afterEffectsData, es3Literal } from '../src/export/afterEffectsExport.js';
import { generateBlenderMapperScript, blenderData, BLENDER_SCRIPT_NAME } from '../src/export/blenderMapperExport.js';
import { runAfterEffectsScript, mapThroughLayer, layerToComp, findItem, itemsOfType } from './helpers/aeMock.mjs';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const PIN = [
  [640.5, 230.5],
  [1250.5, 180.5],
  [380.5, 880.5],
  [1530.5, 930.5],
]; // TL TR BL BR, row-major like a surface

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A document with every kind of surface the exports have to handle. */
function sampleDoc() {
  const doc = createDefaultMapperDoc();
  doc.media.push(
    { id: 'm1', name: 'Gevel één.png', kind: 'image', mime: 'image/png', size: 10, width: 640, height: 480, duration: 0, muted: true },
    { id: 'm2', name: 'clip.webm', kind: 'video', mime: 'video/webm', size: 10, width: 320, height: 240, duration: 4.2, muted: false },
    { id: 'm3', name: 'weg.png', kind: 'image', mime: 'image/png', size: 10, width: 100, height: 100, duration: 0, muted: true },
  );
  const q = doc.surfaces[0];
  q.points = PIN.map((p) => p.slice());
  Object.assign(q, { source: 'media', mediaId: 'm1', rotation: 90, flipX: true, crop: [0.1, 0.05, 0.8, 0.9] });
  const g = makeSurface(doc, { cols: 3, rows: 3, rect: [60, 60, 560, 460] });
  g.points[4] = [g.points[4][0] + 18, g.points[4][1] + 11];
  Object.assign(g, { source: 'media', mediaId: 'm2', feather: 0.1 });
  doc.surfaces.push(g);
  const c = makeSurface(doc, { rect: [1600, 80, 1880, 300] });
  Object.assign(c, { source: 'color', color: '#20c0ff', feather: 0.2, opacity: 0.8 });
  doc.surfaces.push(c);
  const h = makeSurface(doc, { rect: [1500, 600, 1800, 900] });
  Object.assign(h, { source: 'pattern', pattern: 'grid', visible: false });
  doc.surfaces.push(h);
  const m = makeSurface(doc, { rect: [100, 700, 300, 1000] });
  Object.assign(m, { source: 'media', mediaId: 'm3', rotation: 180 });
  doc.surfaces.push(m);
  const d = makeSurface(doc, { rect: [1300, 40, 1500, 160] });
  Object.assign(d, { source: 'media', mediaId: 'm2' }); // same video again: one file
  doc.surfaces.push(d);
  return doc;
}

/* ------------------------------------------------------------------ picture transform */

test('uvMatrix: same texture mapping as before the move (T·C·R·F)', () => {
  const R = { 0: [1, 0, 0, 0, 1, 0, 0, 0, 1], 90: [0, 1, 0, -1, 0, 1, 0, 0, 1], 180: [-1, 0, 1, 0, -1, 1, 0, 0, 1], 270: [0, -1, 1, 1, 0, 0, 0, 0, 1] };
  const mul = (A, B) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]));
  for (const flipX of [false, true]) {
    for (const flipY of [false, true]) {
      for (const rotation of [0, 90, 180, 270]) {
        const s = { flipX, flipY, rotation, crop: [0.1, 0.2, 0.5, 0.6] };
        const F = [flipX ? -1 : 1, 0, flipX ? 1 : 0, 0, flipY ? -1 : 1, flipY ? 1 : 0, 0, 0, 1];
        const expected = mul([1, 0, 0, 0, -1, 1, 0, 0, 1], mul([0.5, 0, 0.1, 0, 0.6, 0.2, 0, 0, 1], mul(R[rotation], F)));
        uvMatrix(s).forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-12));
      }
    }
  }
});

test('layerTransform: the picture layer shows exactly what the surface shows (all mirrors, turns, crops)', () => {
  const rand = rng(7);
  for (const flipX of [false, true]) {
    for (const flipY of [false, true]) {
      for (const rotation of [0, 90, 180, 270]) {
        const crop = [rand() * 0.3, rand() * 0.3, 0.4 + rand() * 0.3, 0.4 + rand() * 0.3];
        const s = { flipX, flipY, rotation, crop };
        const [cw, ch] = [817, 433];
        const [iw, ih] = [1280, 720];
        const t = layerTransform(s, cw, ch);
        assert.ok([0, 90, 180, 270].includes(t.rotation));
        const M = pictureMatrix(s);
        const r = (t.rotation * Math.PI) / 180;
        const [cs, sn] = [Math.round(Math.cos(r)), Math.round(Math.sin(r))];
        for (const [u, v] of [[0, 0], [1, 0], [0, 1], [0.3, 0.8], [1, 1]]) {
          const a = M[0] * u + M[1] * v + M[2];
          const b = M[3] * u + M[4] * v + M[5];
          // picture pixel → layer transform (anchor at the centre) → content pixel
          const dx = (a * iw - iw / 2) * (t.factor[0] / iw);
          const dy = (b * ih - ih / 2) * (t.factor[1] / ih);
          const q = [t.position[0] + cs * dx - sn * dy, t.position[1] + sn * dx + cs * dy];
          assert.ok(dist(q, [u * cw, v * ch]) < 1e-9, `${flipX} ${flipY} ${rotation} (${u},${v}) → ${q}`);
        }
      }
    }
  }
  assert.deepEqual(layerTransform(PLAIN_PICTURE, 400, 300), { rotation: 0, position: [200, 150], factor: [400, 300] });
});

/* ------------------------------------------------------------------ geometry */

test('contentSize: a rectangle keeps its size; perspective takes the longest edges', () => {
  const doc = createDefaultMapperDoc();
  const s = makeSurface(doc, { rect: [100, 100, 740, 460] });
  assert.deepEqual(contentSize(s), { width: 640, height: 360 });
  const q = { ...s, points: PIN.map((p) => p.slice()) };
  const size = contentSize(q);
  assert.equal(size.width, Math.round(dist(PIN[2], PIN[3])));
  assert.equal(size.height, Math.round(dist(PIN[1], PIN[3])));
});

test('cornerPinCells: a perspective quad (and an unbent perspective grid) is one exact Corner Pin', () => {
  const doc = createDefaultMapperDoc();
  const q = { ...makeSurface(doc), points: PIN.map((p) => p.slice()) };
  const cells = cornerPinCells(q);
  assert.equal(cells.cells.length, 1);
  assert.ok(cells.maxError < 1e-6);
  cells.nodes.flat().forEach((p, i) => assert.ok(dist(p, PIN[i]) < 1e-9));
  const H = squareToQuad(PIN[0], PIN[1], PIN[3], PIN[2]);
  const grid = { cols: 4, rows: 3, interpolation: 'smooth', points: [] };
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) grid.points.push(apply(H, c / 3, r / 2));
  assert.equal(cornerPinCells(grid).cells.length, 1);
});

test('cornerPinCells: a bent grid is tiled without gaps by cells within the tolerance', () => {
  const doc = createDefaultMapperDoc();
  for (const [cols, rows, bend] of [[3, 3, 25], [4, 3, 12], [5, 5, 8]]) {
    const g = makeSurface(doc, { cols, rows, rect: [300, 200, 1400, 900] });
    const mid = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
    g.points[mid] = [g.points[mid][0] + bend, g.points[mid][1] - bend * 0.6];
    const warp = warpOf(g);
    for (const tol of [0.5, 1]) {
      const res = cornerPinCells(g, { tolerancePx: tol, maxCells: 2000 });
      const { width: cw, height: ch, xs, ys } = res;
      assert.equal(xs[0], 0);
      assert.equal(xs[xs.length - 1], cw);
      assert.equal(ys[0], 0);
      assert.equal(ys[ys.length - 1], ch);
      xs.slice(1).forEach((x, i) => assert.ok(Number.isInteger(x) && x > xs[i]));
      ys.slice(1).forEach((y, i) => assert.ok(Number.isInteger(y) && y > ys[i]));
      assert.equal(res.cells.length, (xs.length - 1) * (ys.length - 1));
      assert.ok(res.maxError <= tol, `${cols}x${rows}: ${res.maxError}`);
      // independent, denser check of every cell
      let worst = 0;
      for (const cell of res.cells) {
        const n = res.nodes;
        const H = squareToQuad(n[cell.row][cell.col], n[cell.row][cell.col + 1], n[cell.row + 1][cell.col + 1], n[cell.row + 1][cell.col]);
        for (let b = 0; b <= 12; b++) {
          for (let a = 0; a <= 12; a++) {
            const x = cell.x0 + ((cell.x1 - cell.x0) * a) / 12;
            const y = cell.y0 + ((cell.y1 - cell.y0) * b) / 12;
            worst = Math.max(worst, dist(apply(H, a / 12, b / 12), warp.map(x / cw, y / ch)));
          }
        }
      }
      assert.ok(worst <= tol * 1.15, `${cols}x${rows} tol ${tol}: dense error ${worst}`);
    }
  }
});

test('meshTessellation: the piecewise-linear mesh stays within 0.1 px of the warp', () => {
  const doc = createDefaultMapperDoc();
  const q = { ...makeSurface(doc), points: PIN.map((p) => p.slice()) };
  const g = makeSurface(doc, { cols: 3, rows: 3, rect: [300, 200, 1400, 900] });
  g.points[4] = [g.points[4][0] + 60, g.points[4][1] + 40];
  const rect = makeSurface(doc, { rect: [10, 10, 200, 100] });
  for (const s of [q, g, rect]) {
    const warp = createWarp(s);
    const m = meshTessellation(s);
    assert.ok(m.maxError <= 0.1, `error ${m.maxError}`);
    assert.equal(m.positions.length, (m.segU + 1) * (m.segV + 1) * 2);
    const at = (i, j) => [m.positions[2 * (j * (m.segU + 1) + i)], m.positions[2 * (j * (m.segU + 1) + i) + 1]];
    let worst = 0;
    const rand = rng(3);
    for (let k = 0; k < 4000; k++) {
      const u = rand();
      const v = rand();
      const i = Math.min(m.segU - 1, Math.floor(u * m.segU));
      const j = Math.min(m.segV - 1, Math.floor(v * m.segV));
      const tu = u * m.segU - i;
      const tv = v * m.segV - j;
      const [A, B, C, D] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      const p = tu >= tv ? [0, 1].map((d) => A[d] + tu * (B[d] - A[d]) + tv * (D[d] - B[d])) : [0, 1].map((d) => A[d] + tv * (C[d] - A[d]) + tu * (D[d] - C[d]));
      worst = Math.max(worst, dist(p, warp.map(u, v)));
    }
    assert.ok(worst <= 0.15, `dense error ${worst}`);
  }
  assert.equal(meshTessellation(rect).segU, 1); // a rectangle needs nothing more than its corners
});

/* ------------------------------------------------------------------ ZIP */

test('createZip: valid archive (UTF-8 names, strings, bytes, large Blob) — checked with Python zipfile', async (t) => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const big = new Uint8Array(3 * 1024 * 1024 + 17);
  const rand = rng(11);
  for (let i = 0; i < big.length; i++) big[i] = (rand() * 256) | 0;
  const files = [
    { name: 'map/LEESMIJ.txt', data: 'Één beamer — “mapping” ✓\n' },
    { name: 'map/bestanden/a.bin', data: new Uint8Array([0, 1, 2, 255]) },
    { name: 'map/bestanden/groot.bin', data: new Blob([big]) },
    { name: 'map/bestanden/leeg.txt', data: '' },
  ];
  const zip = await createZip(files, { date: new Date(2026, 11, 4, 15, 30, 10) });
  assert.equal(zip.type, 'application/zip');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-zip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'test.zip');
  fs.writeFileSync(file, Buffer.from(await zip.arrayBuffer()));
  const py = spawnSync(
    'python3',
    [
      '-c',
      `import sys, zipfile, hashlib, json
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
print(json.dumps([[i.filename, i.file_size, i.compress_type, i.date_time[:5], hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()]))`,
      file,
    ],
    { encoding: 'utf8' },
  );
  if (py.error) return t.skip('python3 not available');
  assert.equal(py.status, 0, py.stderr);
  const listed = JSON.parse(py.stdout);
  const crypto = await import('node:crypto');
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  assert.deepEqual(
    listed.map((l) => l[0]),
    files.map((f) => f.name),
  );
  assert.deepEqual(listed[0], ['map/LEESMIJ.txt', Buffer.byteLength(files[0].data), 0, [2026, 12, 4, 15, 30], sha(Buffer.from(files[0].data))]);
  assert.equal(listed[2][1], big.length);
  assert.equal(listed[2][4], sha(big));
  await assert.rejects(createZip([{ name: 'a', data: '1' }, { name: 'a', data: '2' }]), /dubbele/);
});

/* ------------------------------------------------------------------ plan */

test('planMapperExport: unique ASCII file names, shared media once, missing media as status picture', () => {
  const doc = sampleDoc();
  const plan = planMapperExport(doc, { hasMedia: (id) => id !== 'm3' });
  const paths = plan.files.map((f) => f.path);
  assert.deepEqual(paths, ['bestanden/Gevel_een.png', 'bestanden/clip.webm', 'bestanden/patroon-raster-Vlak_4.png', 'bestanden/ontbreekt-weg.png']);
  assert.equal(new Set(paths.map((p) => p.toLowerCase())).size, paths.length);
  assert.ok(paths.every((p) => /^bestanden\/[A-Za-z0-9._-]+$/.test(p)));
  assert.ok(!paths.includes(TEMPLATE_FILE) && !paths.includes(REFERENCE_FILE));
  const [q, g, c, h, m, d] = plan.surfaces;
  assert.equal(q.picture.file, 'bestanden/Gevel_een.png');
  assert.deepEqual(q.pictureSettings, { flipX: true, flipY: false, rotation: 90, crop: [0.1, 0.05, 0.8, 0.9] });
  assert.equal(g.picture.kind, 'video');
  assert.equal(g.picture.muted, false);
  assert.equal(d.picture.file, g.picture.file);
  assert.deepEqual(c.picture, { type: 'color', color: '#20c0ff' });
  assert.equal(h.visible, false);
  assert.equal(m.picture.file, 'bestanden/ontbreekt-weg.png');
  assert.deepEqual(m.pictureSettings, PLAIN_PICTURE); // status pictures are not rotated, like in the app
  assert.equal(plan.duration, Math.ceil(4.2 * 30) / 30);
  assert.equal(planMapperExport(createDefaultMapperDoc()).duration, 10);
  assert.equal(safeName('../../etc/passwd'), 'etc_passwd');
  assert.equal(safeName('Één • twee'), 'Een_twee');
});

/* ------------------------------------------------------------------ After Effects */

async function loadAcorn() {
  const candidates = ['acorn', '/opt/node-tools/node_modules/acorn/dist/acorn.mjs'];
  for (const dir of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) candidates.push(path.join(dir, 'acorn', 'dist', 'acorn.mjs'));
  for (const c of candidates) {
    try {
      return await import(c);
    } catch {
      /* next */
    }
  }
  return null;
}

const AE_FILES = {
  'bestanden/Gevel_een.png': { width: 640, height: 480 },
  'bestanden/clip.webm': { width: 320, height: 240, duration: 4.2, hasAudio: true },
  'bestanden/patroon-raster-Vlak_4.png': { width: 1024, height: 1024 },
  'bestanden/ontbreekt-weg.png': { width: 1024, height: 1024 },
  'bestanden/sjabloon.png': { width: 1920, height: 1080 },
  'bestanden/projectiebeeld.png': { width: 1920, height: 1080 },
};

test('After Effects script: plain ES3 + ASCII, runs in a mock After Effects without ES5 functions', async (t) => {
  const plan = planMapperExport(sampleDoc(), { hasMedia: (id) => id !== 'm3' });
  const jsx = generateAfterEffectsScript(plan, { generatedAt: new Date(Date.UTC(2026, 11, 4, 12)) });
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(jsx), 'script must be ASCII');
  for (const bad of [/=>/, /\blet\s/, /\bconst\s/, /`/, /\bclass\s/, /\.\.\.[\w$[(]/, /\.forEach\(/, /\.map\(/, /\.indexOf\(/, /JSON\./, /\.trim\(/]) assert.ok(!bad.test(jsx), `ES3: ${bad}`);
  const acorn = await loadAcorn();
  if (acorn) acorn.parse(jsx, { ecmaVersion: 3, allowReturnOutsideFunction: false });
  else t.diagnostic('acorn not found: ES3 syntax check skipped (regex checks done)');
  assert.ok(es3Literal({ a: 'é ' }).includes('\\u00e9\\u2028'));

  const run = runAfterEffectsScript(jsx, { scriptPath: '/export/pm.jsx', files: AE_FILES });
  assert.deepEqual(run.undo, ['begin:Projection mapping 2D', 'end']);
  assert.equal(run.alerts.length, 1);
  assert.match(run.alerts[0], /opgebouwd: 6 vlak/);
  assert.doesNotMatch(run.alerts[0], /Niet gevonden/);
});

test('After Effects script: every surface lands where the app puts it (Corner Pin / cells), picture, mask, audio', () => {
  const doc = sampleDoc();
  const plan = planMapperExport(doc, { hasMedia: (id) => id !== 'm3' });
  const data = afterEffectsData(plan);
  const { project } = runAfterEffectsScript(generateAfterEffectsScript(plan), { scriptPath: '/export/pm.jsx', files: AE_FILES });
  const main = findItem(project, 'Beamer 1920x1080');
  assert.ok(main && main.openedInViewer);
  assert.deepEqual([main.width, main.height, main.frameRate], [1920, 1080, 30]);
  assert.ok(Math.abs(main.duration - plan.duration) < 1e-9);
  const layers = main.layers.list; // top first
  assert.deepEqual(
    layers.map((l) => l.name),
    ['Sjabloon (hulplaag, wordt niet gerenderd)', 'Vlak 6', 'Vlak 5', 'Vlak 4', 'Vlak 3', 'Vlak 2', 'Vlak 1', 'Projectiebeeld uit de app (referentie)'],
  );
  assert.ok(layers[0].guideLayer && layers[0].locked);
  assert.ok(layers[7].guideLayer && !layers[7].enabled);
  const byName = (n) => layers.find((l) => l.name === n);
  assert.equal(byName('Vlak 4').enabled, false); // hidden surface
  assert.equal(byName('Vlak 3').transform.property('ADBE Opacity').value, 80);

  plan.surfaces.forEach((sd, k) => {
    const S = data.surfaces[k];
    const layer = byName(sd.name);
    const [cw, ch] = S.content;
    const content = findItem(project, S.comp);
    assert.deepEqual([content.width, content.height], [cw, ch]);
    // content pixel → beamer pixel, through whatever the script built
    let toBeamer;
    if (S.xs.length === 2 && S.ys.length === 2) {
      assert.equal(layer.source, content);
      toBeamer = (p) => mapThroughLayer(layer, p);
    } else {
      const warpComp = layer.source;
      assert.equal(warpComp.name, S.warpComp);
      const cells = warpComp.layers.list;
      assert.equal(cells.length, (S.xs.length - 1) * (S.ys.length - 1));
      assert.ok(cells.every((c) => c.blendingMode === 'ALPHA_ADD'));
      // the content plays its sound once, not once per cell
      const audible = cells.filter((c) => c.source.layers.list[0].audioEnabled);
      assert.equal(audible.length, sd.picture.kind === 'video' ? 1 : 0);
      assert.equal(audible[0] || cells[0], cells[cells.length - 1]); // the first cell added = bottom layer
      toBeamer = (p) => {
        for (const cellLayer of cells) {
          const inner = cellLayer.source.layers.list[0];
          const q = layerToComp(inner, p); // content → cell comp
          if (q[0] >= -1e-9 && q[1] >= -1e-9 && q[0] <= cellLayer.source.width + 1e-9 && q[1] <= cellLayer.source.height + 1e-9) {
            return layerToComp(layer, mapThroughLayer(cellLayer, q));
          }
        }
        throw new Error(`content point ${p} is in no cell`);
      };
    }
    let worst = 0;
    const rand = rng(k + 1);
    for (let i = 0; i < 400; i++) {
      const u = i < 4 ? [0, 1, 0, 1][i] : rand();
      const v = i < 4 ? [0, 0, 1, 1][i] : rand();
      worst = Math.max(worst, dist(toBeamer([u * cw, v * ch]), sd.warp.map(u, v)));
    }
    assert.ok(worst <= S.maxError + 0.01, `${sd.name}: ${worst} px (cells claim ${S.maxError})`);
    if (S.xs.length === 2 && S.ys.length === 2) assert.ok(worst < 0.01, `${sd.name}: quad must be exact, ${worst}`);

    // the picture inside the content composition
    const pic = content.layers.list[content.layers.list.length - 1];
    if (sd.picture.type === 'color') {
      assert.deepEqual(pic.source.color, [0x20 / 255, 0xc0 / 255, 1].map((x) => Math.round(x * 1000) / 1000));
      assert.deepEqual([pic.source.width, pic.source.height], [cw, ch]);
    } else {
      const info = AE_FILES[sd.picture.file];
      const M = pictureMatrix(sd.pictureSettings);
      for (const [u, v] of [[0, 0], [1, 0.5], [0.25, 1], [0.7, 0.3]]) {
        const a = M[0] * u + M[1] * v + M[2];
        const b = M[3] * u + M[4] * v + M[5];
        assert.ok(dist(layerToComp(pic, [a * info.width, b * info.height]), [u * cw, v * ch]) < 0.01);
      }
      if (sd.picture.kind === 'video') {
        assert.equal(pic.source.mainSource.loop, Math.ceil(plan.duration / 4.2 - 1e-6));
        assert.equal(pic.audioEnabled, !sd.picture.muted);
      }
    }
    // soft edge: mask on the content, inset by half the feather, feather = feather × size
    const masked = S.xs.length === 2 && S.ys.length === 2 ? [layer] : layer.source.layers.list.map((c) => c.source.layers.list[0]);
    for (const L of masked) {
      if (sd.feather > 0) {
        const mask = L.masks.items[0];
        const f = [sd.feather * cw, sd.feather * ch];
        assert.deepEqual(mask.property('ADBE Mask Feather').value, f);
        assert.deepEqual(mask.property('ADBE Mask Shape').value.vertices, [
          [f[0] / 2, f[1] / 2],
          [cw - f[0] / 2, f[1] / 2],
          [cw - f[0] / 2, ch - f[1] / 2],
          [f[0] / 2, ch - f[1] / 2],
        ]);
      } else {
        assert.equal(L.masks.items.length, 0);
      }
    }
  });
  // the shared video is imported once; project tidy
  assert.equal(itemsOfType(project, 'FootageItem').filter((f) => f.file.endsWith('clip.webm')).length, 1);
});

test('After Effects script: a missing file becomes a magenta placeholder and is reported', () => {
  const plan = planMapperExport(sampleDoc(), { hasMedia: (id) => id !== 'm3' });
  const files = { ...AE_FILES };
  delete files['bestanden/Gevel_een.png'];
  files['bestanden/clip.webm'] = { ...files['bestanden/clip.webm'], unreadable: true };
  const run = runAfterEffectsScript(generateAfterEffectsScript(plan), { scriptPath: '/export/pm.jsx', files });
  assert.match(run.alerts[0], /Niet gevonden[\s\S]*Gevel_een\.png[\s\S]*clip\.webm \(kan niet worden ingelezen/);
  const solids = itemsOfType(run.project, 'SolidItem').filter((s) => s.name.startsWith('ONTBREEKT'));
  assert.equal(solids.length, 3); // the image and both video surfaces
  assert.ok(solids.every((s) => s.color.join() === '1,0,1'));
});

/* ------------------------------------------------------------------ Blender */

test('Blender script: valid Python, data matches the plan (mesh, UV map "Beeld", picture, layers)', (t) => {
  const plan = planMapperExport(sampleDoc(), { hasMedia: (id) => id !== 'm3' });
  const py = generateBlenderMapperScript(plan);
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(py), 'script must be ASCII');
  const data = blenderData(plan);
  assert.equal(data.surfaces.length, 6);
  data.surfaces.forEach((S, k) => {
    const sd = plan.surfaces[k];
    assert.equal(S.positions.length, (S.segU + 1) * (S.segV + 1) * 2);
    assert.ok(S.maxError <= 0.1);
    assert.deepEqual([S.positions[0], S.positions[1]], sd.warp.map(0, 0).map((x) => Math.round(x * 100) / 100));
    const m = uvMatrix(sd.pictureSettings);
    S.uv.forEach((x, i) => assert.ok(Math.abs(x - m[i]) < 1e-6));
  });
  assert.equal(data.surfaces[3].visible, false);
  assert.deepEqual(data.surfaces[2].picture, { type: 'color', rgb: [0x20 / 255, 0xc0 / 255, 1].map((x) => Math.round(x * 1e6) / 1e6) });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-py-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, BLENDER_SCRIPT_NAME);
  fs.writeFileSync(file, py);
  const res = spawnSync('python3', ['-c', 'import ast, sys, json; tree = ast.parse(open(sys.argv[1]).read()); src = open(sys.argv[1]).read(); start = src.index("json.loads(r\'\'\'") + 15; end = src.index("\'\'\')", start); d = json.loads(src[start:end]); print(len(d["surfaces"]), d["width"], d["height"])', file], { encoding: 'utf8' });
  if (res.error) return t.skip('python3 not available');
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.trim(), '6 1920 1080');
});
