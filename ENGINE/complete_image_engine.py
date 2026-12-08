"""WEB-IMG03.3C complete staging image engine.

This runner materializes a complete, SKU-deduplicated view of the ProductDB
image backlog. It never edits ProductDB or production assets. Existing SUCCESS
assets are QA'd in place; manual-review sources are cleaned into a new staging
tree; WEB-IMG03.3B candidates are reused and re-QA'd instead of being
reprocessed unnecessarily.
"""
from __future__ import print_function

import argparse
import csv
import json
import os
import re
import shutil
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = ENGINE_DIR.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

try:
    from PIL import Image, ImageDraw, ImageOps
except Exception:
    Image = ImageDraw = ImageOps = None

try:
    import cv2
except Exception:
    cv2 = None

try:
    import pytesseract
except Exception:
    pytesseract = None

from full_productdb_runner import Segmenter, composite_mask, sha256_file, watermark
from recovery_quality_hardening import strict_pixel_qa, now, norm_code, read_csv, safe_name, write_csv, atomic_json


IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp", ".avif")
PRIORITY = {
    "TỦ": 1,
    "GHẾ": 2,
    "BÀN": 3,
    "Giuong Sat": 4,
    "Sofa văn phòng": 5,
    "GIA_DUNG": 6,
    "KỆ": 7,
}


def local_path(value):
    if not value:
        return None
    path = Path(str(value))
    return path if path.is_file() else None


def provider_info(model_path):
    info = {"ready": False, "model": str(model_path), "provider_requested": os.environ.get("BA_ORT_PROVIDER", "CPUExecutionProvider")}
    try:
        import onnxruntime as ort
        info["onnxruntime"] = getattr(ort, "__version__", "")
        info["available_providers"] = ort.get_available_providers()
    except Exception as exc:
        info["error"] = type(exc).__name__ + ":" + str(exc)[:240]
    return info


def configure_ocr(command):
    if pytesseract is None:
        return {"ready": False, "reason": "PYTESSERACT_NOT_INSTALLED", "command": ""}
    if command and Path(command).is_file():
        pytesseract.pytesseract.tesseract_cmd = str(command)
    try:
        version = str(pytesseract.get_tesseract_version())
        return {"ready": True, "reason": "TESSERACT_EXECUTED", "command": str(pytesseract.pytesseract.tesseract_cmd), "version": version.splitlines()[0]}
    except Exception as exc:
        return {"ready": False, "reason": type(exc).__name__ + ":" + str(exc)[:240], "command": str(getattr(pytesseract.pytesseract, "tesseract_cmd", ""))}


def ocr_scan(path, ocr_info, allow_marketing_hotline=False):
    result = {"ocr_status": "NOT_AVAILABLE", "ocr_text": "", "ocr_tokens": "", "phone_hits": "", "url_hits": "", "third_party_hits": "", "qr_detected": "NO"}
    if not path or not Path(path).is_file():
        result["ocr_status"] = "INPUT_MISSING"
        return result
    if not ocr_info.get("ready"):
        result["ocr_status"] = "NOT_AVAILABLE"
        return result
    try:
        image = Image.open(str(path)).convert("RGB")
        data = pytesseract.image_to_data(image, config="--psm 11", output_type=pytesseract.Output.DICT)
        tokens = []
        for idx, raw in enumerate(data.get("text", [])):
            token = re.sub(r"\s+", " ", str(raw or "")).strip()
            try:
                confidence = float(data.get("conf", ["-1"])[idx])
            except Exception:
                confidence = -1
            if token and confidence >= 35:
                tokens.append(token)
        text = " ".join(tokens)
        normalized = text.lower()
        phone_hits = re.findall(r"(?:\+?84|0)\s?\d(?:[\s.-]?\d){8,10}", text)
        url_hits = re.findall(r"(?:https?://|www\.|[a-z0-9.-]+\.(?:com|vn|net|org))[^\s]*", normalized)
        third_party_terms = ("phuoc nguyen", "phước nguyễn", "vinamax", "netdecor", "hoaphat", "hòa phát", "the one", "furniture")
        third_party_hits = sorted({term for term in third_party_terms if term in normalized})
        if cv2 is not None:
            try:
                detector = cv2.QRCodeDetector()
                decoded, _, _ = detector.detectAndDecode(cv2.cvtColor(__import__("numpy").array(image), cv2.COLOR_RGB2BGR))
                if decoded:
                    result["qr_detected"] = "YES"
            except Exception:
                pass
        if allow_marketing_hotline:
            phone_hits = [hit for hit in phone_hits if re.sub(r"\D", "", hit) != "0929878666"]
        result.update({
            "ocr_status": "TEXT_DETECTED" if text or phone_hits or url_hits or third_party_hits or result["qr_detected"] == "YES" else "CLEAN",
            "ocr_text": text[:1000],
            "ocr_tokens": "|".join(tokens[:40]),
            "phone_hits": "|".join(phone_hits),
            "url_hits": "|".join(url_hits),
            "third_party_hits": "|".join(third_party_hits),
        })
        return result
    except Exception as exc:
        result["ocr_status"] = "ERROR:" + type(exc).__name__
        return result


def product_verified(item, recovery):
    if str(recovery.get("product_verified", "")).upper() == "PASS":
        return "PASS_SOURCE_EXACT_SKU"
    if str(recovery.get("identity_evidence", "")).upper().startswith(("EXACT_SKU", "PRODUCT_NAME", "INDEX_ALT")):
        return "PASS_SOURCE_EXACT_SKU"
    if str(item.get("exact_variant", "")).lower() in ("yes", "true", "1"):
        return "PASS_BASELINE_VARIANT_EVIDENCE"
    return "NOT_ESTABLISHED"


def rights_state(item, auth):
    scope = str(auth.get("authorizationScope", ""))
    if scope.startswith("USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE"):
        return "PASS_SUPPLIER_SCOPE"
    return "NO_RIGHTS_REVIEW"


def qa_record(item, recovery, source, master, marketing, mask, ocr_info, auth, inherited=False):
    master_qa = strict_pixel_qa(master, mask) if master else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
    marketing_qa = strict_pixel_qa(marketing, "") if marketing else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
    source_ocr = ocr_scan(source, ocr_info)
    master_ocr = ocr_scan(master, ocr_info)
    marketing_ocr = ocr_scan(marketing, ocr_info, allow_marketing_hotline=True)
    technical = master_qa.get("technical_pass") == "PASS" and marketing_qa.get("technical_pass") == "PASS"
    text_clean = source_ocr.get("ocr_status") == "CLEAN" and master_ocr.get("ocr_status") == "CLEAN" and not master_ocr.get("qr_detected") == "YES"
    automated_visual = technical and text_clean
    verified = product_verified(item, recovery)
    rights = rights_state(item, auth)
    if inherited:
        status = "INHERITED_QA" if automated_visual else "MANUAL_REVIEW"
        action = "KEEP_EXISTING_SUCCESS"
    else:
        status = "CANDIDATE_READY_FOR_OWNER_REVIEW" if automated_visual and verified.startswith("PASS") else "MANUAL_REVIEW"
        action = "BACKGROUND_REMOVE_AND_OCR_QA"
    production_ready = "YES" if automated_visual and verified.startswith("PASS") and rights.startswith("PASS") and False else "NO"
    return {
        "sku": item.get("sku", ""), "product_name": item.get("product_name", ""), "category": item.get("category", ""), "subcategory": item.get("subcategory", ""), "source_group": item.get("source_group", ""),
        "baseline_status": item.get("status", ""), "recovery_status": recovery.get("status", ""), "status": status, "processing_action": action, "inherited": "YES" if inherited else "NO",
        "technical_pass": "PASS" if technical else "FAIL", "product_verified": verified, "automated_visual_pass": "PASS" if automated_visual else "MANUAL_REVIEW_REQUIRED", "rights_cleared": rights, "owner_approved": "NO", "production_ready": production_ready,
        "source_path": str(source or ""), "master_clean_path": str(master or ""), "marketing_watermark_path": str(marketing or ""), "mask_path": str(mask or ""),
        "source_provenance": recovery.get("source_provenance", item.get("source_provenance", "")), "source_url": recovery.get("source_url", item.get("source_url", "")), "rights_status": recovery.get("rights_status", item.get("rights_status", "UNVERIFIED")),
        "master_sha256": sha256_file(master) if master and Path(master).is_file() else "", "marketing_sha256": sha256_file(marketing) if marketing and Path(marketing).is_file() else "",
        "master_issues": master_qa.get("issues", ""), "marketing_issues": marketing_qa.get("issues", ""), "master_border_nonwhite_ratio": master_qa.get("border_nonwhite_ratio", ""), "mask_foreground_ratio": master_qa.get("foreground_ratio", ""),
        "source_ocr_status": source_ocr.get("ocr_status", ""), "source_ocr_text": source_ocr.get("ocr_text", ""), "source_phone_hits": source_ocr.get("phone_hits", ""), "source_url_hits": source_ocr.get("url_hits", ""), "source_third_party_hits": source_ocr.get("third_party_hits", ""), "source_qr_detected": source_ocr.get("qr_detected", ""),
        "master_ocr_status": master_ocr.get("ocr_status", ""), "master_ocr_text": master_ocr.get("ocr_text", ""), "master_third_party_hits": master_ocr.get("third_party_hits", ""), "marketing_ocr_status": marketing_ocr.get("ocr_status", ""), "error": "",
    }


def copy_candidate(source, destination):
    if not source or not Path(source).is_file():
        return None
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(str(source), str(destination))
    return destination


def contact_sheet(rows, destination, title):
    valid = [r for r in rows if r.get("master_clean_path") and Path(r["master_clean_path"]).is_file()]
    if not valid or Image is None:
        return False
    cols, cell_w, cell_h = 5, 260, 300
    sheet = Image.new("RGB", (cols * cell_w, ((len(valid) + cols - 1) // cols) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for idx, row in enumerate(valid):
        with Image.open(row["master_clean_path"]) as image:
            thumb = ImageOps.contain(image.convert("RGB"), (cell_w - 18, cell_h - 55))
        x = idx % cols * cell_w + (cell_w - thumb.width) // 2
        y = idx // cols * cell_h + 8
        sheet.paste(thumb, (x, y))
        label = "%s | %s" % (row.get("sku", ""), row.get("status", ""))
        draw.text((idx % cols * cell_w + 7, y + thumb.height + 8), label[:42], fill="black")
    destination.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(str(destination), format="JPEG", quality=92, optimize=True)
    return True


def before_after_sheet(rows, destination):
    valid = [r for r in rows if r.get("source_path") and r.get("master_clean_path") and Path(r["source_path"]).is_file() and Path(r["master_clean_path"]).is_file()]
    if not valid or Image is None:
        return False
    cols, cell_w, cell_h = 2, 620, 360
    sheet = Image.new("RGB", (cols * cell_w, ((len(valid) + cols - 1) // cols) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for idx, row in enumerate(valid):
        x0, y0 = idx % cols * cell_w, idx // cols * cell_h
        draw.text((x0 + 10, y0 + 8), "%s | BEFORE / AFTER" % row.get("sku", ""), fill="black")
        with Image.open(row["source_path"]) as image:
            before = ImageOps.contain(image.convert("RGB"), (285, 285))
        with Image.open(row["master_clean_path"]) as image:
            after = ImageOps.contain(image.convert("RGB"), (285, 285))
        sheet.paste(before, (x0 + 12 + (285 - before.width) // 2, y0 + 36))
        sheet.paste(after, (x0 + 315 + (285 - after.width) // 2, y0 + 36))
        draw.text((x0 + 12, y0 + 328), "SOURCE", fill="black")
        draw.text((x0 + 315, y0 + 328), "MASTER_CLEAN", fill="black")
    destination.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(str(destination), format="JPEG", quality=92, optimize=True)
    return True


def read_auth(path):
    if not path or not Path(path).is_file():
        return {}
    return {norm_code(row.get("sku")): row for row in read_csv(Path(path)) if norm_code(row.get("sku"))}


def load_primary(path):
    rows = [r for r in read_csv(path) if r.get("record_relation") == "PRIMARY_SKU_JOB"]
    out = {}
    for row in rows:
        out.setdefault(norm_code(row.get("sku")), row)
    values = list(out.values())
    values.sort(key=lambda row: (PRIORITY.get(row.get("category", ""), 99), int(row.get("record_index") or 0)))
    return out, values


def process(args):
    baseline = Path(args.baseline_root).resolve()
    recovery_root = Path(args.recovery_root).resolve()
    output = Path(args.output).resolve()
    for folder in ("00_CONFIG", "01_MANIFESTS", "02_OUTPUT_ASSETS", "03_OCR", "04_CONTACT_SHEETS", "05_BEFORE_AFTER", "06_REPORTS", "07_CHECKPOINTS", "08_EXCEPTIONS", "09_RUNTIME"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    primary, ordered = load_primary(baseline / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv")
    recovery_path = recovery_root / "01_MANIFESTS" / "RECOVERY_MANIFEST.csv"
    recovery = {norm_code(r.get("sku")): r for r in read_csv(recovery_path)} if recovery_path.is_file() else {}
    auth_path = REPO_ROOT / "WEB_IMG02_2_FINAL_CLEAN" / "IMAGE_AUTHORIZATION_REGISTER.csv"
    auth = read_auth(auth_path)
    checkpoint_path = output / "07_CHECKPOINTS" / "complete_engine_checkpoint.json"
    checkpoint = json.loads(checkpoint_path.read_text(encoding="utf-8")) if checkpoint_path.is_file() else {"version": 1, "created_at": now(), "jobs": {}, "completed": []}
    model = Path(args.model).resolve()
    segmenter = Segmenter(model)
    ocr_info = configure_ocr(Path(args.tesseract) if args.tesseract else None)
    master_root = output / "02_OUTPUT_ASSETS" / "MASTER_CLEAN"
    marketing_root = output / "02_OUTPUT_ASSETS" / "MARKETING_WATERMARK"
    mask_root = output / "02_OUTPUT_ASSETS" / "MASKS"
    start = max(0, int(args.start_index))
    selected = ordered[start:start + max(1, int(args.max_items))]
    created_now = 0
    for item in selected:
        sku = norm_code(item.get("sku"))
        if sku in checkpoint.get("jobs", {}) and checkpoint["jobs"][sku].get("status") not in ("PROCESSING", "FAILED"):
            continue
        checkpoint["jobs"][sku] = {"sku": sku, "status": "PROCESSING", "updated_at": now()}
        atomic_json(checkpoint_path, checkpoint)
        rec = recovery.get(sku, {})
        try:
            if item.get("status") == "SUCCESS":
                source = local_path(item.get("source_path"))
                master = local_path(item.get("master_clean_path"))
                marketing = local_path(item.get("marketing_watermark_path"))
                mask = local_path(item.get("mask_path"))
                record = qa_record(item, rec, source, master, marketing, mask, ocr_info, auth.get(sku, {}), inherited=True)
                record["status"] = "INHERITED_QA" if record["automated_visual_pass"] == "PASS" else "MANUAL_REVIEW"
                record["processing_action"] = "KEEP_EXISTING_SUCCESS"
            else:
                source = local_path(rec.get("source_path")) or local_path(item.get("source_path"))
                master = local_path(rec.get("master_clean_path"))
                marketing = local_path(rec.get("marketing_watermark_path"))
                mask = local_path(rec.get("mask_path"))
                if master and marketing:
                    record = qa_record(item, rec, source, master, marketing, mask, ocr_info, auth.get(sku, {}), inherited=False)
                    record["processing_action"] = "REUSE_R03B_CANDIDATE"
                elif source and segmenter.info.get("ready"):
                    mask_dest = mask_root / (safe_name(sku) + ".png")
                    master_dest = master_root / (safe_name(sku) + ".webp")
                    marketing_dest = marketing_root / (safe_name(sku) + ".webp")
                    segmenter.mask(source, mask_dest)
                    composite_mask(source, mask_dest, master_dest)
                    watermark(master_dest, marketing_dest)
                    created_now += 1
                    record = qa_record(item, rec, source, master_dest, marketing_dest, mask_dest, ocr_info, auth.get(sku, {}), inherited=False)
                else:
                    record = {"sku": sku, "product_name": item.get("product_name", ""), "category": item.get("category", ""), "subcategory": item.get("subcategory", ""), "source_group": item.get("source_group", ""), "baseline_status": item.get("status", ""), "recovery_status": rec.get("status", ""), "status": "BLOCKED", "processing_action": "SOURCE_OR_MODEL_BLOCKED", "inherited": "NO", "technical_pass": "FAIL", "product_verified": "NOT_ESTABLISHED", "automated_visual_pass": "MANUAL_REVIEW_REQUIRED", "rights_cleared": "NO_RIGHTS_REVIEW", "owner_approved": "NO", "production_ready": "NO", "source_path": str(source or ""), "master_clean_path": "", "marketing_watermark_path": "", "mask_path": "", "source_provenance": rec.get("source_provenance", item.get("source_provenance", "")), "source_url": rec.get("source_url", item.get("source_url", "")), "rights_status": rec.get("rights_status", item.get("rights_status", "UNVERIFIED")), "error": rec.get("error", "NO_SOURCE_OR_MODEL")}
            record["attempt"] = int(checkpoint["jobs"].get(sku, {}).get("attempt", 0)) + 1
            record["updated_at"] = now()
            checkpoint["jobs"][sku] = record
            checkpoint.setdefault("completed", []).append(sku)
            atomic_json(checkpoint_path, checkpoint)
        except Exception as exc:
            checkpoint["jobs"][sku] = {"sku": sku, "status": "FAILED", "baseline_status": item.get("status", ""), "error": type(exc).__name__ + ":" + str(exc)[:240], "updated_at": now()}
            atomic_json(checkpoint_path, checkpoint)
    records = [checkpoint["jobs"][sku] for sku in sorted(checkpoint.get("jobs", {}))]
    write_csv(output / "01_MANIFESTS" / "FULL_BACKLOG_STATUS.csv", records)
    write_csv(output / "03_OCR" / "OCR_REPORT.csv", [{k: r.get(k, "") for k in ("sku", "category", "status", "source_ocr_status", "source_ocr_text", "source_phone_hits", "source_url_hits", "source_third_party_hits", "source_qr_detected", "master_ocr_status", "master_ocr_text", "marketing_ocr_status")} for r in records])
    exceptions = [r for r in records if r.get("status") not in ("INHERITED_QA", "CANDIDATE_READY_FOR_OWNER_REVIEW")]
    write_csv(output / "08_EXCEPTIONS" / "EXCEPTION_QUEUE.csv", exceptions)
    categories = defaultdict(list)
    for record in records:
        categories[record.get("category", "UNKNOWN")].append(record)
    coverage = []
    for category, rows in sorted(categories.items()):
        coverage.append({"category": category, "total_sku": len(rows), "inherited_qa": sum(r.get("status") == "INHERITED_QA" for r in rows), "candidate_ready": sum(r.get("status") == "CANDIDATE_READY_FOR_OWNER_REVIEW" for r in rows), "manual_review": sum(r.get("status") == "MANUAL_REVIEW" for r in rows), "blocked": sum(r.get("status") == "BLOCKED" for r in rows), "failed": sum(r.get("status") == "FAILED" for r in rows), "technical_pass": sum(r.get("technical_pass") == "PASS" for r in rows), "product_verified": sum(str(r.get("product_verified", "")).startswith("PASS") for r in rows), "automated_visual_pass": sum(r.get("automated_visual_pass") == "PASS" for r in rows)})
    write_csv(output / "06_REPORTS" / "CATEGORY_COVERAGE_REPORT.csv", coverage)
    reconstruction = [{"sku": r.get("sku", ""), "category": r.get("category", ""), "status": "NOT_ATTEMPTED", "reason": "COMFYUI_CONTROLNET_OR_REFERENCE_GUIDED_MODEL_NOT_READY_IN_THIS_RUNTIME", "asset_type": "NOT_RECONSTRUCTED"} for r in records if r.get("status") in ("MANUAL_REVIEW", "BLOCKED", "FAILED")]
    write_csv(output / "06_REPORTS" / "RECONSTRUCTION_REPORT.csv", reconstruction)
    summary = {"productdb_rows": 3228, "unique_sku_jobs": len(primary), "processed_this_batch": len(selected), "new_images_created_this_run": sum(r.get("processing_action") == "BACKGROUND_REMOVE_AND_OCR_QA" for r in records), "reused_r03b_candidates": sum(r.get("processing_action") == "REUSE_R03B_CANDIDATE" for r in records), "inherited_success_qa": sum(r.get("processing_action") == "KEEP_EXISTING_SUCCESS" for r in records), "records_materialized": len(records), "status_counts": dict(Counter(r.get("status", "") for r in records)), "technical_pass": sum(r.get("technical_pass") == "PASS" for r in records), "product_verified": sum(str(r.get("product_verified", "")).startswith("PASS") for r in records), "automated_visual_pass": sum(r.get("automated_visual_pass") == "PASS" for r in records), "rights_cleared": sum(str(r.get("rights_cleared", "")).startswith("PASS") for r in records), "owner_approved": 0, "ocr": ocr_info, "segmenter": segmenter.info, "gpu_provider": os.environ.get("BA_ORT_PROVIDER", "CPUExecutionProvider"), "staging_only": True, "baseline_outputs_overwritten": False, "generated_at": now()}
    atomic_json(output / "06_REPORTS" / "ENGINE_RUNTIME_REPORT.json", {"ocr": ocr_info, "segmenter": segmenter.info, "provider_requested": os.environ.get("BA_ORT_PROVIDER", "CPUExecutionProvider"), "opencv": getattr(cv2, "__version__", "NOT_INSTALLED"), "paddleocr": "NOT_INSTALLED_NOT_REQUIRED_FOR_THIS_RUN", "comfyui": "NOT_READY_NOT_EXECUTED", "blender": "AVAILABLE_EXTERNAL_RUNTIME"})
    atomic_json(output / "06_REPORTS" / "COMPLETE_ENGINE_SUMMARY.json", summary)
    atomic_json(output / "15_ASSETDB_V4_1_COMPLETE.json", {"summary": summary, "records": records})
    (output / "06_REPORTS" / "ENGINE_RUNTIME_REPORT.md").write_text("# WEB-IMG03.3C Engine Runtime\n\n" + json.dumps(summary, ensure_ascii=False, indent=2) + "\n\nOCR was executed with Tesseract on source and output images when available. PaddleOCR and ComfyUI/ControlNet were not marked READY because they were not executed in this runtime.\n", encoding="utf-8")
    (output / "06_REPORTS" / "FULL_BACKLOG_STATUS.md").write_text("# WEB-IMG03.3C Full Backlog\n\n" + "\n".join("- **%s:** %s" % (k, v) for k, v in summary.items() if k not in ("ocr", "segmenter")) + "\n\nNo baseline output was overwritten. `INHERITED_QA` and `CANDIDATE_READY_FOR_OWNER_REVIEW` are not owner approval or production deployment.\n", encoding="utf-8")
    (output / "06_REPORTS" / "RESUME_COMMAND.md").write_text("$env:BA_ORT_PROVIDER='DmlExecutionProvider'\n$env:PYTHONPATH='<repo>\\.runtime\\recovery_directml;<repo>\\.runtime\\recovery_py311'\npython ENGINE\\complete_image_engine.py --baseline-root <baseline> --recovery-root <recovery> --output <output> --model <model> --tesseract 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe' --start-index <next-index> --max-items 100\n", encoding="utf-8")
    if args.finalize:
        for category, rows in categories.items():
            rows = sorted(rows, key=lambda r: norm_code(r.get("sku")))
            for index in range(0, len(rows), 30):
                contact_sheet(rows[index:index + 30], output / "04_CONTACT_SHEETS" / (safe_name(category) + "_%03d.jpg" % (index // 30 + 1)), category)
            review_rows = [r for r in rows if r.get("processing_action") in ("BACKGROUND_REMOVE_AND_OCR_QA", "REUSE_R03B_CANDIDATE") and r.get("source_path")]
            for index in range(0, len(review_rows), 30):
                before_after_sheet(review_rows[index:index + 30], output / "05_BEFORE_AFTER" / (safe_name(category) + "_%03d.jpg" % (index // 30 + 1)))
    atomic_json(output / "07_CHECKPOINTS" / "FINAL_COMPLETE_ENGINE_CHECKPOINT.json", checkpoint)
    return summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline-root", required=True, type=Path)
    parser.add_argument("--recovery-root", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--tesseract", default="C:\\Program Files\\Tesseract-OCR\\tesseract.exe")
    parser.add_argument("--start-index", type=int, default=0)
    parser.add_argument("--max-items", type=int, default=100)
    parser.add_argument("--finalize", action="store_true")
    args = parser.parse_args()
    print(json.dumps(process(args), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
