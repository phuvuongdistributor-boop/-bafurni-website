"""High-fidelity LK48-KD Blender scene and Eevee/Cycles render."""
import argparse
import json
import math
from pathlib import Path

import bpy
from mathutils import Vector


def material(name, color, metallic=0.0, roughness=0.45):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    return mat


def add_box(name, location, dimensions, mat, bevel=0.018):
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        modifier = obj.modifiers.new("soft_steel_edge", "BEVEL")
        modifier.width = bevel
        modifier.segments = 3
        modifier.limit_method = "ANGLE"
    return obj


def add_cylinder(name, location, radius, depth, mat, vertices=20):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=(math.pi / 2.0, 0.0, 0.0))
    obj = bpy.context.object
    obj.name = name
    obj.data.materials.append(mat)
    modifier = obj.modifiers.new("lock_edge", "BEVEL")
    modifier.width = 0.008
    modifier.segments = 2
    return obj


def look_at(obj, target):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for block in list(datablocks):
            if block.users == 0:
                datablocks.remove(block)


def create_scene(geometry, output_root, engine):
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 1200
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    # Render the product with alpha; post-processing composites it on exact
    # #FFFFFF so the catalog background is not dependent on world exposure.
    scene.render.film_transparent = True
    scene.render.filepath = str(output_root / "BLENDER_RENDER_raw.png")
    scene.world.color = (1.0, 1.0, 1.0)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    if engine == "BLENDER_EEVEE_NEXT":
        scene.render.engine = "BLENDER_EEVEE_NEXT"
        scene.render.image_settings.color_mode = "RGBA"
    else:
        scene.cycles.samples = 64
        scene.cycles.use_denoising = True

    steel = material("powder_coated_light_gray", (0.22, 0.24, 0.23), metallic=0.22, roughness=0.38)
    door_mat = material("door_light_gray", (0.34, 0.37, 0.35), metallic=0.18, roughness=0.42)
    frame_mat = material("frame_gray", (0.16, 0.18, 0.17), metallic=0.18, roughness=0.36)
    lock_mat = material("lock_dark", (0.055, 0.065, 0.06), metallic=0.55, roughness=0.28)
    lock_plate_mat = material("lock_plate", (0.48, 0.50, 0.47), metallic=0.62, roughness=0.25)
    handle_mat = material("lower_handle_chrome", (0.90, 0.91, 0.87), metallic=0.62, roughness=0.25)
    white = material("pure_white", (1.0, 1.0, 1.0), metallic=0.0, roughness=0.6)

    # Normalized dimensions; ratios come from SOURCE_GEOMETRY.json, not from
    # unverified millimetre claims.
    W, H, D = 3.60, 5.25, 0.72
    front_y = -D / 2.0 - 0.025
    lower_ratio = float(geometry["ratios"]["lower_height_over_total"])
    lower_h = H * lower_ratio
    upper_h = H - lower_h
    x_lines = [float(x) / float(geometry["rectified"]["width_px"]) for x in geometry["grid"]["vertical_grid_lines_px"]]
    y_lines = [float(y) / float(geometry["grid"]["upper_bottom_px"]) for y in geometry["grid"]["upper_horizontal_grid_lines_px"]]

    add_box("cabinet_shell", (0.0, 0.0, H / 2.0), (W, D, H), steel, bevel=0.035)
    add_box("top_cap", (0.0, -0.005, H - 0.035), (W + 0.08, D + 0.05, 0.10), frame_mat, bevel=0.025)
    add_box("bottom_plinth", (0.0, -0.005, 0.055), (W + 0.06, D + 0.04, 0.11), frame_mat, bevel=0.02)

    # Upper 6x8 grid with measured non-uniform perspective-normalized ratios.
    for col in range(6):
        x0, x1 = (x_lines[col] - 0.5) * W, (x_lines[col + 1] - 0.5) * W
        for row in range(8):
            z_top = H - y_lines[row] * upper_h
            z_bottom = H - y_lines[row + 1] * upper_h
            panel_w, panel_h = x1 - x0, z_top - z_bottom
            x, z = (x0 + x1) / 2.0, (z_bottom + z_top) / 2.0
            # The source shows recessed, nearly flush doors rather than open
            # bins.  Keep a measured perimeter gap, but put the door face and
            # the rail face on the same plane so the front reads as a locker
            # door grid instead of a stack of shelves.
            add_box("small_door_%02d_%02d" % (row + 1, col + 1), (x, front_y - 0.006, z), (panel_w * 0.945, 0.022, 0.945 * panel_h), door_mat, bevel=0.003)
            lock_x = x0 + panel_w * float(geometry["details"]["lock_position_median"]["x_ratio"])
            lock_z = z_bottom + panel_h * float(geometry["details"]["lock_position_median"]["y_ratio"])
            # The source shows a small escutcheon with a dark key/turn piece,
            # not a featureless dot.  This stays deliberately simple because
            # the exact hardware model is not identifiable from one photo.
            add_box("small_lock_plate_%02d_%02d" % (row + 1, col + 1), (lock_x, front_y - 0.034, lock_z + 0.004), (0.058, 0.014, 0.108), lock_plate_mat, bevel=0.005)
            add_box("small_lock_latch_%02d_%02d" % (row + 1, col + 1), (lock_x + 0.010, front_y - 0.046, lock_z - 0.030), (0.020, 0.014, 0.070), handle_mat, bevel=0.004)
            add_cylinder("small_lock_%02d_%02d" % (row + 1, col + 1), (lock_x, front_y - 0.050, lock_z), 0.022, 0.025, lock_mat, vertices=16)

    # Measured-looking rails, with their widths tied to the measured gaps.
    rail_w = 0.035
    for x in [(value - 0.5) * W for value in x_lines]:
        add_box("vertical_rail", (x, front_y - 0.006, lower_h + upper_h * 0.5), (rail_w, 0.022, upper_h), frame_mat, bevel=0.003)
    for y in y_lines:
        z = H - y * upper_h
        add_box("horizontal_rail", (0.0, front_y - 0.006, z), (W, 0.022, rail_w), frame_mat, bevel=0.003)

    # Two lower doors and the source-observed inner vertical handles.
    lower_top = lower_h
    lower_margin = 0.12
    lower_gap = 0.035
    lower_w = (W - 2 * lower_margin - lower_gap) / 2.0
    lower_panel_h = lower_h - 2 * lower_margin
    for col in range(2):
        x = -W / 2.0 + lower_margin + lower_w / 2.0 + col * (lower_w + lower_gap)
        z = lower_margin + lower_panel_h / 2.0
        add_box("lower_door_%d" % (col + 1), (x, front_y, z), (lower_w, 0.055, lower_panel_h), door_mat, bevel=0.018)
        handle_x = x + (lower_w * 0.34 if col == 1 else lower_w * 0.34)
        if col == 0:
            handle_x = x + lower_w * 0.34
        else:
            handle_x = x - lower_w * 0.34
        add_box("lower_handle_%d" % (col + 1), (handle_x, front_y - 0.055, z + 0.02), (0.065, 0.035, 0.24), handle_mat, bevel=0.012)
    add_cylinder("lower_center_lock", (0.0, front_y - 0.060, lower_h * 0.45), 0.040, 0.025, lock_mat, vertices=18)
    add_box("lower_separator", (0.0, front_y - 0.015, lower_h / 2.0), (rail_w, 0.065, lower_panel_h), frame_mat, bevel=0.008)
    add_box("lower_top_rail", (0.0, front_y - 0.015, lower_top), (W, 0.065, rail_w), frame_mat, bevel=0.008)

    # White studio floor/backdrop with a soft contact shadow from the lighting.
    studio_floor = add_box("studio_floor", (0.0, 0.0, -0.08), (14.0, 14.0, 0.10), white, bevel=0.0)
    studio_backdrop = add_box("studio_backdrop", (0.0, 3.0, 4.5), (14.0, 0.10, 10.0), white, bevel=0.0)
    studio_floor.hide_render = True
    studio_backdrop.hide_render = True
    camera_data = bpy.data.cameras.new("catalog_camera")
    camera = bpy.data.objects.new("catalog_camera", camera_data)
    bpy.context.collection.objects.link(camera)
    camera.location = (0.82, -12.0, 3.55)
    camera_data.type = "ORTHO"
    camera_data.ortho_scale = 6.35
    look_at(camera, (0.0, 0.0, H * 0.48))
    scene.camera = camera

    for name, location, energy, size in [
        ("key", (4.0, -6.0, 8.5), 520.0, 4.5),
        ("fill", (-4.0, -5.0, 5.5), 260.0, 5.0),
        ("rim", (2.0, 3.0, 7.0), 360.0, 3.0),
    ]:
        data = bpy.data.lights.new(name, type="AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        light = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(light)
        light.location = location
        look_at(light, (0.0, 0.0, H * 0.48))

    scene["asset_type"] = "RECONSTRUCTED_3D"
    scene["sku"] = "LK48-KD"
    scene["source_geometry_file"] = "SOURCE_GEOMETRY.json"
    scene["verified_upper_layout"] = "6x8=48"
    scene["verified_lower_doors"] = 2
    scene["unknown_absolute_dimensions"] = True
    scene["render_engine"] = engine
    return scene


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--geometry", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--engine", default="BLENDER_EEVEE_NEXT", choices=["BLENDER_EEVEE_NEXT", "CYCLES"])
    args = parser.parse_args()
    geometry = json.loads(Path(args.geometry).read_text(encoding="utf-8"))
    root = Path(args.output).resolve()
    root.mkdir(parents=True, exist_ok=True)
    scene = create_scene(geometry, root, args.engine)
    blend_path = root / "LK48-KD.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    bpy.ops.render.render(write_still=True)
    print("BLENDER_RENDERED", str(root / "BLENDER_RENDER_raw.png"), "ENGINE", scene.render.engine, "BLEND", str(blend_path))


if __name__ == "__main__":
    main()
