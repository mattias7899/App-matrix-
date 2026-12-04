/**
 * afterEffectsExport.js — generates an After Effects script (ExtendScript, .jsx) that rebuilds a
 * 2D mapping as compositions.
 *
 *   Projection mapping 2D/                       project folder
 *     Beamer 1920x1080                           render this one, play it full screen on the beamer
 *     Inhoud per vlak/  "Vlak 1 - inhoud" …      one composition per surface (content size): put
 *                                                the animation in here; it lands on the surface
 *     Vervorming/ …                              grids only: the warp, built from cells
 *     Bestanden/ …                               imported files
 *
 * Quads: the content composition sits in the beamer composition with one Corner Pin effect — the
 * same homography as in the app, exact. Grids: After Effects' Mesh Warp cannot be set from a
 * script, so the content is cut into cells (exportGeometry.cornerPinCells) that each get their own
 * Corner Pin; neighbouring cells share their corner points and are combined with the "Alpha Add"
 * blending mode, so no seams appear. Soft edge = feathered mask on the content (masks are applied
 * before effects, so it follows the surface), opacity = layer opacity, hidden = layer switched
 * off. The template (outline, names, corner numbers) is a guide layer on top: visible while
 * working, never rendered.
 *
 * The script is plain ECMAScript 3 (ExtendScript), ASCII only, and uses match names, so it runs
 * in every language version of After Effects (CS6 … 2026).
 */

import { cornerPinCells } from '../mapper/exportGeometry.js';
import { layerTransform } from '../mapper/pictureTransform.js';
import { hexToRgb } from './mapperExportPlan.js';

export const AE_SCRIPT_NAME = 'projection_mapping_2d_after_effects.jsx';
export const AE_DEFAULTS = Object.freeze({ tolerancePx: 1, maxCells: 300 });

const r3 = (v) => Math.round(v * 1000) / 1000;
const r2 = (v) => Math.round(v * 100) / 100;

/** Short names: older After Effects versions allow 31 characters per item name. */
function shortName(name, suffix) {
  const room = 31 - suffix.length;
  const n = String(name).length > room ? `${String(name).slice(0, room - 1)}~` : String(name);
  return n + suffix;
}

/** JSON as an ECMAScript 3 literal in pure ASCII (\u escapes, also for U+2028/2029). */
export function es3Literal(value) {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * Data for the script: geometry in projector pixels, per surface.
 * @param {ReturnType<import('./mapperExportPlan.js').planMapperExport>} plan
 */
export function afterEffectsData(plan, { tolerancePx = AE_DEFAULTS.tolerancePx, maxCells = AE_DEFAULTS.maxCells } = {}) {
  const { width: W, height: H } = plan.projector;
  return {
    folder: 'Projection mapping 2D',
    main: `Beamer ${W}x${H}`,
    width: W,
    height: H,
    fps: plan.fps,
    duration: plan.duration,
    template: plan.template,
    reference: plan.reference,
    surfaces: plan.surfaces.map((sd) => {
      const { width: cw, height: ch } = sd.content;
      const cells = cornerPinCells(sd.surface, { warp: sd.warp, size: sd.content, tolerancePx, maxCells });
      let picture;
      if (sd.picture.type === 'color') {
        picture = { type: 'color', rgb: hexToRgb(sd.picture.color).map(r3) };
      } else {
        const t = layerTransform(sd.pictureSettings, cw, ch);
        picture = {
          type: 'file',
          file: sd.picture.file,
          kind: sd.picture.kind,
          muted: sd.picture.kind === 'video' ? !!sd.picture.muted : true,
          rotation: t.rotation,
          position: t.position.map(r3),
          factor: t.factor.map(r3),
        };
      }
      return {
        name: sd.name,
        comp: shortName(sd.name, ' - inhoud'),
        warpComp: shortName(sd.name, ' - vervorming'),
        visible: sd.visible,
        opacity: r3(sd.opacity),
        feather: r3(sd.feather),
        content: [cw, ch],
        picture,
        xs: cells.xs,
        ys: cells.ys,
        nodes: cells.nodes.map((row) => row.map((p) => [r3(p[0]), r3(p[1])])),
        maxError: r2(cells.maxError),
      };
    }),
  };
}

/**
 * @param {ReturnType<import('./mapperExportPlan.js').planMapperExport>} plan
 * @param {{tolerancePx?:number, maxCells?:number, generatedAt?:Date}} [o]
 * @returns {string} the .jsx script
 */
export function generateAfterEffectsScript(plan, { generatedAt = new Date(), ...options } = {}) {
  const data = afterEffectsData(plan, options);
  const when = generatedAt.toISOString().replace('T', ' ').slice(0, 16);
  return `//@target aftereffects
// Projection mapping 2D -> After Effects   (generated ${when} UTC, ${data.width}x${data.height} px)
//
// Use: unzip the export, then in After Effects choose
//      File > Scripts > Run Script File...  (Bestand > Scripts > Scriptbestand uitvoeren...)
//      and pick this file. The folder "bestanden" must stay next to this script.
// The script builds a project folder "${data.folder}" with the composition "${data.main}"
// (render that one for the beamer) and one "... - inhoud" composition per surface: put your
// animation in there and it lands exactly on the surface.

(function () {
var D = ${es3Literal(data)};

function scriptFolder() {
  var f = null;
  try { f = new File($.fileName); } catch (e) { f = null; }
  if (f && f.exists && new Folder(f.parent.fsName + "/bestanden").exists) return f.parent;
  return Folder.selectDialog("Kies de uitgepakte exportmap (de map met 'bestanden')");
}

function prop(layer, group, name) {
  return layer.property(group).property(name);
}

function place(layer, anchor, position, scale, rotation) {
  var t = layer.property("ADBE Transform Group");
  t.property("ADBE Anchor Point").setValue(anchor);
  t.property("ADBE Position").setValue(position);
  if (scale) t.property("ADBE Scale").setValue(scale);
  if (rotation) t.property("ADBE Rotate Z").setValue(rotation);
}

function cornerPin(layer, tl, tr, bl, br) {
  var fx = layer.property("ADBE Effect Parade").addProperty("ADBE Corner Pin");
  fx.property("ADBE Corner Pin-0001").setValue(tl);
  fx.property("ADBE Corner Pin-0002").setValue(tr);
  fx.property("ADBE Corner Pin-0003").setValue(bl);
  fx.property("ADBE Corner Pin-0004").setValue(br);
}

function softEdge(layer, S) {
  if (!(S.feather > 0)) return;
  var w = S.content[0], h = S.content[1];
  var fx = S.feather * w, fy = S.feather * h;
  var mask = layer.property("ADBE Mask Parade").addProperty("ADBE Mask Atom");
  mask.name = "Zachte rand";
  var shape = new Shape();
  shape.vertices = [[fx / 2, fy / 2], [w - fx / 2, fy / 2], [w - fx / 2, h - fy / 2], [fx / 2, h - fy / 2]];
  shape.closed = true;
  mask.property("ADBE Mask Shape").setValue(shape);
  mask.property("ADBE Mask Feather").setValue([fx, fy]);
}

function build(base) {
  var missing = [];
  var notes = [];
  var footage = {};
  var root = app.project.items.addFolder(D.folder);
  var fFiles = app.project.items.addFolder("Bestanden");
  fFiles.parentFolder = root;
  var fContent = app.project.items.addFolder("Inhoud per vlak");
  fContent.parentFolder = root;
  var fWarp = null;

  function importFile(rel) {
    if (footage.hasOwnProperty(rel)) return footage[rel];
    var item = null;
    var f = new File(base.fsName + "/" + rel);
    if (!f.exists) {
      missing.push(rel);
    } else {
      try {
        var io = new ImportOptions(f);
        if (io.canImportAs(ImportAsType.FOOTAGE)) io.importAs = ImportAsType.FOOTAGE;
        io.sequence = false;
        item = app.project.importFile(io);
        item.parentFolder = fFiles;
        if (item.duration > 0 && item.mainSource && !item.mainSource.isStill) {
          item.mainSource.loop = Math.max(1, Math.min(9999, Math.ceil(D.duration / item.duration - 1e-6)));
        }
      } catch (e) {
        item = null;
        missing.push(rel + " (kan niet worden ingelezen: " + e.toString() + ")");
      }
    }
    footage[rel] = item;
    return item;
  }

  function fullLength(layer) {
    try { if (layer.outPoint < D.duration) layer.outPoint = D.duration; } catch (e) {}
  }

  var main = app.project.items.addComp(D.main, D.width, D.height, 1, D.duration, D.fps);
  main.parentFolder = root;
  main.bgColor = [0, 0, 0];

  var ref = importFile(D.reference);
  if (ref) {
    var refLayer = main.layers.add(ref);
    refLayer.name = "Projectiebeeld uit de app (referentie)";
    fullLength(refLayer);
    refLayer.guideLayer = true;
    refLayer.enabled = false;
  }

  for (var i = 0; i < D.surfaces.length; i++) {
    var S = D.surfaces[i];
    var w = S.content[0], h = S.content[1];
    var content = app.project.items.addComp(S.comp, w, h, 1, D.duration, D.fps);
    content.parentFolder = fContent;
    content.bgColor = [0, 0, 0];

    var P = S.picture;
    var pic = null;
    if (P.type === "color") {
      pic = content.layers.addSolid(P.rgb, S.name + " kleur", w, h, 1, D.duration);
    } else {
      var item = importFile(P.file);
      if (item) {
        pic = content.layers.add(item);
        place(pic, [item.width / 2, item.height / 2], P.position, [100 * P.factor[0] / item.width, 100 * P.factor[1] / item.height], P.rotation);
        if (pic.hasAudio) pic.audioEnabled = !P.muted;
        fullLength(pic);
      } else {
        pic = content.layers.addSolid([1, 0, 1], "ONTBREEKT " + P.file, w, h, 1, D.duration);
      }
    }

    var layer;
    var cols = S.xs.length - 1, rows = S.ys.length - 1;
    if (cols === 1 && rows === 1) {
      layer = main.layers.add(content);
      place(layer, [0, 0], [0, 0]);
      softEdge(layer, S);
      cornerPin(layer, S.nodes[0][0], S.nodes[0][1], S.nodes[1][0], S.nodes[1][1]);
    } else {
      if (!fWarp) {
        fWarp = app.project.items.addFolder("Vervorming (niet aanpassen)");
        fWarp.parentFolder = root;
      }
      var warp = app.project.items.addComp(S.warpComp, D.width, D.height, 1, D.duration, D.fps);
      warp.parentFolder = fWarp;
      var fCells = app.project.items.addFolder(S.name + " - cellen");
      fCells.parentFolder = fWarp;
      for (var r = 0; r < rows; r++) {
        for (var c = 0; c < cols; c++) {
          var x0 = S.xs[c], x1 = S.xs[c + 1], y0 = S.ys[r], y1 = S.ys[r + 1];
          var cell = app.project.items.addComp(S.name.substr(0, 14) + " cel " + (r + 1) + "." + (c + 1), x1 - x0, y1 - y0, 1, D.duration, D.fps);
          cell.parentFolder = fCells;
          var inner = cell.layers.add(content);
          place(inner, [0, 0], [-x0, -y0]);
          softEdge(inner, S);
          if (inner.hasAudio) inner.audioEnabled = (r === 0 && c === 0);
          var piece = warp.layers.add(cell);
          place(piece, [0, 0], [0, 0]);
          cornerPin(piece, S.nodes[r][c], S.nodes[r][c + 1], S.nodes[r + 1][c], S.nodes[r + 1][c + 1]);
          piece.blendingMode = BlendingMode.ALPHA_ADD;
        }
      }
      layer = main.layers.add(warp);
      place(layer, [D.width / 2, D.height / 2], [D.width / 2, D.height / 2]);
      notes.push(S.name + ": raster in " + (cols * rows) + " cellen, afwijking max. " + S.maxError + " px");
    }
    layer.name = S.name;
    prop(layer, "ADBE Transform Group", "ADBE Opacity").setValue(100 * S.opacity);
    layer.enabled = S.visible;
  }

  var tpl = importFile(D.template);
  if (tpl) {
    var tplLayer = main.layers.add(tpl);
    tplLayer.name = "Sjabloon (hulplaag, wordt niet gerenderd)";
    fullLength(tplLayer);
    tplLayer.guideLayer = true;
    tplLayer.locked = true;
  }
  try { main.openInViewer(); } catch (e) {}

  var msg = "Projection mapping 2D is opgebouwd: " + D.surfaces.length + " vlak(ken).\\n\\n" +
    "Zet je animatie in de composities '... - inhoud' (map 'Inhoud per vlak').\\n" +
    "Render de compositie '" + D.main + "' en speel die schermvullend af op de beamer.";
  if (notes.length) msg += "\\n\\n" + notes.join("\\n");
  if (missing.length) msg += "\\n\\nNiet gevonden of niet te lezen (vervangen door magenta):\\n" + missing.join("\\n");
  alert(msg);
}

var base = scriptFolder();
if (!base) return;
if (!app.project) app.newProject();
app.beginUndoGroup("Projection mapping 2D");
try {
  build(base);
} catch (e) {
  alert("Projection mapping 2D: er ging iets mis.\\n" + e.toString() + (e.line ? " (regel " + e.line + ")" : ""));
}
app.endUndoGroup();
})();
`;
}
