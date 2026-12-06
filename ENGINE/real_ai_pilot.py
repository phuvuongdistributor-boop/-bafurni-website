"""Real BiRefNet_lite ONNX pilot runner for four staging-only SKU.

The runner is deliberately small and fail-closed: it runs a real ONNX
segmentation session, writes a mask, composites a white-background candidate,
and delegates completion recording to ``image_engine.pipeline``. It never
writes ProductDB, production mapping, or website runtime files.
"""
import argparse
import csv
import hashlib
import json
import shutil
import sys
import time
from pathlib import Path
from typing import Dict, List

import numpy as np
import onnxruntime as ort
from PIL import Image

ENGINE_DIR = Path(__file__).resolve().parent
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

from image_engine.pipeline import run


MODEL_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
MODEL_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def image_stats(path: Path) -> Dict:
    data = path.read_bytes()
    with Image.open(str(path)) as image:
        image.load()
        rgb = image.convert("RGB")
        pixels = np.asarray(rgb, dtype=np.uint8)
        white = np.all(pixels >= 248, axis=2)
        return {
            "width": image.width,
            "height": image.height,
            "format": image.format or path.suffix.lstrip("."),
            "bytes": len(data),
            "sha256": sha256(path),
            "white_ratio": round(float(white.mean()), 6),
        }


def infer_mask(session, input_name: str, source: Path, destination: Path, input_size) -> Dict:
    started = time.perf_counter()
    with Image.open(str(source)) as image:
        original = image.convert("RGB")
        original_size = original.size
        resized = original.resize(input_size, Image.Resampling.BICUBIC)
    array = np.asarray(resized, dtype=np.float32) / 255.0
    array = (array - MODEL_MEAN) / MODEL_STD
    array = np.transpose(array, (2, 0, 1))[None, ...].astype(np.float32)
    output = session.run(None, {input_name: array})[0]
    logits = np.asarray(output)[0, 0]
    alpha = 1.0 / (1.0 + np.exp(-logits))
    mask = Image.fromarray(np.clip(alpha * 255.0, 0, 255).astype(np.uint8), mode="L")
    mask = mask.resize(original_size, Image.Resampling.LANCZOS)
    destination.parent.mkdir(parents=True, exist_ok=True)
    mask.save(str(destination), format="PNG", optimize=True)
    mask_pixels = np.asarray(mask, dtype=np.uint8)
    return {
        "mask_path": str(destination),
        "mask_width": mask.width,
        "mask_height": mask.height,
        "foreground_ratio": round(float((mask_pixels >= 128).mean()), 6),
        "inference_ms": round((time.perf_counter() - started) * 1000.0, 2),
    }


def composite_square(source: Path, mask_path: Path, destination: Path) -> Dict:
    with Image.open(str(source)) as src, Image.open(str(mask_path)) as mask_image:
        image = src.convert("RGB")
        mask = mask_image.convert("L")
        clean = Image.new("RGB", image.size, (255, 255, 255))
        clean = Image.composite(image, clean, mask)
        side = max(clean.size)
        canvas = Image.new("RGB", (side, side), (255, 255, 255))
        canvas.paste(clean, ((side - clean.width) // 2, (side - clean.height) // 2))
        destination.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(str(destination), format="WEBP", quality=95, method=6)
    return image_stats(destination)


def technical_gate(item: Dict, output: Dict, inference: Dict) -> Dict:
    issues = []
    if not item.get("exact_variant"):
        issues.append("EXACT_VARIANT_NOT_ESTABLISHED")
    if output.get("width") != output.get("height"):
        issues.append("NON_SQUARE_OUTPUT")
    if not (0.005 <= inference.get("foreground_ratio", 0) <= 0.98):
        issues.append("MASK_FOREGROUND_RATIO_OUTLIER")
    if output.get("white_ratio", 0) < 0.20:
        issues.append("BACKGROUND_WHITE_RATIO_LOW")
    return {
        "status": "PASS_TECHNICAL_GATE" if not issues else "MANUAL_REVIEW",
        "issues": issues,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True, type=Path)
    parser.add_argument("--manifest", required=True, type=Path)
    parser.add_argument("--pilot-root", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--no-resume", action="store_true")
    args = parser.parse_args()
    output_dir = args.output.resolve()
    pilot_root = args.pilot_root.resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    manifest: List[Dict] = json.loads(args.manifest.read_text(encoding="utf-8"))
    (output_dir / "PILOT_INPUT_MANIFEST.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    model_hash = sha256(args.model.resolve())
    session_options = ort.SessionOptions()
    session_options.intra_op_num_threads = 4
    session_options.inter_op_num_threads = 1
    session_options.enable_mem_pattern = False
    available_providers = ort.get_available_providers()
    if "CUDAExecutionProvider" in available_providers:
        providers = ["CUDAExecutionProvider", "CPUExecutionProvider"]
    elif "DmlExecutionProvider" in available_providers:
        providers = ["DmlExecutionProvider", "CPUExecutionProvider"]
    else:
        providers = ["CPUExecutionProvider"]
    session = ort.InferenceSession(
        str(args.model.resolve()),
        sess_options=session_options,
        providers=providers,
    )
    input_name = session.get_inputs()[0].name
    input_shape = session.get_inputs()[0].shape
    input_size = (int(input_shape[-1]), int(input_shape[-2]))
    model_name = "BiRefNet_lite-matting-512-fp16" if input_size == (512, 512) else "BiRefNet_lite-ONNX"
    model_url = "https://huggingface.co/FixedSeed/lattice-vision" if model_name.startswith("BiRefNet_lite-matting") else "https://huggingface.co/onnx-community/BiRefNet_lite-ONNX"
    model_info = {
        "model": model_name,
        "model_url": model_url,
        "license": "MIT (model card)",
        "model_sha256": model_hash,
        "providers": session.get_providers(),
        "input": {"name": input_name, "shape": session.get_inputs()[0].shape},
        "output": {"name": session.get_outputs()[0].name, "shape": session.get_outputs()[0].shape},
        "preprocessing": "RGB resize to model input, rescale 1/255, ImageNet mean/std",
    }

    def adapter(item: Dict, _config: Dict, destination_root: Path) -> Dict:
        sku = item["sku"]
        source = (pilot_root / item["source"]).resolve()
        if not source.is_file():
            return {"status": "FAILED", "error": "SOURCE_NOT_FOUND:%s" % source}
        original_dest = destination_root / "ORIGINAL" / (sku + source.suffix.lower())
        original_dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(str(source), str(original_dest))
        mask_dest = destination_root / "MASKS" / (sku + "_birefnet_lite_mask.png")
        inference = infer_mask(session, input_name, original_dest, mask_dest, input_size)
        control_master = item.get("control_master")
        if item.get("mode") == "CONTROL_KEEP_MASTER" and control_master:
            clean_source = (pilot_root / control_master).resolve()
            master_dest = destination_root / "MASTER_CLEAN" / (sku + ".webp")
            master_dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(clean_source), str(master_dest))
            operation = "CONTROL_KEEP_APPROVED_MASTER|REAL_BIREFNET_LITE_MASK"
        else:
            master_dest = destination_root / "MASTER_CLEAN" / (sku + ".webp")
            image_stats_placeholder = composite_square(original_dest, mask_dest, master_dest)
            operation = "REAL_BIREFNET_LITE_SEGMENTATION|WHITE_BACKGROUND|WEBP"
        output_stats = image_stats(master_dest)
        gate = technical_gate(item, output_stats, inference)
        status = "SUCCESS" if gate["status"] == "PASS_TECHNICAL_GATE" else "MANUAL_REVIEW"
        return {
            "status": status,
            "output_path": str(master_dest),
            "sha256": output_stats["sha256"],
            "qa_status": gate["status"],
            "qa_issues": gate["issues"],
            "sku": sku,
            "source": str(original_dest),
            "source_url": item.get("source_url", ""),
            "source_page": item.get("source_page", ""),
            "mask_path": str(mask_dest),
            "mask_sha256": sha256(mask_dest),
            "inference": inference,
            "output": output_stats,
            "model": model_info,
            "authorization_scope": item.get("rights_scope", ""),
            "operation": operation,
        }

    rows = run(args.config.resolve(), args.manifest.resolve(), output_dir, resume=not args.no_resume, adapter=adapter)
    state = json.loads((output_dir / "checkpoint.json").read_text(encoding="utf-8"))
    report = {
        "status": "COMPLETED_WITH_REVIEW" if any(r.get("status") != "SUCCESS" for r in rows) else "SUCCESS",
        "model": model_info,
        "rows": rows,
        "checkpoint": state,
    }
    (output_dir / "REAL_AI_RUN_REPORT.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    flattened = []
    for row in rows:
        result = row.get("result", {})
        flattened.append({
            "sku": row.get("sku"),
            "status": row.get("status"),
            "output_path": result.get("output_path", ""),
            "mask_path": result.get("mask_path", ""),
            "qa_status": result.get("qa_status", ""),
            "qa_issues": "|".join(result.get("qa_issues", [])),
            "inference_ms": result.get("inference", {}).get("inference_ms", ""),
            "model_sha256": model_hash,
        })
    with (output_dir / "REAL_AI_PILOT_QA.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(flattened[0].keys()) if flattened else ["sku", "status"])
        writer.writeheader()
        writer.writerows(flattened)
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
