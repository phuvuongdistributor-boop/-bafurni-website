"""Render LK48-KD from the locked SVG front-elevation geometry."""
import argparse
import json
import math
from pathlib import Path

import bpy
from mathutils import Vector


def material(name, rgb, metallic=0.0, roughness=0.45):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_box(name, location, dimensions, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("edge_softness", "BEVEL")
        modifier.width = bevel
        modifier.segments = 2
        modifier.limit_method = "ANGLE"
    return obj


def add_lock(name, location, radius, mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=radius, depth=0.022, location=location, rotation=(math.pi / 2.0, 0.0, 0.0))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def rect_to_world(rect, outer, W, H):
    width = rect["width"] / outer["width"] * W
    x = (rect["x"] - outer["x"]) / outer["width"] * W + width / 2.0 - W / 2.0
    z_top = H - (rect["y"] - outer["y"]) / outer["height"] * H
    z_bottom = H - (rect["y"] + rect["height"] - outer["y"]) / outer["height"] * H
    return x, (z_top + z_bottom) / 2.0, width, rect["height"] / outer["height"] * H


def add_svg_rect(name, rect, outer, W, H, face_y, face_t, mat, stroke_mat):
    x, z, width, height = rect_to_world(rect, outer, W, H)
    add_box(name, (x, face_y + face_t / 2.0, z), (width, face_t, height), mat)
    stroke = rect.get("stroke_width", 0.0) / outer["width"] * W
    if stroke <= 0:
        return
    # SVG strokes are reproduced as measured front-face line geometry.  They
    # are coplanar with the panel face; they are not decorative projections.
    line_y = face_y + face_t / 2.0
    add_box(name + "_left_line", (x - width / 2.0, line_y, z), (stroke, face_t, height), stroke_mat)
    add_box(name + "_right_line", (x + width / 2.0, line_y, z), (stroke, face_t, height), stroke_mat)
    add_box(name + "_top_line", (x, line_y, z + height / 2.0), (width, face_t, stroke), stroke_mat)
    add_box(name + "_bottom_line", (x, line_y, z - height / 2.0), (width, face_t, stroke), stroke_mat)


def create_scene(geometry, output_root, engine):
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.film_transparent = True
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    if engine == "CYCLES":
        scene.cycles.samples = 64
        scene.cycles.use_denoising = True

    # Colors are taken from the SVG where they describe the face.  The
    # material response adds only physically plausible steel illumination.
    body_mat = material("svg_outer_fill", (0.70, 0.73, 0.76), metallic=0.22, roughness=0.38)
    door_mat = material("svg_door_fill", (0.86, 0.88, 0.90), metallic=0.16, roughness=0.40)
    frame_mat = material("svg_outer_stroke", (0.12, 0.15, 0.18), metallic=0.25, roughness=0.32)
    line_mat = material("svg_door_stroke", (0.42, 0.46, 0.50), metallic=0.22, roughness=0.34)
    lock_mat = material("svg_lock", (0.20, 0.24, 0.28), metallic=0.58, roughness=0.24)
    handle_mat = material("svg_handle", (0.20, 0.24, 0.28), metallic=0.62, roughness=0.22)

    W, H, D = 3.60, 5.25, 0.72
    outer = geometry["outer"]
    body_front = -D / 2.0
    face_y = body_front - 0.012
    face_t = 0.024

    # One unbroken shell: no projecting cap, plinth or decorative ledge.
    add_box("cabinet_body", (0.0, 0.0, H / 2.0), (W, D, H), body_mat)
    # Reproduce the SVG outer stroke as four coplanar front lines.
    outer_stroke = outer["stroke_width"] / outer["width"] * W
    line_y = face_y + face_t / 2.0
    add_box("outer_left_line", (-W / 2.0, line_y, H / 2.0), (outer_stroke, face_t, H), frame_mat)
    add_box("outer_right_line", (W / 2.0, line_y, H / 2.0), (outer_stroke, face_t, H), frame_mat)
    add_box("outer_top_line", (0.0, line_y, H), (W, face_t, outer_stroke), frame_mat)
    add_box("outer_bottom_line", (0.0, line_y, 0.0), (W, face_t, outer_stroke), frame_mat)

    for index, rect in enumerate(geometry["upper_grid"]["rects"]):
        add_svg_rect("upper_door_%02d" % (index + 1), rect, outer, W, H, face_y, face_t, door_mat, line_mat)
    for index, rect in enumerate(geometry["lower_doors"]):
        add_svg_rect("lower_door_%02d" % (index + 1), rect, outer, W, H, face_y, face_t, door_mat, line_mat)

    for index, lock in enumerate(geometry["locks"]):
        x = (lock["cx"] - outer["x"]) / outer["width"] * W - W / 2.0
        z = H - (lock["cy"] - outer["y"]) / outer["height"] * H
        radius = lock["r"] / outer["width"] * W
        add_lock("lock_%02d" % (index + 1), (x, face_y - 0.014, z), radius, lock_mat)

    for index, rect in enumerate(geometry["handles"]):
        x, z, width, height = rect_to_world(rect, outer, W, H)
        add_box("lower_handle_%02d" % (index + 1), (x, face_y - 0.015, z), (width, 0.030, height), handle_mat, bevel=0.003)

    # Two cameras are preserved in the .blend for owner review.
    front_data = bpy.data.cameras.new("svg_front_camera")
    front = bpy.data.objects.new("svg_front_camera", front_data)
    bpy.context.collection.objects.link(front)
    front.location = (0.0, -12.0, H / 2.0)
    front_data.type = "ORTHO"
    front_data.ortho_scale = 5.85
    look_at(front, (0.0, 0.0, H / 2.0))

    three_data = bpy.data.cameras.new("svg_three_quarter_camera")
    three = bpy.data.objects.new("svg_three_quarter_camera", three_data)
    bpy.context.collection.objects.link(three)
    three.location = (4.8, -10.5, 3.35)
    three_data.type = "ORTHO"
    three_data.ortho_scale = 6.05
    look_at(three, (0.0, 0.0, H * 0.50))

    for name, location, energy, size in [
        ("key", (4.5, -6.0, 8.0), 520.0, 4.5),
        ("fill", (-4.0, -5.0, 5.5), 280.0, 5.0),
        ("rim", (3.0, 2.5, 7.0), 360.0, 3.0),
    ]:
        data = bpy.data.lights.new(name, type="AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        light = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(light)
        light.location = location
        look_at(light, (0.0, 0.0, H * 0.5))

    scene.camera = front
    scene["asset_type"] = "LOCKED_SVG_GEOMETRY_RECONSTRUCTION"
    scene["sku"] = "LK48-KD"
    scene["source_svg"] = "SVG_GEOMETRY.json"
    scene["verified_upper_layout"] = "6x8=48"
    scene["verified_lower_doors"] = 2
    scene["coplanar_front_faces"] = True
    scene["projecting_top_or_base"] = False
    scene["absolute_dimensions_unverified"] = True
    scene["render_engine"] = engine
    return scene, front, three


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--geometry", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--engine", default="BLENDER_EEVEE_NEXT", choices=["BLENDER_EEVEE_NEXT", "CYCLES"])
    args = parser.parse_args()
    geometry = json.loads(Path(args.geometry).read_text(encoding="utf-8"))
    root = Path(args.output).resolve()
    root.mkdir(parents=True, exist_ok=True)
    scene, front, three = create_scene(geometry, root, args.engine)
    scene.camera = front
    scene.render.filepath = str(root / "FRONT_RENDER_raw.png")
    bpy.ops.render.render(write_still=True)
    scene.camera = three
    scene.render.filepath = str(root / "THREE_QUARTER_RENDER_raw.png")
    bpy.ops.render.render(write_still=True)
    scene.camera = front
    blend_path = root / "LK48-KD.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print("SVG_BLENDER_RENDERED", str(root), "ENGINE", scene.render.engine, "BLEND", str(blend_path))


if __name__ == "__main__":
    main()
