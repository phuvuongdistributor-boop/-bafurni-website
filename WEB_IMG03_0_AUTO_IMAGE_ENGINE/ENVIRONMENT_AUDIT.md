# Environment Audit

Audit date: 2026-12-05.

| Component | Observed result | Status |
|---|---|---|
| Node.js | v24.22.3 | AVAILABLE |
| Sharp | Resolved from Codex Node runtime | AVAILABLE; used |
| Tesseract.js | Resolved from Codex Node runtime | AVAILABLE; used |
| Python / Python 3 | Windows Store alias; executable runtime unavailable | BLOCKED |
| Pillow | Not testable without Python | NOT_AVAILABLE |
| OpenCV | Not testable without Python | NOT_AVAILABLE |
| PyTorch | Not testable without Python | NOT_AVAILABLE |
| ONNX Runtime | Not testable without Python | NOT_AVAILABLE |
| PaddleOCR | Not loaded | NOT_READY |
| BiRefNet / RMBG / SAM2 | No weights downloaded or inference run | NOT_READY |
| LaMa | No weights downloaded or inference run | NOT_READY |
| CPU | Intel Core i5-13400F, 10 cores / 16 logical processors | AVAILABLE |
| GPU | NVIDIA GeForce GTX 1650, 4096 MiB, driver 536.23 | DETECTED; NOT BENCHMARKED |
| RAM | Approximately 16.99 GB | AVAILABLE |
| C: free disk | Approximately 13.65 GB at audit | AVAILABLE WITH LIMIT |
| Paid API | None used | COMPLIANT |
| Google Drive | Connector read/write available; private upload/readback supported | AVAILABLE |
| Source images | Prior IMG02.2 staging assets readable locally | AVAILABLE |

The engine therefore uses a real Sharp CPU fallback and fails closed for
model-dependent segmentation/inpainting. It does not claim GPU or model
readiness from hardware detection alone.
