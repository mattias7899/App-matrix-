/**
 * blenderExport.js — generates a self-contained Python script for Blender 4.x (also tested on 5.x)
 * that rebuilds the calibrated projection-mapping setup:
 *
 *   1. a collection "ProjectionMapping_Setup" (re-used and emptied on re-runs), or a full scene
 *      clean-up when CLEAR_SCENE = True;
 *   2. the calibration object as a mesh at (0,0,0), 1 Blender unit = 1 metre;
 *   3. a camera with the beamer's resolution, sensor width, focal length (mm) and lens shift;
 *   4. the OpenCV pose converted to Blender's Z-up world (see cameraConversion.js);
 *   5. the camera as active scene camera and every 3D viewport switched to camera view;
 *   6. a self-check that re-projects the anchors in Blender and prints the deviation (px).
 *
 * The camera conversion is done INSIDE the script from the raw OpenCV values (R, t, fx, cx, cy),
 * with comments, so the script documents itself and can be audited or tweaked by hand.
 */

import { rodriguesToMatrix } from '../calibration/rotation.js';
import { DEFAULT_SENSOR_WIDTH_MM } from './cameraConversion.js';

export const DEFAULT_EXPORT_OPTIONS = Object.freeze({
  collectionName: 'ProjectionMapping_Setup',
  objectName: 'PM_Object',
  cameraName: 'PM_Beamer',
  sensorWidth: DEFAULT_SENSOR_WIDTH_MM,
  clearScene: false,
  setMetricUnits: true,
  joinTriangles: true,
});

/**
 * @param {object} p
 * @param {import('../calibration/pinhole.js').CameraState} p.camera   solved camera (OpenCV convention, app world)
 * @param {{width:number, height:number}} p.projector
 * @param {{name?:string, vertices:number[][], faces:number[][], kind:'box'|'custom'}} p.mesh  app coords, metres
 * @param {{label:string, name?:string, position:number[], predicted:number[]|null, placed:number[]|null}[]} p.anchors
 * @param {{rms?:number, maxError?:number, mode?:string, anchorsUsed?:number, appVersion?:string}} [p.calibration]
 * @param {Partial<typeof DEFAULT_EXPORT_OPTIONS>} [p.options]
 * @returns {string} Python source
 */
export function generateBlenderScript({ camera, projector, mesh, anchors = [], calibration = {}, options = {} }) {
  const o = { ...DEFAULT_EXPORT_OPTIONS, ...options };
  const W = projector.width;
  const H = projector.height;
  const R = rodriguesToMatrix(camera.rvec);
  const f = (camera.fx + camera.fy) / 2;
  for (const v of [W, H, f, camera.cx, camera.cy, ...R, ...camera.tvec, o.sensorWidth]) {
    if (!Number.isFinite(v)) throw new Error('Kan niet exporteren: de kalibratie bevat ongeldige getallen.');
  }
  if (!mesh || !mesh.vertices.length || !mesh.faces.length) throw new Error('Kan niet exporteren: geen 3D-object.');

  const generated = new Date().toISOString();
  const isBox = mesh.kind === 'box';
  const verts = mesh.vertices.map((v) => `(${v.map(pyCoord).join(', ')})`);
  const faces = mesh.faces.map((face) => `(${face.join(', ')})`);
  const anchorRows = anchors.map(
    (a) =>
      `    (${pyStr(a.label)}, ${pyStr(a.name || '')}, (${a.position.map(pyNum).join(', ')}), ` +
      `${a.predicted ? `(${a.predicted.map(pyNum).join(', ')})` : 'None'}, ` +
      `${a.placed ? `(${a.placed.map(pyNum).join(', ')})` : 'None'}),`,
  );

  return `# -*- coding: utf-8 -*-
"""
Projection Mapping Calibrator — Blender setup script
=====================================================
Generated : ${generated}
Blender   : 4.x (tested with 4.5 LTS and 5.x)
Run       : Scripting workspace > Open this file > Run Script  (Alt+P)
            or from a terminal: blender --python this_file.py

Rebuilds the calibrated beamer as a Blender camera looking at the calibration object:
  * collection "${o.collectionName}" (emptied and refilled when the script runs again)
  * mesh "${o.objectName}" at (0, 0, 0), 1 Blender unit = 1 metre
  * camera "${o.cameraName}" with the beamer's resolution, focal length, sensor and lens shift
  * the camera becomes the scene camera and all 3D viewports switch to Camera View

Calibration: ${calibration.mode === 'pose' ? 'pose only (intrinsics fixed)' : 'focal length + lens shift + pose'}, ${calibration.anchorsUsed ?? '?'} anchors, RMS reprojection error ${pyFixed(calibration.rms, 3)} px (max ${pyFixed(calibration.maxError, 3)} px)
"""

import math

import bpy
import bmesh
from mathutils import Matrix, Vector

# --------------------------------------------------------------------------- settings
CLEAR_SCENE = ${o.clearScene ? 'True' : 'False'}  # True: delete ALL objects in the scene first (otherwise only the collection is rebuilt)
SET_METRIC_UNITS = ${o.setMetricUnits ? 'True' : 'False'}  # metric units, unit scale 1.0 (1 Blender unit = 1 metre)
JOIN_TRIANGLES = ${o.joinTriangles && !isBox ? 'True' : 'False'}  # merge coplanar triangles of imported models back into quads
COLLECTION_NAME = ${pyStr(o.collectionName)}
OBJECT_NAME = ${pyStr(o.objectName)}
CAMERA_NAME = ${pyStr(o.cameraName)}
SENSOR_WIDTH_MM = ${pyNum(o.sensorWidth)}
CLIP_START = 0.01  # metres
CLIP_END = 1000.0  # metres

# --------------------------------------------------------------------------- calibration (from the web app)
RESOLUTION_X = ${Math.round(W)}  # beamer resolution (px)
RESOLUTION_Y = ${Math.round(H)}
F_PX = ${pyNum(f)}  # focal length in pixels (square pixels: fx = fy)
CX_PX = ${pyNum(camera.cx)}  # principal point (px, origin = top-left corner of the image)
CY_PX = ${pyNum(camera.cy)}

# OpenCV extrinsics: x_cam = R_CV @ X_app + T_CV
#   X_app : app/three.js world (Y-up, metres)
#   x_cam : OpenCV camera (x right, y down, z forward)
R_CV = (
    (${R.slice(0, 3).map(pyNum).join(', ')}),
    (${R.slice(3, 6).map(pyNum).join(', ')}),
    (${R.slice(6, 9).map(pyNum).join(', ')}),
)
T_CV = (${camera.tvec.map(pyNum).join(', ')})

# Object mesh in app coordinates (Y-up, metres); converted to Blender (Z-up) below.
MESH_IS_BOX = ${isBox ? 'True' : 'False'}
MESH_VERTICES = [
${chunk(verts, 4).map((line) => `    ${line.join(', ')},`).join('\n')}
]
MESH_FACES = [
${chunk(faces, 8).map((line) => `    ${line.join(', ')},`).join('\n')}
]

# Anchors for the self-check: (label, name, app position (m), app-projected px, user-placed px)
ANCHORS = [
${anchorRows.join('\n')}
]

# --------------------------------------------------------------------------- coordinate conversion
# App world (Y-up, same as three.js/glTF) -> Blender world (Z-up): (x, y, z) -> (x, -z, y)
APP_TO_BLENDER = Matrix(((1.0, 0.0, 0.0), (0.0, 0.0, -1.0), (0.0, 1.0, 0.0)))
# OpenCV camera axes (x right, y down, z forward) -> Blender camera axes (x right, y up, looks along -z)
CV_CAM_TO_BLENDER_CAM = Matrix(((1.0, 0.0, 0.0), (0.0, -1.0, 0.0), (0.0, 0.0, -1.0)))


def app_to_blender(p):
    return APP_TO_BLENDER @ Vector(p)


def camera_matrix_world():
    """Blender matrix_world of the beamer camera, derived from the OpenCV pose."""
    r_cv = Matrix(R_CV)
    t_cv = Vector(T_CV)
    centre_app = -(r_cv.transposed() @ t_cv)  # camera centre C = -R^T t (app world)
    rotation = APP_TO_BLENDER @ r_cv.transposed() @ CV_CAM_TO_BLENDER_CAM
    return Matrix.Translation(APP_TO_BLENDER @ centre_app) @ rotation.to_4x4()


# --------------------------------------------------------------------------- scene helpers
def purge_orphans():
    for blocks in (bpy.data.meshes, bpy.data.cameras):
        for block in list(blocks):
            if block.users == 0:
                blocks.remove(block)


def clear_scene(scene):
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    purge_orphans()


def ensure_collection(scene):
    coll = bpy.data.collections.get(COLLECTION_NAME)
    if coll is None:
        coll = bpy.data.collections.new(COLLECTION_NAME)
    if coll not in scene.collection.children_recursive:
        scene.collection.children.link(coll)
    for obj in list(coll.objects):  # re-running the script replaces the previous setup
        bpy.data.objects.remove(obj, do_unlink=True)
    purge_orphans()
    return coll


def build_object(coll):
    mesh = bpy.data.meshes.new(OBJECT_NAME + "_Mesh")
    verts = [tuple(app_to_blender(v)) for v in MESH_VERTICES]
    mesh.from_pydata(verts, [], [list(f) for f in MESH_FACES])
    mesh.validate(clean_customdata=False)
    mesh.update(calc_edges=True)
    if MESH_IS_BOX:
        uv_layer = mesh.uv_layers.new(name="UVMap")
        corners = ((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))
        for poly in mesh.polygons:
            for k, loop_index in enumerate(poly.loop_indices):
                uv_layer.data[loop_index].uv = corners[k % 4]
    elif JOIN_TRIANGLES:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.join_triangles(
            bm, faces=bm.faces[:], angle_face_threshold=math.radians(1.0), angle_shape_threshold=math.radians(40.0)
        )
        bm.to_mesh(mesh)
        bm.free()
        mesh.update(calc_edges=True)
    obj = bpy.data.objects.new(OBJECT_NAME, mesh)
    coll.objects.link(obj)
    obj.location = (0.0, 0.0, 0.0)
    return obj


def build_camera(coll):
    cam = bpy.data.cameras.new(CAMERA_NAME)
    cam.type = 'PERSP'
    cam.lens_unit = 'MILLIMETERS'
    cam.sensor_fit = 'HORIZONTAL'
    cam.sensor_width = SENSOR_WIDTH_MM
    cam.sensor_height = SENSOR_WIDTH_MM * RESOLUTION_Y / RESOLUTION_X
    cam.lens = F_PX * SENSOR_WIDTH_MM / RESOLUTION_X
    # Lens shift is expressed in units of the image WIDTH for both axes (sensor fit = horizontal).
    cam.shift_x = (RESOLUTION_X / 2.0 - CX_PX) / RESOLUTION_X
    cam.shift_y = (CY_PX - RESOLUTION_Y / 2.0) / RESOLUTION_X
    cam.clip_start = CLIP_START
    cam.clip_end = CLIP_END
    obj = bpy.data.objects.new(CAMERA_NAME, cam)
    coll.objects.link(obj)
    obj.matrix_world = camera_matrix_world()
    # Calibration metadata (Object Properties > Custom Properties)
    obj["pm_focal_px"] = F_PX
    obj["pm_principal_point_px"] = (CX_PX, CY_PX)
    obj["pm_resolution"] = (RESOLUTION_X, RESOLUTION_Y)
    obj["pm_rms_error_px"] = ${pyNum(Number.isFinite(calibration.rms) ? calibration.rms : -1)}
    obj["pm_generated"] = ${pyStr(generated)}
    return obj


def configure_scene(scene, cam_obj):
    scene.render.resolution_x = RESOLUTION_X
    scene.render.resolution_y = RESOLUTION_Y
    scene.render.resolution_percentage = 100
    scene.render.pixel_aspect_x = 1.0
    scene.render.pixel_aspect_y = 1.0
    scene.camera = cam_obj
    if SET_METRIC_UNITS:
        scene.unit_settings.system = 'METRIC'
        scene.unit_settings.scale_length = 1.0
        scene.unit_settings.length_unit = 'METERS'


def select_only(obj):
    try:
        view_layer = bpy.context.view_layer
        for other in view_layer.objects:
            other.select_set(False)
        obj.select_set(True)
        view_layer.objects.active = obj
    except (AttributeError, RuntimeError):
        pass  # no view layer in this context (e.g. some background runs)


def set_viewports_to_camera():
    """Switches every 3D viewport of every open window to Camera View (numpad 0)."""
    switched = 0
    wm = bpy.context.window_manager
    for window in (wm.windows if wm else []):
        screen = window.screen
        if screen is None:
            continue
        for area in screen.areas:
            if area.type != 'VIEW_3D':
                continue
            for space in area.spaces:
                if space.type == 'VIEW_3D' and space.region_3d is not None:
                    space.region_3d.view_perspective = 'CAMERA'
                    space.clip_end = max(space.clip_end, CLIP_END)
                    switched += 1
            area.tag_redraw()
    return switched


def self_check(scene, cam_obj):
    """Re-projects the anchors with Blender's own camera model and prints the deviation."""
    from bpy_extras.object_utils import world_to_camera_view

    bpy.context.view_layer.update()
    worst_export = 0.0
    residuals = []
    print("Anchor check (pixels, origin top-left):")
    for label, name, position, predicted, placed in ANCHORS:
        co = world_to_camera_view(scene, cam_obj, app_to_blender(position))
        u = co.x * RESOLUTION_X
        v = (1.0 - co.y) * RESOLUTION_Y
        line = "  #%-3s %-22s blender (%9.3f, %9.3f)" % (label, name, u, v)
        if predicted is not None:
            diff = math.hypot(u - predicted[0], v - predicted[1])
            worst_export = max(worst_export, diff)
            line += "  app (%9.3f, %9.3f)  export diff %.5f" % (predicted[0], predicted[1], diff)
        if placed is not None:
            residuals.append(math.hypot(u - placed[0], v - placed[1]))
        print(line)
    print("Export deviation (Blender vs. web app): max %.6f px" % worst_export)
    if residuals:
        rms = math.sqrt(sum(r * r for r in residuals) / len(residuals))
        print("Calibration residual vs. placed anchors: RMS %.3f px, max %.3f px" % (rms, max(residuals)))
    return worst_export


def main():
    scene = bpy.context.scene
    if CLEAR_SCENE:
        clear_scene(scene)
    coll = ensure_collection(scene)
    obj = build_object(coll)
    cam_obj = build_camera(coll)
    configure_scene(scene, cam_obj)
    select_only(cam_obj)
    switched = set_viewports_to_camera()
    print("Projection mapping setup created: object %r, camera %r (lens %.3f mm, shift %.4f / %.4f)"
          % (obj.name, cam_obj.name, cam_obj.data.lens, cam_obj.data.shift_x, cam_obj.data.shift_y))
    print("3D viewports switched to camera view: %d" % switched)
    self_check(scene, cam_obj)
    return obj, cam_obj


if __name__ == "__main__":
    main()
`;
}

/** Suggested file name, e.g. projection_mapping_2026-12-03_2130.py */
export function blenderScriptFileName(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `projection_mapping_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}.py`;
}

/* ------------------------------------------------------------------ Python literal helpers */

/** Full-precision Python float literal. */
export function pyNum(n) {
  if (!Number.isFinite(n)) throw new Error(`Not a finite number: ${n}`);
  if (Object.is(n, -0)) return '0.0';
  const s = String(n);
  return /[.eE]/.test(s) ? s : `${s}.0`;
}

/** Compact literal for mesh coordinates (0.1 µm resolution). */
function pyCoord(n) {
  return pyNum(Number(n.toFixed(7)));
}

function pyFixed(n, digits) {
  return Number.isFinite(n) ? n.toFixed(digits) : 'n/a';
}

/** Python string literal (JSON escaping is valid Python for the characters we emit). */
function pyStr(s) {
  return JSON.stringify(String(s));
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
