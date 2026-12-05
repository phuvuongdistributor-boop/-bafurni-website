"""Batch/dry-run/resume/checkpoint orchestration for Colab or a Python host."""
import argparse
import json
from pathlib import Path

from .manifest import write_json


def run(config_path: Path, input_manifest: Path, output_dir: Path, dry_run: bool = False, resume: bool = True):
    config = json.loads(config_path.read_text(encoding="utf-8"))
    manifest = json.loads(input_manifest.read_text(encoding="utf-8"))
    checkpoint_path = output_dir / "checkpoint.json"
    completed = set()
    if resume and checkpoint_path.exists():
        completed = set(json.loads(checkpoint_path.read_text(encoding="utf-8")).get("completed", []))
    rows = []
    for item in manifest:
        sku = item["sku"]
        if sku in completed:
            rows.append({"sku": sku, "status": "RESUMED_ALREADY_COMPLETED"})
            continue
        if dry_run:
            rows.append({"sku": sku, "status": "DRY_RUN"})
            continue
        rows.append({"sku": sku, "status": "DELEGATE_TO_ADAPTERS"})
        completed.add(sku)
        write_json(checkpoint_path, {"completed": sorted(completed), "config": config.get("standard", "IMAGE_STANDARD_V4")})
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--input-manifest", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-resume", action="store_true")
    args = parser.parse_args()
    print(json.dumps(run(args.config, args.input_manifest, args.output, args.dry_run, not args.no_resume), ensure_ascii=False))


if __name__ == "__main__":
    main()
