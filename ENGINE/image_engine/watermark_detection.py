"""Watermark/text residue checks and locked V4 configuration validation."""
from pathlib import Path
from typing import Dict


def validate_v4(config: Dict) -> None:
    required = {
        "text": "0929.878.666",
        "opacity": 0.08,
        "rotationDegrees": -50,
        "fontWeight": 600,
        "fontColor": "#555555",
        "fontSizeRatio": 0.056,
        "repeat": 1,
    }
    for key, expected in required.items():
        if config.get(key) != expected:
            raise ValueError(f"locked watermark mismatch: {key}={config.get(key)!r}, expected {expected!r}")
    if config.get("position") != "exact image center":
        raise ValueError("watermark must be centered")


def classify_text_residue(ocr_text: str, source_group: str = "") -> str:
    normalized = (ocr_text or "").lower()
    if any(token in normalized for token in ("theone", "furniture", "vinamax", "http", ".vn")):
        return "THIRD_PARTY_TEXT_OR_WATERMARK_REVIEW"
    return "NO_KNOWN_RESIDUE_FROM_OCR_ONLY"
