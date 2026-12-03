"""
Runs a generated setup script inside Blender (bpy) and checks the result against the values the
web app expects. Usage (any Blender 4.x/5.x Python with the `bpy` module, or Blender itself):

    python verify_export.py <generated_script.py> <expected.json>
    blender -b --python verify_export.py -- <generated_script.py> <expected.json>

Exit code 0 = all checks passed. A JSON report is printed on the last line.
"""
import json
import math
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


def args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = argv[1:]
    return argv[0], argv[1]


def run_script(path):
    source = open(path, encoding="utf-8").read()
    code = compile(source, path, "exec")
    namespace = {"__name__": "__main__", "__file__": path}
    exec(code, namespace)
    return namespace


def project_with_calc_matrix(scene, cam_obj, p_world):
    """Independent projection using the camera's own projection matrix."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    w, h = scene.render.resolution_x, scene.render.resolution_y
    proj = cam_obj.calc_matrix_camera(depsgraph, x=w, y=h, scale_x=scene.render.pixel_aspect_x, scale_y=scene.render.pixel_aspect_y)
    view = cam_obj.matrix_world.inverted()
    clip = proj @ view @ Vector((p_world[0], p_world[1], p_world[2], 1.0))
    ndc = Vector((clip.x / clip.w, clip.y / clip.w))
    return ((ndc.x + 1.0) * 0.5 * w, (1.0 - ndc.y) * 0.5 * h)


def main():
    script_path, expected_path = args()
    expected = json.load(open(expected_path, encoding="utf-8"))
    failures = []

    def check(cond, msg):
        if not cond:
            failures.append(msg)

    # Start from an empty factory scene plus one unrelated object (must survive unless CLEAR_SCENE).
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    bystander = bpy.data.objects.new("Bystander", None)
    scene.collection.objects.link(bystander)

    ns = run_script(script_path)
    ns_again = run_script(script_path)  # idempotency: running twice must not duplicate anything
    scene = bpy.context.scene
    coll = bpy.data.collections.get(expected["collection"])
    check(coll is not None, "collection missing")
    names = sorted(o.name for o in coll.objects) if coll else []
    check(names == sorted([expected["object"], expected["camera"]]), "collection content %r" % names)
    check(len(bpy.data.cameras) == 1, "camera datablocks: %d" % len(bpy.data.cameras))
    check(len(bpy.data.meshes) == 1, "mesh datablocks: %d" % len(bpy.data.meshes))
    clear = ns["CLEAR_SCENE"]
    check(("Bystander" in bpy.data.objects) == (not clear), "bystander handling (CLEAR_SCENE=%s)" % clear)

    cam_obj = bpy.data.objects[expected["camera"]]
    obj = bpy.data.objects[expected["object"]]
    check(scene.camera == cam_obj, "scene camera not set")
    check(scene.render.resolution_x == expected["width"] and scene.render.resolution_y == expected["height"], "resolution")
    check(scene.unit_settings.system == "METRIC" and abs(scene.unit_settings.scale_length - 1.0) < 1e-12, "units")
    check(tuple(obj.location) == (0.0, 0.0, 0.0), "object not at origin")

    # Camera parameters vs. the values the web app computed (cameraConversion.js).
    cam = cam_obj.data
    exp_cam = expected["blenderCamera"]
    check(abs(cam.lens - exp_cam["lens"]) < 1e-5, "lens %.8f vs %.8f" % (cam.lens, exp_cam["lens"]))
    check(abs(cam.shift_x - exp_cam["shiftX"]) < 1e-6, "shift_x")
    check(abs(cam.shift_y - exp_cam["shiftY"]) < 1e-6, "shift_y")
    loc_err = (cam_obj.matrix_world.translation - Vector(exp_cam["location"])).length
    check(loc_err < 1e-5, "camera location error %.3g" % loc_err)
    eul = cam_obj.rotation_euler
    rot_err = max(abs(math.remainder(a - b, 2 * math.pi)) for a, b in zip(eul, exp_cam["rotationEulerXYZ"]))
    check(rot_err < 1e-5, "camera euler error %.3g" % rot_err)

    # Projection checks: Blender must put every anchor exactly where the web app's camera does.
    worst_wtcv = 0.0
    worst_proj = 0.0
    for a in expected["anchors"]:
        p = ns["app_to_blender"](a["position"])
        co = world_to_camera_view(scene, cam_obj, p)
        u, v = co.x * expected["width"], (1.0 - co.y) * expected["height"]
        worst_wtcv = max(worst_wtcv, math.hypot(u - a["predicted"][0], v - a["predicted"][1]))
        u2, v2 = project_with_calc_matrix(scene, cam_obj, p)
        worst_proj = max(worst_proj, math.hypot(u2 - a["predicted"][0], v2 - a["predicted"][1]))
    check(worst_wtcv < 1e-3, "world_to_camera_view deviation %.6f px" % worst_wtcv)
    check(worst_proj < 1e-3, "calc_matrix_camera deviation %.6f px" % worst_proj)

    # Geometry checks
    mesh = obj.data
    bb = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    mins = [min(c[i] for c in bb) for i in range(3)]
    maxs = [max(c[i] for c in bb) for i in range(3)]
    exp_min, exp_max = expected["bboxBlender"]["min"], expected["bboxBlender"]["max"]
    check(all(abs(mins[i] - exp_min[i]) < 1e-6 and abs(maxs[i] - exp_max[i]) < 1e-6 for i in range(3)),
          "bbox %r %r vs %r %r" % (mins, maxs, exp_min, exp_max))
    centre = Vector([(mins[i] + maxs[i]) / 2 for i in range(3)])
    if expected.get("checkOutwardNormals"):
        inward = [p.index for p in mesh.polygons if p.normal.dot(p.center - centre) <= 0]
        check(not inward, "inward normals on polygons %r" % inward)
    if "polygons" in expected:
        check(len(mesh.polygons) == expected["polygons"], "polygon count %d vs %d" % (len(mesh.polygons), expected["polygons"]))
    if expected.get("uv"):
        check(len(mesh.uv_layers) == 1, "uv layer missing")

    report = {
        "blender": bpy.app.version_string,
        "script": script_path,
        "worst_world_to_camera_view_px": worst_wtcv,
        "worst_calc_matrix_px": worst_proj,
        "lens_mm": cam.lens,
        "shift": [cam.shift_x, cam.shift_y],
        "polygons": len(mesh.polygons),
        "failures": failures,
    }
    print("REPORT " + json.dumps(report))
    sys.exit(1 if failures else 0)


main()
