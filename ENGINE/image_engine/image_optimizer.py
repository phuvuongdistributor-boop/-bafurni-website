"""WebP optimization with bounded quality sweeps."""
from pathlib import Path
from typing import Iterable, List, Dict


def benchmark_webp(source: Path, output_dir: Path, qualities: Iterable[int] = (75, 80, 85, 90, 95)) -> List[Dict]:
    try:
        from PIL import Image
    except ImportError as exc:
        return [{"status": "BLOCKED_PILLOW_MISSING", "error": str(exc)}]
    rows = []
    with Image.open(source).convert("RGBA") as image:
        output_dir.mkdir(parents=True, exist_ok=True)
        for quality in qualities:
            output = output_dir / f"{source.stem}.q{quality}.webp"
            image.save(output, "WEBP", quality=quality, method=6)
            rows.append({"quality": quality, "bytes": output.stat().st_size, "path": str(output)})
    return rows
