/**
 * aeMock.mjs — a small stand-in for the After Effects scripting object model, enough to run the
 * generated 2D export script in Node and to check what it builds.
 *
 * The script runs in a fresh V8 context from which the ES5+ library functions that ExtendScript
 * (ECMAScript 3) lacks are removed (JSON, Array.prototype.forEach/map/filter/indexOf/…,
 * Object.keys, String.prototype.trim, Function.prototype.bind), so using one of them fails here
 * as it would in After Effects. Locked layers refuse changes, like in After Effects.
 *
 * Geometry helpers reproduce what After Effects does with the result:
 *  - layer transform: comp = position + Rot(rotation) · diag(scale/100) · (layer − anchor)
 *    (rotation clockwise in a y-down image);
 *  - Corner Pin: the homography that maps the layer's corners (0,0) (w,0) (0,h) (w,h) to the
 *    pins Upper Left, Upper Right, Lower Left, Lower Right (layer coordinates).
 */

import vm from 'node:vm';
import path from 'node:path';
import { squareToQuad, apply } from '../../src/mapper/homography.js';

// arrays made by the script come from the script's context, whose Array.prototype lacks the
// ES5+ methods: use this realm's functions on them
const AP = Array.prototype;
const clone = (v) => (Array.isArray(v) ? AP.map.call(v, clone) : v);

export class Shape {
  constructor() {
    this.vertices = [];
    this.inTangents = [];
    this.outTangents = [];
    this.closed = true;
  }
}

class Property {
  constructor(owner, matchName, value) {
    this.owner = owner;
    this.matchName = matchName;
    this.name = matchName;
    this.value = clone(value);
  }
  setValue(v) {
    if (this.owner.locked) throw new Error(`layer "${this.owner.name}" is locked`);
    if (v === undefined || (Array.isArray(v) && AP.some.call(v, (x) => typeof x !== 'number' || !Number.isFinite(x)))) {
      throw new Error(`${this.matchName}: invalid value ${JSON.stringify(clone(v))}`);
    }
    this.value = v instanceof Shape ? { vertices: clone(v.vertices), closed: v.closed } : clone(v);
  }
}

class Group {
  constructor(owner, matchName, children = []) {
    this.owner = owner;
    this.matchName = matchName;
    this.name = matchName;
    this.items = children;
  }
  property(key) {
    const p = typeof key === 'number' ? this.items[key - 1] : this.items.find((x) => x.matchName === key || x.name === key);
    if (!p) throw new Error(`property "${key}" not found in ${this.matchName}`);
    return p;
  }
  get numProperties() {
    return this.items.length;
  }
  addProperty(matchName) {
    if (this.owner.locked) throw new Error(`layer "${this.owner.name}" is locked`);
    const L = this.owner;
    let g;
    if (this.matchName === 'ADBE Effect Parade' && matchName === 'ADBE Corner Pin') {
      const [w, h] = L.size();
      g = new Group(L, matchName, [
        new Property(L, 'ADBE Corner Pin-0001', [0, 0]),
        new Property(L, 'ADBE Corner Pin-0002', [w, 0]),
        new Property(L, 'ADBE Corner Pin-0003', [0, h]),
        new Property(L, 'ADBE Corner Pin-0004', [w, h]),
      ]);
    } else if (this.matchName === 'ADBE Mask Parade' && matchName === 'ADBE Mask Atom') {
      g = new Group(L, matchName, [
        new Property(L, 'ADBE Mask Shape', null),
        new Property(L, 'ADBE Mask Feather', [0, 0]),
        new Property(L, 'ADBE Mask Opacity', 100),
        new Property(L, 'ADBE Mask Offset', 0),
      ]);
    } else {
      throw new Error(`addProperty("${matchName}") is not supported on ${this.matchName}`);
    }
    this.items.push(g);
    return g;
  }
}

let nextId = 1;

class Item {
  constructor(project, name) {
    this.id = nextId++;
    this.project = project;
    this.name = name;
    this.parentFolder = project.rootFolder || null;
  }
}

class FolderItem extends Item {}

class FootageItem extends Item {
  constructor(project, file, info) {
    super(project, path.basename(file));
    this.file = file;
    this.width = info.width;
    this.height = info.height;
    this.duration = info.duration || 0;
    this.hasAudio = !!info.hasAudio;
    this.hasVideo = true;
    this.mainSource = { isStill: !(info.duration > 0), loop: 1 };
  }
}

class SolidItem extends Item {
  constructor(project, color, name, w, h, duration) {
    super(project, name);
    this.color = color;
    this.width = w;
    this.height = h;
    this.duration = duration;
    this.hasAudio = false;
    this.mainSource = { isStill: true, loop: 1, color };
  }
}

class Layer {
  constructor(comp, source) {
    this.comp = comp;
    this.source = source;
    this.name = source.name;
    this.enabled = true;
    this.guideLayer = false;
    this.locked = false;
    this.blendingMode = 'NORMAL';
    this.hasAudio = !!source.hasAudio;
    this.audioEnabled = this.hasAudio;
    this.inPoint = 0;
    const still = source instanceof FootageItem && source.mainSource.isStill;
    this._outPoint = still || source instanceof SolidItem ? comp.duration : source.duration * (source.mainSource ? source.mainSource.loop : 1);
    const [w, h] = this.size();
    this.transform = new Group(this, 'ADBE Transform Group', [
      new Property(this, 'ADBE Anchor Point', [w / 2, h / 2]),
      new Property(this, 'ADBE Position', [comp.width / 2, comp.height / 2]),
      new Property(this, 'ADBE Scale', [100, 100]),
      new Property(this, 'ADBE Rotate Z', 0),
      new Property(this, 'ADBE Opacity', 100),
    ]);
    this.effects = new Group(this, 'ADBE Effect Parade');
    this.masks = new Group(this, 'ADBE Mask Parade');
  }
  get outPoint() {
    return this._outPoint;
  }
  set outPoint(v) {
    const still = this.source instanceof SolidItem || (this.source instanceof FootageItem && this.source.mainSource.isStill) || this.source instanceof CompItem;
    if (!still && v > this.source.duration * this.source.mainSource.loop + 1e-9) throw new Error('outPoint beyond the end of the footage');
    this._outPoint = v;
  }
  size() {
    return [this.source.width, this.source.height];
  }
  property(name) {
    if (name === 'ADBE Transform Group') return this.transform;
    if (name === 'ADBE Effect Parade') return this.effects;
    if (name === 'ADBE Mask Parade') return this.masks;
    throw new Error(`layer property "${name}" not supported`);
  }
}

class LayerCollection {
  constructor(comp) {
    this.comp = comp;
    this.list = []; // index 0 = top (layer 1)
  }
  add(item) {
    if (!(item instanceof FootageItem || item instanceof CompItem)) throw new Error('layers.add: not an AVItem');
    if (item === this.comp) throw new Error('a composition cannot contain itself');
    const layer = new Layer(this.comp, item);
    this.list.unshift(layer);
    return layer;
  }
  addSolid(color, name, w, h, par, duration) {
    if (!Array.isArray(color) || color.length !== 3 || AP.some.call(color, (c) => !(c >= 0 && c <= 1))) throw new Error(`addSolid: bad colour ${color}`);
    const solid = new SolidItem(this.comp.project, clone(color), name, w, h, duration);
    this.comp.project.items.list.push(solid);
    const layer = new Layer(this.comp, solid);
    this.list.unshift(layer);
    return layer;
  }
  get length() {
    return this.list.length;
  }
}

class CompItem extends Item {
  constructor(project, name, w, h, par, duration, fps) {
    super(project, name);
    for (const [k, v] of Object.entries({ w, h, par, duration, fps })) if (!(typeof v === 'number' && v > 0)) throw new Error(`addComp: bad ${k} ${v}`);
    if (!(Number.isInteger(w) && Number.isInteger(h) && w >= 4 && h >= 4 && w <= 30000 && h <= 30000)) throw new Error(`addComp: bad size ${w}x${h}`);
    this.width = w;
    this.height = h;
    this.pixelAspect = par;
    this.duration = duration;
    this.frameRate = fps;
    this.bgColor = [0, 0, 0];
    this.mainSource = null;
    this.layers = new LayerCollection(this);
    this.openedInViewer = false;
  }
  /** A composition has audio when one of its layers has. */
  get hasAudio() {
    return this.layers.list.some((l) => l.hasAudio);
  }
  openInViewer() {
    this.openedInViewer = true;
  }
}

class Project {
  constructor(files) {
    this.files = files;
    this.rootFolder = null;
    this.rootFolder = new FolderItem(this, 'root');
    const project = this;
    this.items = {
      list: [],
      addFolder(name) {
        const f = new FolderItem(project, name);
        this.list.push(f);
        return f;
      },
      addComp(name, w, h, par, duration, fps) {
        const c = new CompItem(project, name, w, h, par, duration, fps);
        this.list.push(c);
        return c;
      },
    };
  }
  importFile(options) {
    const info = this.files.get(options.file.fsName);
    if (!info) throw new Error(`importFile: no such file ${options.file.fsName}`);
    if (info.unreadable) throw new Error('File format not supported');
    const item = new FootageItem(this, options.file.fsName, info);
    this.items.list.push(item);
    return item;
  }
}

/**
 * Runs a generated script.
 * @param {string} source  .jsx text
 * @param {{scriptPath:string, files:Record<string,{width:number,height:number,duration?:number,hasAudio?:boolean,unreadable?:boolean}>}} o
 *        files: paths relative to the script's folder (e.g. 'bestanden/a.png') → what AE would read
 */
export function runAfterEffectsScript(source, { scriptPath = '/export/script.jsx', files = {} } = {}) {
  const base = path.posix.dirname(scriptPath);
  const fileMap = new Map(Object.entries(files).map(([rel, info]) => [path.posix.join(base, rel), info]));
  const folders = new Set([base]);
  for (const f of fileMap.keys()) folders.add(path.posix.dirname(f));
  const alerts = [];
  const undo = [];
  const app = {
    project: new Project(fileMap),
    newProject() {
      this.project = new Project(fileMap);
      return this.project;
    },
    beginUndoGroup(name) {
      undo.push(`begin:${name}`);
    },
    endUndoGroup() {
      undo.push('end');
    },
  };
  class File {
    constructor(p) {
      this.fsName = path.posix.normalize(String(p));
    }
    get exists() {
      return this.fsName === scriptPath || fileMap.has(this.fsName);
    }
    get parent() {
      return new Folder(path.posix.dirname(this.fsName));
    }
  }
  class Folder {
    constructor(p) {
      this.fsName = path.posix.normalize(String(p));
    }
    get exists() {
      return folders.has(this.fsName);
    }
    static selectDialog() {
      return null;
    }
  }
  class ImportOptions {
    constructor(file) {
      this.file = file;
      this.importAs = null;
      this.sequence = false;
    }
    canImportAs() {
      return true;
    }
  }
  const sandbox = {
    app,
    File,
    Folder,
    ImportOptions,
    ImportAsType: { FOOTAGE: 'FOOTAGE', COMP: 'COMP', PROJECT: 'PROJECT', COMP_CROPPED_LAYERS: 'COMP_CROPPED_LAYERS' },
    BlendingMode: { NORMAL: 'NORMAL', ADD: 'ADD', ALPHA_ADD: 'ALPHA_ADD', SCREEN: 'SCREEN', MULTIPLY: 'MULTIPLY' },
    Shape,
    $: { fileName: scriptPath },
    alert: (msg) => alerts.push(String(msg)),
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    `delete JSON; delete Object.keys; delete Object.create; delete Object.defineProperty; delete Array.isArray;
     (function (names) { for (var i = 0; i < names.length; i++) delete Array.prototype[names[i]]; })(['forEach','map','filter','indexOf','lastIndexOf','some','every','reduce','reduceRight','find','findIndex','includes','fill','flat','flatMap','keys','values','entries']);
     delete String.prototype.trim; delete String.prototype.includes; delete String.prototype.startsWith; delete String.prototype.endsWith; delete String.prototype.padStart; delete String.prototype.repeat;
     delete Function.prototype.bind; delete Date.now;`,
    context,
  );
  vm.runInContext(source, context, { filename: path.posix.basename(scriptPath) });
  return { app, project: app.project, alerts, undo };
}

/* ------------------------------------------------------------------ geometry of the result */

const rot = (deg) => {
  const r = (deg * Math.PI) / 180;
  return [Math.cos(r), Math.sin(r)];
};

/** Layer space → composition space (transform only). */
export function layerToComp(layer, [x, y]) {
  const t = layer.property('ADBE Transform Group');
  const [ax, ay] = t.property('ADBE Anchor Point').value;
  const [px, py] = t.property('ADBE Position').value;
  const [sx, sy] = t.property('ADBE Scale').value;
  const [c, s] = rot(t.property('ADBE Rotate Z').value);
  const dx = (x - ax) * (sx / 100);
  const dy = (y - ay) * (sy / 100);
  return [px + c * dx - s * dy, py + s * dx + c * dy];
}

/** Corner Pin of a layer as a function on layer coordinates, or null without the effect. */
export function cornerPinOf(layer) {
  const fx = layer.effects.items.find((e) => e.matchName === 'ADBE Corner Pin');
  if (!fx) return null;
  const [w, h] = layer.size();
  const pin = (n) => fx.property(`ADBE Corner Pin-000${n}`).value;
  const H = squareToQuad(pin(1), pin(2), pin(4), pin(3)); // unit square TL TR BR BL
  return ([x, y]) => apply(H, x / w, y / h);
}

/** Layer space → composition space, Corner Pin included. */
export function mapThroughLayer(layer, p) {
  const pin = cornerPinOf(layer);
  return layerToComp(layer, pin ? pin(p) : p);
}

/** Inverse of the plain layer transform (comp → layer), for layers without effects. */
export function compToLayer(layer, [x, y]) {
  const t = layer.property('ADBE Transform Group');
  const [ax, ay] = t.property('ADBE Anchor Point').value;
  const [px, py] = t.property('ADBE Position').value;
  const [sx, sy] = t.property('ADBE Scale').value;
  const [c, s] = rot(t.property('ADBE Rotate Z').value);
  const dx = x - px;
  const dy = y - py;
  return [ax + (c * dx + s * dy) / (sx / 100), ay + (-s * dx + c * dy) / (sy / 100)];
}

/**
 * Content pixel → beamer pixel through whatever the script built for one surface: the Corner Pin
 * of its layer in the main composition, or (a grid) the cell composition that holds the point.
 * @param layer  the surface's layer in the main composition
 * @param S      the surface's entry in afterEffectsData(plan).surfaces
 */
export function contentToBeamer(layer, S, p) {
  if (S.xs.length === 2 && S.ys.length === 2) return mapThroughLayer(layer, p);
  for (const cellLayer of layer.source.layers.list) {
    const q = layerToComp(cellLayer.source.layers.list[0], p); // content → cell comp
    if (q[0] >= -1e-9 && q[1] >= -1e-9 && q[0] <= cellLayer.source.width + 1e-9 && q[1] <= cellLayer.source.height + 1e-9) {
      return layerToComp(layer, mapThroughLayer(cellLayer, q));
    }
  }
  throw new Error(`content point ${p} is in no cell`);
}

export const findItem = (project, name) => project.items.list.find((i) => i.name === name) || null;
export const itemsOfType = (project, type) => project.items.list.filter((i) => i.constructor.name === type);
