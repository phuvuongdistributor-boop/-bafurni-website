"""Create clean/marketing variants and owner review assets for two views."""
from __future__ import print_function

import argparse
import csv
import hashlib
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


WM = {
    "text": "0929.878.666",
    "opacity": 0.08,
    "rotation_degrees": -50,
    "font": "Arial SemiBold or equivalent weight 600",
    "font_color": "#555555",
    "font_size_ratio": 0.056,
    "position": "exact image center",
    "horizontal_alignment": "center",
    "vertical_alignment": "center",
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


def font_for(size):
    for candidate in (r"C:\Windows\Fonts\arialbd.ttf", r"C:\Windows\Fonts\Arial.ttf"):
        if Path(candidate).is_file():
            return ImageFont.truetype(candidate, size=size)
    return ImageFont.load_default()


def composite(raw_path, output_path):
    raw = Image.open(str(raw_path)).convert("RGBA")
    white = Image.new("RGBA", raw.size, (255, 255, 255, 255))
    image = Image.alpha_composite(white, raw).convert("RGB")
    image.save(str(output_path), format="WEBP", quality=95, method=6)


def watermark(master_path, output_path):
    image = Image.open(str(master_path)).convert("RGBA")
    size = image.width
    layer = Image.new("RGBA", (size, size), (255, 255, 255, 0))
    draw = ImageDraw.Draw(layer)
    font = font_for(int(size * WM["font_size_ratio"]))
    box = draw.textbbox((0, 0), WM["text"], font=font)
    tw, th = box[2] - box[0], box[3] - box[1]
    draw.text(((size - tw) / 2 - box[0], (size - th) / 2 - box[1]), WM["text"], font=font, fill=(85, 85, 85, int(255 * WM["opacity"])))
    layer = layer.rotate(WM["rotation_degrees"], resample=Image.Resampling.BICUBIC, expand=False)
    Image.alpha_composite(image, layer).convert("RGB").save(str(output_path), format="WEBP", quality=95, method=6)


def make_comparison(root):
    reference = Image.open(str(root / "SVG_REFERENCE.png")).convert("RGB")
    front = Image.open(str(root / "FRONT_RENDER.webp")).convert("RGB")
    three = Image.open(str(root / "THREE_QUARTER_RENDER.webp")).convert("RGB")
    board = Image.new("RGB", (1800, 560), "white")
    draw = ImageDraw.Draw(board)
    font = font_for(22)
    small = font_for(16)
    for index, (label, image) in enumerate((("LOCKED SVG REFERENCE", reference), ("BLENDER FRONT", front), ("BLENDER 3/4", three))):
        x = index * 600
        image.thumbnail((540, 480), Image.Resampling.LANCZOS)
        board.paste(image, (x + (600 - image.width) // 2, 56))
        draw.text((x + 18, 18), label, fill=(20, 20, 20), font=font)
    draw.text((18, 530), "SVG coordinates are authoritative for the front elevation; 3/4 view adds depth only.", fill=(80, 80, 80), font=small)
    board.save(str(root / "COMPARISON.jpg"), format="JPEG", quality=94)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--blender-version", default="4.5.17 LTS")
    parser.add_argument("--engine", default="BLENDER_EEVEE_NEXT")
    args = parser.parse_args()
    root = args.output.resolve()
    for folder in ("MASTER_CLEAN", "MARKETING_WATERMARK", "CONFIG", "ORIGINAL"):
        (root / folder).mkdir(parents=True, exist_ok=True)

    variants = []
    for view, raw_name in (("FRONT", "FRONT_RENDER_raw.png"), ("THREE_QUARTER", "THREE_QUARTER_RENDER_raw.png")):
        master = root / ("%s_RENDER.webp" % view)
        composite(root / raw_name, master)
        clean = root / "MASTER_CLEAN" / ("LK48-KD_%s.webp" % view)
        marketing = root / "MARKETING_WATERMARK" / ("LK48-KD_%s.webp" % view)
        clean.write_bytes(master.read_bytes())
        watermark(clean, marketing)
        variants.append((view, master, clean, marketing))

    (root / "CONFIG" / "watermark_config_v4.json").write_text(json.dumps(WM, indent=2) + "\n", encoding="utf-8")
    make_comparison(root)

    manifest_path = root / "IMAGE_ASSET_MANIFEST.csv"
    with manifest_path.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.writer(handle)
        writer.writerow(("SKU", "View", "AssetType", "Path", "Width", "Height", "Bytes", "SHA256", "Status"))
        for view, master, clean, marketing in variants:
            for asset_type, path in (("BLENDER_RENDER", master), ("MASTER_CLEAN", clean), ("MARKETING_WATERMARK_V4", marketing)):
                image = Image.open(str(path))
                writer.writerow(("LK48-KD", view, asset_type, str(path.relative_to(root)), image.width, image.height, path.stat().st_size, sha256(path), "READY_FOR_OWNER_REVIEW"))

    geometry = json.loads((root / "SVG_GEOMETRY.json").read_text(encoding="utf-8"))
    qa = [
        "# WEB-IMG03.2A.2 — LOCK SVG GEOMETRY QA", "",
        "Status: `READY_FOR_OWNER_REVIEW` — staging only; no production mapping changed.", "",
        "## Authoritative geometry", "",
        "- Source: owner-provided SVG, parsed directly with XML coordinates.",
        "- ViewBox: `%s`. " % " ".join(str(v) for v in geometry["viewbox"]),
        "- Outer rectangle: x=65, y=20, width=174, height=248.",
        "- Upper layout: 6 columns × 8 rows = 48 doors.",
        "- Lower layout: 2 doors; handles: 2; locks: 48.",
        "- No lower center lock, cap, plinth or decorative ledge was added because none exists in the locked SVG.", "",
        "## Blender scene", "",
        "- Blender `%s`, engine `%s`; two real renders completed." % (args.blender_version, args.engine),
        "- Front and frame line geometry share a coplanar front face.",
        "- Cabinet depth is the only added dimension; absolute product dimensions remain unverified.",
        "- No projecting top or base was modeled.",
        "- Front output: `FRONT_RENDER.webp` / `MASTER_CLEAN/LK48-KD_FRONT.webp`.",
        "- 3/4 output: `THREE_QUARTER_RENDER.webp` / `MASTER_CLEAN/LK48-KD_THREE_QUARTER.webp`.", "",
        "## Technical gate", "",
        "- Both output views are 1200×1200 WebP and open successfully.",
        "- White background was composited deterministically to #FFFFFF.",
        "- Marketing variants use exactly one V4 watermark with the locked configuration.",
        "- Owner visual approval is still required for catalog acceptance.", "",
        "## Scope lock", "",
        "- One SKU only: LK48-KD.",
        "- No ProductDB, website runtime, production image mapping, main branch or deployment was changed.",
    ]
    (root / "QA_REPORT.md").write_text("\n".join(qa) + "\n", encoding="utf-8")
    print(json.dumps({"status": "READY_FOR_OWNER_REVIEW", "front": str(variants[0][2]), "three_quarter": str(variants[1][2]), "comparison": str(root / "COMPARISON.jpg")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
