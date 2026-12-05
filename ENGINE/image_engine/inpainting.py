"""Inpainting adapter. It refuses to run without an explicit mask and model."""


def run(*, source, mask, output, method="opencv"):
    if method == "opencv":
        try:
            import cv2  # noqa: F401
        except ImportError:
            return {"status": "BLOCKED_OPENCV_MISSING", "output": str(output)}
        return {"status": "NOT_RUN_REQUIRES_REVIEWED_MASK", "output": str(output)}
    if method.lower() in {"lama", "diffusion"}:
        return {"status": "BLOCKED_MODEL_NOT_LOADED", "output": str(output)}
    return {"status": "UNSUPPORTED_METHOD", "output": str(output)}
