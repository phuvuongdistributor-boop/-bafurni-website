"""Product-aware QA primitives; full-image SSIM is intentionally not used alone."""
from typing import Dict


def evaluate(*, source: Dict, output: Dict, text_residue: str, exact_variant: bool) -> Dict:
    issues = []
    if not exact_variant:
        issues.append("EXACT_VARIANT_NOT_ESTABLISHED")
    if text_residue == "THIRD_PARTY_TEXT_OR_WATERMARK_REVIEW":
        issues.append("TEXT_OR_WATERMARK_RESIDUE")
    if output.get("width") != output.get("height"):
        issues.append("NON_SQUARE_OUTPUT")
    return {"status": "PASS_TECHNICAL" if not issues else "MANUAL_REVIEW", "issues": issues}
