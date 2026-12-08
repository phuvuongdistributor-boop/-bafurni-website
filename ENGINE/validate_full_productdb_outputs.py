"""Technical QA for finalized WEB-IMG03.3 staging outputs."""
from __future__ import print_function

import csv
import hashlib
import json
from collections import Counter, defaultdict
from pathlib import Path

try:
    import numpy as np
    from PIL import Image
except Exception:
    np = None
    Image = None


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("--output", required=True, type=Path)
    args = ap.parse_args()
    root = args.output.resolve()
    rows = list(csv.DictReader((root / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv").open("r", encoding="utf-8-sig", newline="")))
    primary = [r for r in rows if r.get("record_relation") == "PRIMARY_SKU_JOB"]
    checks = []
    for r in primary:
        if r.get("status") != "SUCCESS":
            continue
        master = Path(r.get("master_clean_path", ""))
        marketing = Path(r.get("marketing_watermark_path", ""))
        issues = []
        stats = {}
        for label, path in (("MASTER_CLEAN", master), ("MARKETING_WATERMARK", marketing)):
            if not path.is_file():
                issues.append(label + "_MISSING")
                continue
            try:
                with Image.open(str(path)) as im:
                    im.load()
                    if im.width != im.height:
                        issues.append(label + "_NON_SQUARE")
                    if im.format != "WEBP":
                        issues.append(label + "_NOT_WEBP")
                    sample = im.convert("RGB").resize((64, 64))
                    arr = np.asarray(sample, dtype=np.uint8)
                    border = np.concatenate([arr[0], arr[-1], arr[:, 0], arr[:, -1]], axis=0)
                    stats[label + "_width"] = im.width
                    stats[label + "_height"] = im.height
                    stats[label + "_white_border_ratio"] = round(float(np.all(border >= 248, axis=1).mean()), 6)
                    stats[label + "_bytes"] = path.stat().st_size
                    stats[label + "_sha256"] = sha256(path)
            except Exception as exc:
                issues.append(label + "_OPEN_ERROR_" + type(exc).__name__)
        checks.append({"sku": r.get("sku", ""), "status": "PASS" if not issues else "FAIL", "issues": "|".join(issues), **stats})
    pass_count = sum(1 for r in checks if r["status"] == "PASS")
    fail_count = len(checks) - pass_count
    route_counts = Counter(r.get("route", "") for r in rows)
    job_statuses = Counter(r.get("status", "") for r in primary)
    row_statuses = Counter(r.get("status", "") for r in rows)
    unique_skus = len(set(r.get("sku", "") for r in rows))
    pending_rows = sum(1 for r in rows if r.get("status") == "PENDING")
    qa = {
        "productdb_rows": len(rows),
        "unique_sku_jobs": unique_skus,
        "duplicate_rows": len(rows) - unique_skus,
        "primary_output_checks": len(checks),
        "primary_output_pass": pass_count,
        "primary_output_fail": fail_count,
        "pending_rows": pending_rows,
        "route_counts": dict(route_counts),
        "unique_job_statuses": dict(job_statuses),
        "row_materialization_statuses": dict(row_statuses),
        "gate": "PASS_TECHNICAL_OUTPUTS_ONLY" if fail_count == 0 and pending_rows == 0 else "FAIL_TECHNICAL_OUTPUTS",
        "not_a_visual_owner_approval": True,
    }
    (root / "07_CHECKPOINTS" / "FINAL_TECHNICAL_QA.json").write_text(json.dumps(qa, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with (root / "06_REPORTS" / "FINAL_TECHNICAL_QA.csv").open("w", newline="", encoding="utf-8") as fh:
        fields = list(checks[0].keys()) if checks else ["sku", "status", "issues"]
        writer = csv.DictWriter(fh, fieldnames=fields)
        writer.writeheader()
        writer.writerows(checks)
    (root / "06_REPORTS" / "WEB_IMG03_3_QA.md").write_text(
        "# WEB-IMG03.3 QA\n\n" +
        "- ProductDB rows: **%s**\n" % len(rows) +
        "- Unique SKU jobs: **%s**\n" % unique_skus +
        "- Duplicate rows retained: **%s**\n" % (len(rows) - unique_skus) +
        "- MASTER_CLEAN + MARKETING_WATERMARK technical checks: **%s PASS / %s FAIL**\n" % (pass_count, fail_count) +
        "- Pending rows after duplicate materialization: **%s**\n" % pending_rows +
        "- Gate: **%s**\n" % qa["gate"] +
        "- This gate verifies files and technical properties only; it is not owner visual approval.\n" +
        "- Manual review, blocked missing-image and reconstruction queues remain open.\n",
        encoding="utf-8",
    )
    print(json.dumps(qa, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
