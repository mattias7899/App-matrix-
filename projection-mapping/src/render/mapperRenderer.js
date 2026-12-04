/**
 * mapperRenderer.js — WebGL (Three.js) rendering of the 2D video mapper's surfaces.
 *
 * Every surface is a mesh whose vertices carry homogeneous projector coordinates
 * (X·w, Y·w, w) from mapper/warp.js. The vertex shader passes w on as the clip-space w, so the
 * GPU's perspective-correct interpolation of the texture coordinates reproduces the homography
 * between the vertices: pictures and videos sit in a corner-pinned quad with true perspective
 * and no kink along the diagonal (affine texture distortion). Grids are subdivided finely and
 * use the same trick on top of the smooth mesh warp.
 *
 * The fragment shader applies the per-surface settings: crop / mirror / rotation of the source
 * (one 3×3 texture matrix), opacity and the soft edge (feather). Colours are not converted:
 * picture values go to the beamer unchanged, on a pure black (#000) background.
 */

import * as THREE from 'three';
import { warpOf, tessellate } from '../mapper/warp.js';
import { createCanvas, drawPattern, PATTERN_SIZE, MOTION_SIZE } from '../mapper/patterns.js';
import { PATTERNS } from '../mapper/surfaces.js';

const VERTEX_SHADER = /* glsl */ `
  uniform vec2 uResolution;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // position = (X·w, Y·w, w): projector pixels in homogeneous form, y pointing down
    gl_Position = vec4(2.0 * position.x / uResolution.x - position.z,
                       position.z - 2.0 * position.y / uResolution.y,
                       0.0, position.z);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uUseMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uFeather;
  uniform mat3 uUvMatrix;
  varying vec2 vUv;
  void main() {
    vec2 st = (uUvMatrix * vec3(vUv, 1.0)).xy;
    vec4 c = uUseMap > 0.5 ? texture2D(uMap, st) : vec4(uColor, 1.0);
    float a = c.a * uOpacity;
    if (uFeather > 0.0) {
      vec2 e = min(vUv, 1.0 - vUv);
      a *= smoothstep(0.0, uFeather, e.x) * smoothstep(0.0, uFeather, e.y);
    }
    gl_FragColor = vec4(c.rgb, a);
  }
`;

const ROTATIONS = {
  0: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  90: [0, 1, 0, -1, 0, 1, 0, 0, 1], // content = (v, 1 − u): picture turned a quarter clockwise
  180: [-1, 0, 1, 0, -1, 1, 0, 0, 1],
  270: [0, -1, 1, 1, 0, 0, 0, 0, 1],
};

function mul3(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
}

/**
 * Surface uv (u → right, v → down) to texture coordinates (s → right, t → up; Three.js uploads
 * images, canvases and videos with flipY): undo the mirror, undo the rotation, crop, flip t.
 */
export function uvMatrix(s) {
  const F = [s.flipX ? -1 : 1, 0, s.flipX ? 1 : 0, 0, s.flipY ? -1 : 1, s.flipY ? 1 : 0, 0, 0, 1];
  const R = ROTATIONS[s.rotation] || ROTATIONS[0];
  const [cx, cy, cw, ch] = s.crop;
  const C = [cw, 0, cx, 0, ch, cy, 0, 0, 1];
  const T = [1, 0, 0, 0, -1, 1, 0, 0, 1];
  return mul3(T, mul3(C, mul3(R, F)));
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class MapperRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {import('../mapper/mediaLibrary.js').MediaLibrary} media
   */
  constructor(canvas, media) {
    this.canvas = canvas;
    this.media = media;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // no colour conversion
    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(); // required by render(); the shader ignores it
    this.items = new Map(); // surface id → { mesh, geometry, material, warp, video, motion }
    this.patterns = new Map(); // key → { canvas, texture, animated }
    this.mediaTextures = new Map(); // media id → { texture, element, version }
    this.startTime = performance.now();
    this.contextLost = false;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
    });
  }

  /** Drawing-buffer size in device pixels (the frame maps the whole projector image). */
  setSize(deviceWidth, deviceHeight) {
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(deviceWidth, deviceHeight, false);
  }

  /* ------------------------------------------------------------------ scene */

  /** Brings the meshes in line with the document (cheap when nothing changed). */
  sync(doc) {
    const { width: W, height: H } = doc.projector;
    const seen = new Set();
    const usedPatterns = new Set();
    const usedMedia = new Set();
    doc.surfaces.forEach((s, order) => {
      seen.add(s.id);
      const item = this.items.get(s.id) || this.createItem(s.id);
      item.mesh.visible = !!s.visible;
      item.mesh.renderOrder = order;
      const warp = warpOf(s);
      if (item.warp !== warp) {
        this.setGeometry(item, tessellate(warp, s));
        item.warp = warp;
      }
      const pic = this.picture(s, doc, usedPatterns, usedMedia);
      item.video = pic.video || null;
      item.motion = !!pic.motion;
      const u = item.material.uniforms;
      u.uResolution.value.set(W, H);
      u.uMap.value = pic.texture || null;
      u.uUseMap.value = pic.texture ? 1 : 0;
      if (pic.color) u.uColor.value.set(...pic.color);
      u.uOpacity.value = s.opacity;
      u.uFeather.value = s.feather;
      // status pictures (loading / missing / error) are shown uncropped and unrotated
      u.uUvMatrix.value.set(...(pic.plain ? uvMatrix({ flipX: false, flipY: false, rotation: 0, crop: [0, 0, 1, 1] }) : uvMatrix(s)));
    });
    for (const [id, item] of this.items) {
      if (!seen.has(id)) {
        this.scene.remove(item.mesh);
        item.geometry.dispose();
        item.material.dispose();
        this.items.delete(id);
      }
    }
    for (const [key, p] of this.patterns) {
      if (!usedPatterns.has(key)) {
        p.texture.dispose();
        this.patterns.delete(key);
      }
    }
    for (const [id, m] of this.mediaTextures) {
      if (!usedMedia.has(id)) {
        m.texture.dispose();
        this.mediaTextures.delete(id);
      }
    }
  }

  createItem(id) {
    const geometry = new THREE.BufferGeometry();
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uResolution: { value: new THREE.Vector2(1920, 1080) },
        uMap: { value: null },
        uUseMap: { value: 0 },
        uColor: { value: new THREE.Vector3(1, 1, 1) },
        uOpacity: { value: 1 },
        uFeather: { value: 0 },
        uUvMatrix: { value: new THREE.Matrix3() },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide, // a mirrored surface (corners dragged across) has reversed winding
      blending: THREE.NormalBlending,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    const item = { mesh, geometry, material, warp: null, video: null, motion: false };
    this.items.set(id, item);
    return item;
  }

  setGeometry(item, { positions, uvs, indices }) {
    const g = item.geometry;
    const pos = g.getAttribute('position');
    if (pos && pos.array.length === positions.length && g.index && g.index.array.length === indices.length) {
      pos.array.set(positions);
      pos.needsUpdate = true;
      g.getAttribute('uv').array.set(uvs);
      g.getAttribute('uv').needsUpdate = true;
    } else {
      const fresh = new THREE.BufferGeometry();
      fresh.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      fresh.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      fresh.setIndex(new THREE.BufferAttribute(indices, 1));
      item.mesh.geometry = fresh;
      item.geometry.dispose();
      item.geometry = fresh;
    }
  }

  /** What a surface shows: { texture | color, video?, motion?, plain? }. */
  picture(s, doc, usedPatterns, usedMedia) {
    if (s.source === 'color') return { color: hexToRgb(s.color) };
    if (s.source === 'media' && s.mediaId) {
      const meta = doc.media.find((m) => m.id === s.mediaId);
      const entry = this.media.get(s.mediaId);
      const name = meta ? meta.name : '';
      if (!entry || entry.status === 'loading') return { texture: this.pattern('loading', name, '', usedPatterns), plain: true };
      if (entry.status === 'missing') return { texture: this.pattern('missing', name, '', usedPatterns), plain: true };
      if (entry.status === 'error' || !entry.element) return { texture: this.pattern('error', name, entry.error, usedPatterns), plain: true };
      usedMedia.add(entry.id);
      return { texture: this.mediaTexture(entry), video: entry.kind === 'video' ? entry.element : null };
    }
    const p = PATTERNS.find((x) => x.id === s.pattern) || PATTERNS[0];
    return { texture: this.pattern(p.id, p.id === 'grid' ? s.name : '', '', usedPatterns), motion: !!p.animated };
  }

  pattern(id, label, message, used) {
    const key = `${id}|${label}|${message}`;
    used.add(key);
    let p = this.patterns.get(key);
    if (!p) {
      const animated = id === 'motion';
      const canvas = animated ? createCanvas(MOTION_SIZE, MOTION_SIZE) : createCanvas(PATTERN_SIZE, PATTERN_SIZE);
      drawPattern(canvas, id, { label, message, time: performance.now() - this.startTime });
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.NoColorSpace;
      texture.anisotropy = this.maxAnisotropy;
      if (animated) {
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
      }
      p = { canvas, texture, animated };
      this.patterns.set(key, p);
    }
    return p.texture;
  }

  mediaTexture(entry) {
    let rec = this.mediaTextures.get(entry.id);
    if (rec && rec.element !== entry.element) {
      rec.texture.dispose();
      rec = null;
    }
    if (!rec) {
      let texture;
      if (entry.kind === 'video') {
        texture = new THREE.VideoTexture(entry.element);
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
      } else {
        texture = new THREE.Texture(entry.element);
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = this.maxAnisotropy;
      }
      texture.colorSpace = THREE.NoColorSpace;
      texture.needsUpdate = true; // first upload — for a paused video: its current frame
      rec = { texture, element: entry.element, version: entry.version };
      this.mediaTextures.set(entry.id, rec);
    }
    if (rec.version !== entry.version) {
      rec.version = entry.version; // seeked while paused
      rec.texture.needsUpdate = true;
    }
    return rec.texture;
  }

  /* ------------------------------------------------------------------ drawing */

  /** True while something on screen moves (playing video, animated test pattern). */
  needsAnimation() {
    for (const item of this.items.values()) {
      if (!item.mesh.visible) continue;
      if (item.motion || (item.video && !item.video.paused)) return true;
    }
    return false;
  }

  render(time = performance.now()) {
    if (this.contextLost) return;
    for (const p of this.patterns.values()) {
      if (!p.animated) continue;
      drawPattern(p.canvas, 'motion', { time: time - this.startTime });
      p.texture.needsUpdate = true;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Renders and reads device pixels (origin top-left) in the same task — used by the automated
   * tests to check the projected picture. @param {number[][]} points  [[x, y], …]
   * @returns {number[][]} RGBA per point
   */
  samplePixels(points) {
    this.render();
    const gl = this.renderer.getContext();
    const h = this.renderer.domElement.height;
    const buf = new Uint8Array(4);
    return points.map(([x, y]) => {
      gl.readPixels(Math.floor(x), h - 1 - Math.floor(y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      return [...buf];
    });
  }
}
