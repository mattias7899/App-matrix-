/**
 * modelRuntime.js — holds the current 3D mesh (box or uploaded model) outside the document.
 *
 * The document only stores the model *settings* (box size, file name, unit, up-axis…); the
 * heavy geometry lives here and is (re)built from those settings with `meshFor(model)`.
 * Processed meshes are cached by settings key, so undo/redo between settings is instant.
 */

import { boxMesh, boxBounds } from './boxModel.js';
import { parseModelFile, processModel } from './modelLoader.js';
import { storeModelFile, loadModelFile, clearModelFile } from './modelStore.js';

export class ModelRuntime {
  constructor() {
    this.raw = null; // parsed custom model (welded BufferGeometry in file coordinates)
    this.file = null; // { name, data: ArrayBuffer }
    this.fileKey = null;
    this.cache = new Map();
    this.current = null;
    this.currentKey = null;
    this.version = 0;
  }

  keyFor(model) {
    if (model.kind === 'box') return `box:${model.box.width}:${model.box.height}:${model.box.depth}`;
    const c = model.custom || {};
    return `custom:${this.fileKey}:${c.unit}:${c.upAxis}:${!!c.recenter}`;
  }

  /** Mesh for the given model settings (null when a custom model is not loaded). */
  meshFor(model) {
    const key = this.keyFor(model);
    if (this.cache.has(key)) return this.cache.get(key);
    let mesh = null;
    if (model.kind === 'box') {
      const m = boxMesh(model.box);
      mesh = { kind: 'box', ...m, allEdges: m.edges, bounds: boxBounds(model.box) };
    } else if (this.raw) {
      mesh = { kind: 'custom', ...processModel(this.raw, model.custom || {}) };
    }
    if (mesh) {
      if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key, mesh);
    }
    return mesh;
  }

  /** Makes `current` follow the document. Returns true when the mesh changed. */
  sync(model) {
    const key = this.keyFor(model);
    if (key === this.currentKey) return false;
    this.current = this.meshFor(model);
    this.currentKey = key;
    this.version++;
    return true;
  }

  /** Parses and keeps a new model file (also stored in IndexedDB for the next session). */
  async loadFile(file) {
    const raw = await parseModelFile(file.name, file.data);
    this.raw = raw;
    this.file = file;
    this.fileKey = `${file.name}:${file.data.byteLength}`;
    this.cache.clear();
    this.currentKey = null;
    await storeModelFile(file);
    return raw;
  }

  /** Restores the model file of the previous session from IndexedDB. */
  async restore() {
    const file = await loadModelFile();
    if (!file) return false;
    this.raw = await parseModelFile(file.name, file.data);
    this.file = file;
    this.fileKey = `${file.name}:${file.data.byteLength}`;
    this.cache.clear();
    this.currentKey = null;
    return true;
  }

  /**
   * Forgets the uploaded model (opening a project without one, or whose model is not in this
   * browser): a custom model then has no mesh instead of another project's object.
   */
  clear() {
    this.raw = null;
    this.file = null;
    this.fileKey = null;
    this.cache.clear();
    this.currentKey = null;
    clearModelFile().catch(() => {});
  }

  get hasCustom() {
    return !!this.raw;
  }
}
