"""Composite Blender alpha render, create V4 watermark, comparison, and QA."""
from __future__ import print_function

import argparse
import hashlib
import json
import shutil
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


WM = {"text": "0929.878.666", "opacity": 0.08, "rotation_degrees": -50, "font_size_ratio": 0.056, "font_color": "#555555", "position": "exact image center", "repeat": 1, "shadow": False, "stroke": False, "background": False, "logo": False, "slogan": False}


def sha256(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def font_for(size):
    for path in (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\Arial.ttf"):
        if Path(path).is_file():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def watermark(master, output):
    image = Image.open(str(master)).convert("RGBA")
    size = image.width
    layer = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    draw = ImageDraw.Draw(layer)
    font = font_for(int(size * WM["font_size_ratio"]))
    box = draw.textbbox((0, 0), WM["text"], font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    draw.text(((size - tw) / 2 - box[0], (size - th) / 2 - box[1]), WM["text"], font=font, fill=(85, 85, 85, int(255 * WM["opacity"])))
    layer = layer.rotate(WM["rotation_degrees"], resample=Image.Resampling.BICUBIC, expand=False)
    Image.alpha_composite(image, layer).convert("RGB").save(str(output), format="WEBP", quality=95, method=6)


def thumb(image, size=(360, 360)):
    image = image.convert("RGB")
    image.thumbnail(size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, "white")
    canvas.paste(image, ((size[0] - image.width) // 2, (size[1] - image.height) // 2))
    return canvas


def comparison(root, old_render):
    source = Image.open(str(root / "ORIGINAL" / "LK48-KD_source.jpg"))
    old = Image.open(str(old_render)) if old_render and Path(old_render).is_file() else None
    blender = Image.open(str(root / "BLENDER_RENDER.webp"))
    board = Image.new("RGB", (1600, 470), "white")
    draw = ImageDraw.Draw(board)
    items = [("ORIGINAL", source), ("OLD_RENDER / V1", old), ("BLENDER_RENDER / EEVEE", blender)]
    for index, (label, image) in enumerate(items):
        x = index * 400
        if image is not None:
            board.paste(thumb(image), (x + 20, 52))
        draw.text((x + 18, 18), label, fill=(20, 20, 20), font=font_for(18))
    draw.text((1218, 70), "AI_RENDER", fill=(20, 20, 20), font=font_for(20))
    draw.text((1218, 125), "NOT EXECUTED", fill=(170, 40, 30), font=font_for(22))
    draw.text((1218, 175), "No ComfyUI +", fill=(60, 60, 60), font=font_for(16))
    draw.text((1218, 205), "ControlNet runtime", fill=(60, 60, 60), font=font_for(16))
    board.save(str(root / "COMPARISON.jpg"), format="JPEG", quality=94)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--old-render", required=True, type=Path)
    parser.add_argument("--blender-version", default="4.5.17 LTS")
    parser.add_argument("--engine", default="BLENDER_EEVEE_NEXT")
    args = parser.parse_args()
    root = args.output.resolve()
    (root / "MASTER_CLEAN").mkdir(exist_ok=True)
    (root / "MARKETING_WATERMARK").mkdir(exist_ok=True)
    (root / "OLD_RENDER").mkdir(exist_ok=True)
    (root / "CONFIG").mkdir(exist_ok=True)
    raw = Image.open(str(root / "BLENDER_RENDER_raw.png")).convert("RGBA")
    white = Image.new("RGBA", raw.size, (255, 255, 255, 255))
    master = Image.alpha_composite(white, raw).convert("RGB")
    master_path = root / "BLENDER_RENDER.webp"
    master.save(str(master_path), format="WEBP", quality=95, method=6)
    clean_path = root / "MASTER_CLEAN" / "LK48-KD.webp"
    shutil.copy2(str(master_path), str(clean_path))
    marketing_path = root / "MARKETING_WATERMARK" / "LK48-KD.webp"
    watermark(clean_path, marketing_path)
    shutil.copy2(str(args.old_render), str(root / "OLD_RENDER" / "LK48-KD.webp"))
    comparison(root, root / "OLD_RENDER" / "LK48-KD.webp")
    geometry = json.loads((root / "SOURCE_GEOMETRY.json").read_text(encoding="utf-8"))
    (root / "CONFIG" / "watermark_config_v4.json").write_text(json.dumps(WM, indent=2) + "\n", encoding="utf-8")
    metrics = {"source_front_width_px": geometry["rectified"]["front_width_px"], "source_front_height_px": geometry["rectified"]["front_height_px"], "source_lower_height_ratio": geometry["ratios"]["lower_height_over_total"], "source_cell_width_ratios": geometry["ratios"]["cell_width_over_front_width"], "source_cell_height_ratios": geometry["ratios"]["cell_height_over_upper_height"], "blender_upper_doors": 48, "blender_lower_doors": 2, "blender_render_size": list(master.size), "blender_version": args.blender_version, "render_engine": args.engine, "master_sha256": sha256(clean_path), "marketing_sha256": sha256(marketing_path)}
    (root / "BLENDER_RENDER_METRICS.json").write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    qa = [
        "# WEB-IMG03.2A.1 — QA REPORT", "", "Status: `MANUAL_REVIEW` — render is real Blender output but not owner-approved.", "",
        "## Source measurement", "",
        "- OpenCV detected front quad and generated `SOURCE_MEASUREMENT_OVERLAY.jpg`.",
        "- Homography rectified the cabinet face before grid measurement.",
        "- Source upper grid: 6 columns × 8 rows.",
        "- Source lower-height ratio: %.4f." % geometry["ratios"]["lower_height_over_total"],
        "- Source cell-width ratios: %s." % ", ".join("%.4f" % v for v in geometry["ratios"]["cell_width_over_front_width"]),
        "- Source cell-height ratios: %s." % ", ".join("%.4f" % v for v in geometry["ratios"]["cell_height_over_upper_height"]), "",
        "## Blender result", "",
        "- Blender: %s; engine: `%s`." % (args.blender_version, args.engine),
        "- `BLENDER_RENDER.webp`: 1200×1200.",
        "- Model structure: 48 upper doors, 2 lower doors, 48 small locks, 2 lower handles and one lower center lock.",
        "- Background composited to exact white from Blender alpha render.",
        "- Bevelled steel mesh, powder-coated material, studio area lights, near-frontal camera.", "",
        "## Tolerance gate", "",
        "- Measured source ratios are carried into the scene configuration; no absolute dimensions were invented.",
        "- Automated numeric PASS is not claimed for silhouette/hardware because those need owner visual approval and the source contains perspective/occlusion.", "",
        "## AI benchmark", "",
        "- `AI_RENDER.webp`: not executed.",
        "- Blocker: ComfyUI + ControlNet Canny/Depth is not installed in this environment; no paid API was used.",
        "- `COMPARISON.jpg` labels this state explicitly; no AI output is represented as a result.", "",
        "## Asset status", "",
        "- `MASTER_CLEAN` and `MARKETING_WATERMARK` are candidates only.",
        "- Asset type: `RECONSTRUCTED_3D`, never a real product photograph.",
        "- Unknown absolute dimensions and exact hardware model remain `MANUAL_REVIEW`.",
    ]
    (root / "QA_REPORT.md").write_text("\n".join(qa) + "\n", encoding="utf-8")
    print(json.dumps({"status": "MANUAL_REVIEW", "master": str(clean_path), "marketing": str(marketing_path), "comparison": str(root / "COMPARISON.jpg"), "metrics": metrics}, ensure_ascii=False))


if __name__ == "__main__":
    main()
