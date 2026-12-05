"""OCR adapter registry with explicit availability and license notes."""
from dataclasses import dataclass
from typing import Optional


@dataclass
class TextDetectionResult:
    engine: str
    status: str
    text: str = ""
    error: str = ""


def detect(path: str, engine: str = "tesseract") -> TextDetectionResult:
    if engine == "tesseract":
        try:
            import pytesseract
            from PIL import Image
            return TextDetectionResult("pytesseract", "EXECUTED", pytesseract.image_to_string(Image.open(path), lang="eng"))
        except Exception as exc:
            return TextDetectionResult("pytesseract", "NOT_AVAILABLE", error=str(exc))
    if engine == "paddleocr":
        return TextDetectionResult("PaddleOCR", "NOT_LOADED", error="Optional model/runtime not installed")
    return TextDetectionResult(engine, "UNSUPPORTED", error="No adapter registered")
