"""Deterministic parametric 3D reconstruction and CPU catalog renderer.

This is not an AI image generator. It builds a real mesh, exports OBJ/MTL,
projects and rasterizes the mesh, and records unknown parameters for review.
The pilot models LK48-KD only.
"""
from __future__ import print_function

import argparse
import csv
import hashlib
import json
import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


WATERMARK = {
    "text": "0929.878.666",
    "opacity": 0.08,
    "rotation_degrees": -50,
    "font_size_ratio": 0.056,
    "font_color": "#555555",
    "position": "exact image center",
    "repeat": 1,
    "shadow": False,
    "stroke": False,
    "background": False,
    "logo": False,
    "slogan": False,
}


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def ensure_dir(path):
    Path(path).mkdir(parents=True, exist_ok=True)


class Mesh(object):
    def __init__(self):
        self.vertices = []
        self.faces = []

    def add_box(self, center, size, material, name, skip_face_indices=()):
        cx, cy, cz = center
        sx, sy, sz = [float(v) / 2.0 for v in size]
        base = len(self.vertices)
        self.vertices.extend([
            (cx - sx, cy - sy, cz - sz), (cx + sx, cy - sy, cz - sz),
            (cx + sx, cy + sy, cz - sz), (cx - sx, cy + sy, cz - sz),
            (cx - sx, cy - sy, cz + sz), (cx + sx, cy - sy, cz + sz),
            (cx + sx, cy + sy, cz + sz), (cx - sx, cy + sy, cz + sz),
        ])
        for face_index, face in enumerate([(0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1),
                                            (3, 2, 6, 7), (1, 5, 6, 2), (0, 3, 7, 4)]):
            if face_index in skip_face_indices:
                continue
            self.faces.append({"indices": tuple(base + i for i in face), "material": material, "name": name})

    def add_cylinder_z(self, center, radius, depth, material, name, segments=12):
        cx, cy, cz = center
        base = len(self.vertices)
        for z in (cz - depth / 2.0, cz + depth / 2.0):
            for i in range(segments):
                theta = 2.0 * math.pi * i / segments
                self.vertices.append((cx + radius * math.cos(theta), cy + radius * math.sin(theta), z))
        self.faces.append({"indices": tuple(base + i for i in range(segments)), "material": material, "name": name})
        self.faces.append({"indices": tuple(base + segments + i for i in reversed(range(segments))), "material": material, "name": name})
        for i in range(segments):
            j = (i + 1) % segments
            self.faces.append({"indices": (base + i, base + j, base + segments + j, base + segments + i), "material": material, "name": name})


def build_lk48_mesh():
    """Build exactly 48 upper doors and two lower doors in normalized units."""
    mesh = Mesh()
    width, depth, total_height = 3.60, 0.92, 5.05
    lower_height = 0.86
    front = depth / 2.0 + 0.025
    body_color, door_color, frame_color, lock_color = "steel_light_gray", "door_light_gray", "frame_gray", "lock_dark"
    # Omit the body front face; doors and rails are the visible front surface.
    mesh.add_box((0.0, total_height / 2.0, 0.0), (width, total_height, depth), body_color, "cabinet_body", skip_face_indices=(1,))
    mesh.add_box((0.0, total_height - 0.045, 0.02), (width + 0.08, 0.09, depth + 0.06), frame_color, "top_cap")
    mesh.add_box((0.0, 0.055, 0.02), (width + 0.06, 0.11, depth + 0.04), frame_color, "bottom_plinth")
    frame, gap_x, gap_y = 0.12, 0.035, 0.035
    upper_top, upper_bottom = total_height - frame, lower_height + frame
    panel_w = (width - 2 * frame - 5 * gap_x) / 6.0
    panel_h = (upper_top - upper_bottom - 7 * gap_y) / 8.0

    for row in range(8):
        for col in range(6):
            x = -width / 2.0 + frame + panel_w / 2.0 + col * (panel_w + gap_x)
            y = upper_bottom + panel_h / 2.0 + row * (panel_h + gap_y)
            mesh.add_box((x, y, front), (panel_w, panel_h, 0.045), door_color, "small_door_%02d_%02d" % (row + 1, col + 1))
            # Presence of one lock per small door is source-supported; exact hardware is UNKNOWN.
            mesh.add_cylinder_z((x + panel_w * 0.27, y + panel_h * 0.18, front + 0.035), 0.026, 0.022, lock_color, "small_lock_%02d_%02d" % (row + 1, col + 1), 10)

    lower_frame, lower_gap = 0.13, 0.035
    lower_w, lower_h = (width - 2 * lower_frame - lower_gap) / 2.0, lower_height - 2 * lower_frame
    for col in range(2):
        x = -width / 2.0 + lower_frame + lower_w / 2.0 + col * (lower_w + lower_gap)
        y = lower_frame + lower_h / 2.0
        mesh.add_box((x, y, front + 0.006), (lower_w, lower_h, 0.05), door_color, "lower_door_%d" % (col + 1))
        # The source visibly shows a vertical handle on each lower door;
        # exact hardware model/measurements remain UNKNOWN.
        mesh.add_box((x, y + lower_h * 0.04, front + 0.04), (0.06, 0.22, 0.035), lock_color, "lower_handle_%d" % (col + 1))

    rail_depth = 0.025
    for col in range(7):
        x = (-width / 2.0 + frame - rail_depth / 2.0 + col * (panel_w + gap_x)
             if col < 6 else width / 2.0 - frame + rail_depth / 2.0)
        mesh.add_box((x, (upper_bottom + upper_top) / 2.0, front + 0.035), (rail_depth, upper_top - upper_bottom, 0.035), frame_color, "upper_vertical_rail_%d" % col)
    for row in range(9):
        y = (upper_bottom - frame / 2.0 + row * (panel_h + gap_y)
             if row < 8 else upper_top + frame / 2.0)
        mesh.add_box((0.0, y, front + 0.035), (width - 2 * frame, rail_depth, 0.035), frame_color, "upper_horizontal_rail_%d" % row)
    mesh.add_box((0.0, lower_height + 0.02, front + 0.04), (width - 2 * frame, 0.06, 0.04), frame_color, "lower_upper_rail")
    return mesh, {"width": width, "depth": depth, "total_height": total_height, "lower_height": lower_height, "panel_width": panel_w, "panel_height": panel_h}


def export_obj(mesh, obj_path, mtl_path):
    materials = {
        "steel_light_gray": (0.66, 0.68, 0.66),
        "door_light_gray": (0.76, 0.77, 0.74),
        "frame_gray": (0.52, 0.54, 0.52),
        "lock_dark": (0.16, 0.17, 0.16),
    }
    with Path(mtl_path).open("w", encoding="utf-8") as handle:
        for name, color in materials.items():
            handle.write("newmtl %s\nKd %.4f %.4f %.4f\nKa 0.12 0.12 0.12\nNs 40\n\n" % ((name,) + color))
    with Path(obj_path).open("w", encoding="utf-8") as handle:
        handle.write("# LK48-KD parametric reconstruction; asset_type=RECONSTRUCTED_3D\nmtllib %s\n" % Path(mtl_path).name)
        for vertex in mesh.vertices:
            handle.write("v %.6f %.6f %.6f\n" % vertex)
        for face in mesh.faces:
            handle.write("usemtl %s\n" % face["material"])
            handle.write("f %s\n" % " ".join(str(i + 1) for i in face["indices"]))


def camera_basis(camera, target):
    camera, target = np.array(camera, dtype=np.float32), np.array(target, dtype=np.float32)
    forward = target - camera
    forward = forward / np.linalg.norm(forward)
    up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    right = np.cross(forward, up)
    right = right / np.linalg.norm(right)
    true_up = np.cross(right, forward)
    true_up = true_up / np.linalg.norm(true_up)
    return camera, forward, right, true_up


def render_mesh(mesh, size=1200):
    image = Image.new("RGB", (size, size), (255, 255, 255))
    shadow = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    ImageDraw.Draw(shadow).ellipse((245, 1000, 1000, 1120), fill=(40, 40, 40, 42))
    shadow = shadow.filter(ImageFilter.GaussianBlur(24))
    image = Image.alpha_composite(image.convert("RGBA"), shadow).convert("RGB")
    draw = ImageDraw.Draw(image)
    camera, forward, right, true_up = camera_basis((6.8, 4.4, 9.4), (0.0, 2.45, 0.0))
    scale = 188.0
    projected = []
    for point in mesh.vertices:
        delta = np.array(point, dtype=np.float32) - camera
        projected.append((float(np.dot(delta, right)), float(np.dot(delta, true_up)), float(np.dot(delta, forward))))
    colors = {"steel_light_gray": (171, 176, 171), "door_light_gray": (204, 207, 201), "frame_gray": (142, 148, 142), "lock_dark": (51, 54, 51)}
    light = np.array([-0.4, 0.8, 0.55], dtype=np.float32)
    light = light / np.linalg.norm(light)
    faces = []
    for face in mesh.faces:
        indices = face["indices"]
        pts3 = [np.array(mesh.vertices[i], dtype=np.float32) for i in indices]
        normal = np.cross(pts3[1] - pts3[0], pts3[2] - pts3[0])
        norm = np.linalg.norm(normal)
        if norm > 0:
            normal = normal / norm
        shade = 0.72 + 0.28 * max(0.0, float(abs(np.dot(normal, light))))
        base = colors[face["material"]]
        color = tuple(max(0, min(255, int(c * shade))) for c in base)
        screen = [(int(size / 2 + projected[i][0] * scale), int(size / 2 - (projected[i][1] - 0.1) * scale)) for i in indices]
        depth = sum(projected[i][2] for i in indices) / float(len(indices))
        name = face["name"]
        if name == "cabinet_body":
            priority = 0
        elif name in ("top_cap", "bottom_plinth"):
            priority = 1
        elif "lock" in name or "handle" in name:
            priority = 3
        else:
            priority = 2
        faces.append((priority, depth, screen, color))
    # The body is a shell and front details are deliberately composited after
    # it.  This avoids average-depth painter errors where a side face overlaps
    # a far-side door in the three-quarter catalog view.
    for _priority, _depth, screen, color in sorted(faces, key=lambda item: (item[0], -item[1])):
        draw.polygon(screen, fill=color)
        if color != colors["lock_dark"]:
            draw.line(screen + [screen[0]], fill=tuple(max(0, int(c * 0.72)) for c in color), width=1)
    return image


def font_for(size):
    for candidate in (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\Arial.ttf"):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()


def add_watermark(master_path, marketing_path):
    image = Image.open(str(master_path)).convert("RGBA")
    size = image.width
    layer = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    draw = ImageDraw.Draw(layer)
    font = font_for(max(1, int(size * WATERMARK["font_size_ratio"])))
    bbox = draw.textbbox((0, 0), WATERMARK["text"], font=font)
    text_w, text_h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((size - text_w) / 2 - bbox[0], (size - text_h) / 2 - bbox[1]), WATERMARK["text"], font=font, fill=(85, 85, 85, int(255 * WATERMARK["opacity"])))
    layer = layer.rotate(WATERMARK["rotation_degrees"], resample=Image.Resampling.BICUBIC, expand=False)
    Image.alpha_composite(image, layer).convert("RGB").save(str(marketing_path), format="WEBP", quality=95, method=6)


def build_review_board(source_path, master_path, marketing_path, output_path):
    source = Image.open(str(source_path)).convert("RGB")
    master = Image.open(str(master_path)).convert("RGB")
    marketing = Image.open(str(marketing_path)).convert("RGB")
    board = Image.new("RGB", (1200, 420), "white")
    draw = ImageDraw.Draw(board)
    for index, (label, image) in enumerate([("SOURCE / SHOWROOM", source), ("RECONSTRUCTED_3D / MANUAL_REVIEW", master), ("MARKETING_WATERMARK", marketing)]):
        thumb = image.copy()
        thumb.thumbnail((380, 350), Image.Resampling.LANCZOS)
        board.paste(thumb, (index * 400 + (380 - thumb.width) // 2, 38))
        draw.text((index * 400 + 10, 10), label, fill=(20, 20, 20), font=font_for(18))
    board.save(str(output_path), format="JPEG", quality=94)


def write_reports(root, config, source, stats, obj_path):
    page = config["source"]["page_url"]
    qa_rows = [
        ["SKU", "FIELD", "VALUE", "STATUS", "EVIDENCE"],
        ["LK48-KD", "model_small_doors", str(config["mesh_summary"]["small_doors"]), "VERIFIED", "CONFIG/LK48-KD_reconstruction.json"],
        ["LK48-KD", "model_lower_doors", str(config["mesh_summary"]["lower_doors"]), "VERIFIED", "CONFIG/LK48-KD_reconstruction.json"],
        ["LK48-KD", "model_small_locks", str(config["mesh_summary"]["small_locks"]), "VERIFIED", "CONFIG/LK48-KD_reconstruction.json"],
        ["LK48-KD", "model_lower_handles", str(config["mesh_summary"]["lower_handles"]), "VERIFIED", "CONFIG/LK48-KD_reconstruction.json"],
        ["LK48-KD", "upper_layout", "6 columns × 8 rows = 48", "VERIFIED", page + "#L59"],
        ["LK48-KD", "lower_compartments", "2 large doors", "VERIFIED", page + "#L61"],
        ["LK48-KD", "individual_locks", "one lock per small door", "VERIFIED", page + "#L60"],
        ["LK48-KD", "material", "cold-rolled steel + powder coating", "VERIFIED", page + "#L36-L39"],
        ["LK48-KD", "color", "light gray", "VERIFIED", page + "#L62"],
        ["LK48-KD", "exact_dimensions_mm", "UNKNOWN", "MANUAL_REVIEW", "No technical drawing or numeric dimensions in source evidence"],
        ["LK48-KD", "exact_lock_and_handle_model", "UNKNOWN", "MANUAL_REVIEW", "Visual presence verified; exact hardware model not published"],
        ["LK48-KD", "asset_type", "RECONSTRUCTED_3D", "VERIFIED", "This render is not a photograph"],
    ]
    with (root / "RECONSTRUCTION_QA.csv").open("w", newline="", encoding="utf-8") as handle:
        csv.writer(handle).writerows(qa_rows)
    rows = [
        ["sku", "asset_type", "role", "path", "exists", "width", "height", "bytes", "sha256", "provenance", "rights_status"],
        ["LK48-KD", "SOURCE_PHOTO", "ORIGINAL", str(source.relative_to(root)), True, 650, 650, source.stat().st_size, sha256(source), "VINAMAX_SOURCE_PAGE_AND_IMAGE", "USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE"],
        ["LK48-KD", "RECONSTRUCTED_3D", "MODEL_OBJ", "MODEL_3D/LK48-KD.obj", True, "", "", obj_path.stat().st_size, sha256(obj_path), "PARAMETRIC_MESH_RENDERER_CPU_V1", "STAGING_ONLY"],
        ["LK48-KD", "RECONSTRUCTED_3D", "MASTER_CLEAN", "MASTER_CLEAN/LK48-KD.webp", True, stats["width"], stats["height"], stats["bytes"], stats["sha256"], "PARAMETRIC_MESH_RENDERER_CPU_V1", "STAGING_ONLY"],
        ["LK48-KD", "RECONSTRUCTED_3D", "MARKETING_WATERMARK", "MARKETING_WATERMARK/LK48-KD.webp", True, stats["width"], stats["height"], "", "", "DETERMINISTIC_WATERMARK_V4", "STAGING_ONLY"],
    ]
    with (root / "IMAGE_ASSET_MANIFEST.csv").open("w", newline="", encoding="utf-8") as handle:
        csv.writer(handle).writerows(rows)
    (root / "CONFIG" / "watermark_config_v4.json").write_text(json.dumps(WATERMARK, indent=2) + "\n", encoding="utf-8")
    summary = [
        "# WEB-IMG03.2A — AUTO 3D PRODUCT RECONSTRUCTION", "",
        "Staging-only LK48-KD pilot. No ProductDB, runtime mapping, or production assets changed.", "",
        "- Asset type: `RECONSTRUCTED_3D`; it is not a photograph.",
        "- Adapter: `RECONSTRUCT_3D`, selected only after CLEAN and SOURCE_REPLACE were marked FAILED.",
        "- Verified structure: 6 × 8 = 48 small compartments, each with a lock; 2 lower doors.",
        "- Source-supported material/color: powder-coated steel, light gray.",
        "- Unknown: absolute dimensions, exact lock/handle model, sheet thickness, and technical drawing.",
        "- Render: 1200×1200 white-background WebP with deterministic V4 marketing watermark variant.",
        "- Owner status: `MANUAL_REVIEW`; the rendered package is ready for visual owner review, not `OWNER_APPROVED`.", "",
        "The reconstruction is a catalog-style visual approximation constrained by verified source structure. It must not be presented as a real product photograph or proof of unverified dimensions.",
    ]
    (root / "EXECUTIVE_SUMMARY.md").write_text("\n".join(summary) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    root = args.output.resolve()
    config = json.loads(args.config.read_text(encoding="utf-8"))
    for name in ["ORIGINAL", "MODEL_3D", "CONFIG", "MASTER_CLEAN", "MARKETING_WATERMARK", "BEFORE_AFTER", "SCRIPTS"]:
        ensure_dir(root / name)
    source_dest = root / "ORIGINAL" / "LK48-KD_source.jpg"
    shutil.copy2(str(args.source), str(source_dest))
    mesh, normalized = build_lk48_mesh()
    obj_path, mtl_path = root / "MODEL_3D" / "LK48-KD.obj", root / "MODEL_3D" / "LK48-KD.mtl"
    export_obj(mesh, obj_path, mtl_path)
    config["normalized_geometry"] = normalized
    part_names = set(face["name"] for face in mesh.faces)
    config["mesh_summary"] = {
        "small_doors": sum(1 for name in part_names if name.startswith("small_door_")),
        "lower_doors": sum(1 for name in part_names if name.startswith("lower_door_")),
        "small_locks": sum(1 for name in part_names if name.startswith("small_lock_")),
        "lower_handles": sum(1 for name in part_names if name.startswith("lower_handle_")),
        "vertices": len(mesh.vertices),
        "faces": len(mesh.faces),
    }
    config["model_file"] = str(obj_path.relative_to(root))
    (root / "CONFIG" / "LK48-KD_reconstruction.json").write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    master_path = root / "MASTER_CLEAN" / "LK48-KD.webp"
    render_mesh(mesh, 1200).save(str(master_path), format="WEBP", quality=95, method=6)
    marketing_path = root / "MARKETING_WATERMARK" / "LK48-KD.webp"
    add_watermark(master_path, marketing_path)
    build_review_board(source_dest, master_path, marketing_path, root / "BEFORE_AFTER" / "LK48-KD_reconstruction_review.jpg")
    stats = {"width": 1200, "height": 1200, "bytes": master_path.stat().st_size, "sha256": sha256(master_path)}
    write_reports(root, config, source_dest, stats, obj_path)
    shutil.copy2(str(Path(__file__)), str(root / "SCRIPTS" / "reconstruction_3d.py"))
    print(json.dumps({"status": "MANUAL_REVIEW", "asset_type": "RECONSTRUCTED_3D", "master": str(master_path), "sha256": stats["sha256"], "model": str(obj_path), "source_sha256": sha256(source_dest)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
