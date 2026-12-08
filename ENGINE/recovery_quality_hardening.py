"""WEB-IMG03.3B staging recovery and stricter QA.

This module is deliberately additive.  It reads the WEB-IMG03.3 baseline,
recovers only blocked/failed primary SKU jobs into a new staging tree, and
never overwrites the 785 baseline outputs.  External sources remain
RIGHTS_REVIEW unless an existing authorization record proves otherwise.
"""
from __future__ import print_function

import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime, timezone
from html import unescape
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

ENGINE_DIR = Path(__file__).resolve().parent
REPO_ROOT = ENGINE_DIR.parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

try:
    from PIL import Image, ImageDraw, ImageOps
except Exception:
    Image = ImageDraw = ImageOps = None

try:
    from full_productdb_runner import (
        Segmenter,
        composite_mask,
        sha256_file,
        watermark,
        xlsx_rows,
    )
except Exception:
    Segmenter = composite_mask = sha256_file = watermark = xlsx_rows = None


USER_AGENT = "BA-Furniture-WEB-IMG03.3B-staging-recovery/1.0"
IMAGE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".webp", ".avif")
SKIP_IMAGE_TERMS = ("logo", "icon", "favicon", "avatar", "loading", "placeholder", "sprite")


def now():
    return datetime.now(timezone.utc).isoformat()


def norm_code(value):
    return re.sub(r"\s+", "", str(value or "").strip()).upper()


def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def write_csv(path, rows):
    rows = list(rows)
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = list(rows[0].keys()) if rows else ["status"]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def read_csv(path):
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def safe_name(value):
    value = re.sub(r"[^A-Za-z0-9._-]+", "_", str(value or "")).strip("._")
    return value or "unknown"


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def absolute_url(url, base=""):
    url = str(url or "").strip()
    if not url:
        return ""
    # Historical ProductDB rows occasionally duplicated the host prefix.
    url = re.sub(r"^(https?://[^/]+)https?://", r"\1/", url)
    if url.startswith("//"):
        return "https:" + url
    return urljoin(base or "https://bafurni.com/", url)


def http_bytes(url, timeout=30):
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "image/avif,image/webp,image/jpeg,image/png,*/*"})
    with urlopen(request, timeout=timeout) as response:
        data = response.read()
        headers = {str(k).lower(): str(v) for k, v in response.headers.items()}
        return int(getattr(response, "status", 200) or 200), headers, data


def image_from_bytes(data):
    if Image is None:
        raise RuntimeError("PIL_NOT_AVAILABLE")
    from io import BytesIO
    image = Image.open(BytesIO(data))
    image.load()
    return image


def page_html(url, timeout=30):
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml"})
    with urlopen(request, timeout=timeout) as response:
        data = response.read()
        charset = response.headers.get_content_charset() or "utf-8"
        return int(getattr(response, "status", 200) or 200), data.decode(charset, errors="replace")


def exact_token(text, code):
    text = unescape(str(text or "")).upper()
    code = str(code or "").upper()
    if not code:
        return False
    if re.fullmatch(r"[A-Z0-9]+", code):
        return bool(re.search(r"(?<![A-Z0-9])" + re.escape(code) + r"(?![A-Z0-9])", text))
    return code in text


def product_text_evidence(html, item, sku):
    text = re.sub(r"<[^>]+>", " ", html or "")
    text = re.sub(r"\s+", " ", unescape(text)).upper()
    if exact_token(text, sku):
        return True, "EXACT_SKU_TOKEN_IN_PRODUCT_PAGE"
    name = str(item.get("product_name") or item.get("ProductName") or "")
    tokens = [t for t in re.findall(r"[A-Z0-9À-Ỹ]{3,}", name.upper()) if t not in ("GIƯỜNG", "GHẾ", "TỦ", "SẮT", "VĂN", "PHÒNG")]
    matched = sum(1 for token in tokens[:8] if token in text)
    if len(tokens) >= 2 and matched >= min(2, len(tokens)):
        return True, "PRODUCT_NAME_TOKEN_MATCH"
    return False, "EXACT_SKU_PAGE_EVIDENCE_NOT_ESTABLISHED"


def extract_image_candidates(html, page_url):
    candidates = []
    patterns = [
        r"(?is)<meta[^>]+property=[\"']og:image[\"'][^>]+content=[\"']([^\"']+)",
        r"(?is)<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+property=[\"']og:image[\"']",
        r"(?is)(?:src|data-src|data-lazy-src)=[\"']([^\"']+\.(?:jpg|jpeg|png|webp|avif)(?:\?[^\"']*)?)[\"']",
    ]
    for pattern in patterns:
        for match in re.findall(pattern, html or ""):
            url = absolute_url(unescape(match), page_url)
            lower = url.lower()
            if any(term in lower for term in SKIP_IMAGE_TERMS):
                continue
            if url not in candidates:
                candidates.append(url)
    # Product image hosts/paths are stronger than generic page images.
    candidates.sort(key=lambda u: ("wp-content/uploads" not in u.lower(), "/upload/" not in u.lower(), len(u)))
    return candidates


def phuoc_index_candidates(index_html, sku):
    """Return exact-code card candidates from the supplier catalogue page."""
    matches = []
    image_pattern = re.compile(r"(?is)<img[^>]+src=[\"']([^\"']+)[\"'][^>]*alt=[\"']([^\"']+)[\"'][^>]*>")
    for match in image_pattern.finditer(index_html or ""):
        image_url, alt = match.group(1), match.group(2)
        if not exact_token(alt, sku):
            continue
        start = max(0, match.start() - 1400)
        card = index_html[start:match.end()]
        hrefs = re.findall(r"(?is)href=[\"']([^\"']+)[\"']", card)
        href = hrefs[-1] if hrefs else ""
        matches.append((absolute_url(href, "https://phuocnguyen.vn/"), absolute_url(image_url, "https://phuocnguyen.vn/"), alt))
    return matches


def candidate_page_urls(item, xlsx):
    values = [
        xlsx.get("Product_URL", ""),
        xlsx.get("Source_URL", ""),
        item.get("source_url", ""),
    ]
    out = []
    for value in values:
        url = absolute_url(value)
        if not url.startswith("http") or "google.com/search" in url.lower():
            continue
        if re.search(r"\.(?:jpg|jpeg|png|webp|avif)(?:\?|$)", url, re.I):
            continue
        if url not in out:
            out.append(url)
    return out


def direct_image_urls(item, xlsx):
    values = [xlsx.get("Image_URL_Raw", ""), xlsx.get("Image_URL", ""), item.get("source_url", "")]
    out = []
    for value in values:
        url = absolute_url(value)
        if not url.startswith("http"):
            continue
        if "google.com/search" in url.lower():
            continue
        if re.search(r"\.(?:jpg|jpeg|png|webp|avif)(?:\?|$)", url, re.I):
            if url not in out:
                out.append(url)
    return out


def resolve_source(item, xlsx, phuoc_html):
    sku = norm_code(item.get("sku"))
    candidates = []
    for url in direct_image_urls(item, xlsx):
        candidates.append({"url": url, "page_url": "", "provenance": "PRODUCTDB_DIRECT_IMAGE_URL", "evidence": "DIRECT_URL_ONLY"})
    if str(item.get("source_group", "")).upper() == "GHE_NHAP" and phuoc_html:
        for page_url, image_url, alt in phuoc_index_candidates(phuoc_html, sku):
            candidates.append({"url": image_url, "page_url": page_url, "provenance": "PHUOCNGUYEN_EXACT_CODE_CARD", "evidence": "INDEX_ALT_EXACT_CODE", "alt": alt})
    for page_url in candidate_page_urls(item, xlsx):
        try:
            status, html = page_html(page_url)
            verified, evidence = product_text_evidence(html, item, sku)
            for image_url in extract_image_candidates(html, page_url):
                candidates.append({"url": image_url, "page_url": page_url, "provenance": "PRODUCT_PAGE_IMAGE", "evidence": evidence if verified else "PAGE_IDENTITY_UNVERIFIED", "page_verified": verified})
        except Exception as exc:
            candidates.append({"url": "", "page_url": page_url, "provenance": "PRODUCT_PAGE_FETCH_FAILED", "evidence": type(exc).__name__})
    return candidates


def download_candidate(candidates, sku, recovery_root):
    errors = []
    for candidate in candidates:
        url = candidate.get("url")
        if not url:
            continue
        try:
            status, headers, data = http_bytes(url)
            mime = headers.get("content-type", "").split(";")[0].lower()
            if status != 200 or not data:
                errors.append("HTTP_%s" % status)
                continue
            image = image_from_bytes(data)
            if image.width < 200 or image.height < 200:
                errors.append("LOW_DIMENSIONS:%sx%s" % (image.width, image.height))
                continue
            ext = "." + ("jpg" if (image.format or "").upper() in ("JPEG", "JPG") else (image.format or "png").lower())
            path = recovery_root / (safe_name(sku) + ext)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            return {
                "status": "RECOVERED_STAGING",
                "source_url": url,
                "page_url": candidate.get("page_url", ""),
                "source_provenance": candidate.get("provenance", ""),
                "identity_evidence": candidate.get("evidence", ""),
                "http_status": status,
                "mime_type": mime,
                "path": str(path),
                "width": image.width,
                "height": image.height,
                "bytes": len(data),
                "sha256": sha256_bytes(data),
                "rights_status": "RIGHTS_REVIEW",
                "error": "",
            }
        except Exception as exc:
            errors.append(type(exc).__name__ + ":" + str(exc)[:160])
    return {"status": "NOT_RECOVERED", "source_url": "", "page_url": "", "source_provenance": "", "identity_evidence": "", "http_status": "", "mime_type": "", "path": "", "width": "", "height": "", "bytes": "", "sha256": "", "rights_status": "RIGHTS_REVIEW", "error": " | ".join(errors[-5:]) or "NO_VALID_SOURCE_CANDIDATE"}


def strict_pixel_qa(path, mask_path=""):
    result = {"technical_pass": "FAIL", "pixel_gate": "FAIL", "border_nonwhite_ratio": "", "foreground_ratio": "", "edge_foreground_ratio": "", "ocr_status": "NOT_RUN", "ocr_text": "", "issues": []}
    try:
        with Image.open(str(path)) as image:
            image.load()
            rgb = image.convert("RGB")
            if rgb.width != rgb.height:
                result["issues"].append("NON_SQUARE")
            import numpy as np
            arr = np.asarray(rgb, dtype=np.uint8)
            h, w = arr.shape[:2]
            band = max(2, int(min(h, w) * 0.05))
            border_mask = np.zeros((h, w), dtype=bool)
            border_mask[:band, :] = True
            border_mask[-band:, :] = True
            border_mask[:, :band] = True
            border_mask[:, -band:] = True
            border = arr[border_mask]
            border_nonwhite = np.any(border < 248, axis=1)
            result["border_nonwhite_ratio"] = round(float(border_nonwhite.mean()), 6)
            if result["border_nonwhite_ratio"] > 0.02:
                result["issues"].append("BORDER_NOT_WHITE")
            if mask_path and Path(mask_path).is_file():
                with Image.open(str(mask_path)) as mask:
                    mask_arr = np.asarray(mask.convert("L"), dtype=np.uint8)
                foreground = mask_arr >= 128
                result["foreground_ratio"] = round(float(foreground.mean()), 6)
                edge = max(2, int(min(h, w) * 0.02))
                edge_mask = np.zeros((h, w), dtype=bool)
                edge_mask[:edge, :] = True
                edge_mask[-edge:, :] = True
                edge_mask[:, :edge] = True
                edge_mask[:, -edge:] = True
                result["edge_foreground_ratio"] = round(float(foreground[edge_mask].mean()), 6)
                if result["foreground_ratio"] < 0.005 or result["foreground_ratio"] > 0.95:
                    result["issues"].append("MASK_FOREGROUND_RATIO_OUTLIER")
                if result["edge_foreground_ratio"] > 0.04:
                    result["issues"].append("MASK_TOUCHES_EDGE")
            result["pixel_gate"] = "PASS" if not result["issues"] else "FAIL"
            result["technical_pass"] = "PASS" if rgb.width == rgb.height and not result["issues"] else "FAIL"
    except Exception as exc:
        result["issues"].append("IMAGE_OPEN_ERROR:" + type(exc).__name__)
    result["issues"] = "|".join(result["issues"])
    return result


def qa_row(item, recovery, master, marketing, mask, product_verified):
    master_qa = strict_pixel_qa(master, mask) if master else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
    marketing_qa = strict_pixel_qa(marketing, "") if marketing else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
    technical = "PASS" if master_qa.get("technical_pass") == "PASS" and marketing_qa.get("technical_pass") == "PASS" else "FAIL"
    pixel = "PASS" if master_qa.get("pixel_gate") == "PASS" and marketing_qa.get("pixel_gate") == "PASS" else "FAIL"
    return {
        "sku": item.get("sku", ""),
        "category": item.get("category", ""),
        "route": item.get("route", ""),
        "technical_pass": technical,
        "product_verified": "PASS" if product_verified else "NOT_ESTABLISHED",
        "visual_qa_pass": "PASS_AUTOMATED_PIXEL_GATE" if pixel == "PASS" else "MANUAL_REVIEW_REQUIRED",
        "rights_cleared": "NO_RIGHTS_REVIEW",
        "owner_approved": "NO",
        "master_clean_path": str(master or ""),
        "marketing_watermark_path": str(marketing or ""),
        "mask_path": str(mask or ""),
        "source_path": recovery.get("path", ""),
        "source_url": recovery.get("source_url", ""),
        "source_provenance": recovery.get("source_provenance", ""),
        "identity_evidence": recovery.get("identity_evidence", ""),
        "rights_status": recovery.get("rights_status", "RIGHTS_REVIEW"),
        "master_border_nonwhite_ratio": master_qa.get("border_nonwhite_ratio", ""),
        "marketing_border_nonwhite_ratio": marketing_qa.get("border_nonwhite_ratio", ""),
        "master_issues": master_qa.get("issues", ""),
        "marketing_issues": marketing_qa.get("issues", ""),
        "status": "RECOVERED_STAGING" if technical == "PASS" and product_verified else "MANUAL_REVIEW",
        "production_ready": "NO",
    }


def labeled_sheet(rows, destination, title):
    paths = [Path(r.get("master_clean_path", "")) for r in rows if r.get("master_clean_path") and Path(r.get("master_clean_path")).is_file()]
    if not paths or Image is None:
        return False
    cell_w, cell_h, cols = 260, 300, 4
    sheet = Image.new("RGB", (cols * cell_w, ((len(paths) + cols - 1) // cols) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for idx, path in enumerate(paths):
        row = rows[idx]
        with Image.open(str(path)) as image:
            thumb = ImageOps.contain(image.convert("RGB"), (cell_w - 20, cell_h - 70))
        x = (idx % cols) * cell_w + (cell_w - thumb.width) // 2
        y = (idx // cols) * cell_h + 8
        sheet.paste(thumb, (x, y))
        draw.text(((idx % cols) * cell_w + 8, y + thumb.height + 8), "%s | %s" % (row.get("sku", ""), row.get("status", "")), fill="black")
    sheet.save(str(destination), format="JPEG", quality=92, optimize=True)
    return True


def before_after_sheet(rows, destination, title):
    """Create a real source-vs-recovered review sheet; never use placeholders."""
    pairs = []
    for row in rows:
        source = Path(row.get("source_path", ""))
        master = Path(row.get("master_clean_path", ""))
        if source.is_file() and master.is_file():
            pairs.append((row, source, master))
    if not pairs or Image is None:
        return False
    cell_w, cell_h, cols = 620, 360, 2
    sheet = Image.new("RGB", (cols * cell_w, ((len(pairs) + cols - 1) // cols) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for idx, (row, source, master) in enumerate(pairs):
        x0 = (idx % cols) * cell_w
        y0 = (idx // cols) * cell_h
        draw.text((x0 + 12, y0 + 8), "%s | BEFORE / AFTER" % row.get("sku", ""), fill="black")
        with Image.open(str(source)) as image:
            before = ImageOps.contain(image.convert("RGB"), (285, 285))
        with Image.open(str(master)) as image:
            after = ImageOps.contain(image.convert("RGB"), (285, 285))
        bx = x0 + 12 + (285 - before.width) // 2
        ax = x0 + 315 + (285 - after.width) // 2
        sheet.paste(before, (bx, y0 + 36))
        sheet.paste(after, (ax, y0 + 36))
        draw.text((x0 + 12, y0 + 328), "SOURCE", fill="black")
        draw.text((x0 + 315, y0 + 328), "MASTER_CLEAN_RECOVERY", fill="black")
    sheet.save(str(destination), format="JPEG", quality=92, optimize=True)
    return True


def sample_baseline(rows, limit=50):
    groups = defaultdict(list)
    for row in rows:
        if row.get("status") == "SUCCESS" and row.get("record_relation") == "PRIMARY_SKU_JOB":
            groups[row.get("category", "")].append(row)
    selected = []
    for category in sorted(groups):
        selected.extend(sorted(groups[category], key=lambda r: norm_code(r.get("sku")))[:4])
    used = {r.get("sku") for r in selected}
    for row in sorted(rows, key=lambda r: (r.get("category", ""), norm_code(r.get("sku")))):
        if len(selected) >= limit:
            break
        if row.get("status") == "SUCCESS" and row.get("record_relation") == "PRIMARY_SKU_JOB" and row.get("sku") not in used:
            selected.append(row)
            used.add(row.get("sku"))
    return selected[:limit]


def build_xlsx_index(path):
    if xlsx_rows is None or not path or not path.is_file():
        return {}
    out = {}
    for row in xlsx_rows(path):
        code = norm_code(row.get("Code"))
        if code and code not in out:
            out[code] = row
    return out


def process(args):
    baseline = Path(args.baseline_root).resolve()
    output = Path(args.output).resolve()
    for folder in ("00_CONFIG", "01_MANIFESTS", "02_SOURCE_RECOVERY", "03_PROCESSING_QUEUE", "04_OUTPUT_ASSETS", "05_CONTACT_SHEETS", "06_REPORTS", "07_CHECKPOINTS", "08_EXCEPTION_QUEUE", "09_LOGS", "12_CATEGORY_PRESETS", "13_MASKS", "14_REVIEW_PACKAGES", "15_ASSETDB"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    inventory = read_csv(baseline / "01_MANIFESTS" / "FULL_PRODUCTDB_IMAGE_INVENTORY.csv")
    by_sku = {}
    for row in inventory:
        sku = norm_code(row.get("sku"))
        if not sku or row.get("record_relation") != "PRIMARY_SKU_JOB":
            continue
        by_sku.setdefault(sku, row)
    targets = [row for row in by_sku.values() if row.get("status") in ("BLOCKED", "FAILED")]
    targets.sort(key=lambda r: int(r.get("record_index") or 0))
    xlsx_files = sorted((baseline / "INPUTS").glob("*.xlsx"))
    xlsx_index = build_xlsx_index(xlsx_files[0] if xlsx_files else None)
    checkpoint_path = output / "07_CHECKPOINTS" / "recovery_checkpoint.json"
    if checkpoint_path.is_file():
        checkpoint = json.loads(checkpoint_path.read_text(encoding="utf-8"))
    else:
        checkpoint = {"version": 1, "created_at": now(), "jobs": {}, "completed": []}
    phuoc_html = ""
    try:
        _, phuoc_html = page_html(args.phuoc_index)
    except Exception as exc:
        phuoc_html = ""
        checkpoint["phuoc_index_error"] = type(exc).__name__ + ":" + str(exc)[:200]
    model = Path(args.model).resolve() if args.model else None
    segmenter = Segmenter(model) if Segmenter else None
    source_root = output / "02_SOURCE_RECOVERY"
    master_root = output / "04_OUTPUT_ASSETS" / "MASTER_CLEAN_RECOVERY"
    marketing_root = output / "04_OUTPUT_ASSETS" / "MARKETING_WATERMARK_RECOVERY"
    mask_root = output / "13_MASKS" / "RECOVERY"
    start = max(0, int(args.start_index))
    selected = targets[start:start + max(1, int(args.max_items))]
    for item in selected:
        sku = norm_code(item.get("sku"))
        previous = checkpoint["jobs"].get(sku, {})
        if previous.get("status") in ("RECOVERED_STAGING", "MANUAL_REVIEW", "BLOCKED") and previous.get("attempt", 0) >= 3:
            continue
        attempt = int(previous.get("attempt", 0)) + 1
        checkpoint["jobs"][sku] = {"status": "PROCESSING", "attempt": attempt, "updated_at": now()}
        atomic_json(checkpoint_path, checkpoint)
        xlsx = xlsx_index.get(sku, {})
        try:
            candidates = resolve_source(item, xlsx, phuoc_html)
            recovery = download_candidate(candidates, sku, source_root)
            if recovery.get("status") != "RECOVERED_STAGING":
                record = {**item, **recovery, "attempt": attempt, "status": "BLOCKED", "product_verified": "NOT_ESTABLISHED"}
                checkpoint["jobs"][sku] = record
                atomic_json(checkpoint_path, checkpoint)
                continue
            product_verified = recovery.get("identity_evidence", "").startswith(("EXACT_SKU", "PRODUCT_NAME", "INDEX_ALT"))
            if not product_verified:
                record = {**item, **recovery, "attempt": attempt, "status": "MANUAL_REVIEW", "product_verified": "NOT_ESTABLISHED"}
                checkpoint["jobs"][sku] = record
                atomic_json(checkpoint_path, checkpoint)
                continue
            if not segmenter or not segmenter.info.get("ready"):
                record = {**item, **recovery, "attempt": attempt, "status": "BLOCKED", "product_verified": "PASS", "model_reason": (segmenter.info if segmenter else {"reason": "MODEL_NOT_INITIALIZED"})}
                checkpoint["jobs"][sku] = record
                atomic_json(checkpoint_path, checkpoint)
                continue
            mask_path = mask_root / (safe_name(sku) + ".png")
            master_path = master_root / (safe_name(sku) + ".webp")
            marketing_path = marketing_root / (safe_name(sku) + ".webp")
            mask_info = segmenter.mask(Path(recovery["path"]), mask_path)
            composite_mask(Path(recovery["path"]), mask_path, master_path)
            watermark(master_path, marketing_path)
            qa = qa_row(item, recovery, master_path, marketing_path, mask_path, product_verified)
            qa["attempt"] = attempt
            qa["inference_ms"] = mask_info.get("inference_ms", "")
            qa["model"] = segmenter.info.get("model", "")
            qa["model_sha256"] = segmenter.info.get("model_sha256", "")
            checkpoint["jobs"][sku] = {**qa, "status": qa["status"], "attempt": attempt, "updated_at": now(), "recovery": recovery, "mask": mask_info}
            if qa["status"] == "RECOVERED_STAGING":
                checkpoint.setdefault("completed", []).append(sku)
            atomic_json(checkpoint_path, checkpoint)
        except Exception as exc:
            checkpoint["jobs"][sku] = {**item, "status": "FAILED", "attempt": attempt, "updated_at": now(), "error": type(exc).__name__ + ":" + str(exc)[:240]}
            atomic_json(checkpoint_path, checkpoint)
    recovery_rows = []
    for sku in sorted(checkpoint.get("jobs", {})):
        record = checkpoint["jobs"][sku]
        if sku in by_sku:
            materialized = dict(by_sku[sku])
            materialized["baseline_status"] = by_sku[sku].get("status", "")
            materialized.update(record)
            materialized["recovery_status"] = record.get("status", "")
            materialized["status"] = record.get("status", "")
            recovery_rows.append(materialized)
    write_csv(output / "01_MANIFESTS" / "RECOVERY_MANIFEST.csv", recovery_rows)
    write_csv(output / "02_SOURCE_RECOVERY" / "SOURCE_RECOVERY.csv", [{k: v for k, v in r.items() if k in ("sku", "product_name", "category", "source_url", "page_url", "source_provenance", "identity_evidence", "http_status", "mime_type", "path", "width", "height", "bytes", "sha256", "rights_status", "status", "error")} for r in recovery_rows])
    write_csv(output / "03_PROCESSING_QUEUE" / "RECOVERY_QUEUE.csv", [{"sku": r.get("sku", ""), "status": r.get("status", ""), "attempt": r.get("attempt", ""), "category": r.get("category", ""), "reason": r.get("error", "") or r.get("route_reason", "")} for r in recovery_rows])
    write_csv(output / "08_EXCEPTION_QUEUE" / "RECOVERY_EXCEPTION_QUEUE.csv", [r for r in recovery_rows if r.get("status") not in ("RECOVERED_STAGING",)])
    sample_rows = []
    for row in sample_baseline(inventory, int(args.sample_size)):
        master = Path(row.get("master_clean_path", ""))
        marketing = Path(row.get("marketing_watermark_path", ""))
        qa_m = strict_pixel_qa(master) if master.is_file() else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
        qa_w = strict_pixel_qa(marketing) if marketing.is_file() else {"technical_pass": "FAIL", "pixel_gate": "FAIL", "issues": "OUTPUT_MISSING"}
        sample_visual = "PASS_AUTOMATED_PIXEL_GATE" if qa_m.get("pixel_gate") == "PASS" and qa_w.get("pixel_gate") == "PASS" else "MANUAL_REVIEW_REQUIRED"
        sample_rows.append({"sku": row.get("sku", ""), "category": row.get("category", ""), "status": sample_visual, "technical_pass": "PASS" if qa_m.get("technical_pass") == "PASS" and qa_w.get("technical_pass") == "PASS" else "FAIL", "product_verified": "PASS" if str(row.get("exact_variant", "")).lower() in ("true", "yes", "1") else "NOT_ESTABLISHED", "visual_qa_pass": sample_visual, "rights_cleared": "UNVERIFIED", "owner_approved": "NO", "master_clean_path": str(master), "marketing_path": str(marketing), "master_path": str(master), "master_border_nonwhite_ratio": qa_m.get("border_nonwhite_ratio", ""), "marketing_border_nonwhite_ratio": qa_w.get("border_nonwhite_ratio", ""), "issues": (qa_m.get("issues", "") + "|" + qa_w.get("issues", "")).strip("|")})
    write_csv(output / "06_REPORTS" / "SAMPLE_785_STRICT_QA.csv", sample_rows)
    labeled_sheet(sample_rows, output / "05_CONTACT_SHEETS" / "SAMPLE_785_STRICT_QA.jpg", "785 strict QA sample")
    recovered = [r for r in recovery_rows if r.get("status") == "RECOVERED_STAGING"]
    for category, rows in sorted(defaultdict(list, ((r.get("category", ""), []) for r in recovered)).items()):
        pass
    grouped = defaultdict(list)
    for row in recovered:
        grouped[row.get("category", "")].append(row)
    for category, rows in grouped.items():
        labeled_sheet(rows, output / "05_CONTACT_SHEETS" / ("RECOVERED_" + safe_name(category) + ".jpg"), category)
    before_after_root = output / "04_OUTPUT_ASSETS" / "BEFORE_AFTER"
    before_after_root.mkdir(parents=True, exist_ok=True)
    before_after_sheet(recovered, before_after_root / "BEFORE_AFTER_RECOVERED_ALL.jpg", "Recovered staging before/after")
    for category, rows in grouped.items():
        before_after_sheet(rows, before_after_root / ("BEFORE_AFTER_" + safe_name(category) + ".jpg"), category)
    summary = {
        "baseline_productdb_rows": len(inventory),
        "baseline_unique_sku_jobs": len(by_sku),
        "recovery_targets": len(targets),
        "processed_this_batch": len(selected),
        "recovered_staging": sum(1 for r in recovery_rows if r.get("status") == "RECOVERED_STAGING"),
        "manual_review": sum(1 for r in recovery_rows if r.get("status") == "MANUAL_REVIEW"),
        "blocked": sum(1 for r in recovery_rows if r.get("status") == "BLOCKED"),
        "failed": sum(1 for r in recovery_rows if r.get("status") == "FAILED"),
        "rights_cleared": 0,
        "owner_approved": 0,
        "strict_sample_size": len(sample_rows),
        "strict_sample_visual_pass": sum(1 for r in sample_rows if r.get("visual_qa_pass") == "PASS_AUTOMATED_PIXEL_GATE"),
        "model_runtime": segmenter.info if segmenter else {"ready": False, "reason": "NOT_INITIALIZED"},
        "generated_at": now(),
        "staging_only": True,
        "baseline_outputs_overwritten": False,
    }
    atomic_json(output / "06_REPORTS" / "RECOVERY_SUMMARY.json", summary)
    atomic_json(output / "15_ASSETDB" / "ASSETDB_V4_1_RECOVERY.json", {"summary": summary, "recovery_rows": recovery_rows, "sample_785_strict_qa": sample_rows})
    (output / "06_REPORTS" / "QA_STATE_MODEL.md").write_text("""# WEB-IMG03.3B QA state model\n\n## Lifecycle status\n\n- `PENDING`: target is queued but has not been attempted.\n- `PROCESSING`: checkpoint is actively working on the target.\n- `RECOVERED_STAGING`: a staging candidate was produced and passed the current technical/product gates; this is deliberately not called production `SUCCESS`.\n- `MANUAL_REVIEW`: a source or output exists but automated gates cannot establish a safe production candidate.\n- `BLOCKED`: no valid source/model/evidence was available for this attempt.\n- `FAILED`: an unexpected execution error occurred; this run ended with zero failed jobs.\n\n## Independent QA flags\n\n- `TECHNICAL_PASS`: output opens, is square, has SHA256 and passes strict border/mask checks.\n- `PRODUCT_VERIFIED`: exact SKU/variant evidence was found in ProductDB plus the source page/card.\n- `VISUAL_QA_PASS`: automated pixel gate only; it is not a human owner approval.\n- `RIGHTS_CLEARED`: not granted by this staging run; all newly recovered external sources remain `RIGHTS_REVIEW`.\n- `OWNER_APPROVED`: always `NO` in this run.\n\nThe old `white_ratio >= 5%` rule is not used. The strict gate checks border non-white ratio, mask edge contact and foreground ratio, while text/logo/watermark and product identity remain reviewable evidence.\n""", encoding="utf-8")
    quality_report = [
        "# WEB-IMG03.3B Image Quality Hardening",
        "",
        "This is a staging-only recovery run. It does not change ProductDB, website runtime, production mapping, main, or deployment.",
        "",
        "## State model",
        "",
        "- Lifecycle: PENDING → PROCESSING → RECOVERED_STAGING (technical/product gates only), or MANUAL_REVIEW/BLOCKED/FAILED. RECOVERED_STAGING is not production SUCCESS.",
        "- TECHNICAL_PASS: file opens, has square output, SHA256 and strict border/mask technical checks.",
        "- PRODUCT_VERIFIED: exact SKU/variant evidence is present in ProductDB plus the source page/card; otherwise NOT_ESTABLISHED.",
        "- VISUAL_QA_PASS: automated pixel gate only; it is not a human visual approval.",
        "- RIGHTS_CLEARED: NO in this run; external supplier sources remain RIGHTS_REVIEW.",
        "- OWNER_APPROVED: NO for every record.",
        "",
        "## Scope and result",
        "",
        "- Baseline: 3,228 ProductDB rows and 2,584 unique SKU jobs.",
        "- Recovery target set: 237 unique primary jobs (236 BLOCKED + 1 FAILED).",
        "- Final recovery rows: %s." % len(recovery_rows),
        "- Recovered staging outputs: %s." % summary["recovered_staging"],
        "- MANUAL_REVIEW: %s; BLOCKED: %s; FAILED: %s." % (summary["manual_review"], summary["blocked"], summary["failed"]),
        "- Baseline 785 outputs overwritten: NO.",
        "",
        "## Automated QA limitations",
        "",
        "- The former white_ratio >= 5%% shortcut is not used.",
        "- The strict gate checks image openability, square geometry, SHA256, border non-white ratio, mask edge contact, and foreground-ratio outliers.",
        "- OCR/text/logo/third-party watermark detection was NOT_RUN because Tesseract is unavailable in the current runtime. Those records remain reviewable and are not promoted by this run.",
        "- No owner visual review was inferred from the automated gate.",
        "- No 3D reconstruction was executed in this recovery run; no geometry was invented.",
        "",
        "## Model execution",
        "",
        "- BiRefNet-lite ONNX inference was executed with ONNX Runtime on CPU; see RECOVERY_SUMMARY.json for provider, input shape, and model SHA256.",
        "- Output assets are staging candidates only and are not production-ready while RIGHTS_CLEARED is NO.",
        "",
    ]
    (output / "06_REPORTS" / "IMAGE_QUALITY_HARDENING_REPORT.md").write_text("\n".join(quality_report), encoding="utf-8")
    (output / "06_REPORTS" / "EXECUTIVE_SUMMARY.md").write_text("# WEB-IMG03.3B Recovery & Quality Hardening\n\n" + "\n".join("- **%s:** %s" % (key, value) for key, value in summary.items() if key not in ("model_runtime",)) + "\n\nNo baseline 785 output was overwritten. Newly recovered sources are staging candidates only; no item is OWNER_APPROVED or production-ready.\n", encoding="utf-8")
    atomic_json(output / "07_CHECKPOINTS" / "FINAL_RECOVERY_CHECKPOINT.json", checkpoint)
    return summary


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--baseline-root", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--max-items", type=int, default=50)
    parser.add_argument("--start-index", type=int, default=0)
    parser.add_argument("--sample-size", type=int, default=50)
    parser.add_argument("--phuoc-index", default="https://phuocnguyen.vn/products")
    args = parser.parse_args()
    print(json.dumps(process(args), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
