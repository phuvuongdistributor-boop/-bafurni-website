"""Fail-closed batch orchestration for Colab or a Python host.

The previous implementation treated ``DELEGATE_TO_ADAPTERS`` as completed even
though no adapter had run.  This module now owns the job state machine and
only records ``SUCCESS`` in ``completed`` after a real adapter output passes
the file, hash, and technical-QA gates.
"""
import argparse
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, Iterable, Optional

from .manifest import write_json


VALID_STATUSES = {
    "PENDING",
    "PROCESSING",
    "SUCCESS",
    "FAILED",
    "BLOCKED",
    "MANUAL_REVIEW",
}

# Adapter modes are separate from job statuses.  3D reconstruction is a
# fail-closed fallback after both CLEAN and SOURCE_REPLACE fail.
ADAPTER_MODES = ("KEEP", "CLEAN", "SOURCE_REPLACE", "RECONSTRUCT_3D")
FAILURE_STATES = ("FAILED", "BLOCKED", "MANUAL_REVIEW", "NOT_FOUND")


def select_adapter_mode(item: Dict) -> str:
    """Select the first viable image path, with 3D as a fallback."""
    requested = item.get("mode")
    attempts = item.get("attempts", {}) or {}
    if requested in ("KEEP", "CLEAN", "SOURCE_REPLACE"):
        return requested
    if requested == "RECONSTRUCT_3D":
        clean = attempts.get("CLEAN", item.get("clean_attempt_status"))
        replacement = attempts.get("SOURCE_REPLACE", item.get("source_replace_attempt_status"))
        if clean in FAILURE_STATES and replacement in FAILURE_STATES:
            return "RECONSTRUCT_3D"
        return "MANUAL_REVIEW"
    for mode in ("KEEP", "CLEAN", "SOURCE_REPLACE"):
        if attempts.get(mode) == "SUCCESS":
            return mode
    if attempts.get("CLEAN") in FAILURE_STATES and attempts.get("SOURCE_REPLACE") in FAILURE_STATES:
        return "RECONSTRUCT_3D"
    return "MANUAL_REVIEW"


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _verify_output(result: Dict) -> Dict:
    """Validate a real image output and return a technical-gate record."""
    issues = []
    output_path = result.get("output_path")
    if not output_path:
        issues.append("OUTPUT_PATH_MISSING")
        return {"passed": False, "issues": issues}
    path = Path(output_path)
    if not path.is_file():
        issues.append("OUTPUT_FILE_MISSING")
        return {"passed": False, "issues": issues}
    try:
        from PIL import Image

        with Image.open(str(path)) as image:
            image.verify()
    except Exception as exc:  # pragma: no cover - exact decoder varies by host
        issues.append("OUTPUT_FILE_NOT_OPENABLE:%s" % exc.__class__.__name__)
    actual_sha = _sha256(path)
    if result.get("sha256") and result["sha256"] != actual_sha:
        issues.append("SHA256_MISMATCH")
    if not result.get("sha256"):
        issues.append("SHA256_MISSING")
    qa_status = result.get("qa_status")
    if qa_status not in ("PASS", "PASS_TECHNICAL", "PASS_TECHNICAL_GATE"):
        issues.append("QA_GATE_NOT_PASSED")
    return {
        "passed": not issues,
        "issues": issues,
        "sha256": actual_sha,
        "output_path": str(path),
    }


def _write_checkpoint(path: Path, state: Dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    temp.replace(path)


def _load_checkpoint(path: Path) -> Dict:
    if not path.exists():
        return {"version": 2, "jobs": {}, "completed": []}
    loaded = json.loads(path.read_text(encoding="utf-8"))
    loaded.setdefault("version", 2)
    loaded.setdefault("jobs", {})
    loaded.setdefault("completed", [])
    return loaded


def _normalise_status(status: Optional[str]) -> str:
    # This value is an instruction to an adapter layer, not a completed job.
    if status in (None, "DELEGATE_TO_ADAPTERS"):
        return "PENDING"
    if status not in VALID_STATUSES:
        return "FAILED"
    return status


def run(
    config_path: Path,
    input_manifest: Path,
    output_dir: Path,
    dry_run: bool = False,
    resume: bool = True,
    adapter: Optional[Callable[[Dict, Dict, Path], Dict]] = None,
):
    config = json.loads(config_path.read_text(encoding="utf-8"))
    manifest = json.loads(input_manifest.read_text(encoding="utf-8"))
    checkpoint_path = output_dir / "checkpoint.json"
    state = _load_checkpoint(checkpoint_path) if resume else {"version": 2, "jobs": {}, "completed": []}
    rows = []

    for item in manifest:
        sku = item["sku"]
        previous = state["jobs"].get(sku, {})
        if previous.get("status") == "SUCCESS":
            verification = _verify_output(previous.get("result", {}))
            if verification["passed"]:
                rows.append({
                    "sku": sku,
                    "status": "RESUMED_ALREADY_COMPLETED",
                    "sha256": verification["sha256"],
                    "result": previous.get("result", {}),
                })
                continue
            previous["status"] = "PENDING"
            previous["resume_reason"] = verification["issues"]

        if dry_run:
            state["jobs"][sku] = {"status": "PENDING", "updated_at": _now(), "dry_run": True}
            _write_checkpoint(checkpoint_path, state)
            rows.append({"sku": sku, "status": "PENDING", "dry_run": True})
            continue

        attempt = int(previous.get("attempt", 0)) + 1
        state["jobs"][sku] = {"status": "PROCESSING", "attempt": attempt, "updated_at": _now()}
        _write_checkpoint(checkpoint_path, state)

        if adapter is None:
            result = {"status": "PENDING", "note": "No adapter supplied; no completion recorded."}
        else:
            try:
                result = adapter(item, config, output_dir) or {}
            except Exception as exc:  # fail the job but preserve resumability
                result = {"status": "FAILED", "error": "%s: %s" % (exc.__class__.__name__, exc)}

        adapter_status = result.get("status")
        status = _normalise_status(adapter_status)
        if adapter_status == "DELEGATE_TO_ADAPTERS":
            result["note"] = "Adapter delegation returned without execution; checkpoint remains non-complete."
        if status == "SUCCESS":
            verification = _verify_output(result)
            if verification["passed"]:
                result["sha256"] = verification["sha256"]
                state["jobs"][sku] = {"status": "SUCCESS", "attempt": attempt, "updated_at": _now(), "result": result}
                state["completed"] = sorted([key for key, job in state["jobs"].items() if job.get("status") == "SUCCESS"])
                _write_checkpoint(checkpoint_path, state)
                rows.append({
                    "sku": sku,
                    "status": "SUCCESS",
                    "sha256": verification["sha256"],
                    "result": result,
                })
                continue
            status = "FAILED"
            result["technical_gate"] = verification

        state["jobs"][sku] = {"status": status, "attempt": attempt, "updated_at": _now(), "result": result}
        state["completed"] = sorted([key for key, job in state["jobs"].items() if job.get("status") == "SUCCESS"])
        _write_checkpoint(checkpoint_path, state)
        rows.append({"sku": sku, "status": status, "result": result})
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
