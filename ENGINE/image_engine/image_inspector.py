"""Pixel and metadata inspection. Optional OCR is reported, never treated as sole QA."""
from hashlib import sha256
from pathlib import Path
from typing import Any, Dict


def inspect(path: Path) -> Dict[str, Any]:
    try:
        from PIL import Image
    except ImportError as exc:
        return {"path": str(path), "status": "BLOCKED_PILLOW_MISSING", "error": str(exc)}
    data = path.read_bytes()
    with Image.open(path) as image:
        rgba = image.convert("RGBA")
        pixels = list(rgba.getdata())
        total = max(1, len(pixels))
        white = sum(1 for r, g, b, a in pixels if r >= 248 and g >= 248 and b >= 248 and a >= 245)
        return {
            "path": str(path),
            "status": "INSPECTED",
            "format": image.format or "",
            "width": image.width,
            "height": image.height,
            "bytes": len(data),
            "sha256": sha256(data).hexdigest(),
            "white_ratio": round(white / total, 4),
            "square": image.width == image.height,
        }
