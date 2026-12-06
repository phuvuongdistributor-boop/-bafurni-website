import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from image_engine.pipeline import run, select_adapter_mode


class PipelineTests(unittest.TestCase):
    def test_reconstruct_3d_is_only_a_failed_clean_replace_fallback(self):
        self.assertEqual(
            select_adapter_mode({
                "mode": "RECONSTRUCT_3D",
                "attempts": {"CLEAN": "FAILED", "SOURCE_REPLACE": "BLOCKED"},
            }),
            "RECONSTRUCT_3D",
        )
        self.assertEqual(
            select_adapter_mode({
                "mode": "RECONSTRUCT_3D",
                "attempts": {"CLEAN": "SUCCESS", "SOURCE_REPLACE": "FAILED"},
            }),
            "MANUAL_REVIEW",
        )

    def test_delegate_is_not_completed_and_resume_retries(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            config = root / "config.json"
            manifest = root / "manifest.json"
            output = root / "output"
            config.write_text(json.dumps({"standard": "IMAGE_STANDARD_V4"}), encoding="utf-8")
            manifest.write_text(json.dumps([{"sku": "TEST-01"}]), encoding="utf-8")

            delegated = run(config, manifest, output, adapter=lambda *_: {"status": "DELEGATE_TO_ADAPTERS"})
            self.assertEqual(delegated[0]["status"], "PENDING")
            checkpoint = json.loads((output / "checkpoint.json").read_text(encoding="utf-8"))
            self.assertEqual(checkpoint["completed"], [])

            def real_adapter(item, _config, destination):
                path = destination / "TEST-01.png"
                Image.new("RGB", (4, 4), "white").save(str(path), format="PNG")
                digest = hashlib.sha256(path.read_bytes()).hexdigest()
                return {"status": "SUCCESS", "output_path": str(path), "sha256": digest, "qa_status": "PASS"}

            completed = run(config, manifest, output, adapter=real_adapter)
            self.assertEqual(completed[0]["status"], "SUCCESS")
            checkpoint = json.loads((output / "checkpoint.json").read_text(encoding="utf-8"))
            self.assertEqual(checkpoint["completed"], ["TEST-01"])
            resumed = run(config, manifest, output, adapter=lambda *_: {"status": "FAILED"})
            self.assertEqual(resumed[0]["status"], "RESUMED_ALREADY_COMPLETED")


if __name__ == "__main__":
    unittest.main()
