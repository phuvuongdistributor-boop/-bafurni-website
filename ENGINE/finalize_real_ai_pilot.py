"""Finalize real-AI pilot outputs without changing source or production assets."""
import argparse
import csv
import hashlib
import json
import shutil
from pathlib import Path
from typing import Dict

from PIL import Image, ImageDraw, ImageFont


WM = {
    "text": "0929.878.666",
    "opacity": 0.08,
    "rotationDegrees": -50,
    "fontFamily": "Arial SemiBold or equivalent weight 600",
    "fontColor": "#555555",
    "fontSizeRatio": 0.056,
    "position": "exact image center",
    "repeat": 1,
    "shadow": False,
    "stroke": False,
    "background": False,
    "logo": False,
    "slogan": False,
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def font_for(size: int):
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf"),
        Path("/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf"),
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ]
    for candidate in candidates:
        if candidate.is_file():
            return ImageFont.truetype(str(candidate), size=size)
    return ImageFont.load_default()


def apply_watermark(source: Path, destination: Path) -> None:
    with Image.open(str(source)).convert("RGBA") as base:
        width, height = base.size
        font = font_for(max(1, round(width * WM["fontSizeRatio"])))
        layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        bbox = draw.textbbox((0, 0), WM["text"], font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        draw.text(
            ((width - tw) / 2 - bbox[0], (height - th) / 2 - bbox[1]),
            WM["text"],
            font=font,
            fill=(85, 85, 85, round(255 * WM["opacity"])),
        )
        layer = layer.rotate(WM["rotationDegrees"], resample=Image.Resampling.BICUBIC, center=(width / 2, height / 2))
        base = Image.alpha_composite(base, layer)
        destination.parent.mkdir(parents=True, exist_ok=True)
        base.convert("RGB").save(str(destination), format="WEBP", quality=95, method=6)


def tile(path: Path, title: str, status: str, size: int = 360) -> Image.Image:
    canvas = Image.new("RGB", (size, size + 82), "white")
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((0, 0, size, 34), fill="#f3f4f6")
    draw.text((8, 8), title, fill="#111827", font=font_for(18))
    if path.is_file():
        with Image.open(str(path)).convert("RGB") as image:
            image.thumbnail((size - 20, size - 52), Image.Resampling.LANCZOS)
            canvas.paste(image, ((size - image.width) // 2, 40 + (size - 52 - image.height) // 2))
    else:
        draw.text((size // 2 - 45, size // 2), "NO OUTPUT", fill="#b42318", font=font_for(18))
    draw.text((8, size + 45), status, fill="#166534" if "PASS" in status or "READY" in status else "#b42318", font=font_for(15))
    return canvas


def stats(path: Path) -> Dict:
    with Image.open(str(path)) as image:
        return {"width": image.width, "height": image.height, "format": image.format or "", "bytes": path.stat().st_size, "sha256": sha256(path)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    root = args.output.resolve()
    report = json.loads((root / "REAL_AI_RUN_REPORT.json").read_text(encoding="utf-8"))
    (root / "MARKETING_WATERMARK").mkdir(parents=True, exist_ok=True)
    (root / "BEFORE_AFTER").mkdir(parents=True, exist_ok=True)
    (root / "CONTACT_SHEETS").mkdir(parents=True, exist_ok=True)
    (root / "MANUAL_REVIEW").mkdir(parents=True, exist_ok=True)
    final_rows = []
    boards = []
    for row in report["rows"]:
        sku = row["sku"]
        result = row.get("result", {})
        status = row.get("status", "")
        master = Path(result["output_path"]) if result.get("output_path") else root / "MASTER_CLEAN" / (sku + ".webp")
        if status == "SUCCESS" and master.is_file():
            marketing = root / "MARKETING_WATERMARK" / (sku + ".webp")
            apply_watermark(master, marketing)
            marketing_info = stats(marketing)
            marketing_status = "PASS_LOCKED_CONFIG"
        else:
            marketing = root / "MARKETING_WATERMARK" / (sku + ".webp")
            if marketing.exists():
                marketing.unlink()
            marketing_info = {}
            marketing_status = "NOT_CREATED_BLOCKED"
            if master.is_file() and master.parent.name == "MASTER_CLEAN":
                review_copy = root / "MANUAL_REVIEW" / (sku + "_ai_candidate.webp")
                shutil.move(str(master), str(review_copy))
                master = review_copy
        original = root / "ORIGINAL" / (sku + ".jpg")
        mask = root / "MASKS" / (sku + "_birefnet_lite_mask.png")
        board = Image.new("RGB", (1440, 442), "white")
        for index, (label, path, item_status) in enumerate([
            ("ORIGINAL", original, "SOURCE_REVIEW"),
            ("AI_MASK", mask, "REAL_AI_MASK"),
            ("MASTER_CLEAN", master if status == "SUCCESS" else root / "NO_OUTPUT", "READY" if status == "SUCCESS" else "MANUAL_REVIEW"),
            ("MARKETING_WATERMARK", marketing, marketing_status),
        ]):
            board.paste(tile(path, sku + " — " + label, item_status), (index * 360, 0))
        board_path = root / "BEFORE_AFTER" / (sku + "_real_ai_board.jpg")
        board.save(str(board_path), quality=92)
        boards.append(board)
        try:
            master_rel = str(master.relative_to(root)) if master.is_file() else ""
        except ValueError:
            master_rel = ""
        final_rows.append({
            "sku": sku,
            "ai_status": status,
            "qa_status": result.get("qa_status", ""),
            "qa_issues": "|".join(result.get("qa_issues", [])),
            "master_clean_path": master_rel,
            "master_clean_sha256": sha256(master) if master.is_file() else "",
            "marketing_path": str(marketing.relative_to(root)) if marketing.is_file() else "",
            "marketing_sha256": marketing_info.get("sha256", ""),
            "watermark_config": json.dumps(WM, ensure_ascii=False),
            "model": result.get("model", {}).get("model", ""),
            "provider": ",".join(result.get("model", {}).get("providers", [])),
        })
    sheet = Image.new("RGB", (1440, 442 * len(boards)), "white")
    for index, board in enumerate(boards):
        sheet.paste(board, (0, index * 442))
    sheet.save(str(root / "CONTACT_SHEETS" / "PILOT_4_SKU_REAL_AI_REVIEW.jpg"), quality=92)
    with (root / "FINAL_QA.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(final_rows[0].keys()))
        writer.writeheader()
        writer.writerows(final_rows)
    (root / "CONFIG" ).mkdir(parents=True, exist_ok=True)
    (root / "CONFIG" / "watermark_config_v4.json").write_text(json.dumps(WM, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    ready = [r for r in final_rows if r["ai_status"] == "SUCCESS"]
    blocked = [r for r in final_rows if r["ai_status"] != "SUCCESS"]
    summary = [
        "# WEB-IMG03.1 — REAL AI EXECUTION",
        "",
        "Staging-only pilot; no production mapping, ProductDB, or website runtime changes.",
        "",
        "- Model: BiRefNet_lite-matting-512-fp16",
        "- AI inference provider: recorded per SKU in FINAL_QA.csv",
        "- READY technical outputs: %d/4" % len(ready),
        "- MANUAL_REVIEW/BLOCKED: %d/4" % len(blocked),
        "- Watermark: deterministic V4, one centered hotline overlay",
        "",
        "LK48-KD remains manual review when the real model mask is empty/outlier; the candidate is not promoted to MASTER_CLEAN.",
        "",
    ]
    (root / "EXECUTIVE_SUMMARY.md").write_text("\n".join(summary), encoding="utf-8")
    print(json.dumps({"ready": len(ready), "blocked": len(blocked), "contact_sheet": str(root / "CONTACT_SHEETS" / "PILOT_4_SKU_REAL_AI_REVIEW.jpg")}))


if __name__ == "__main__":
    main()
