"""
Builds a 2D mapping export (projection_mapping_2d_blender.py + bestanden/) in Blender and checks
it: scene, camera, meshes, UV maps, materials, frame rate from the video, running the script a
second time, and the rendered beamer image at witness points whose colour is known.

    python verify_mapper_export.py <export_dir> <expected.json>
    blender -b --factory-startup --python verify_mapper_export.py -- <export_dir> <expected.json>

expected.json may ask for test videos ("movies"): they are made first, with Blender's own video
writer (solid colours from the sequencer), at the path the export uses.
Exit code 0 = all checks passed. The last line is "REPORT {json}".
"""
import json
import os
import runpy
import shutil
import sys
import tempfile

import bpy
import numpy as np


def args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1:] if "--" in argv else argv[1:]
    return argv[0], argv[1]


def make_movie(path, spec):
    """Solid colour per frame range, written with the sequencer and FFmpeg (H.264 in MP4)."""
    scene = bpy.data.scenes.new("PM_test_movie")
    scene.view_settings.view_transform = "Standard"  # the default (AgX/Filmic) would pale the colours
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = spec["width"], spec["height"], 100
    r.fps, r.fps_base = spec["fps"], 1.0
    per = spec["frames_per_color"]
    scene.frame_start, scene.frame_end = 1, per * len(spec["colors"])
    se = scene.sequence_editor_create()
    strips = getattr(se, "strips", None)
    if strips is None:
        strips = se.sequences
    for i, rgb in enumerate(spec["colors"]):
        start = 1 + i * per
        try:
            strip = strips.new_effect(name="c%d" % i, type="COLOR", channel=1, frame_start=start, length=per)
        except TypeError:
            strip = strips.new_effect(name="c%d" % i, type="COLOR", channel=1, frame_start=start, frame_end=start + per)
        strip.color = rgb
    r.use_sequencer = True
    if hasattr(r.image_settings, "media_type"):  # Blender 5: choose video output first
        r.image_settings.media_type = "VIDEO"
    r.image_settings.file_format = "FFMPEG"
    r.ffmpeg.format = "MPEG4"
    r.ffmpeg.codec = "H264"
    r.ffmpeg.constant_rate_factor = "LOSSLESS"
    r.ffmpeg.gopsize = 1
    tmp = tempfile.mkdtemp(prefix="pm-movie-")
    r.filepath = os.path.join(tmp, "clip")
    bpy.ops.render.render(animation=True, scene=scene.name)
    made = [f for f in os.listdir(tmp) if f.endswith(".mp4")]
    if not made:
        raise RuntimeError("no movie written: %s" % os.listdir(tmp))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    shutil.move(os.path.join(tmp, made[0]), path)
    shutil.rmtree(tmp, ignore_errors=True)
    bpy.data.scenes.remove(scene)


def render_frame(scene, frame, out_path):
    scene.frame_set(frame)
    scene.render.filepath = out_path
    if hasattr(scene.render.image_settings, "media_type"):
        scene.render.image_settings.media_type = "IMAGE"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    bpy.ops.render.render(write_still=True, scene=scene.name)
    img = bpy.data.images.load(out_path)
    w, h = img.size
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    return px.reshape(h, w, 4)[::-1]  # rows top to bottom


def main():
    export_dir, expected_path = args()
    exp = json.load(open(expected_path, encoding="utf-8"))
    failures = []

    def check(cond, msg):
        if not cond:
            failures.append(msg)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    for movie in exp.get("movies", []):
        make_movie(os.path.join(export_dir, *movie["file"].split("/")), movie)
    bystander = bpy.data.objects.new("Bystander", None)
    bpy.context.scene.collection.objects.link(bystander)
    script = os.path.join(export_dir, exp["script"])

    ns = runpy.run_path(script, run_name="__main__")
    first = ns.get("RESULT")
    ns = runpy.run_path(script, run_name="__main__")  # again: must rebuild, not duplicate
    result = ns.get("RESULT")
    check(first is not None and result is not None, "script returned no RESULT")
    check(result["missing"] == exp.get("missing", []), "missing files %s" % result["missing"])
    check(result["camera_error_px"] < 1e-3, "camera self-check %.6f px" % result["camera_error_px"])
    check("Bystander" in bpy.data.objects, "an unrelated object was removed")

    scene = bpy.data.scenes.get("PM_2D_Mapping")
    check(scene is not None, "scene PM_2D_Mapping missing")
    coll = bpy.data.collections.get("ProjectionMapping_2D")
    names = sorted(o.name for o in coll.objects)
    want = sorted(["PM_Beamer_2D"] + [s["name"] for s in exp["surfaces"]])
    check(names == want, "objects %s != %s" % (names, want))
    check(not any(n.endswith(".001") for n in list(bpy.data.objects.keys()) + list(bpy.data.materials.keys()) + list(bpy.data.meshes.keys())), "duplicates after the second run")
    check(len([m for m in bpy.data.materials if m.name.startswith("PM2D ")]) == len(exp["surfaces"]), "materials not rebuilt cleanly")

    r = scene.render
    check((r.resolution_x, r.resolution_y, r.resolution_percentage) == (exp["width"], exp["height"], 100), "resolution")
    check(r.engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"), "engine %s" % r.engine)
    check(scene.view_settings.view_transform == "Standard", "view transform %s" % scene.view_settings.view_transform)
    fps = r.fps / r.fps_base
    if "fps" in exp:
        check(abs(fps - exp["fps"]) < 1e-6, "fps %s != %s" % (fps, exp["fps"]))
    if "frame_end" in exp:
        check((scene.frame_start, scene.frame_end) == (1, exp["frame_end"]), "frame range %d-%d" % (scene.frame_start, scene.frame_end))
    if "fps_range" in exp:
        check(exp["fps_range"][0] <= fps <= exp["fps_range"][1], "fps %s outside %s" % (fps, exp["fps_range"]))
    if "duration_range" in exp:
        seconds = (scene.frame_end - scene.frame_start + 1) / fps
        check(exp["duration_range"][0] <= seconds <= exp["duration_range"][1], "length %.3f s outside %s" % (seconds, exp["duration_range"]))
    cam = scene.camera
    check(cam is not None and cam.name == "PM_Beamer_2D" and cam.data.type == "ORTHO", "camera")
    check(abs(cam.data.ortho_scale - exp["width"] / 1000.0) < 1e-6, "ortho scale %s" % cam.data.ortho_scale)
    bgs = cam.data.background_images
    check(len(bgs) == 2 and bgs[0].display_depth == "FRONT" and bgs[0].show_background_image and not bgs[1].show_background_image, "camera background images")

    for i, s in enumerate(exp["surfaces"]):
        obj = coll.objects.get(s["name"])
        if obj is None:
            continue
        me = obj.data
        check(len(me.vertices) == (s["segU"] + 1) * (s["segV"] + 1), "%s: vertices %d" % (s["name"], len(me.vertices)))
        check(len(me.polygons) == 2 * s["segU"] * s["segV"], "%s: triangles %d" % (s["name"], len(me.polygons)))
        check([uv.name for uv in me.uv_layers] == ["Beeld", "Vlak"], "%s: uv maps %s" % (s["name"], [uv.name for uv in me.uv_layers]))
        check(obj.hide_render == (not s["visible"]), "%s: hide_render" % s["name"])
        check(abs(obj.matrix_world.translation.z - 0.001 * (i + 1)) < 1e-9, "%s: layer depth" % s["name"])
        mat = me.materials[0] if me.materials else None
        check(mat is not None and mat.name == "PM2D " + s["name"], "%s: material" % s["name"])
        if mat is not None and hasattr(mat, "surface_render_method"):
            check(mat.surface_render_method == "BLENDED", "%s: blend mode" % s["name"])

    # render with Cycles on the CPU (EEVEE needs a GPU) and look at the witnesses
    r.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = exp.get("samples", 16)
    scene.cycles.use_denoising = False
    scene.cycles.transparent_max_bounces = 64
    r.dither_intensity = 0.0
    out_dir = tempfile.mkdtemp(prefix="pm-render-")
    frames = sorted(set(w.get("frame", 1) for w in exp["witnesses"]))
    worst = 0.0
    bad = []
    for frame in frames:
        img = render_frame(scene, frame, os.path.join(out_dir, "frame%03d.png" % frame))
        if frame == frames[0] and exp.get("save_render"):
            shutil.copy(os.path.join(out_dir, "frame%03d.png" % frame), exp["save_render"])
        for w in exp["witnesses"]:
            if w.get("frame", 1) != frame:
                continue
            x, y = int(w["x"]), int(w["y"])
            got = [round(float(c) * 255) for c in img[y, x, :3]]
            d = max(abs(a - b) for a, b in zip(got, w["rgb"]))
            worst = max(worst, d if d <= w["tol"] else 0)
            if d > w["tol"]:
                bad.append({"what": w["what"], "frame": frame, "at": [x, y], "want": w["rgb"], "got": got})
    check(not bad, "%d witness(es) wrong: %s" % (len(bad), bad[:6]))
    shutil.rmtree(out_dir, ignore_errors=True)

    report = {
        "blender": bpy.app.version_string,
        "failures": failures,
        "witnesses": len(exp["witnesses"]),
        "frames": frames,
        "worst_ok_difference": worst,
        "camera_error_px": result["camera_error_px"] if result else None,
        "fps": fps,
        "frame_range": [scene.frame_start, scene.frame_end],
    }
    print("REPORT " + json.dumps(report))
    sys.stdout.flush()
    sys.exit(0 if not failures else 1)


main()
