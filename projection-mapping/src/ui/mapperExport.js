/**
 * mapperExport.js — the export buttons of the 2D video mapper.
 *
 *  Sjabloon (.png)        the beamer image at full resolution with the outline, name, content
 *                         size and corner numbers of every surface: where each animation lands
 *  After Effects (.zip)   script (.jsx) + bestanden/ (media, test patterns, template, beamer image)
 *  Blender (.zip)         script (.py)  + bestanden/ (same files)
 *
 * The packages contain the media files as they were uploaded (from IndexedDB), the built-in test
 * patterns drawn as PNG, and a LEESMIJ.txt. Everything is made in the browser; nothing is sent
 * anywhere.
 */

import { planMapperExport, stamp } from '../export/mapperExportPlan.js';
import { generateAfterEffectsScript, afterEffectsData, AE_SCRIPT_NAME } from '../export/afterEffectsExport.js';
import { generateBlenderMapperScript, BLENDER_SCRIPT_NAME } from '../export/blenderMapperExport.js';
import { createZip } from '../export/zip.js';
import { drawTemplate } from '../mapper/templateImage.js';
import { createCanvas, drawPattern, PATTERN_SIZE } from '../mapper/patterns.js';
import { getMedia } from '../storage/mediaStore.js';
import { downloadBlob } from '../storage/persistence.js';

const toPng = (canvas) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Het PNG-bestand kon niet worden gemaakt.'))), 'image/png'));

function readme(target, plan, extra) {
  const { width: W, height: H } = plan.projector;
  const common = [
    '',
    'Inhoud',
    '  bestanden/sjabloon.png        omtrek, naam, maat en hoeknummers van elk vlak (transparant)',
    '  bestanden/projectiebeeld.png  het beamerbeeld zoals de app het projecteerde',
    '  bestanden/...                 je afbeeldingen en video\'s, en de testbeelden',
    '',
    'Hoeknummers in het sjabloon: 1 = linksboven, 2 = rechtsboven, 3 = rechtsonder, 4 = linksonder',
    'van het beeld op dat vlak. Laat de map "bestanden" naast het script staan.',
    '',
    'Vlakken',
    ...plan.surfaces.map(
      (s) =>
        `  ${s.name}: inhoud ${s.content.width} x ${s.content.height} px, ${s.cols === 2 && s.rows === 2 ? 'quad' : `raster ${s.cols}x${s.rows}`}` +
        `${s.visible ? '' : ', verborgen'}${s.picture.type === 'color' ? `, kleur ${s.picture.color}` : `, ${s.picture.file.replace('bestanden/', '')}`}`,
    ),
    ...extra,
  ];
  if (target === 'ae') {
    return [
      `Projection mapping 2D -> After Effects (${W} x ${H} px)`,
      '',
      '1. Pak deze ZIP uit.',
      '2. After Effects: Bestand > Scripts > Scriptbestand uitvoeren... (File > Scripts > Run Script File...)',
      `   en kies ${AE_SCRIPT_NAME}.`,
      '3. In het project staat de map "Projection mapping 2D":',
      `   - "Beamer ${W}x${H}": render deze compositie en speel haar schermvullend af op de beamer.`,
      '   - "Inhoud per vlak": per vlak een compositie "... - inhoud" op de maat van het vlak.',
      '     Zet je animatie daarin: ze komt vanzelf vervormd op de juiste plek in de beamercompositie.',
      '   - "Sjabloon": hulplaag bovenaan met de omtrek van elk vlak (wordt niet gerenderd).',
      '',
      'Quads staan er met precies dezelfde Corner Pin als in de app. Een raster (mesh warp) kan',
      'After Effects niet via een script nabouwen; het wordt opgedeeld in cellen die elk een eigen',
      'Corner Pin hebben (zie de afwijking per raster hieronder). Zachte rand = masker met feather.',
      'WebM-video: oudere After Effects-versies lezen geen WebM; zet die dan om naar MP4 (H.264)',
      'en gebruik Bestand > Beeldmateriaal vervangen.',
      ...common,
    ].join('\r\n');
  }
  return [
    `Projection mapping 2D -> Blender (${W} x ${H} px)`,
    '',
    '1. Pak deze ZIP uit.',
    `2. Blender 4.2 of nieuwer: Scripting > Open > ${BLENDER_SCRIPT_NAME} > Run Script (Alt+P),`,
    `   of start: blender --python ${BLENDER_SCRIPT_NAME}`,
    '3. Het script maakt de scene "PM_2D_Mapping": een orthografische camera die precies het',
    `   beamerbeeld ziet (${W} x ${H} px, 1 px = 1 mm), per vlak een mesh met het beeld vervormd als`,
    '   in de app (UV-map "Beeld"), en het sjabloon als achtergrond in de cameraweergave.',
    '4. Je eigen animatie: vervang in het materiaal "PM2D <vlak>" de afbeelding, of gebruik de',
    '   UV-map "Beeld" in je eigen materiaal. Render (Ctrl+F12) en speel het resultaat',
    '   schermvullend af op de beamer. Kleuren blijven gelijk (view transform "Standard").',
    '',
    "Video's spelen in een lus; de beeldsnelheid van de scene volgt de (langste) video.",
    'Geluid neemt Blender niet mee in een render van materialen.',
    ...common,
  ].join('\r\n');
}

/**
 * @param {{mstore:object, renderer:import('../render/mapperRenderer.js').MapperRenderer,
 *          media?:import('../mapper/mediaLibrary.js').MediaLibrary, toast:Function}} deps
 */
export function createMapperExport({ mstore, renderer, media = null, toast }) {
  let running = false;

  /**
   * The document to export. A video whose length was unknown when it was added (a WebM straight
   * from a screen recorder only reveals it while playing) gets the length the player knows now.
   */
  function exportDoc() {
    const doc = mstore.doc;
    const known = (m) => {
      const e = media && m.kind === 'video' && !(m.duration > 0) ? media.get(m.id) : null;
      return e && Number.isFinite(e.duration) && e.duration > 0 ? e.duration : 0;
    };
    if (!doc.media.some(known)) return doc;
    return { ...doc, media: doc.media.map((m) => (known(m) ? { ...m, duration: known(m) } : m)) };
  }

  async function availableMedia(doc) {
    const ids = new Set(doc.surfaces.filter((s) => s.source === 'media' && s.mediaId).map((s) => s.mediaId));
    const blobs = new Map();
    for (const id of ids) {
      const rec = await getMedia(id);
      if (rec && rec.blob) blobs.set(id, rec.blob);
    }
    return blobs;
  }

  function projectedImage(doc) {
    renderer.sync(doc);
    return renderer.renderImage(doc.projector.width, doc.projector.height);
  }

  function templateImage(doc, plan, background) {
    const { width: W, height: H } = doc.projector;
    const canvas = createCanvas(W, H);
    const n = doc.surfaces.filter((s) => s.visible).length;
    drawTemplate(canvas.getContext('2d'), doc, {
      background,
      sizes: new Map(plan.surfaces.map((s) => [s.id, s.content])),
      caption: `Projection mapping · ${W} × ${H} px · ${n} ${n === 1 ? 'vlak' : 'vlakken'} · ${new Date().toLocaleString('nl-NL')}`,
    });
    return canvas;
  }

  /** Runs one export with a busy indicator; one at a time. */
  async function guarded(label, fn) {
    if (running) return;
    const doc = mstore.doc;
    if (!doc.surfaces.length) {
      toast('Er zijn geen vlakken om te exporteren.', { kind: 'warn' });
      return;
    }
    running = true;
    mstore.updateUi({ busy: `${label} maken…` });
    await new Promise((r) => setTimeout(r, 30)); // let the busy line appear
    try {
      await fn(exportDoc());
    } catch (err) {
      console.error(err);
      toast(`${label} mislukt: ${err.message || err}`, { kind: 'error', timeout: 10000 });
    } finally {
      running = false;
      mstore.updateUi({ busy: null });
    }
  }

  async function filesFor(doc, plan, blobs) {
    const files = [];
    for (const f of plan.files) {
      if (f.role === 'media') {
        files.push({ name: f.path, data: blobs.get(f.mediaId) });
      } else {
        const canvas = createCanvas(PATTERN_SIZE, PATTERN_SIZE);
        drawPattern(canvas, f.role === 'status' ? f.status : f.pattern, { label: f.label || '', time: 0 });
        files.push({ name: f.path, data: await toPng(canvas) });
      }
    }
    files.push({ name: plan.template, data: await toPng(templateImage(doc, plan, null)) });
    files.push({ name: plan.reference, data: await toPng(projectedImage(doc)) });
    return files;
  }

  async function makePackage(doc, target) {
    const blobs = await availableMedia(doc);
    const plan = planMapperExport(doc, { hasMedia: (id) => blobs.has(id) });
    const when = stamp();
    const folder = `projection-mapping-2d-${target === 'ae' ? 'after-effects' : 'blender'}-${when}`;
    let script;
    let extra = [];
    if (target === 'ae') {
      script = { name: AE_SCRIPT_NAME, data: generateAfterEffectsScript(plan) };
      const data = afterEffectsData(plan);
      extra = data.surfaces
        .filter((s) => s.xs.length > 2 || s.ys.length > 2)
        .map((s) => `  ${s.name}: raster in ${(s.xs.length - 1) * (s.ys.length - 1)} Corner Pin-cellen, max. afwijking ${s.maxError} px`);
      if (extra.length) extra.unshift('', 'Rasters in After Effects');
    } else {
      script = { name: BLENDER_SCRIPT_NAME, data: generateBlenderMapperScript(plan) };
    }
    const missing = plan.files.filter((f) => f.role === 'status' && f.status !== 'interactive').map((f) => f.label || '?');
    if (missing.length) extra.push('', `Niet in deze browser gevonden (vervangen door een testbeeld): ${missing.join(', ')}`);
    const live = plan.files.filter((f) => f.status === 'interactive').map((f) => f.label);
    if (live.length) extra.push('', `Interactieve inhoud speelt alleen live in de app; in de export staat een stilstaand naambord: ${live.join(', ')}`);
    const files = [script, { name: 'LEESMIJ.txt', data: readme(target, plan, extra) }, ...(await filesFor(doc, plan, blobs))];
    const zip = await createZip(files.map((f) => ({ name: `${folder}/${f.name}`, data: f.data })));
    downloadBlob(`${folder}.zip`, zip);
    const mb = zip.size / (1024 * 1024);
    toast(
      `${target === 'ae' ? 'After Effects' : 'Blender'}-export gedownload (${mb < 0.1 ? '<0,1' : mb.toFixed(1).replace('.', ',')} MB). Pak de ZIP uit en lees LEESMIJ.txt.` +
        (missing.length ? ` Let op: ${missing.join(', ')} ontbreekt in deze browser.` : ''),
      { kind: missing.length ? 'warn' : 'ok', timeout: 9000 },
    );
  }

  return {
    exportTemplate: () =>
      guarded('Sjabloon', async (doc) => {
        const plan = planMapperExport(doc);
        const png = await toPng(templateImage(doc, plan, projectedImage(doc)));
        downloadBlob(`projection-mapping-sjabloon-${stamp()}.png`, png);
        toast('Sjabloon gedownload: het beamerbeeld met de omtrek, naam, maat en hoeknummers van elk vlak.', { kind: 'ok' });
      }),
    exportAfterEffects: () => guarded('After Effects-export', (doc) => makePackage(doc, 'ae')),
    exportBlender: () => guarded('Blender-export', (doc) => makePackage(doc, 'blender')),
    isRunning: () => running,
  };
}
