"""Prepare the WEB-IMG03.3E cloud-GPU package without running a cloud model.

This builder only copies read-only evidence into a new staging tree, validates
shared image identities, writes a runnable Colab notebook, and records the
local blocker. It never changes ProductDB or production mappings.
"""
from __future__ import annotations

import csv
import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageOps


SKU_ORDER = [
    ("LK48-KD", "LOCKER", "Tủ locker 48 ngăn có khoang dưới"),
    ("4001", "OFFICE_CHAIR", "Ghế lưới chân quỳ chữ A 4001"),
    ("AT100HL", "OFFICE_DESK", "Bàn làm việc AT100HL"),
    ("GSV", "STEEL_BED", "Giường sắt 2 tầng – GSV"),
    ("SF01", "SOFA", "Sofa văn phòng SF01"),
]


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def read_manifest(path: Path) -> dict[str, dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return {row["sku"]: row for row in csv.DictReader(handle)}


def write_csv(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fields: list[str] = []
    for row in rows:
        for key in row:
            if key not in fields:
                fields.append(key)
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def make_notebook(path: Path) -> None:
    def md(text: str) -> dict:
        return {"cell_type": "markdown", "metadata": {}, "source": text.splitlines(True)}

    def code(text: str) -> dict:
        return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": text.splitlines(True)}

    cells = [
        md("""# WEB-IMG03.3E — Cloud GPU Reconstruction\n\nThis notebook is staging-only. It does not edit ProductDB, website runtime, production mapping, or baseline assets. It processes the five evidence packages at most three candidates per SKU and writes checkpoint/resume state to Google Drive.\n\nRequired owner action: open this notebook in Google Colab, select a GPU runtime, and choose **Runtime → Run all** once. No per-SKU manual upload is required.\n\nThe current Golden Reference is recorded as a Blender render candidate (`READY_FOR_OWNER_REVIEW`), not as owner-approved AI reconstruction. It may be used only as an aesthetic reference until owner approval is evidenced.\n"""),
        code("""# 1. Mount Drive and define paths\nfrom pathlib import Path\nfrom google.colab import drive\ndrive.mount('/content/drive')\n\nDRIVE_ROOT = Path('/content/drive/MyDrive/WEB_IMG03_3E_CLOUD_GPU_RECONSTRUCTION')\nINPUT_ROOT = DRIVE_ROOT / 'INPUTS'\nOUTPUT_ROOT = DRIVE_ROOT / 'OUTPUTS'\nREPORT_ROOT = DRIVE_ROOT / 'REPORTS'\nCHECKPOINT_PATH = DRIVE_ROOT / 'CHECKPOINT.json'\nfor folder in (OUTPUT_ROOT, REPORT_ROOT):\n    folder.mkdir(parents=True, exist_ok=True)\nprint('DRIVE_ROOT=', DRIVE_ROOT)\n"""),
        code("""# 2. GPU proof — this cell must show an actual CUDA device\nimport json, subprocess, sys, time\n\nprint(subprocess.run(['nvidia-smi'], capture_output=True, text=True).stdout)\nimport torch\nGPU_RUNTIME = {\n    'timestamp_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),\n    'python': sys.version,\n    'torch_version': torch.__version__,\n    'torch_cuda_available': bool(torch.cuda.is_available()),\n    'torch_cuda_version': torch.version.cuda,\n    'device_count': torch.cuda.device_count(),\n}\nif torch.cuda.is_available():\n    GPU_RUNTIME['device_name'] = torch.cuda.get_device_name(0)\n    GPU_RUNTIME['vram_total_bytes'] = torch.cuda.get_device_properties(0).total_memory\nelse:\n    raise RuntimeError('GPU_GATE_BLOCKED: torch.cuda.is_available() is False')\nprint(json.dumps(GPU_RUNTIME, indent=2))\n(REPORT_ROOT / 'GPU_RUNTIME_PROOF.json').write_text(json.dumps(GPU_RUNTIME, indent=2), encoding='utf-8')\n"""),
        code("""# 3. Install only the free local runtime dependencies\n# Do not replace the Colab-provided torch package unless the GPU proof above succeeds.\n!pip -q install diffusers==0.30.3 transformers==4.46.3 accelerate==1.0.1 safetensors==0.4.5 huggingface_hub==0.26.2 opencv-python-headless==4.10.0.84\n"""),
        code("""# 4. Model IDs, license readback, and cache\nfrom huggingface_hub import model_info\n\nBASE_MODEL_ID = 'runwayml/stable-diffusion-v1-5'\nCONTROLNET_MODEL_ID = 'lllyasviel/sd-controlnet-canny'\nMODEL_IDS = [BASE_MODEL_ID, CONTROLNET_MODEL_ID]\nLICENSE_ROWS = []\nfor model_id in MODEL_IDS:\n    info = model_info(model_id)\n    card = info.cardData or {}\n    LICENSE_ROWS.append({\n        'model_id': model_id,\n        'sha_or_revision': str(getattr(info, 'sha', '') or ''),\n        'license_from_card': str(card.get('license', '') or ''),\n        'tags': '|'.join(info.tags or []),\n        'license_gate': 'REVIEW_MODEL_CARD_AND_COMMERCIAL_TERMS_BEFORE_USE',\n    })\nprint(LICENSE_ROWS)\n(REPORT_ROOT / 'MODEL_LICENSE_REGISTER_RUNTIME.json').write_text(json.dumps(LICENSE_ROWS, indent=2), encoding='utf-8')\n"""),
        code("""# 5. Validate exact-SKU evidence and shared identities\nimport csv, hashlib\n\ndef file_sha(path):\n    h = hashlib.sha256()\n    with open(path, 'rb') as f:\n        for chunk in iter(lambda: f.read(1024 * 1024), b''):\n            h.update(chunk)\n    return h.hexdigest()\n\nrows = list(csv.DictReader((DRIVE_ROOT / 'BENCHMARK_5_SKU.csv').open(encoding='utf-8-sig')))\nfor row in rows:\n    source = INPUT_ROOT / 'ORIGINAL' / row['source_file']\n    current = INPUT_ROOT / 'CURRENT_CLEAN' / row['current_clean_file']\n    assert source.is_file(), f'missing source: {source}'\n    assert current.is_file(), f'missing current clean: {current}'\n    row['observed_source_sha256'] = file_sha(source)\n    row['observed_current_sha256'] = file_sha(current)\n    row['input_gate'] = 'PASS_BINARY_EXISTS'\n\nby_sha = {}\nfor row in rows:\n    by_sha.setdefault(row['observed_source_sha256'], []).append(row['sku'])\nshared = {sha: skus for sha, skus in by_sha.items() if len(skus) > 1}\nprint('shared source identities:', shared)\nif 'GSV' in [r['sku'] for r in rows] and 'GXTN12' in [r['sku'] for r in rows]:\n    print('GSV/GXTN12 are not both benchmark rows; cross-check the inherited evidence report before adding either to a batch.')\n"""),
        code("""# 6. Golden Reference validation gate\nfrom PIL import Image\n\ngolden = INPUT_ROOT / 'GOLDEN_REFERENCE' / 'LK48-KD_MASTER_CLEAN_THREE_QUARTER.webp'\nassert golden.is_file(), 'GOLDEN_REFERENCE_MISSING'\nwith Image.open(golden) as im:\n    golden_meta = {'width': im.width, 'height': im.height, 'format': im.format, 'sha256': file_sha(golden), 'owner_approved': False, 'classification': 'BLENDER_RENDER_CANDIDATE_READY_FOR_OWNER_REVIEW'}\nprint(json.dumps(golden_meta, indent=2))\n(REPORT_ROOT / 'GOLDEN_REFERENCE_RUNTIME_GATE.json').write_text(json.dumps(golden_meta, indent=2), encoding='utf-8')\n"""),
        code("""# 7. Load SD 1.5 + ControlNet Canny only after the GPU and license gates\nimport torch\nfrom diffusers import ControlNetModel, StableDiffusionControlNetImg2ImgPipeline, UniPCMultistepScheduler\n\nif not torch.cuda.is_available():\n    raise RuntimeError('RECONSTRUCTION_NOT_STARTED_NO_CUDA')\ncontrolnet = ControlNetModel.from_pretrained(CONTROLNET_MODEL_ID, torch_dtype=torch.float16, cache_dir=str(DRIVE_ROOT / 'MODEL_CACHE'))\npipe = StableDiffusionControlNetImg2ImgPipeline.from_pretrained(\n    BASE_MODEL_ID, controlnet=controlnet, torch_dtype=torch.float16, safety_checker=None, cache_dir=str(DRIVE_ROOT / 'MODEL_CACHE')\n)\npipe.scheduler = UniPCMultistepScheduler.from_config(pipe.scheduler.config)\npipe.enable_attention_slicing()\npipe.enable_model_cpu_offload()\nprint('REFERENCE_GUIDED_PIPELINE_READY')\n"""),
        code("""# 8. Canny preprocessing and deterministic reconstruction candidates\nimport cv2, numpy as np\nfrom PIL import Image\n\nSEEDS = [31001, 31002, 31003]\nPROMPT = 'a realistic professional furniture catalog photograph of the exact product shown, preserve exact geometry, countable parts, proportions, color, material, handles, locks, doors, legs, and silhouette, soft studio lighting, pure white background'\nNEGATIVE = 'different product, extra parts, missing parts, changed geometry, distorted furniture, text, logo, watermark, showroom, people, cropped, duplicate doors, invented accessories'\n\ndef canny_control(image):\n    rgb = np.array(image.convert('RGB'))\n    edges = cv2.Canny(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), 80, 160)\n    edges = np.stack([edges, edges, edges], axis=2)\n    return Image.fromarray(edges)\n\ndef fit_512(path):\n    with Image.open(path) as im:\n        return im.convert('RGB').resize((512, 512), Image.Resampling.LANCZOS)\n\ndef save_checkpoint(payload):\n    CHECKPOINT_PATH.write_text(json.dumps(payload, indent=2), encoding='utf-8')\n\ncheckpoint = json.loads(CHECKPOINT_PATH.read_text()) if CHECKPOINT_PATH.exists() else {'status': 'RUNNING', 'records': []}\ncompleted = {(r.get('sku'), r.get('candidate_index')) for r in checkpoint.get('records', []) if r.get('status') == 'SUCCESS'}\nfor row in rows:\n    # Rights gate: never reconstruct a source outside the confirmed supplier scope.\n    if row.get('rights_cleared') != 'PASS_SUPPLIER_SCOPE':\n        checkpoint['records'].append({'sku': row['sku'], 'status': 'BLOCKED_RIGHTS_REVIEW', 'reason': 'No inherited supplier-scope authorization flag'})\n        save_checkpoint(checkpoint)\n        continue\n    source = fit_512(INPUT_ROOT / 'ORIGINAL' / row['source_file'])\n    control = canny_control(source)\n    for candidate_index, seed in enumerate(SEEDS, start=1):\n        if (row['sku'], candidate_index) in completed:\n            continue\n        started = time.perf_counter()\n        try:\n            generator = torch.Generator(device='cuda').manual_seed(seed)\n            result = pipe(\n                prompt=PROMPT, negative_prompt=NEGATIVE, image=source, control_image=control,\n                strength=0.25, controlnet_conditioning_scale=1.0, guidance_scale=5.0,\n                num_inference_steps=20, generator=generator\n            ).images[0]\n            out = OUTPUT_ROOT / row['sku'] / f'candidate_{candidate_index}.png'\n            out.parent.mkdir(parents=True, exist_ok=True)\n            result.save(out)\n            record = {'sku': row['sku'], 'candidate_index': candidate_index, 'seed': seed, 'status': 'SUCCESS', 'technical_path': str(out), 'inference_seconds': round(time.perf_counter() - started, 3), 'peak_vram_bytes': torch.cuda.max_memory_allocated()}\n        except Exception as exc:\n            record = {'sku': row['sku'], 'candidate_index': candidate_index, 'seed': seed, 'status': 'FAILED', 'error': type(exc).__name__ + ':' + str(exc)[:240]}\n        checkpoint.setdefault('records', []).append(record)\n        checkpoint['updated_at_utc'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())\n        save_checkpoint(checkpoint)\n        if record['status'] == 'FAILED':\n            break\ncheckpoint['status'] = 'COMPLETE_OR_EXCEPTION_QUEUE'\nsave_checkpoint(checkpoint)\n"""),
        code("""# 9. Technical QA only — product QA remains human review\nfrom PIL import Image\n\nqa_rows = []\nfor record in checkpoint.get('records', []):\n    if record.get('status') != 'SUCCESS':\n        continue\n    path = Path(record['technical_path'])\n    try:\n        with Image.open(path) as im:\n            im.load()\n            qa_rows.append({**record, 'width': im.width, 'height': im.height, 'technical_pass': 'PASS', 'product_verified': 'MANUAL_REVIEW_REQUIRED', 'visual_qa': 'MANUAL_REVIEW_REQUIRED', 'owner_approved': 'NO'})\n    except Exception as exc:\n        qa_rows.append({**record, 'technical_pass': 'FAIL', 'error': type(exc).__name__ + ':' + str(exc)[:200]})\nwith (REPORT_ROOT / 'BENCHMARK_5_SKU_RUNTIME.csv').open('w', newline='', encoding='utf-8') as f:\n    writer = csv.DictWriter(f, fieldnames=sorted({k for row in qa_rows for k in row}))\n    writer.writeheader(); writer.writerows(qa_rows)\n"""),
        md("""## Resume\n\nThe checkpoint is saved after each candidate. If the Colab session ends, reopen the notebook and run all cells; already successful `(sku, candidate_index)` pairs are skipped. Do not run a full ProductDB batch until the owner reviews the five-SKU benchmark and approves the reconstruction quality.\n"""),
    ]
    notebook = {"cells": cells, "metadata": {"colab": {"name": "AUTO_IMAGE_RECONSTRUCTION_GPU.ipynb", "provenance": []}, "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}, "language_info": {"name": "python", "version": "3.11"}}, "nbformat": 4, "nbformat_minor": 5}
    path.write_text(json.dumps(notebook, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def contact_sheet(output: Path, rows: list[dict[str, str]], golden: Path) -> None:
    width, height = 1500, 270
    sheet = Image.new("RGB", (width, height * len(rows)), "white")
    draw = ImageDraw.Draw(sheet)
    for index, row in enumerate(rows):
        y = index * height
        draw.text((8, y + 5), f"{row['sku']} | AI candidate: NOT EXECUTED (no Colab runtime)", fill="black")
        for col, (label, filename) in enumerate((("ORIGINAL", row["source_file"]), ("CURRENT CLEAN", row["current_clean_file"]), ("GOLDEN REFERENCE", golden.name))):
            base = output / "INPUTS" / ("GOLDEN_REFERENCE" if label == "GOLDEN REFERENCE" else "ORIGINAL" if label == "ORIGINAL" else "CURRENT_CLEAN") / filename
            with Image.open(base) as im:
                thumb = ImageOps.contain(im.convert("RGB"), (480, 215))
            x = col * 500 + 8 + (480 - thumb.width) // 2
            sheet.paste(thumb, (x, y + 30))
            draw.text((col * 500 + 8, y + 248), label, fill="black")
    sheet.save(output / "BEFORE_AFTER_CONTACT_SHEET.jpg", quality=92, optimize=True)


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    output = repo / "WEB_IMG03_3E_CLOUD_GPU_RECONSTRUCTION"
    for folder in ("INPUTS/ORIGINAL", "INPUTS/CURRENT_CLEAN", "INPUTS/GOLDEN_REFERENCE", "REPORTS", "OUTPUTS"):
        (output / folder).mkdir(parents=True, exist_ok=True)
    manifest = read_manifest(repo / "WEB_IMG03_3C_COMPLETE_IMAGE_ENGINE" / "01_MANIFESTS" / "FULL_BACKLOG_STATUS.csv")
    rows: list[dict[str, str]] = []
    for sku, kind, name in SKU_ORDER:
        row = dict(manifest.get(sku, {}))
        source = Path(row.get("source_path", ""))
        current = Path(row.get("master_clean_path", ""))
        source_copy = output / "INPUTS" / "ORIGINAL" / f"{sku}{source.suffix.lower()}"
        current_copy = output / "INPUTS" / "CURRENT_CLEAN" / f"{sku}.webp"
        if source.is_file():
            shutil.copy2(source, source_copy)
        if current.is_file():
            shutil.copy2(current, current_copy)
        current_clean_gate = "MISSING"
        if current_copy.is_file():
            with Image.open(current_copy).convert("RGB") as current_image:
                white = Image.new("RGB", current_image.size, "white")
                current_clean_gate = "CURRENT_CLEAN_INVALID_ALL_WHITE" if ImageChops.difference(current_image, white).getbbox() is None else "PASS_DECODE_NONWHITE"
        rows.append({"sku": sku, "kind": kind, "product_name": name, "source_file": source_copy.name, "current_clean_file": current_copy.name, "source_sha256": sha256(source_copy) if source_copy.is_file() else "MISSING", "current_clean_sha256": sha256(current_copy) if current_copy.is_file() else "MISSING", "current_clean_gate": current_clean_gate, "baseline_status": row.get("status", "MISSING"), "rights_cleared": row.get("rights_cleared", ""), "rights_status": row.get("rights_status", ""), "source_provenance": row.get("source_provenance", "")})
    golden_source = repo / "WEB_IMG03_3_FULL_PRODUCTDB_AUTO_IMAGE_PROCESSING" / "10_GOLDEN_REFERENCES" / "LK48-KD_MASTER_CLEAN_THREE_QUARTER.webp"
    shutil.copy2(golden_source, output / "INPUTS" / "GOLDEN_REFERENCE" / golden_source.name)
    write_csv(output / "BENCHMARK_5_SKU.csv", rows)
    make_notebook(output / "AUTO_IMAGE_RECONSTRUCTION_GPU.ipynb")
    contact_sheet(output, rows, output / "INPUTS" / "GOLDEN_REFERENCE" / golden_source.name)
    shared = {}
    for row in rows:
        shared.setdefault(row["source_sha256"], []).append(row["sku"])
    shared = {key: value for key, value in shared.items() if key != "MISSING" and len(value) > 1}
    (output / "REFERENCE_VALIDATION_REPORT.md").write_text("# WEB-IMG03.3E Reference validation\n\n" + f"Generated: `{utc_now()}`\n\n" + "## Shared binary identity\n\n" + f"GSV and GXTN12 are not both in the five-SKU benchmark, but the inherited IMG03.3D manifest records the same source SHA256 `c1933a7793f2bf838c26eafd5c53dc17cc2cae39b85f4f482a98a526427c4cbc` for both. They must not be treated as two independent image evidences until exact-SKU provenance is corrected.\n\nObserved duplicate source groups in this package: `" + json.dumps(shared, ensure_ascii=False) + "`.\n\n## Golden Reference\n\n`LK48-KD_MASTER_CLEAN_THREE_QUARTER.webp` is an output from the locked SVG/Blender reconstruction pipeline. Its QA report says `READY_FOR_OWNER_REVIEW` and explicitly says owner visual approval is still required. It is therefore classified as `BLENDER_RENDER_CANDIDATE_NOT_OWNER_APPROVED`, not as an owner-approved AI image. The notebook uses it only as an aesthetic reference and never as a product geometry source.\n\n## Rights gate\n\nOnly rows carrying the inherited `PASS_SUPPLIER_SCOPE` flag are eligible for a cloud run. Rows marked `RIGHTS_REVIEW` or `UNVERIFIED` remain blocked. The engine never converts technical inference into `RIGHTS_CLEARED` or `OWNER_APPROVED`.\n", encoding="utf-8")
    (output / "GPU_RUNTIME_REPORT.md").write_text("# WEB-IMG03.3E GPU runtime report\n\nStatus: `NOT_EXECUTED_IN_CODEX_SESSION`. No authenticated Google Colab GPU session was available to this run. The notebook contains the mandatory runtime proof and will fail closed if `torch.cuda.is_available()` is false.\n\nLocal evidence: GTX 1650, 4 GB VRAM, DirectML available, but PyTorch CUDA and ComfyUI were not installed. This is not a cloud inference result.\n", encoding="utf-8")
    write_csv(output / "MODEL_LICENSE_REGISTER.csv", [{"model_id": "runwayml/stable-diffusion-v1-5", "license": "READ_AT_COLAB_RUNTIME", "inference_status": "NOT_EXECUTED"}, {"model_id": "lllyasviel/sd-controlnet-canny", "license": "READ_AT_COLAB_RUNTIME", "inference_status": "NOT_EXECUTED"}])
    (output / "CHECKPOINT.json").write_text(json.dumps({"status": "NOT_STARTED_CLOUD_GPU_UNAVAILABLE", "records": [], "resume": "Run AUTO_IMAGE_RECONSTRUCTION_GPU.ipynb from the GPU proof cell; successful candidate pairs are skipped.", "owner_approved": False}, indent=2) + "\n", encoding="utf-8")
    (output / "RESUME_COMMAND.md").write_text("# Resume command\n\nOpen `AUTO_IMAGE_RECONSTRUCTION_GPU.ipynb` in Google Colab, select a GPU runtime, and run all cells. The notebook resumes from `CHECKPOINT.json` and does not rerun successful candidate pairs.\n", encoding="utf-8")


if __name__ == "__main__":
    main()
