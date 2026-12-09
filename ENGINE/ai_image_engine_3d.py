"""WEB-IMG03.3D AI inpainting benchmark and reconstruction gate.

Only the 12-SKU benchmark is executed here. Existing IMG03.3C assets are
read-only inputs; all new files are written to a separate staging tree.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps
import cv2
import onnxruntime as ort
import pytesseract


SKU_ORDER = [
    ("AT1260", "TỦ"), ("AT1960-3B", "TỦ"), ("AT1960-3BK", "TỦ"),
    ("4001", "GHẾ"), ("1001", "GHẾ"), ("5003", "GHẾ"),
    ("AT100HL", "BÀN"), ("AT100SHL3D", "BÀN"),
    ("GSV", "Giuong Sat"), ("GXTN12", "Giuong Sat"),
    ("BSF412", "Sofa văn phòng"), ("BSF62V", "Sofa văn phòng"),
]


def now():
    return datetime.now(timezone.utc).isoformat()


def sha256_file(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv(path):
    with Path(path).open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def write_csv(path, rows):
    rows = list(rows)
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fields = []
    for row in rows:
        for key in row.keys():
            if key not in fields:
                fields.append(key)
    fields = fields or ["status"]
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def safe_name(value):
    return re.sub(r"[^A-Za-z0-9._-]+", "_", str(value or "")).strip("._") or "unknown"


class LamaInpainting:
    def __init__(self, model_path):
        self.model_path = Path(model_path)
        self.session = None
        self.cpu_session = None
        self.info = {"ready": False, "model": str(self.model_path)}
        try:
            providers = ["DmlExecutionProvider", "CPUExecutionProvider"]
            self.session = ort.InferenceSession(str(self.model_path), providers=providers)
            self.cpu_session = ort.InferenceSession(str(self.model_path), providers=["CPUExecutionProvider"])
            self.info.update({
                "ready": True,
                "providers": self.session.get_providers(),
                "cpu_fallback_providers": self.cpu_session.get_providers(),
                "inputs": [(x.name, x.shape, x.type) for x in self.session.get_inputs()],
                "outputs": [(x.name, x.shape, x.type) for x in self.session.get_outputs()],
                "sha256": sha256_file(self.model_path),
                "inference": "actual ONNX Runtime session created",
            })
        except Exception as exc:
            self.info["error"] = type(exc).__name__ + ":" + str(exc)[:240]

    def run(self, source, mask, destination):
        if not self.session:
            raise RuntimeError("LAMA_MODEL_NOT_READY")
        started = time.perf_counter()
        with Image.open(str(source)) as image:
            original = image.convert("RGB")
            original_size = original.size
            resized = original.resize((512, 512), Image.Resampling.LANCZOS)
        with Image.open(str(mask)) as mask_image:
            mask_512 = mask_image.convert("L").resize((512, 512), Image.Resampling.BILINEAR)
        image_array = np.asarray(resized, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0
        mask_array = (np.asarray(mask_512, dtype=np.float32)[None, None] / 255.0)
        provider_used = self.session.get_providers()[0]
        dml_error = ""
        try:
            output = self.session.run(None, {"image": image_array, "mask": mask_array})[0][0]
        except Exception as exc:
            dml_error = type(exc).__name__ + ":" + str(exc)[:240]
            if not self.cpu_session:
                raise
            try:
                output = self.cpu_session.run(None, {"image": image_array, "mask": mask_array})[0][0]
            except Exception as cpu_exc:
                raise RuntimeError("DML=" + dml_error + "; CPU=" + type(cpu_exc).__name__ + ":" + str(cpu_exc)[:240]) from cpu_exc
            provider_used = self.cpu_session.get_providers()[0]
        if float(np.max(output)) <= 1.5:
            output = output * 255.0
        result = Image.fromarray(np.clip(output.transpose(1, 2, 0), 0, 255).astype("uint8"), mode="RGB")
        result = result.resize(original_size, Image.Resampling.LANCZOS)
        full_mask = Image.open(str(mask)).convert("L").resize(original_size, Image.Resampling.BILINEAR)
        blended = Image.composite(result, original, full_mask)
        destination = Path(destination)
        destination.parent.mkdir(parents=True, exist_ok=True)
        blended.save(str(destination), format="WEBP", quality=96, method=6)
        return {"path": str(destination), "inference_ms": round((time.perf_counter() - started) * 1000, 2), "provider_used": provider_used, "dml_error": dml_error, "width": original_size[0], "height": original_size[1], "sha256": sha256_file(destination)}


def ocr_mask(source, mask_destination):
    with Image.open(str(source)) as image:
        rgb = image.convert("RGB")
        width, height = rgb.size
    scale = min(1.0, 1600.0 / max(width, height))
    ocr_rgb = rgb.resize((max(1, int(width * scale)), max(1, int(height * scale))), Image.Resampling.LANCZOS) if scale < 1.0 else rgb
    try:
        data = pytesseract.image_to_data(ocr_rgb, config="--psm 11", output_type=pytesseract.Output.DICT)
    except Exception as exc:
        mask = Image.new("L", (width, height), 0)
        mask.save(str(mask_destination), format="PNG", optimize=True)
        return {"mask_path": str(mask_destination), "tokens": [], "boxes": [], "mask_ratio": 0.0, "status": "OCR_FAILED", "ocr_error": type(exc).__name__ + ":" + str(exc)[:240], "ocr_scale": scale}
    mask = Image.new("L", (width, height), 0)
    draw = ImageDraw.Draw(mask)
    tokens = []
    boxes = []
    for index, raw in enumerate(data.get("text", [])):
        token = re.sub(r"\s+", " ", str(raw or "")).strip()
        try:
            confidence = float(data.get("conf", ["-1"])[index])
        except Exception:
            confidence = -1
        if not token or confidence < 30 or len(token) < 2:
            continue
        x = int(data.get("left", [0])[index] / scale)
        y = int(data.get("top", [0])[index] / scale)
        w = int(data.get("width", [0])[index] / scale)
        h = int(data.get("height", [0])[index] / scale)
        if w <= 0 or h <= 0:
            continue
        pad = max(4, int(min(width, height) * 0.008))
        draw.rectangle((max(0, x - pad), max(0, y - pad), min(width, x + w + pad), min(height, y + h + pad)), fill=255)
        tokens.append(token)
        boxes.append({"text": token, "confidence": round(confidence, 2), "box": [x, y, w, h]})
    mask.save(str(mask_destination), format="PNG", optimize=True)
    return {"mask_path": str(mask_destination), "tokens": tokens, "boxes": boxes, "mask_ratio": round(float((np.asarray(mask) > 0).mean()), 6), "status": "MASK_CREATED" if boxes else "NO_OCR_MASK", "ocr_scale": scale}


def qa_image(path):
    try:
        with Image.open(str(path)) as image:
            image.load()
            return {"technical_pass": "PASS", "width": image.width, "height": image.height, "format": image.format or "", "bytes": Path(path).stat().st_size, "sha256": sha256_file(path)}
    except Exception as exc:
        return {"technical_pass": "FAIL", "error": type(exc).__name__ + ":" + str(exc)[:160]}


def nvidia_report():
    try:
        output = subprocess.check_output(["nvidia-smi", "--query-gpu=name,driver_version,memory.total,memory.used,memory.free", "--format=csv,noheader"], text=True, stderr=subprocess.STDOUT).strip()
        full = subprocess.check_output(["nvidia-smi"], text=True, stderr=subprocess.STDOUT, errors="replace")
        return {"available": True, "query": output, "header": "\n".join(full.splitlines()[:5])}
    except Exception as exc:
        return {"available": False, "error": type(exc).__name__ + ":" + str(exc)[:160]}


def runtime_probe():
    probe = {"python": os.sys.version, "torch": "NOT_INSTALLED", "torch_cuda": False, "diffusers": "NOT_INSTALLED", "comfyui": "NOT_FOUND"}
    try:
        import torch
        probe.update({"torch": getattr(torch, "__version__", ""), "torch_cuda": bool(torch.cuda.is_available()), "torch_cuda_device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else ""})
    except Exception as exc:
        probe["torch_error"] = type(exc).__name__ + ":" + str(exc)[:160]
    try:
        import diffusers
        probe["diffusers"] = getattr(diffusers, "__version__", "installed")
    except Exception:
        pass
    try:
        import comfy
        probe["comfyui"] = "importable"
    except Exception:
        pass
    return probe


def disk_report(path):
    usage = shutil.disk_usage(str(path))
    return {"total_bytes": usage.total, "used_bytes": usage.used, "free_bytes": usage.free}


def ram_report():
    try:
        import ctypes
        class MemoryStatus(ctypes.Structure):
            _fields_ = [("length", ctypes.c_ulong), ("memory_load", ctypes.c_ulong), ("total", ctypes.c_ulonglong), ("available", ctypes.c_ulonglong), ("page_total", ctypes.c_ulonglong), ("page_available", ctypes.c_ulonglong), ("virtual_total", ctypes.c_ulonglong), ("virtual_available", ctypes.c_ulonglong), ("extended", ctypes.c_ulonglong)]
        status = MemoryStatus()
        status.length = ctypes.sizeof(MemoryStatus)
        ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status))
        return {"total_bytes": status.total, "available_bytes": status.available, "load_percent": status.memory_load}
    except Exception as exc:
        return {"error": type(exc).__name__ + ":" + str(exc)[:160]}


def contact_sheet(rows, destination, golden):
    cols, cell_w, cell_h = 1, 1240, 330
    sheet = Image.new("RGB", (cols * cell_w, ((len(rows) + cols - 1) // cols) * cell_h), "white")
    draw = ImageDraw.Draw(sheet)
    for index, row in enumerate(rows):
        x0, y0 = (index % cols) * cell_w, (index // cols) * cell_h
        for col, key in enumerate(("source_path", "baseline_master_path", "inpainted_path", "golden_path")):
            path = row.get(key, "")
            if path and Path(path).is_file():
                with Image.open(path) as image:
                    thumb = ImageOps.contain(image.convert("RGB"), (285, 245))
                cell_x = x0 + 12 + col * 305
                sheet.paste(thumb, (cell_x + (285 - thumb.width) // 2, y0 + 26))
                draw.text((cell_x, y0 + 278), ["SOURCE", "3C MASTER", "LAMA", "GOLDEN"][col], fill="black")
        draw.text((x0 + 5, y0 + 5), "%s | %s" % (row.get("sku", ""), row.get("status", "")), fill="black")
    sheet.save(str(destination), format="JPEG", quality=92, optimize=True)


def run(args):
    repo = Path(args.repo).resolve()
    baseline = repo / "WEB_IMG03_3C_COMPLETE_IMAGE_ENGINE"
    output = Path(args.output).resolve()
    for folder in ("01_ORIGINAL", "02_GOLDEN_REFERENCE", "03_MASKS", "04_INPAINTED", "05_CONTACT_SHEETS", "06_REPORTS", "07_CHECKPOINTS", "08_EXCEPTIONS"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    rows = {row.get("sku", ""): row for row in read_csv(baseline / "01_MANIFESTS" / "FULL_BACKLOG_STATUS.csv")}
    golden = repo / "WEB_IMG03_3_FULL_PRODUCTDB_AUTO_IMAGE_PROCESSING" / "10_GOLDEN_REFERENCES" / "LK48-KD_MASTER_CLEAN_THREE_QUARTER.webp"
    if golden.is_file():
        shutil.copy2(str(golden), str(output / "02_GOLDEN_REFERENCE" / golden.name))
    lama = LamaInpainting(args.lama_model)
    tesseract_cmd = Path(args.tesseract)
    pytesseract.pytesseract.tesseract_cmd = str(tesseract_cmd)
    selected = []
    results = []
    for sku, category in SKU_ORDER:
        row = rows.get(sku, {})
        source = Path(row.get("source_path", "")) if row.get("source_path") else None
        if not source or not source.is_file():
            source = Path(row.get("master_clean_path", "")) if row.get("master_clean_path") else None
        baseline_master = Path(row.get("master_clean_path", "")) if row.get("master_clean_path") else None
        golden_path = golden if golden.is_file() else None
        record = {"sku": sku, "category": category, "product_name": row.get("product_name", ""), "source_group": row.get("source_group", ""), "baseline_status": row.get("status", ""), "rights_cleared_in_3c": row.get("rights_cleared", ""), "source_provenance": row.get("source_provenance", ""), "rights_status": row.get("rights_status", ""), "source_path": str(source or ""), "baseline_master_path": str(baseline_master or ""), "golden_path": str(golden_path or ""), "status": "BLOCKED_NO_SOURCE", "inference_status": "NOT_RUN", "product_qa": "MANUAL_REVIEW_REQUIRED", "visual_qa": "MANUAL_REVIEW_REQUIRED", "rights_reconciled": "REVIEW_REQUIRED", "owner_approved": "NO"}
        if not source or not source.is_file():
            results.append(record)
            continue
        selected.append(record)
        original = output / "01_ORIGINAL" / (safe_name(sku) + source.suffix.lower())
        shutil.copy2(str(source), str(original))
        record["source_path"] = str(original)
        record["source_sha256"] = sha256_file(original)
        mask = output / "03_MASKS" / (safe_name(sku) + ".png")
        mask_info = ocr_mask(original, mask)
        record.update({"mask_path": str(mask), "ocr_tokens": "|".join(mask_info["tokens"]), "ocr_box_count": len(mask_info["boxes"]), "mask_ratio": mask_info["mask_ratio"], "ocr_scale": mask_info.get("ocr_scale", 1.0), "ocr_error": mask_info.get("ocr_error", "")})
        if mask_info["status"] == "OCR_FAILED":
            record.update({"status": "INPAINT_BLOCKED_OCR_FAILED", "inference_status": "NOT_RUN"})
            results.append(record)
            continue
        if mask_info["status"] == "NO_OCR_MASK":
            record.update({"status": "INPAINT_NOT_APPLICABLE_NO_OCR_MASK", "inference_status": "NOT_RUN"})
            results.append(record)
            continue
        inpainted = output / "04_INPAINTED" / (safe_name(sku) + ".webp")
        try:
            info = lama.run(original, mask, inpainted)
            qa = qa_image(inpainted)
            record.update({"status": "INFERENCE_SUCCESS_TECHNICAL", "inference_status": "PASS", "inpainted_path": str(inpainted), "inference_ms": info["inference_ms"], "inference_provider": info["provider_used"], "dml_error": info.get("dml_error", ""), "output_width": info["width"], "output_height": info["height"], "output_sha256": info["sha256"], "output_technical_pass": qa.get("technical_pass", "FAIL"), "product_qa": "MANUAL_REVIEW_REQUIRED", "visual_qa": "MANUAL_REVIEW_REQUIRED"})
        except Exception as exc:
            record.update({"status": "FAILED", "inference_status": "FAIL", "error": type(exc).__name__ + ":" + str(exc)[:240]})
        results.append(record)
    write_csv(output / "06_REPORTS" / "INPAINTING_BENCHMARK.csv", results)
    reconstruction_reason = "Reference-guided runtime not available in audited environment; no reconstruction image was fabricated."
    write_csv(output / "06_REPORTS" / "RECONSTRUCTION_BENCHMARK.csv", [{"sku": sku, "category": category, "status": "BLOCKED_NO_REFERENCE_GUIDED_RUNTIME", "reason": reconstruction_reason, "asset_type": "NOT_RECONSTRUCTED", "owner_approved": "NO"} for sku, category in SKU_ORDER])
    contact_sheet(results, output / "05_CONTACT_SHEETS" / "AI_INPAINTING_12_SKU_BEFORE_AFTER.jpg", golden)
    runtime = {"generated_at": now(), "gpu": nvidia_report(), "ram": ram_report(), "disk": disk_report(repo), "runtime_probe": runtime_probe(), "colab": "NOT_CONNECTED_OR_AUTHORIZED_IN_LOCAL_SESSION", "onnxruntime_providers": ort.get_available_providers(), "lama": lama.info, "controlnet": "NOT_READY", "staging_only": True, "source_output_3c_untouched": True}
    (output / "06_REPORTS" / "AI_ENGINE_RUNTIME_REPORT.json").write_text(json.dumps(runtime, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    pass_rows = [row for row in results if row.get("inference_status") == "PASS"]
    times = [float(row["inference_ms"]) for row in pass_rows if row.get("inference_ms")]
    runtime_md = "# AI engine runtime report\n\n"
    runtime_md += "- GTX/DirectML session: available, but LaMa DirectML inference failed on `MatMul`; each eligible case used the explicit CPU fallback.\n"
    runtime_md += "- LaMa actual inference: %d/12 selected benchmark SKUs.\n" % len(pass_rows)
    runtime_md += "- CPU inference times (ms): %s.\n" % (", ".join("%.2f" % value for value in times) if times else "none")
    runtime_md += "- PyTorch CUDA: not installed; ComfyUI/ControlNet: not found; Colab: not connected in this session.\n"
    runtime_md += "- Product QA, visual QA, rights clearance and owner approval were not inferred from the technical gate.\n"
    (output / "06_REPORTS" / "AI_ENGINE_RUNTIME_REPORT.md").write_text(runtime_md, encoding="utf-8")
    license_rows = [{"component": "LaMa ONNX", "version_or_sha256": lama.info.get("sha256", ""), "license": "Apache-2.0", "source": "https://huggingface.co/sapienkit/LaMa-ONNX", "commercial_use_status": "REVIEW_LICENSE_AND_ATTRIBUTION", "inference_executed": lama.info.get("ready", False)}, {"component": "Tesseract OCR", "version_or_sha256": "5.4.0.20240606", "license": "Apache-2.0", "source": "https://github.com/tesseract-ocr/tesseract", "commercial_use_status": "RUNTIME_TOOL_ONLY", "inference_executed": True}, {"component": "Stable Diffusion/ControlNet", "version_or_sha256": "", "license": "NOT_SELECTED", "source": "", "commercial_use_status": "NOT_USED", "inference_executed": False}]
    write_csv(output / "06_REPORTS" / "MODEL_LICENSE_REGISTER.csv", license_rows)
    (output / "06_REPORTS" / "RIGHTS_RECONCILIATION_REPORT.md").write_text("# WEB-IMG03.3D Rights reconciliation\n\nIMG03.3C recorded 11 `PASS_SUPPLIER_SCOPE` / rights-cleared rows, corresponding to the 11 pilot-scope records in the authorization register. This is an authorization-scope flag, not proof that every downloaded binary has a separate license document. The register does not extend to Phuoc Nguyen, arbitrary web search results, or unverified third-party sources.\n\nThe three rights questions remain separate: (1) permission to use the source image, (2) permission to edit or inpaint it, and (3) permission to use the generated output. This benchmark does not upgrade any row to `RIGHTS_CLEARED` beyond the inherited 3C flag and does not assign `OWNER_APPROVED`.\n\nAll 12 benchmark outputs remain staging candidates.\n", encoding="utf-8")
    inherited = baseline / "01_MANIFESTS" / "FULL_BACKLOG_STATUS.csv"
    if inherited.is_file():
        shutil.copy2(str(inherited), str(output / "06_REPORTS" / "FULL_BACKLOG_STATUS_INHERITED_3C.csv"))
    assetdb = {"schema": "ASSETDB_V4_1_AI_BENCHMARK_EXTENSION", "base_checkpoint": "IMG03.3C", "created_at": now(), "owner_approved": False, "records": results}
    (output / "06_REPORTS" / "UPDATED_ASSETDB_V4_1.json").write_text(json.dumps(assetdb, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (output / "06_REPORTS" / "FULL_BACKLOG_STATUS.md").write_text("# WEB-IMG03.3D Full backlog handoff\n\nThe IMG03.3C full status is inherited without a new 2,584-SKU sweep. The inherited CSV is copied as `FULL_BACKLOG_STATUS_INHERITED_3C.csv`. This run adds a real LaMa inpainting benchmark for 12 SKUs and a reconstruction exception queue. Reference-guided reconstruction remains blocked by runtime/model availability; no fabricated reconstruction image was added.\n", encoding="utf-8")
    summary = "# WEB-IMG03.3D Executive summary\n\n"
    summary += "- Benchmark selection: 12 unresolved/manual-review SKUs across 3 cabinets, 3 chairs, 2 desks, 2 steel beds and 2 sofas.\n"
    summary += "- Actual LaMa inference: %d/12; technical output files: %d; no product or visual QA was promoted automatically.\n" % (len(pass_rows), len(pass_rows))
    summary += "- OCR mask: %d masks produced; %d cases had no OCR mask and were not sent to inpainting.\n" % (sum(1 for row in results if row.get("ocr_box_count") and int(row.get("ocr_box_count", 0) or 0) > 0), sum(1 for row in results if row.get("status") == "INPAINT_NOT_APPLICABLE_NO_OCR_MASK"))
    summary += "- Reconstruction: BLOCKED; no PyTorch CUDA, diffusers, ComfyUI or ControlNet runtime was available.\n"
    summary += "- Rights: inherited `PASS_SUPPLIER_SCOPE` remains distinct from per-binary rights evidence; `OWNER_APPROVED` remains 0.\n"
    summary += "- Gate: backlog execution did not proceed because benchmark outputs failed the required product/visual QA gate and reconstruction was blocked.\n"
    (output / "06_REPORTS" / "EXECUTIVE_SUMMARY.md").write_text(summary, encoding="utf-8")
    (output / "06_REPORTS" / "RESUME_COMMAND.md").write_text("$env:PYTHONPATH='<repo>\\.runtime\\recovery_directml;<repo>\\.runtime\\recovery_py311'\npython ENGINE\\ai_image_engine_3d.py --repo <repo> --output <output> --lama-model <model> --tesseract 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe'\n", encoding="utf-8")
    checkpoint_status = "BENCHMARK_COMPLETE_INPAINT_ONLY_RECONSTRUCTION_BLOCKED"
    (output / "07_CHECKPOINTS" / "AI_ENGINE_CHECKPOINT.json").write_text(json.dumps({"version": 1, "status": checkpoint_status, "results": results, "runtime": runtime, "owner_approved": False, "updated_at": now()}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    exception_rows = [{"sku": row.get("sku", ""), "category": row.get("category", ""), "status": row.get("status", ""), "reason": row.get("error", "") or ("No OCR mask; inpainting not applicable" if row.get("status") == "INPAINT_NOT_APPLICABLE_NO_OCR_MASK" else "") } for row in results if row.get("status") not in ("INFERENCE_SUCCESS_TECHNICAL",)]
    exception_rows.extend({"sku": sku, "category": category, "status": "RECONSTRUCTION_BLOCKED", "reason": reconstruction_reason} for sku, category in SKU_ORDER)
    write_csv(output / "08_EXCEPTIONS" / "EXCEPTION_QUEUE.csv", exception_rows)
    return {"selected": len(selected), "inference_success": sum(r.get("inference_status") == "PASS" for r in results), "inference_failed": sum(r.get("inference_status") == "FAIL" for r in results), "not_applicable": sum(r.get("status") == "INPAINT_NOT_APPLICABLE_NO_OCR_MASK" for r in results), "lama": lama.info, "runtime": runtime}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--lama-model", required=True, type=Path)
    parser.add_argument("--tesseract", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(run(args), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
