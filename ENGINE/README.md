# BA_Furniture AUTO_IMAGE_ENGINE

The engine is staging-only. It keeps `ORIGINAL` immutable, resolves exact SKU
sources, records SHA-256/provenance, fails closed when a model or rights scope
is missing, and separates `MASTER_CLEAN` from `MARKETING_WATERMARK`.

## Local execution in this environment

Python is not installed in the current Windows host. The pilot is therefore
executed by `node_engine_runner.js`, a real Sharp/Tesseract adapter that uses
the same locked V4 config and emits real image files. It is not a model-based
segmentation claim.

```powershell
node ENGINE/node_engine_runner.js
node TESTS/run_node_tests.js
```

## Python/Colab execution

On a Python host or Colab:

```bash
pip install -r requirements.txt
python -m image_engine.pipeline --config CONFIG/image_standard_v4.json --input-manifest CONFIG/pilot_sources.json --output ./run --dry-run
```

The optional model adapters remain disabled until their weights are downloaded,
license is reviewed, and inference is benchmarked on the target device.
