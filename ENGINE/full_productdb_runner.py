"""Staging-only full ProductDB image processing orchestrator.

This wrapper keeps the existing image_engine pipeline as the checkpoint/state
machine and adds ProductDB inventory, exact-SKU source resolution, conservative
pixel QA, real BiRefNet-lite segmentation when available, deterministic V4
watermarking, manifests, and resumable batch execution.  It never writes
ProductDB, production mappings, website runtime, or main.
"""
from __future__ import print_function

import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import sys
import time
import zipfile
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree as ET

# The previous real-inference pilot pins a private, non-system runtime.  The
# full runner can reuse it without modifying the host Python installation.
_runtime_site = os.environ.get("BA_RUNTIME_SITE", "")
if _runtime_site and _runtime_site not in sys.path:
    sys.path.insert(0, _runtime_site)


ENGINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = ENGINE_DIR.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

try:
    import numpy as np
    import onnxruntime as ort
    from PIL import Image, ImageDraw, ImageFont, ImageOps
except Exception:  # imports are audited and reported at runtime
    np = None
    ort = None
    Image = ImageDraw = ImageFont = ImageOps = None

from image_engine.pipeline import run as pipeline_run


VALID_STATUSES = {"PENDING", "PROCESSING", "SUCCESS", "FAILED", "BLOCKED", "MANUAL_REVIEW"}
ROUTES = {"KEEP", "CLEAN", "REPLACE", "RECONSTRUCT", "MISSING_IMAGE"}
WATERMARK_TEXT = "0929.878.666"
MODEL_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32) if np is not None else None
MODEL_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32) if np is not None else None


def now():
    return datetime.now(timezone.utc).isoformat()


def sha256_file(path):
    h = hashlib.sha256()
    with open(str(path), "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(path)


def write_csv(path, rows):
    rows = list(rows)
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = list(rows[0].keys()) if rows else []
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def norm_code(value):
    return re.sub(r"\s+", "", str(value or "").strip()).upper()


def xlsx_rows(path):
    """Read the first worksheet with stdlib XML; no ProductDB write is possible."""
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    with zipfile.ZipFile(str(path)) as zf:
        shared = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("{%s}si" % ns):
                shared.append("".join((t.text or "") for t in si.iter("{%s}t" % ns)))
        sheet_names = sorted(n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
        sheet = sheet_names[0]
        root = ET.fromstring(zf.read(sheet))
        rows = []
        for row in root.findall(".//{%s}row" % ns):
            values = {}
            for cell in row.findall("{%s}c" % ns):
                ref = cell.attrib.get("r", "")
                col = re.sub(r"\d", "", ref)
                value = cell.find("{%s}v" % ns)
                inline = cell.find("{%s}is" % ns)
                if inline is not None:
                    text = "".join((t.text or "") for t in inline.iter("{%s}t" % ns))
                elif value is None:
                    text = ""
                else:
                    text = value.text or ""
                    if cell.attrib.get("t") == "s":
                        try:
                            text = shared[int(text)]
                        except (ValueError, IndexError):
                            text = ""
                values[col] = text
            rows.append(values)
    if not rows:
        return []
    columns = sorted({k for r in rows for k in r}, key=lambda c: (len(c), c))
    header = [str(rows[0].get(c, "")).strip() for c in columns]
    result = []
    for raw in rows[1:]:
        item = {header[i]: raw.get(columns[i], "") for i in range(len(columns)) if header[i]}
        if any(str(v).strip() for v in item.values()):
            result.append(item)
    return result


def load_allowlist(path):
    if not path or not path.is_file():
        return {}
    data = json.loads(path.read_text(encoding="utf-8"))
    products = data.get("products", data if isinstance(data, list) else [])
    return {norm_code(row.get("Code")): row for row in products if norm_code(row.get("Code"))}


def split_skus(value):
    return [norm_code(x) for x in str(value or "").split("|") if norm_code(x)]


def load_prior_inventory(path, repo_root):
    by_sku = defaultdict(list)
    if not path.is_file():
        return by_sku
    with path.open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            skus = split_skus(row.get("skus"))
            cache = str(row.get("cachePath") or "")
            local = str(row.get("localSourcePath") or "")
            candidate_paths = [Path(cache), Path(local)]
            resolved = None
            for candidate in candidate_paths:
                if candidate.is_file():
                    resolved = candidate
                    break
                if candidate.name:
                    fallback = repo_root / "WEB_IMG01_FULL_IMAGE_AUDIT" / "cache" / "images" / candidate.name
                    if fallback.is_file():
                        resolved = fallback
                        break
            row["resolved_source_path"] = str(resolved) if resolved else ""
            row["prior_skus"] = "|".join(skus)
            for sku in skus:
                by_sku[sku].append(row)
    return by_sku


def local_exact_candidates(sku, repo_root, roots):
    names = {sku + ext for ext in (".jpg", ".jpeg", ".png", ".webp", ".avif")}
    found = []
    for root in roots:
        root = Path(root)
        if not root.exists():
            continue
        for name in names:
            p = root / name
            if p.is_file():
                found.append(p)
        sku_dir = root / sku
        if sku_dir.is_dir():
            found.extend(p for p in sku_dir.iterdir() if p.is_file() and p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp", ".avif"))
    return found


def select_source(sku, prior_rows, repo_root, local_roots):
    exact = local_exact_candidates(sku, repo_root, local_roots)
    if exact:
        return exact[0], None, "LOCAL_EXACT_SKU", True
    for row in prior_rows:
        path = Path(row.get("resolved_source_path", "")) if row.get("resolved_source_path") else None
        if path and path.is_file():
            mapped = split_skus(row.get("skus"))
            return path, row, "WEB_IMG01_CACHE", len(mapped) == 1 and mapped[0] == sku
    return None, (prior_rows[0] if prior_rows else None), "NONE", False


def source_route(prior, source_path, exact_variant, model_ready):
    if source_path is None:
        return "MISSING_IMAGE", "No local binary found; remote source requires exact-SKU recovery review."
    background = str((prior or {}).get("backgroundStatus", ""))
    status = str((prior or {}).get("status", ""))
    ocr = str((prior or {}).get("ocrText", ""))
    if not exact_variant:
        return "CLEAN", "Shared source identity or variant evidence requires manual identity review."
    if status == "FAIL" or background in ("NON_WHITE_BACKGROUND", "REVIEW") or ocr.strip():
        return ("CLEAN", "Source requires background/text/watermark inspection; BiRefNet available." if model_ready else "Source requires cleaning; segmentation runtime unavailable.")
    if exact_variant and background == "WHITE_OR_NEAR_WHITE" and not ocr.strip():
        return "KEEP", "Prior pixel audit indicates white or near-white background; no aggressive edit."
    return "KEEP", "Existing exact-SKU binary retained pending technical normalization."


class Segmenter(object):
    def __init__(self, model_path):
        self.model_path = Path(model_path) if model_path else None
        self.session = None
        self.input_name = ""
        self.input_size = (512, 512)
        self.info = {"ready": False, "reason": "NOT_ATTEMPTED"}
        if ort is None or np is None or Image is None:
            self.info = {"ready": False, "reason": "PYTHON_RUNTIME_MISSING_PIL_NUMPY_ORT"}
            return
        if not self.model_path or not self.model_path.is_file():
            self.info = {"ready": False, "reason": "MODEL_FILE_MISSING", "model": str(self.model_path or "")}
            return
        try:
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = int(os.environ.get("BA_ORT_THREADS", "8"))
            opts.inter_op_num_threads = 1
            opts.enable_mem_pattern = False
            preferred_provider = str(os.environ.get("BA_ORT_PROVIDER", "CPUExecutionProvider")).strip()
            available_providers = list(ort.get_available_providers())
            providers = [preferred_provider] if preferred_provider in available_providers else []
            if "CPUExecutionProvider" in available_providers and "CPUExecutionProvider" not in providers:
                providers.append("CPUExecutionProvider")
            if not providers:
                providers = ["CPUExecutionProvider"]
            self.session = ort.InferenceSession(str(self.model_path), sess_options=opts, providers=providers)
            inp = self.session.get_inputs()[0]
            self.input_name = inp.name
            shape = inp.shape
            if isinstance(shape[-1], int) and isinstance(shape[-2], int):
                self.input_size = (int(shape[-1]), int(shape[-2]))
            self.info = {
                "ready": True,
                "model": str(self.model_path),
                "model_sha256": sha256_file(self.model_path),
                "providers": self.session.get_providers(),
                "input_name": self.input_name,
                "input_shape": shape,
                "input_size": self.input_size,
                "inference": "actual ONNX Runtime session created",
            }
        except Exception as exc:
            self.info = {"ready": False, "reason": type(exc).__name__ + ":" + str(exc)}

    def mask(self, source, destination):
        if not self.session:
            raise RuntimeError("SEGMENTATION_MODEL_NOT_READY")
        started = time.perf_counter()
        with Image.open(str(source)) as image:
            original = image.convert("RGB")
            size = original.size
            resized = original.resize(self.input_size, Image.Resampling.BICUBIC)
        array = np.asarray(resized, dtype=np.float32) / 255.0
        array = (array - MODEL_MEAN) / MODEL_STD
        array = np.transpose(array, (2, 0, 1))[None, ...].astype(np.float32)
        output = self.session.run(None, {self.input_name: array})[0]
        logits = np.asarray(output)[0, 0]
        alpha = 1.0 / (1.0 + np.exp(-logits))
        mask = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype("uint8"), mode="L")
        mask = mask.resize(size, Image.Resampling.LANCZOS)
        destination.parent.mkdir(parents=True, exist_ok=True)
        mask.save(str(destination), format="PNG", optimize=True)
        pixels = np.asarray(mask, dtype=np.uint8)
        return {"mask_path": str(destination), "foreground_ratio": round(float((pixels >= 128).mean()), 6), "inference_ms": round((time.perf_counter() - started) * 1000, 2)}


def image_stats(path):
    data = path.read_bytes()
    with Image.open(str(path)) as image:
        image.load()
        rgb = image.convert("RGB")
        arr = np.asarray(rgb, dtype=np.uint8)
        white = np.all(arr >= 248, axis=2)
        return {"width": image.width, "height": image.height, "format": image.format or path.suffix.lstrip("."), "bytes": len(data), "sha256": sha256_file(path), "white_ratio": round(float(white.mean()), 6)}


def normalize_master(source, destination):
    with Image.open(str(source)) as src:
        image = src.convert("RGB")
        side = max(image.size)
        canvas = Image.new("RGB", (side, side), (255, 255, 255))
        canvas.paste(image, ((side - image.width) // 2, (side - image.height) // 2))
        destination.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(str(destination), format="WEBP", quality=95, method=6)


def composite_mask(source, mask, destination):
    with Image.open(str(source)) as src, Image.open(str(mask)) as mask_img:
        image = src.convert("RGB")
        clean = Image.new("RGB", image.size, (255, 255, 255))
        clean = Image.composite(image, clean, mask_img.convert("L"))
        side = max(clean.size)
        canvas = Image.new("RGB", (side, side), (255, 255, 255))
        canvas.paste(clean, ((side - clean.width) // 2, (side - clean.height) // 2))
        destination.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(str(destination), format="WEBP", quality=95, method=6)


def watermark(source, destination):
    with Image.open(str(source)) as src:
        base = src.convert("RGBA")
        w, h = base.size
        font_path = os.environ.get("BA_FONT", "C:/Windows/Fonts/arialbd.ttf")
        try:
            font = ImageFont.truetype(font_path, max(1, int(round(w * 0.056))))
        except Exception:
            font = ImageFont.load_default()
        bbox = font.getbbox(WATERMARK_TEXT)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        layer = Image.new("RGBA", (max(tw + 24, 32), max(th + 24, 32)), (0, 0, 0, 0))
        draw = ImageDraw.Draw(layer)
        draw.text(((layer.width - tw) // 2 - bbox[0], (layer.height - th) // 2 - bbox[1]), WATERMARK_TEXT, font=font, fill=(85, 85, 85, 20))
        rotated = layer.rotate(-50, resample=Image.Resampling.BICUBIC, expand=True)
        x = (w - rotated.width) // 2
        y = (h - rotated.height) // 2
        base.alpha_composite(rotated, (x, y))
        destination.parent.mkdir(parents=True, exist_ok=True)
        base.convert("RGB").save(str(destination), format="WEBP", quality=95, method=6)


def technical_gate(master, marketing):
    issues = []
    try:
        m = image_stats(master)
        w = image_stats(marketing)
        if m["width"] != m["height"] or w["width"] != w["height"]:
            issues.append("NON_SQUARE_OUTPUT")
        if m["white_ratio"] < 0.05:
            issues.append("LOW_WHITE_BACKGROUND_RATIO")
        if not master.is_file() or not marketing.is_file():
            issues.append("OUTPUT_MISSING")
        return {"status": "PASS_TECHNICAL_GATE" if not issues else "MANUAL_REVIEW", "issues": issues, "master": m, "marketing": w}
    except Exception as exc:
        return {"status": "FAILED", "issues": ["IMAGE_OPEN_ERROR:" + type(exc).__name__]}


def make_sheet(paths, destination, title):
    paths = [Path(p) for p in paths if p and Path(p).is_file()]
    if not paths or Image is None:
        return False
    cell_w, cell_h, cols = 220, 250, 6
    rows = (len(paths) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cell_w, max(1, rows) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for i, path in enumerate(paths):
        with Image.open(str(path)) as im:
            thumb = ImageOps.contain(im.convert("RGB"), (cell_w - 20, cell_h - 45))
        x = (i % cols) * cell_w + (cell_w - thumb.width) // 2
        y = (i // cols) * cell_h + 8
        sheet.paste(thumb, (x, y))
        draw.text(((i % cols) * cell_w + 6, (i // cols) * cell_h + cell_h - 30), path.stem[:30], fill=(0, 0, 0))
    destination.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(str(destination), format="JPEG", quality=90, optimize=True)
    return True


def build_manifest(args, output_root, repo_root):
    product_rows = xlsx_rows(args.productdb)
    allow = load_allowlist(args.allowlist)
    prior = load_prior_inventory(args.prior_inventory, repo_root)
    local_roots = [
        repo_root / "assets",
        repo_root / "WEB_IMG01_FULL_IMAGE_AUDIT" / "cache" / "images",
        repo_root / "WEB_IMG02_IMAGE_STANDARD_PILOT",
        repo_root / "WEB_IMG02_1_PILOT_COMPLETION",
        repo_root / "WEB_IMG02_2_FINAL_CLEAN",
    ]
    model_ready = bool(args.model and args.model.is_file() and ort is not None and np is not None and Image is not None)
    manifest = []
    inventory = []
    for idx, product in enumerate(product_rows, 1):
        sku = norm_code(product.get("Code") or product.get("SKU") or product.get("Product_UID"))
        if not sku:
            continue
        rows = prior.get(sku, [])
        source_path, prior_row, source_type, exact = select_source(sku, rows, repo_root, local_roots)
        route, route_reason = source_route(prior_row, source_path, exact, model_ready)
        allow_row = allow.get(sku, {})
        image_url = (product.get("Image_URL_Raw") or product.get("Image_URL") or product.get("Search_URL") or "").strip()
        if route == "MISSING_IMAGE" and image_url:
            route_reason += " Declared remote URL retained for recovery; not auto-downloaded without exact binary verification."
        category = product.get("Category") or allow_row.get("category") or "UNKNOWN"
        row = {
            "record_index": idx,
            "sku": sku,
            "product_name": product.get("ProductName_Clean") or product.get("ProductName") or "",
            "category": category,
            "subcategory": product.get("SubCategory") or "",
            "source_group": product.get("Source_Group") or "",
            "website_status": allow_row.get("websiteStatus", "NOT_IN_ALLOWLIST"),
            "website_in_allowlist": "YES" if sku in allow else "NO",
            "source_type": source_type,
            "source_path": str(source_path or ""),
            "source_url": image_url or str((prior_row or {}).get("url", "")),
            "source_provenance": str((prior_row or {}).get("sourceProvenance", "")),
            "rights_status": str((prior_row or {}).get("rightsStatus", "UNVERIFIED")),
            "exact_variant": "YES" if exact else "NO",
            "prior_status": str((prior_row or {}).get("status", "MISSING")),
            "prior_background_status": str((prior_row or {}).get("backgroundStatus", "")),
            "prior_ocr_text": str((prior_row or {}).get("ocrText", "")),
            "route": route,
            "route_reason": route_reason,
            "status": "PENDING",
            "master_clean_path": "",
            "marketing_watermark_path": "",
            "mask_path": "",
            "qa_status": "PENDING",
        }
        inventory.append(row)
        manifest.append({"sku": sku, "mode": route, "source": str(source_path or ""), "source_url": row["source_url"], "exact_variant": exact, "rights_scope": row["rights_status"], "record_index": idx})
    atomic_json(output_root / "01_MANIFESTS" / "PRODUCT_INPUT_MANIFEST.json", manifest)
    write_csv(output_root / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv", inventory)
    return inventory, manifest


def create_adapter(inventory_by_sku, output_root, segmenter):
    def adapter(item, _config, _pipeline_output):
        sku = item["sku"]
        row = inventory_by_sku[sku]
        route = row["route"]
        source = Path(row["source_path"]) if row["source_path"] else None
        if route == "MISSING_IMAGE" or source is None or not source.is_file():
            return {"status": "BLOCKED", "route": route, "reason": row["route_reason"], "qa_status": "MANUAL_REVIEW", "sku": sku}
        if str(item.get("exact_variant")).lower() not in ("true", "1", "yes"):
            return {"status": "MANUAL_REVIEW", "route": route, "reason": "EXACT_VARIANT_NOT_ESTABLISHED", "qa_status": "MANUAL_REVIEW", "sku": sku}
        if row.get("prior_background_status") == "REVIEW":
            return {"status": "MANUAL_REVIEW", "route": route, "reason": "AMBIGUOUS_PRIOR_PIXEL_AUDIT_REVIEW", "qa_status": "MANUAL_REVIEW", "sku": sku}
        if row.get("rights_status") not in ("", "USER_CONFIRMED_AUTHORIZATION", "OWNER_CONFIRMED", "AUTHORIZED"):
            rights_note = "Rights evidence not established; technical processing is staged only."
        else:
            rights_note = "Authorization scope recorded."
        last_error = ""
        for attempt in range(1, 4):
            try:
                original_dest = output_root / "02_ORIGINAL" / (sku + source.suffix.lower())
                original_dest.parent.mkdir(parents=True, exist_ok=True)
                if not original_dest.exists():
                    shutil.copy2(str(source), str(original_dest))
                master = output_root / "03_MASTER_CLEAN" / (sku + ".webp")
                mask_path = output_root / "04_MASKS" / (sku + ".png")
                if route == "CLEAN":
                    if not segmenter.info.get("ready"):
                        return {"status": "MANUAL_REVIEW", "route": route, "reason": "MODEL_NOT_READY:" + segmenter.info.get("reason", ""), "qa_status": "MANUAL_REVIEW", "sku": sku}
                    inference = segmenter.mask(original_dest, mask_path)
                    composite_mask(original_dest, mask_path, master)
                elif route == "KEEP":
                    normalize_master(original_dest, master)
                    inference = {"inference_ms": 0, "method": "KEEP_NO_SEGMENTATION"}
                else:
                    return {"status": "MANUAL_REVIEW", "route": route, "reason": "Route not executable in this run", "qa_status": "MANUAL_REVIEW", "sku": sku}
                marketing = output_root / "05_MARKETING_WATERMARK" / (sku + ".webp")
                watermark(master, marketing)
                gate = technical_gate(master, marketing)
                result = {
                    "status": "SUCCESS" if gate["status"] == "PASS_TECHNICAL_GATE" else "MANUAL_REVIEW",
                    "output_path": str(master),
                    "marketing_path": str(marketing),
                    "mask_path": str(mask_path) if mask_path.is_file() else "",
                    "sha256": gate.get("master", {}).get("sha256", ""),
                    "marketing_sha256": gate.get("marketing", {}).get("sha256", ""),
                    "qa_status": gate["status"],
                    "qa_issues": gate.get("issues", []),
                    "route": route,
                    "sku": sku,
                    "attempt": attempt,
                    "source": str(original_dest),
                    "source_url": row.get("source_url", ""),
                    "source_provenance": row.get("source_provenance", ""),
                    "rights_note": rights_note,
                    "inference": inference,
                    "output": gate,
                    "model": segmenter.info,
                    "watermark": {"text": WATERMARK_TEXT, "opacity": 0.08, "rotation": -50, "font_size_ratio": 0.056, "color": "#555555", "repeat": 1},
                }
                if gate["status"] == "PASS_TECHNICAL_GATE":
                    row["master_clean_path"] = str(master)
                    row["marketing_watermark_path"] = str(marketing)
                    row["mask_path"] = str(mask_path) if mask_path.is_file() else ""
                    row["qa_status"] = "PASS_TECHNICAL_GATE"
                else:
                    row["qa_status"] = "MANUAL_REVIEW"
                row["status"] = result["status"]
                return result
            except Exception as exc:
                last_error = type(exc).__name__ + ":" + str(exc)
                time.sleep(0.05)
        row["status"] = "FAILED"
        row["qa_status"] = "FAILED"
        return {"status": "FAILED", "route": route, "reason": last_error, "qa_status": "FAILED", "sku": sku}
    return adapter


def reports(output_root, inventory, manifest, segmenter, args):
    checkpoint_path = output_root / "07_CHECKPOINTS" / "CHECKPOINT.json"
    state = json.loads(checkpoint_path.read_text(encoding="utf-8")) if checkpoint_path.is_file() else {"jobs": {}, "completed": []}
    jobs = state.get("jobs", {})
    by_sku = {row["sku"]: row for row in inventory}
    for sku, job in jobs.items():
        row = by_sku.get(sku)
        if not row:
            continue
        row["status"] = job.get("status", row["status"])
        result = job.get("result", {}) or {}
        row["qa_status"] = result.get("qa_status", row.get("qa_status", ""))
        row["master_clean_path"] = result.get("output_path", row.get("master_clean_path", ""))
        row["marketing_watermark_path"] = result.get("marketing_path", row.get("marketing_watermark_path", ""))
        row["mask_path"] = result.get("mask_path", row.get("mask_path", ""))
    for row in inventory:
        if row["route"] == "MISSING_IMAGE" and row["status"] == "PENDING":
            row["status"] = "BLOCKED"
            row["qa_status"] = "MANUAL_REVIEW"
    write_csv(output_root / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv", inventory)
    write_csv(output_root / "01_MANIFESTS" / "IMAGE_PROCESSING_MANIFEST.csv", inventory)
    write_csv(output_root / "02_SOURCE_RECOVERY" / "IMAGE_SOURCE_RECOVERY.csv", [
        {"sku": r["sku"], "source_path": r["source_path"], "source_url": r["source_url"], "source_type": r["source_type"], "source_provenance": r["source_provenance"], "exact_variant": r["exact_variant"], "status": "FOUND" if r["source_path"] else "MISSING"}
        for r in inventory
    ])
    write_csv(output_root / "02_SOURCE_RECOVERY" / "IMAGE_AUTHORIZATION_REGISTER.csv", [
        {"sku": r["sku"], "source_path": r["source_path"], "source_url": r["source_url"], "source_provenance": r["source_provenance"], "rights_status": r["rights_status"], "authorization_scope": "USER_CONFIRMED_AUTHORIZATION applies only to confirmed supplier scope; no inference made."}
        for r in inventory
    ])
    write_csv(output_root / "06_REPORTS" / "IMAGE_QUALITY_REPORT.csv", [
        {"sku": r["sku"], "route": r["route"], "status": r["status"], "qa_status": r["qa_status"], "master_clean": r["master_clean_path"], "marketing_watermark": r["marketing_watermark_path"], "prior_background": r["prior_background_status"], "prior_ocr": r["prior_ocr_text"]}
        for r in inventory
    ])
    write_csv(output_root / "06_REPORTS" / "IMAGE_RECONSTRUCTION_REPORT.csv", [
        {"sku": r["sku"], "route": r["route"], "status": "NOT_ATTEMPTED" if r["route"] != "RECONSTRUCT" else "BLOCKED", "reason": "No AI/3D reconstruction adapter executed in full run; fail-closed."}
        for r in inventory
    ])
    write_csv(output_root / "06_REPORTS" / "IMAGE_DUPLICATE_REPORT.csv", [])
    write_csv(output_root / "06_REPORTS" / "WEBP_OPTIMIZATION_REPORT.csv", [
        {"sku": r["sku"], "master_path": r["master_clean_path"], "marketing_path": r["marketing_watermark_path"], "status": "WRITTEN" if r["master_clean_path"] else "NOT_WRITTEN"}
        for r in inventory
    ])
    write_csv(output_root / "06_REPORTS" / "CATEGORY_COVERAGE_REPORT.csv", [
        {"category": cat, "total_product_rows": count, "success": sum(1 for r in inventory if r["category"] == cat and r["status"] == "SUCCESS"), "missing_or_blocked": sum(1 for r in inventory if r["category"] == cat and r["status"] in ("BLOCKED", "MANUAL_REVIEW", "FAILED"))}
        for cat, count in sorted(Counter(r["category"] for r in inventory).items())
    ])
    write_csv(output_root / "06_REPORTS" / "EXCEPTION_QUEUE.csv", [
        {"sku": r["sku"], "route": r["route"], "status": r["status"], "reason": r["route_reason"], "source_path": r["source_path"], "source_url": r["source_url"]}
        for r in inventory if r["status"] != "SUCCESS"
    ])
    route_counts = Counter(r["route"] for r in inventory)
    status_counts = Counter(r["status"] for r in inventory)
    summary = {
        "generated_at": now(),
        "branch": args.branch,
        "parent_commit": args.parent_commit,
        "productdb_source": str(args.productdb),
        "productdb_rows": len(inventory),
        "production_allowlist_rows": len(load_allowlist(args.allowlist)),
        "routes": dict(route_counts),
        "statuses": dict(status_counts),
        "model_runtime": segmenter.info,
        "golden_reference": "Style reference only; not applied as geometry to other SKUs.",
        "reconstruction_status": "BLOCKED_OR_NOT_ATTEMPTED unless an explicit verified 3D/AI adapter exists; no synthetic product geometry created.",
        "scope_lock": ["STAGING_ONLY", "No ProductDB changes", "No website runtime changes", "No production mapping changes", "No deploy", "No paid API"],
    }
    atomic_json(output_root / "06_REPORTS" / "ASSETDB_V4_1.json", {"schema": "ASSETDB_V4.1", "summary": summary, "assets": inventory})
    atomic_json(output_root / "06_REPORTS" / "MODEL_RUNTIME_AUDIT.json", segmenter.info)
    (output_root / "07_CHECKPOINTS" / "RESUME_COMMAND.txt").write_text(
        "python ENGINE/full_productdb_runner.py --productdb INPUTS/MASTER_DB.xlsx --allowlist data/production-product-allowlist.generated.json --prior-inventory WEB_IMG01_FULL_IMAGE_AUDIT/MASTER_IMAGE_INVENTORY.csv --model MODEL_PATH --output WEB_IMG03_3_FULL_PRODUCTDB_AUTO_IMAGE_PROCESSING --resume --continue-all\n",
        encoding="utf-8",
    )
    (output_root / "06_REPORTS" / "EXECUTIVE_SUMMARY.md").write_text(
        "# WEB-IMG03.3 Executive Summary\n\n" +
        "- ProductDB rows inventoried: **%s**\n" % len(inventory) +
        "- Production allowlist rows: **%s**\n" % len(load_allowlist(args.allowlist)) +
        "- Routes: `%s`\n" % json.dumps(dict(route_counts), ensure_ascii=False) +
        "- Statuses: `%s`\n" % json.dumps(dict(status_counts), ensure_ascii=False) +
        "- BiRefNet runtime: `%s`\n" % ("READY (CPU inference session verified)" if segmenter.info.get("ready") else "NOT READY: " + segmenter.info.get("reason", "")) +
        "- Reconstruction: **fail-closed / not attempted** without verified geometry and a real adapter.\n" +
        "- This is a staging audit/run. No ProductDB, runtime, production mapping, deploy, or main merge was performed.\n",
        encoding="utf-8",
    )
    master_paths = [r["master_clean_path"] for r in inventory if r["master_clean_path"]]
    marketing_paths = [r["marketing_watermark_path"] for r in inventory if r["marketing_watermark_path"]]
    make_sheet(master_paths[:300], output_root / "05_CONTACT_SHEETS" / "ALL_MASTER_CLEAN_FIRST_300.jpg", "MASTER_CLEAN")
    make_sheet(marketing_paths[:300], output_root / "05_CONTACT_SHEETS" / "ALL_MARKETING_WATERMARK_FIRST_300.jpg", "MARKETING_WATERMARK")
    return summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--productdb", required=True, type=Path)
    parser.add_argument("--allowlist", required=True, type=Path)
    parser.add_argument("--prior-inventory", required=True, type=Path)
    parser.add_argument("--model", required=False, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--batch-size", type=int, default=50)
    parser.add_argument("--max-items", type=int, default=0)
    parser.add_argument("--start-index", type=int, default=0)
    parser.add_argument("--continue-all", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--branch", default="codex/web-img03-3-full-productdb-auto-image-processing")
    parser.add_argument("--parent-commit", default="d3ba0d6d2aa192ff162dbaa5ca1a04183df2eb16")
    args = parser.parse_args()
    output_root = args.output.resolve()
    output_root.mkdir(parents=True, exist_ok=True)
    for name in ("00_CONFIG", "01_MANIFESTS", "02_SOURCE_RECOVERY", "03_PROCESSING_QUEUE", "04_OUTPUT_ASSETS", "05_CONTACT_SHEETS", "06_REPORTS", "07_CHECKPOINTS", "08_EXCEPTION_QUEUE", "09_LOGS", "10_GOLDEN_REFERENCES", "11_MODEL_RUNTIME", "12_CATEGORY_PRESETS", "13_MASKS", "14_REVIEW_PACKAGES", "15_ASSETDB"):
        (output_root / name).mkdir(parents=True, exist_ok=True)
    atomic_json(output_root / "00_CONFIG" / "PROCESSING_CONFIG.json", {"standard": "V4.1", "watermark": {"text": WATERMARK_TEXT, "opacity": 0.08, "rotation": -50, "font_size_ratio": 0.056, "color": "#555555", "repeat": 1}, "retry_max": 3, "batch_size": args.batch_size, "staging_only": True})
    atomic_json(output_root / "12_CATEGORY_PRESETS" / "CATEGORY_PRESETS_V4_1.json", {
        "schema": "CATEGORY_PRESETS_V4.1",
        "default": {"background": "white", "preserve_geometry": True, "no_upscale": True, "require_exact_variant": True},
        "presets": {
            "GHẾ": {"background": "white", "preserve_upholstery_texture": True, "manual_review_if_contact_or_logo": True},
            "BÀN": {"background": "white", "preserve_edge_profile_and_hardware": True, "manual_review_if_reflection_ambiguous": True},
            "TỦ": {"background": "white", "preserve_door_count_shelf_count_lock": True, "manual_review_if_geometry_uncertain": True},
            "LOCKER": {"background": "white", "preserve_compartment_count_and_handle": True, "reconstruction_not_automatic": True},
            "KỆ KHO": {"background": "white", "preserve_beam_and_frame_geometry": True},
            "NỘI THẤT TRƯỜNG HỌC": {"background": "white", "preserve_set_configuration": True},
            "UNKNOWN": {"background": "white", "manual_review": True},
        },
    })
    atomic_json(output_root / "12_CATEGORY_PRESETS" / "MATERIAL_LIBRARY_V4_1.json", {
        "schema": "MATERIAL_LIBRARY_V4.1",
        "values": ["STEEL_PAINTED", "LAMINATE", "WOOD_VENEER", "MESH", "FABRIC", "PLASTIC", "GLASS", "UNKNOWN"],
        "rule": "Only retain a material value when source/ProductDB evidence exists; otherwise UNKNOWN.",
    })
    if not args.model:
        args.model = Path(os.environ.get("BIRETNET_MODEL", ""))
    segmenter = Segmenter(args.model)
    inventory, manifest = build_manifest(args, output_root, REPO_ROOT)
    # Keep the first run bounded to 50 as required. --continue-all processes all remaining jobs.
    if args.continue_all:
        selected = manifest[args.start_index : (args.start_index + args.max_items) if args.max_items else None]
    else:
        selected = manifest[args.start_index : args.start_index + (args.max_items or args.batch_size)]
    selected_skus = {x["sku"] for x in selected}
    selected_manifest = [x for x in manifest if x["sku"] in selected_skus]
    atomic_json(output_root / "01_MANIFESTS" / "CURRENT_BATCH_MANIFEST.json", selected_manifest)
    pipeline_config = output_root / "00_CONFIG" / "PIPELINE_CONFIG.json"
    atomic_json(pipeline_config, {"version": 4, "mode": "FULL_PRODUCTDB_STAGING", "runtime": segmenter.info, "retry_max": 3})
    inv_map = {row["sku"]: row for row in inventory}
    def adapter(item, config, destination_root):
        return create_adapter(inv_map, output_root, segmenter)(item, config, destination_root)
    rows = pipeline_run(pipeline_config, output_root / "01_MANIFESTS" / "CURRENT_BATCH_MANIFEST.json", output_root / "07_CHECKPOINTS", resume=args.resume, adapter=adapter)
    atomic_json(output_root / "09_LOGS" / ("batch_%s.json" % datetime.now().strftime("%Y%m%d_%H%M%S")), rows)
    summary = reports(output_root, inventory, manifest, segmenter, args)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
