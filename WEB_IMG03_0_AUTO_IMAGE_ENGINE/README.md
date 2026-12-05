# WEB-IMG03.0 AUTO IMAGE CLEANING ENGINE

Pilot scope: `AT120`, `LK48-KD`, `TQ23`, `CT2010H5`.

The engine has two execution paths:

1. `ENGINE/image_engine/` is the Python/Colab architecture with batch, dry-run,
   resume/checkpoint, retry/idempotency and fail-closed optional adapters.
2. `ENGINE/node_engine_runner.js` is the executable local fallback used in this
   host because Python is unavailable. It ran Sharp and Tesseract.js on CPU and
   generated the actual pilot image files.

Run locally:

```powershell
node ENGINE/node_engine_runner.js
node TESTS/run_node_tests.js
```

Run on Python/Colab after installing reviewed dependencies:

```bash
pip install -r requirements.txt
python -m image_engine.pipeline --config CONFIG/image_standard_v4.json --input-manifest CONFIG/pilot_sources.json --output ./run --dry-run
```

Review package: `CONTACT_SHEETS/PILOT_4_SKU_ENGINE_REVIEW.jpg`.

AT120 and LK48-KD remain blocked; candidates are not production-ready and no
model or GPU readiness is claimed.
