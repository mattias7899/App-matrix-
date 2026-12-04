/**
 * sceneRenderer.js — Three.js rendering of the calibration object as seen by the beamer.
 *
 *  - background: pure black (#000) so only the lines emit light through the beamer;
 *  - wireframe: thick, anti-aliased feature edges (LineSegments2 / LineMaterial);
 *  - hidden-line removal: the faces are drawn in black first (depth only, visually nothing),
 *    so edges at the back of the object are occluded;
 *  - optional face fill ('white' to light up the object — the classic alignment check —
 *    or 'colors' to see each face orientation).
 * Rendering happens on demand (requestRender) to keep the GPU idle.
 */

import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { CalibratedCamera } from './calibratedCamera.js';

export class SceneRenderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new CalibratedCamera();
    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    this.lineMaterial = new LineMaterial({ color: 0xffffff, linewidth: 2, worldUnits: false, depthTest: true });
    this.occluderMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.fillMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      vertexColors: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });

    this.facesMesh = null;
    this.lines = null;
    this.mesh = null;
    this.display = null;
    this.frameId = 0;
    this.pxScale = 1;
    this.contextLost = false;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.requestRender();
    });
  }

  /**
   * Sets the drawing-buffer size in DEVICE pixels (integers, so no rounding surprises).
   * @param {number} deviceWidth
   * @param {number} deviceHeight
   * @param {number} [pxPerProjectorPx=1]  device pixels per projector pixel — exactly 1 in
   *        Beamer Mode; line widths are given in projector pixels and scaled with this factor.
   */
  setSize(deviceWidth, deviceHeight, pxPerProjectorPx = 1) {
    this.pxScale = pxPerProjectorPx;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(deviceWidth, deviceHeight, false);
    this.lineMaterial.resolution.set(deviceWidth, deviceHeight);
    this.applyLineWidth();
    this.requestRender();
  }

  applyLineWidth() {
    if (!this.display) return;
    // never thinner than one device pixel (otherwise lines flicker in the scaled-down preview)
    this.lineMaterial.linewidth = Math.max(1, this.display.lineWidth * (this.pxScale || 1));
  }

  /**
   * @param {{vertices:number[][], faces:number[][], edges:number[][], allEdges?:number[][]}} mesh
   */
  setMesh(mesh) {
    this.mesh = mesh;
    this.rebuild();
  }

  setDisplay(display) {
    const prev = this.display;
    this.display = { ...display };
    this.lineMaterial.color.set(display.lineColor);
    this.applyLineWidth();
    if (!prev || prev.wireframe !== display.wireframe || prev.faces !== display.faces || prev.faceBrightness !== display.faceBrightness) {
      this.rebuild();
    }
    this.applyFaceMode();
    this.requestRender();
  }

  /** @param {import('../calibration/pinhole.js').CameraState} cam */
  setCamera(cam, width, height) {
    this.camera.setFromCalibration(cam, width, height);
    this.requestRender();
  }

  rebuild() {
    for (const child of [...this.modelGroup.children]) {
      this.modelGroup.remove(child);
      child.geometry?.dispose();
    }
    this.facesMesh = null;
    this.lines = null;
    if (!this.mesh) return;
    const { vertices, faces } = this.mesh;
    const edgeList = this.display && this.display.wireframe === 'all' && this.mesh.allEdges ? this.mesh.allEdges : this.mesh.edges;

    // Faces: fan-triangulated, non-indexed so every triangle can carry its own colour.
    const pos = [];
    const col = [];
    const brightness = this.display ? this.display.faceBrightness : 0.5;
    for (const face of faces) {
      const n = faceNormal(vertices, face);
      const color = [0.5 + 0.5 * n[0], 0.5 + 0.5 * n[1], 0.5 + 0.5 * n[2]].map((c) => c * brightness);
      for (let k = 1; k + 1 < face.length; k++) {
        for (const vi of [face[0], face[k], face[k + 1]]) {
          pos.push(...vertices[vi]);
          col.push(...color);
        }
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.facesMesh = new THREE.Mesh(fg, this.occluderMaterial);
    this.facesMesh.renderOrder = 0;
    this.modelGroup.add(this.facesMesh);

    const seg = new Float32Array(edgeList.length * 6);
    edgeList.forEach(([a, b], i) => {
      seg.set(vertices[a], i * 6);
      seg.set(vertices[b], i * 6 + 3);
    });
    const lg = new LineSegmentsGeometry();
    lg.setPositions(seg);
    this.lines = new LineSegments2(lg, this.lineMaterial);
    this.lines.renderOrder = 1;
    this.lines.frustumCulled = false;
    this.modelGroup.add(this.lines);
    this.applyFaceMode();
    this.requestRender();
  }

  applyFaceMode() {
    if (!this.facesMesh || !this.display) return;
    const { faces, hiddenLines, faceBrightness } = this.display;
    if (faces === 'white') {
      this.fillMaterial.vertexColors = false;
      this.fillMaterial.color.setScalar(faceBrightness);
      this.fillMaterial.needsUpdate = true;
      this.facesMesh.material = this.fillMaterial;
      this.facesMesh.visible = true;
    } else if (faces === 'colors') {
      this.fillMaterial.vertexColors = true;
      this.fillMaterial.color.setScalar(1);
      this.fillMaterial.needsUpdate = true;
      this.facesMesh.material = this.fillMaterial;
      this.facesMesh.visible = true;
    } else {
      this.facesMesh.material = this.occluderMaterial;
      this.facesMesh.visible = !!hiddenLines;
    }
  }

  /**
   * Finds the nearest model vertex under a projector pixel, preferring vertices of the surface
   * that is actually visible there (raycast). Returns a vertex index or -1.
   */
  pickVertex(u, v, maxDistancePx, projected) {
    if (!this.mesh) return -1;
    const { width, height } = this.camera.intrinsics;
    const ndc = new THREE.Vector2((u / width) * 2 - 1, 1 - (v / height) * 2);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    let hitDepth = Infinity;
    if (this.facesMesh) {
      const wasVisible = this.facesMesh.visible;
      this.facesMesh.visible = true;
      const hits = ray.intersectObject(this.facesMesh, false);
      this.facesMesh.visible = wasVisible;
      if (hits.length) hitDepth = hits[0].distance;
    }
    const camPos = this.camera.position;
    let best = -1;
    let bestD = maxDistancePx;
    projected.forEach((p, i) => {
      if (!p || p[2] <= 0) return;
      const d = Math.hypot(p[0] - u, p[1] - v);
      if (d > bestD) return;
      // Skip vertices hidden behind the surface under the cursor (2 % tolerance).
      const vert = this.mesh.vertices[i];
      const dist = Math.hypot(vert[0] - camPos.x, vert[1] - camPos.y, vert[2] - camPos.z);
      if (Number.isFinite(hitDepth) && dist > hitDepth * 1.02 + 1e-3) return;
      best = i;
      bestD = d;
    });
    return best;
  }

  requestRender() {
    if (this.frameId) return;
    this.frameId = requestAnimationFrame(() => {
      this.frameId = 0;
      this.renderNow();
    });
  }

  /** Renders immediately (in the caller's animation frame) and cancels a pending render. */
  flush() {
    if (this.frameId) {
      cancelAnimationFrame(this.frameId);
      this.frameId = 0;
    }
    this.renderNow();
  }

  renderNow() {
    if (this.contextLost) return;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Renders now and copies the picture into a new 2D canvas of the given size (in the same task,
   * while the WebGL drawing buffer still holds it) — for project thumbnails.
   */
  snapshot(width, height) {
    this.renderNow();
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    c.getContext('2d').drawImage(this.canvas, 0, 0, width, height);
    return c;
  }
}

function faceNormal(vertices, face) {
  const p = vertices[face[0]];
  const q = vertices[face[1]];
  const r = vertices[face[2]];
  const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  return n.map((x) => x / len);
}
