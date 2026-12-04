/**
 * blenderMapperExport.js — generates a Blender Python script that rebuilds a 2D mapping as a scene
 * whose render is the beamer image.
 *
 *  - scene "PM_2D_Mapping" (a scene of its own: nothing else in the file is touched), collection
 *    "ProjectionMapping_2D"; running the script again rebuilds it;
 *  - orthographic camera that sees exactly the projector image: 1 px = 1 mm, pixel (x, y) of the
 *    beamer is world point (x · 0.001, −y · 0.001, z); render size = beamer resolution;
 *  - one mesh per surface, its vertices on the warp (exportGeometry.meshTessellation, ≤ 0.1 px)
 *    and two UV maps: "Beeld" (the picture with crop / mirror / rotation, like in the app) and
 *    "Vlak" (the bare surface coordinates, used for the soft edge);
 *  - emission material (the picture's colours come out unchanged under the "Standard" view
 *    transform) mixed with transparency for opacity, soft edge and the picture's own alpha; the
 *    alpha is raised to the power 2.2, because the app mixes display values and Blender linear
 *    light — so soft edges and transparent surfaces over black look the same;
 *    videos are image textures in movie mode that loop; the scene's frame rate follows the video;
 *  - the template (outline, names, corner numbers) and the projected image from the app are camera
 *    background images: visible in the camera view while working, never rendered;
 *  - surfaces are stacked 1 mm apart towards the camera in drawing order, hidden ones are hidden.
 */

import { meshTessellation } from '../mapper/exportGeometry.js';
import { uvMatrix } from '../mapper/pictureTransform.js';
import { hexToRgb } from './mapperExportPlan.js';

export const BLENDER_SCRIPT_NAME = 'projection_mapping_2d_blender.py';
export const BLENDER_DEFAULTS = Object.freeze({ tolerancePx: 0.1, maxSegments: 192 });

const r2 = (v) => Math.round(v * 100) / 100;
const r6 = (v) => Math.round(v * 1e6) / 1e6;

/** JSON for a raw Python string: ASCII only and no single quotes (so ''' cannot occur). */
export function pyJson(value) {
  return JSON.stringify(value).replace(/['\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function blenderData(plan, { tolerancePx = BLENDER_DEFAULTS.tolerancePx, maxSegments = BLENDER_DEFAULTS.maxSegments } = {}) {
  return {
    width: plan.projector.width,
    height: plan.projector.height,
    fps: plan.fps,
    duration: plan.duration,
    template: plan.template,
    reference: plan.reference,
    surfaces: plan.surfaces.map((sd) => {
      const mesh = meshTessellation(sd.surface, { warp: sd.warp, tolerancePx, maxSegments });
      const m = uvMatrix(sd.pictureSettings);
      return {
        name: sd.name,
        visible: sd.visible,
        opacity: r6(sd.opacity),
        feather: r6(sd.feather),
        content: [sd.content.width, sd.content.height],
        picture: sd.picture.type === 'color' ? { type: 'color', rgb: hexToRgb(sd.picture.color).map(r6) } : { type: 'file', file: sd.picture.file, kind: sd.picture.kind },
        uv: [m[0], m[1], m[2], m[3], m[4], m[5]].map(r6),
        segU: mesh.segU,
        segV: mesh.segV,
        maxError: r2(mesh.maxError),
        positions: Array.from(mesh.positions, r2),
      };
    }),
  };
}

/**
 * @param {ReturnType<import('./mapperExportPlan.js').planMapperExport>} plan
 * @param {{tolerancePx?:number, maxSegments?:number, generatedAt?:Date}} [o]
 * @returns {string} the .py script
 */
export function generateBlenderMapperScript(plan, { generatedAt = new Date(), ...options } = {}) {
  const data = blenderData(plan, options);
  const when = generatedAt.toISOString().replace('T', ' ').slice(0, 16);
  return `"""
Projection mapping 2D -> Blender   (generated ${when} UTC, ${data.width}x${data.height} px)

Use: unzip the export, open this file in Blender (Scripting > Open) and press Run Script (Alt+P),
or start:  blender --python ${BLENDER_SCRIPT_NAME}
The folder "bestanden" must stay next to this script. Blender 4.2 or newer.

Builds the scene "PM_2D_Mapping": an orthographic camera that sees exactly the beamer image
(1 px = 1 mm), one mesh per surface that shows its picture warped exactly like in the app
(UV map "Beeld"), materials with opacity and soft edge, and the template as camera background.
Your own animation: replace the image in the material of a surface (or use the UV map "Beeld"
in your own material). Render at ${data.width}x${data.height} and play it full screen on the beamer.
"""
import json
import os

import bpy
from mathutils import Matrix

SCRIPT_NAME = ${JSON.stringify(BLENDER_SCRIPT_NAME)}
SCENE_NAME = "PM_2D_Mapping"
COLLECTION_NAME = "ProjectionMapping_2D"
CAMERA_NAME = "PM_Beamer_2D"
PREFIX = "PM2D "
SCALE = 0.001  # 1 projector pixel = 1 mm
LAYER_GAP = 0.001  # surfaces are stacked 1 mm apart towards the camera, in drawing order
ALPHA_GAMMA = 2.2  # transparency as the app shows it (see build_material)

DATA = json.loads(r'''${pyJson(data)}''')
W = DATA["width"]
H = DATA["height"]


def script_dir():
    """Folder of this script (the one with "bestanden"), however it was started."""
    candidates = []
    try:
        space = bpy.context.space_data
        if space is not None and space.type == "TEXT_EDITOR" and space.text is not None and space.text.filepath:
            candidates.append(bpy.path.abspath(space.text.filepath))
    except Exception:
        pass
    if globals().get("__file__"):
        candidates.append(globals()["__file__"])
    for text in bpy.data.texts:
        if text.filepath and os.path.basename(text.filepath) == SCRIPT_NAME:
            candidates.append(bpy.path.abspath(text.filepath))
    if bpy.data.filepath:
        candidates.append(bpy.data.filepath)
    for c in candidates:
        d = os.path.dirname(os.path.abspath(c))
        if os.path.isdir(os.path.join(d, "bestanden")):
            return d
    raise RuntimeError("Map 'bestanden' niet gevonden. Pak de ZIP uit en open dit script vanuit die map (Scripting > Open).")


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def prepare_scene():
    scene = bpy.data.scenes.get(SCENE_NAME) or bpy.data.scenes.new(SCENE_NAME)
    coll = bpy.data.collections.get(COLLECTION_NAME)
    if coll is None:
        coll = bpy.data.collections.new(COLLECTION_NAME)
    for obj in list(coll.objects):
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Camera):
                bpy.data.cameras.remove(data)
    for mat in list(bpy.data.materials):
        if mat.name.startswith(PREFIX) and mat.users == 0:
            bpy.data.materials.remove(mat)
    if COLLECTION_NAME not in scene.collection.children:
        scene.collection.children.link(coll)
    return scene, coll


def load_image(base, rel, missing):
    path = os.path.join(base, *rel.split("/"))
    if not os.path.isfile(path):
        missing.append(rel)
        return None
    try:
        return bpy.data.images.load(path, check_existing=True)
    except Exception as exc:
        missing.append(rel + " (" + str(exc) + ")")
        return None


def video_rate(base, rel):
    """(fps, frames) of a video file, read with Blender's movie clip loader."""
    path = os.path.join(base, *rel.split("/"))
    try:
        clip = bpy.data.movieclips.load(path)
    except Exception:
        return None
    rate = (clip.fps, clip.frame_duration)
    bpy.data.movieclips.remove(clip)
    return rate if rate[0] > 0 and rate[1] > 0 else None


def configure_scene(scene, base, missing):
    r = scene.render
    r.resolution_x = W
    r.resolution_y = H
    r.resolution_percentage = 100
    r.pixel_aspect_x = 1
    r.pixel_aspect_y = 1
    r.film_transparent = False
    engines = [e.identifier for e in r.bl_rna.properties["engine"].enum_items]
    for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
        if engine in engines:
            r.engine = engine
            break
    # colours of pictures and videos come out as they went in
    scene.display_settings.display_device = "sRGB"
    scene.view_settings.view_transform = "Standard"
    try:
        scene.view_settings.look = "None"
    except Exception:
        pass
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    world = bpy.data.worlds.get(PREFIX + "zwart") or bpy.data.worlds.new(PREFIX + "zwart")
    world.color = (0.0, 0.0, 0.0)
    if world.node_tree is None:
        world.use_nodes = True  # Blender 4.x; in 5.x every world has its node tree
    if world.node_tree is not None:
        for node in world.node_tree.nodes:
            if node.type == "BACKGROUND":
                node.inputs["Color"].default_value = (0.0, 0.0, 0.0, 1.0)
                node.inputs["Strength"].default_value = 0.0
    scene.world = world
    # frame rate and length: from the (longest) video, else DATA
    fps, frames = DATA["fps"], max(1, round(DATA["duration"] * DATA["fps"]))
    longest = None
    for sd in DATA["surfaces"]:
        p = sd["picture"]
        if p["type"] == "file" and p["kind"] == "video" and os.path.isfile(os.path.join(base, *p["file"].split("/"))):
            rate = video_rate(base, p["file"])
            if rate and (longest is None or rate[1] / rate[0] > longest[1] / longest[0]):
                longest = rate
    if longest:
        fps, frames = longest[0], longest[1]
    whole = max(1, round(fps))
    r.fps = whole
    r.fps_base = whole / fps
    scene.frame_start = 1
    scene.frame_end = int(frames)
    scene.frame_current = 1


def build_camera(scene, coll, base, missing):
    cam_data = bpy.data.cameras.new(CAMERA_NAME)
    cam_data.type = "ORTHO"
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.ortho_scale = W * SCALE
    cam_data.shift_x = 0.0
    cam_data.shift_y = 0.0
    cam_data.clip_start = 0.01
    cam_data.clip_end = 100.0
    cam = bpy.data.objects.new(CAMERA_NAME, cam_data)
    coll.objects.link(cam)
    cam.matrix_world = Matrix.Translation((W * SCALE / 2, -H * SCALE / 2, 10.0))
    scene.camera = cam
    cam_data.show_background_images = True
    for rel, front, show in ((DATA["template"], True, True), (DATA["reference"], False, False)):
        img = load_image(base, rel, missing)
        if img is None:
            continue
        bg = cam_data.background_images.new()
        bg.source = "IMAGE"
        bg.image = img
        bg.alpha = 1.0
        bg.display_depth = "FRONT" if front else "BACK"
        bg.frame_method = "STRETCH"
        bg.show_background_image = show
    return cam


def build_mesh(sd):
    nu, nv = sd["segU"] + 1, sd["segV"] + 1
    pos = sd["positions"]
    verts = [(pos[2 * k] * SCALE, -pos[2 * k + 1] * SCALE, 0.0) for k in range(nu * nv)]
    faces = []
    for j in range(nv - 1):
        for i in range(nu - 1):
            a = j * nu + i
            faces.append((a, a + 1, a + nu + 1))
            faces.append((a, a + nu + 1, a + nu))
    mesh = bpy.data.meshes.new(PREFIX + sd["name"])
    mesh.from_pydata(verts, [], faces)
    loops = [0] * len(mesh.loops)
    mesh.loops.foreach_get("vertex_index", loops)
    m = sd["uv"]
    beeld, vlak = [], []
    for vi in loops:
        u = (vi % nu) / (nu - 1)
        v = (vi // nu) / (nv - 1)
        beeld += (m[0] * u + m[1] * v + m[2], m[3] * u + m[4] * v + m[5])
        vlak += (u, 1.0 - v)
    mesh.uv_layers.new(name="Beeld").data.foreach_set("uv", beeld)
    mesh.uv_layers.new(name="Vlak").data.foreach_set("uv", vlak)
    mesh.uv_layers.active_index = 0
    mesh.validate()
    mesh.update()
    return mesh


def build_material(sd, image):
    mat = bpy.data.materials.new(PREFIX + sd["name"])
    if mat.node_tree is None:
        mat.use_nodes = True  # Blender 4.x; in 5.x every material has its node tree
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    for n in list(nodes):
        nodes.remove(n)

    def node(kind, x, y):
        n = nodes.new(kind)
        n.location = (x, y)
        return n

    out = node("ShaderNodeOutputMaterial", 600, 0)
    mix = node("ShaderNodeMixShader", 400, 0)
    transparent = node("ShaderNodeBsdfTransparent", 150, 120)
    emission = node("ShaderNodeEmission", 150, -60)
    emission.inputs["Strength"].default_value = 1.0
    links.new(transparent.outputs[0], mix.inputs[1])
    links.new(emission.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], out.inputs["Surface"])
    alphas = []
    p = sd["picture"]
    if p["type"] == "color":
        emission.inputs["Color"].default_value = tuple(srgb_to_linear(c) for c in p["rgb"]) + (1.0,)
    elif image is None:
        emission.inputs["Color"].default_value = (1.0, 0.0, 1.0, 1.0)  # missing file: magenta
    else:
        uv = node("ShaderNodeUVMap", -500, -60)
        uv.uv_map = "Beeld"
        tex = node("ShaderNodeTexImage", -250, -60)
        tex.image = image
        tex.extension = "EXTEND"
        tex.interpolation = "Linear"
        if image.source == "MOVIE":
            tex.image_user.frame_duration = max(1, image.frame_duration)
            tex.image_user.frame_start = 1
            tex.image_user.frame_offset = 0
            tex.image_user.use_cyclic = True
            tex.image_user.use_auto_refresh = True
        links.new(uv.outputs["UV"], tex.inputs["Vector"])
        links.new(tex.outputs["Color"], emission.inputs["Color"])
        alphas.append(tex.outputs["Alpha"])
    f = sd["feather"]
    if f > 0:
        uv2 = node("ShaderNodeUVMap", -900, 300)
        uv2.uv_map = "Vlak"
        sep = node("ShaderNodeSeparateXYZ", -700, 300)
        links.new(uv2.outputs["UV"], sep.inputs[0])
        for k, axis in enumerate(("X", "Y")):
            inv = node("ShaderNodeMath", -500, 400 - 160 * k)
            inv.operation = "SUBTRACT"
            inv.inputs[0].default_value = 1.0
            links.new(sep.outputs[axis], inv.inputs[1])
            low = node("ShaderNodeMath", -330, 400 - 160 * k)
            low.operation = "MINIMUM"
            links.new(sep.outputs[axis], low.inputs[0])
            links.new(inv.outputs[0], low.inputs[1])
            ramp = node("ShaderNodeMapRange", -160, 400 - 160 * k)
            ramp.interpolation_type = "SMOOTHSTEP"
            ramp.clamp = True
            ramp.inputs["From Min"].default_value = 0.0
            ramp.inputs["From Max"].default_value = f
            ramp.inputs["To Min"].default_value = 0.0
            ramp.inputs["To Max"].default_value = 1.0
            links.new(low.outputs[0], ramp.inputs["Value"])
            alphas.append(ramp.outputs["Result"])
    # The app (like After Effects) mixes in display (sRGB) values, Blender in linear light.
    # Alpha ** 2.2 makes a soft edge or a transparent surface over black look as in the app.
    opacity = sd["opacity"]
    if not alphas:
        mix.inputs["Fac"].default_value = opacity ** ALPHA_GAMMA
    else:
        current = alphas[0]
        for k, other in enumerate(alphas[1:] + ([opacity] if opacity < 1 else [])):
            mul = node("ShaderNodeMath", 50 + 60 * k, 260 + 40 * k)
            mul.operation = "MULTIPLY"
            links.new(current, mul.inputs[0])
            if isinstance(other, (float, int)):
                mul.inputs[1].default_value = other
            else:
                links.new(other, mul.inputs[1])
            current = mul.outputs[0]
        gamma = node("ShaderNodeMath", 260, 200)
        gamma.operation = "POWER"
        gamma.label = "Alpha als in de app"
        links.new(current, gamma.inputs[0])
        gamma.inputs[1].default_value = ALPHA_GAMMA
        links.new(gamma.outputs[0], mix.inputs["Fac"])
    if hasattr(mat, "surface_render_method"):
        mat.surface_render_method = "BLENDED"
    elif hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"
    mat.use_backface_culling = False
    return mat


def show_in_viewports(scene, cam):
    wm = bpy.context.window_manager
    if wm is None:
        return
    for window in wm.windows:
        try:
            window.scene = scene
        except Exception:
            pass
        for area in window.screen.areas:
            if area.type != "VIEW_3D":
                continue
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "MATERIAL"
                    if space.region_3d is not None:
                        space.region_3d.view_perspective = "CAMERA"


def self_check(scene, cam, objects):
    """Projects mesh corners with Blender's own camera maths: must land on the app's pixels."""
    from bpy_extras.object_utils import world_to_camera_view
    worst = 0.0
    for obj, sd in objects:
        nu, nv = sd["segU"] + 1, sd["segV"] + 1
        pos = sd["positions"]
        for k in (0, nu - 1, nu * nv - 1, (nv - 1) * nu):
            co = world_to_camera_view(scene, cam, obj.matrix_world @ obj.data.vertices[k].co)
            dx = co.x * W - pos[2 * k]
            dy = (1.0 - co.y) * H - pos[2 * k + 1]
            worst = max(worst, (dx * dx + dy * dy) ** 0.5)
    return worst


def report(lines):
    print("\\n".join(lines))
    if bpy.app.background or bpy.context.window is None:
        return
    try:
        def draw(menu, context):
            for line in lines:
                menu.layout.label(text=line)
        bpy.context.window_manager.popup_menu(draw, title="Projection mapping 2D", icon="INFO")
    except Exception:
        pass


def main():
    base = script_dir()
    missing = []
    scene, coll = prepare_scene()
    configure_scene(scene, base, missing)
    cam = build_camera(scene, coll, base, missing)
    objects = []
    for index, sd in enumerate(DATA["surfaces"]):
        image = None
        if sd["picture"]["type"] == "file":
            image = load_image(base, sd["picture"]["file"], missing)
        obj = bpy.data.objects.new(sd["name"], build_mesh(sd))
        obj.data.materials.append(build_material(sd, image))
        obj["pm_content_size"] = sd["content"]
        coll.objects.link(obj)
        obj.matrix_world = Matrix.Translation((0.0, 0.0, LAYER_GAP * (index + 1)))
        if not sd["visible"]:
            obj.hide_render = True
            obj.hide_viewport = True
        objects.append((obj, sd))
    error = self_check(scene, cam, objects)
    show_in_viewports(scene, cam)
    lines = [
        "Projection mapping 2D: scene '%s' with %d surface(s), %dx%d px, %g fps, frames %d-%d."
        % (SCENE_NAME, len(objects), W, H, scene.render.fps / scene.render.fps_base, scene.frame_start, scene.frame_end),
        "Camera check: corners within %.4f px of the app." % error,
        "Render this scene and play it full screen on the beamer.",
    ]
    if missing:
        lines.append("Missing or unreadable (shown in magenta): " + ", ".join(missing))
    report(lines)
    return {"scene": scene.name, "surfaces": len(objects), "camera_error_px": error, "missing": missing}


if __name__ == "__main__":
    RESULT = main()
`;
}
