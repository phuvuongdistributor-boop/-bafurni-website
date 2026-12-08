"""Finalize a chunked WEB-IMG03.3 run without collapsing duplicate ProductDB rows."""
from __future__ import print_function

import csv
import json
import hashlib
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageOps
except Exception:
    Image = ImageDraw = ImageOps = None


def now():
    return datetime.now(timezone.utc).isoformat()


def write_json(path, value):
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


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def make_sheet(paths, destination):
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


def main():
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("--output", required=True, type=Path)
    args = ap.parse_args()
    root = args.output.resolve()
    inventory_path = root / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv"
    checkpoint_path = root / "07_CHECKPOINTS" / "checkpoint.json"
    rows = list(csv.DictReader(inventory_path.open("r", encoding="utf-8-sig", newline="")))
    checkpoint = json.loads(checkpoint_path.read_text(encoding="utf-8"))
    jobs = checkpoint.get("jobs", {})
    groups = defaultdict(list)
    for row in rows:
        groups[row.get("sku", "")].append(row)

    final_rows = []
    sku_recon = []
    primary_paths = []
    job_statuses = Counter()
    row_statuses = Counter()
    validation = []
    for sku, group in groups.items():
        job = jobs.get(sku, {})
        job_status = job.get("status", "PENDING")
        job_statuses[job_status] += 1
        result = job.get("result", {}) or {}
        output = result.get("output_path", "") if job_status == "SUCCESS" else ""
        marketing = result.get("marketing_path", "") if job_status == "SUCCESS" else ""
        mask = result.get("mask_path", "") if job_status == "SUCCESS" else ""
        output_ok = bool(output and Path(output).is_file())
        marketing_ok = bool(marketing and Path(marketing).is_file())
        validation.append({"sku": sku, "job_status": job_status, "output_exists": output_ok, "marketing_exists": marketing_ok, "master_sha256": sha256(Path(output)) if output_ok else "", "marketing_sha256": sha256(Path(marketing)) if marketing_ok else ""})
        if output_ok:
            primary_paths.append(output)
        for pos, row in enumerate(group):
            duplicate = pos > 0
            item = dict(row)
            item["record_relation"] = "DUPLICATE_PRODUCTDB_ROW" if duplicate else "PRIMARY_SKU_JOB"
            item["duplicate_product_row_count"] = len(group)
            item["primary_sku_job_status"] = job_status
            item["status"] = job_status
            item["qa_status"] = result.get("qa_status", "MANUAL_REVIEW" if job_status != "SUCCESS" else "PASS_TECHNICAL_GATE")
            item["master_clean_path"] = output
            item["marketing_watermark_path"] = marketing
            item["mask_path"] = mask
            if duplicate:
                item["route_reason"] = (item.get("route_reason", "") + " | DUPLICATE_PRODUCTDB_ROW; shared primary SKU job output, no second image job created.").strip(" |")
            final_rows.append(item)
            row_statuses[item["status"]] += 1
        sku_recon.append({"sku": sku, "product_row_count": len(group), "primary_record_index": group[0].get("record_index", ""), "route": group[0].get("route", ""), "job_status": job_status, "qa_status": result.get("qa_status", ""), "master_clean_path": output, "marketing_watermark_path": marketing, "duplicate_rows_share_primary_output": "YES" if len(group) > 1 else "NO"})

    final_rows.sort(key=lambda r: int(r.get("record_index") or 0))
    write_csv(inventory_path, final_rows)
    write_csv(root / "01_MANIFESTS" / "IMAGE_PROCESSING_MANIFEST.csv", final_rows)
    write_csv(root / "01_MANIFESTS" / "SKU_DUPLICATE_RECONCILIATION.csv", sku_recon)
    write_csv(root / "02_SOURCE_RECOVERY" / "IMAGE_SOURCE_RECOVERY.csv", [{k: r.get(k, "") for k in ("sku", "source_path", "source_url", "source_type", "source_provenance", "exact_variant", "status")} for r in final_rows])
    write_csv(root / "02_SOURCE_RECOVERY" / "IMAGE_AUTHORIZATION_REGISTER.csv", [{"sku": r.get("sku", ""), "source_path": r.get("source_path", ""), "source_url": r.get("source_url", ""), "source_provenance": r.get("source_provenance", ""), "rights_status": r.get("rights_status", ""), "authorization_scope": "USER_CONFIRMED_AUTHORIZATION only within confirmed supplier scope; no rights inferred from availability."} for r in final_rows])
    write_csv(root / "06_REPORTS" / "IMAGE_QUALITY_REPORT.csv", [{"sku": r.get("sku", ""), "record_index": r.get("record_index", ""), "record_relation": r.get("record_relation", ""), "route": r.get("route", ""), "status": r.get("status", ""), "qa_status": r.get("qa_status", ""), "master_clean": r.get("master_clean_path", ""), "marketing_watermark": r.get("marketing_watermark_path", ""), "prior_background": r.get("prior_background_status", ""), "prior_ocr": r.get("prior_ocr_text", "")} for r in final_rows])
    write_csv(root / "06_REPORTS" / "IMAGE_DUPLICATE_REPORT.csv", [{"sku": r.get("sku", ""), "record_index": r.get("record_index", ""), "record_relation": r.get("record_relation", ""), "duplicate_product_row_count": r.get("duplicate_product_row_count", ""), "primary_job_status": r.get("primary_sku_job_status", ""), "note": "ProductDB duplicate row retained; no separate image job or source merge performed."} for r in final_rows if r.get("record_relation") == "DUPLICATE_PRODUCTDB_ROW"])
    write_csv(root / "06_REPORTS" / "IMAGE_RECONSTRUCTION_REPORT.csv", [{"sku": r.get("sku", ""), "record_index": r.get("record_index", ""), "route": r.get("route", ""), "status": "NOT_ATTEMPTED", "reason": "No automatic AI/3D reconstruction executed; reconstruction remains manual-review only."} for r in final_rows])
    write_csv(root / "06_REPORTS" / "WEBP_OPTIMIZATION_REPORT.csv", validation)
    categories = defaultdict(list)
    for r in final_rows:
        categories[r.get("category", "UNKNOWN")].append(r)
    write_csv(root / "06_REPORTS" / "CATEGORY_COVERAGE_REPORT.csv", [{"category": cat, "product_rows": len(rs), "unique_sku": len(set(r.get("sku", "") for r in rs)), "success_rows": sum(1 for r in rs if r.get("status") == "SUCCESS"), "manual_review_rows": sum(1 for r in rs if r.get("status") == "MANUAL_REVIEW"), "blocked_rows": sum(1 for r in rs if r.get("status") == "BLOCKED"), "failed_rows": sum(1 for r in rs if r.get("status") == "FAILED")} for cat, rs in sorted(categories.items())])
    exceptions = []
    for r in final_rows:
        if r.get("status") != "SUCCESS":
            exceptions.append({"sku": r.get("sku", ""), "record_index": r.get("record_index", ""), "record_relation": r.get("record_relation", ""), "route": r.get("route", ""), "status": r.get("status", ""), "reason": r.get("route_reason", ""), "source_path": r.get("source_path", ""), "source_url": r.get("source_url", "")})
    write_csv(root / "06_REPORTS" / "EXCEPTION_QUEUE.csv", exceptions)

    successful_unique = sum(1 for v in validation if v["job_status"] == "SUCCESS" and v["output_exists"] and v["marketing_exists"])
    summary = {
        "generated_at": now(),
        "productdb_rows": len(final_rows),
        "unique_sku_jobs": len(groups),
        "duplicate_productdb_rows": sum(1 for r in final_rows if r.get("record_relation") == "DUPLICATE_PRODUCTDB_ROW"),
        "unique_job_statuses": dict(job_statuses),
        "row_materialization_statuses": dict(row_statuses),
        "successful_unique_outputs_with_two_files": successful_unique,
        "model_runtime": json.loads((root / "06_REPORTS" / "MODEL_RUNTIME_AUDIT.json").read_text(encoding="utf-8")) if (root / "06_REPORTS" / "MODEL_RUNTIME_AUDIT.json").is_file() else {},
        "reconstruction": "NOT_ATTEMPTED / MANUAL_REVIEW only",
        "golden_reference": "Owner-approved LK48-KD style reference retained for visual policy only; never imposed as other SKU geometry.",
        "scope": ["STAGING_ONLY", "no ProductDB write", "no website runtime write", "no production mapping", "no deploy", "no paid API"],
    }
    write_json(root / "06_REPORTS" / "ASSETDB_V4_1.json", {"schema": "ASSETDB_V4.1", "summary": summary, "assets": final_rows})
    write_json(root / "07_CHECKPOINTS" / "CHECKPOINT_FINAL.json", {"generated_at": now(), "source_checkpoint": checkpoint, "summary": summary, "resume_safe": True, "pending_unique_jobs": sum(1 for s in job_statuses if s == "PENDING")})
    (root / "07_CHECKPOINTS" / "RESUME_COMMAND_FINAL.txt").write_text("Resume unique SKU jobs with the chunk loop from start-index 0 in increments of 200; duplicate ProductDB rows share the primary SKU job and are not reprocessed.\n", encoding="utf-8")
    (root / "06_REPORTS" / "EXECUTIVE_SUMMARY.md").write_text(
        "# WEB-IMG03.3 Executive Summary\n\n" +
        "- ProductDB rows inventoried: **%s**\n" % len(final_rows) +
        "- Unique SKU jobs: **%s**\n" % len(groups) +
        "- Duplicate ProductDB rows retained: **%s**\n" % summary["duplicate_productdb_rows"] +
        "- Unique job statuses: `%s`\n" % json.dumps(dict(job_statuses), ensure_ascii=False) +
        "- Row materialization statuses: `%s`\n" % json.dumps(dict(row_statuses), ensure_ascii=False) +
        "- Successful unique jobs with MASTER_CLEAN and MARKETING_WATERMARK: **%s**\n" % successful_unique +
        "- Reconstruction: **NOT_ATTEMPTED / MANUAL_REVIEW only**; no synthetic product geometry created.\n" +
        "- MISSING_IMAGE and FAILED items remain in EXCEPTION_QUEUE.csv.\n" +
        "- No ProductDB, website runtime, production mapping, deploy, or main merge was performed.\n",
        encoding="utf-8",
    )
    make_sheet(primary_paths[:300], root / "05_CONTACT_SHEETS" / "ALL_MASTER_CLEAN_FIRST_300_FINAL.jpg")
    marketing_paths = [r.get("marketing_watermark_path", "") for r in final_rows if r.get("record_relation") == "PRIMARY_SKU_JOB" and r.get("marketing_watermark_path")]
    make_sheet(marketing_paths[:300], root / "05_CONTACT_SHEETS" / "ALL_MARKETING_WATERMARK_FIRST_300_FINAL.jpg")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
