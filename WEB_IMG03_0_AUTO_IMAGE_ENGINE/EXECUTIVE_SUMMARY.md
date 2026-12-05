# WEB-IMG03.0 — AUTO IMAGE CLEANING ENGINE

Mode: `STAGING_ONLY` — maximum 4 pilot SKU.

Parent commit: `e6ca4f9c35c6da70615b65fcfa20893358383989`

## Result

- Engine architecture implemented under `ENGINE/` with source resolver, inspector, mask/background adapters, text/watermark adapters, inpainting fail-closed adapter, optimizer, QC, manifest and pipeline modules.
- Real local pilot executed by `ENGINE/node_engine_runner.js` using Sharp and Tesseract.js on CPU.
- Pilot: 4 SKU.
- Ready for owner review: 2 — TQ23 and CT2010H5.
- Blocked/manual review: 2 — AT120 and LK48-KD.
- Real masks: 4.
- Final MASTER_CLEAN outputs: 2; review candidates for blocked SKU: 2.
- MARKETING_WATERMARK outputs: 2.
- Node integration tests: PASS 9/9.
- Python tests: not executed because Python is unavailable on the host.

## Model status

Sharp deterministic processing and Tesseract.js OCR actually ran. OpenCV,
PaddleOCR, BiRefNet, RMBG, SAM2, LaMa and PyTorch/ONNX model inference did not
run; no model is marked READY. The NVIDIA GTX 1650 was detected but not used
for a fabricated benchmark.

## Special cases

- AT120: threshold mask candidate generated, but theone.vn watermark remains on
  product pixels; the candidate is BLOCKED and not exported as final clean.
- LK48-KD: deterministic polygon mask candidate generated, but showroom and
  VI FURNITURE watermark/product overlap remain; the candidate is BLOCKED and
  not exported as final clean.
- TQ23 and CT2010H5: clean control/benchmark cases passed technical QA and
  received one locked V4 marketing overlay each.

No original asset, ProductDB, website runtime, production image mapping, main
branch or deployment was changed.
