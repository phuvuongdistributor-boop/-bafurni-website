"""Exact-SKU source resolution with provenance and SHA-256 verification."""
from dataclasses import dataclass, asdict
from hashlib import sha256
from mimetypes import guess_type
from pathlib import Path
from typing import Iterable, Optional
from urllib.request import Request, urlopen


IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".avif"}


@dataclass
class SourceCandidate:
    sku: str
    path_or_url: str
    source_type: str
    provenance: str
    authorization_scope: str
    exact_variant: bool = False
    http_status: Optional[int] = None
    mime_type: str = ""
    width: Optional[int] = None
    height: Optional[int] = None
    sha256: str = ""
    status: str = "UNVERIFIED"

    def to_dict(self):
        return asdict(self)


def sha256_file(path: Path) -> str:
    digest = sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _candidate_paths(root: Path, sku: str) -> Iterable[Path]:
    for ext in IMAGE_EXTENSIONS:
        yield root / f"{sku}{ext}"
        yield root / sku / f"{sku}{ext}"


def resolve_local(sku: str, roots: Iterable[Path], authorization_scope: str) -> Optional[SourceCandidate]:
    """Resolve only exact filename/SKU paths; never substitute a similar SKU."""
    for root in roots:
        if not root:
            continue
        root = Path(root)
        for candidate in _candidate_paths(root, sku):
            if candidate.is_file():
                return SourceCandidate(
                    sku=sku,
                    path_or_url=str(candidate),
                    source_type="LOCAL_EXACT_SKU",
                    provenance=str(candidate),
                    authorization_scope=authorization_scope,
                    exact_variant=True,
                    mime_type=guess_type(candidate.name)[0] or "",
                    sha256=sha256_file(candidate),
                    status="BINARY_FOUND",
                )
    return None


def resolve_url(sku: str, url: str, provenance: str, authorization_scope: str, exact_variant: bool) -> SourceCandidate:
    """Fetch metadata only; callers decide whether download is authorized."""
    request = Request(url, headers={"User-Agent": "BAFurniture-AutoImageEngine/0.1"}, method="HEAD")
    try:
        with urlopen(request, timeout=20) as response:
            return SourceCandidate(
                sku=sku,
                path_or_url=url,
                source_type="WEB_EXACT_OR_DECLARED",
                provenance=provenance,
                authorization_scope=authorization_scope,
                exact_variant=exact_variant,
                http_status=getattr(response, "status", None),
                mime_type=response.headers.get_content_type(),
                status="REMOTE_METADATA_FOUND",
            )
    except Exception as exc:  # fail closed and retain evidence
        result = SourceCandidate(sku, url, "WEB_EXACT_OR_DECLARED", provenance, authorization_scope, exact_variant)
        result.status = f"REMOTE_METADATA_ERROR:{type(exc).__name__}"
        return result
