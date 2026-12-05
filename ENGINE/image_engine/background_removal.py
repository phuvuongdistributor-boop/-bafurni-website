"""Fail-closed background adapters.

RMBG/BiRefNet/SAM adapters are optional. The deterministic fallback only uses
an explicit mask and is therefore suitable for review candidates, not silent
production approval.
"""
from pathlib import Path
from typing import Iterable, Tuple


def threshold_mask(source: Path, output: Path, tolerance: int = 12) -> str:
    try:
        from PIL import Image
    except ImportError:
        return "BLOCKED_PILLOW_MISSING"
    with Image.open(source).convert("RGBA") as image:
        pixels = []
        for r, g, b, _a in image.getdata():
            pixels.append(0 if r >= 255 - tolerance and g >= 255 - tolerance and b >= 255 - tolerance else 255)
        mask = Image.new("L", image.size)
        mask.putdata(pixels)
        output.parent.mkdir(parents=True, exist_ok=True)
        mask.save(output, "PNG")
    return "THRESHOLD_MASK_CREATED"


def polygon_mask(size: Tuple[int, int], points: Iterable[Tuple[int, int]], output: Path) -> str:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return "BLOCKED_PILLOW_MISSING"
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).polygon(list(points), fill=255)
    output.parent.mkdir(parents=True, exist_ok=True)
    mask.save(output, "PNG")
    return "EXPLICIT_POLYGON_MASK_CREATED_MANUAL_REVIEW"


def requires_model_review(model_name: str) -> str:
    return f"{model_name}: MODEL_NOT_LOADED; MANUAL_REVIEW"
