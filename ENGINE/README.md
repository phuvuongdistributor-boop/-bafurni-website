# BA_Furniture AUTO_IMAGE_ENGINE

The engine is staging-only. It keeps `ORIGINAL` immutable, resolves exact SKU
sources, records SHA-256/provenance, fails closed when a model or rights scope
is missing, and separates `MASTER_CLEAN` from `MARKETING_WATERMARK`.

## WEB-IMG03.1 real AI execution

The pilot uses `real_ai_pilot.py` with a pinned BiRefNet_lite-matting 512 ONNX
model. DirectML is selected when available, followed by CUDA and then CPU.
The runner writes actual masks and candidates, and the pipeline only marks a
job `SUCCESS` after file-open, SHA-256, and technical-QA gates pass.

The full 1024px BiRefNet_lite ONNX export was also tested but exceeded the
available CPU/GPU memory on this host. The 512px MIT model was used for the
real four-SKU pilot. LK48-KD remains `MANUAL_REVIEW` because its real mask was
empty; no fallback candidate is promoted automatically.

```powershell
python ENGINE/real_ai_pilot.py --model <MODEL_PATH> --manifest CONFIG/real_ai_pilot_sources.json --pilot-root <PILOT_ROOT> --output <OUTPUT> --config CONFIG/image_standard_v4.json
python ENGINE/finalize_real_ai_pilot.py --output <OUTPUT>
```

## Python/Colab execution

On a Python host or Colab:

```bash
pip install -r requirements.txt
python -m image_engine.pipeline --config CONFIG/image_standard_v4.json --input-manifest CONFIG/pilot_sources.json --output ./run --dry-run
```

For Colab, use `notebooks/AUTO_IMAGE_ENGINE_COLAB.ipynb`. It mounts Drive,
clones the exact branch, installs `requirements-real-ai.txt` plus the GPU ONNX
runtime, verifies the model SHA-256, executes the four-SKU pilot, and writes
the review package back to Drive.

## Parametric 3D fallback

`image_engine/reconstruction_3d.py` is a deterministic CPU fallback for
`RECONSTRUCT_3D`. It exports an OBJ/MTL mesh and a 1200×1200 catalog render.
The pipeline selects this mode only after CLEAN and SOURCE_REPLACE are
explicitly failed or blocked. The current pilot is LK48-KD only and keeps
unknown dimensions and hardware in `MANUAL_REVIEW`; the render is never
represented as a photograph.
