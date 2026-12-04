# BA_Furniture Image Standard v1

Audit date: 2026-12-04
Baseline branch: codex/web-img01-full-image-audit-20261204
Baseline commit: ab4648f02c7ef005e4f528291f63ed01bf9aad31

## Scope
This standard is applied to all image references found in the current storefront, product catalog, detail, related, compare, search, homepage, category, company, fallback, and placeholder paths. Product-role images are held to a white-background target (#FFFFFF); banners/editorial/brand assets are not forced into that target.

## Evidence rules
- An image must be opened and pixel-analyzed before it can be considered for PASS.
- HTTP 200, filename, URL, 'APPROVED', 'CLEANED', or 'READY' labels are not visual approval.
- Keep SKU, product name, colour/style/material and visible component counts consistent with evidence; otherwise use REVIEW/UNVERIFIED.
- Target composition is 1:1 where appropriate, full product visible, approximately 5–8% white margin, and no distortion. Detail/material crops may be valid for a detail role.
- Resolution buckets are technical: HIGH (short side >=1200), MEDIUM (800–1199), LOW (500–799), VERY_LOW (<500). A bucket is not an automatic pass/fail.
- OCR checks Vietnamese/English/numbers for phone, website, email, QR, advertising text, product codes, supplier names and third-party marks.
- Preserve provenance and rights uncertainty. Do not remove marks unless processing rights are verified.

## Status and error codes
Statuses: PASS, FAIL, REVIEW, UNVERIFIED, MISSING, BROKEN. REVIEW and UNVERIFIED are not counted as PASS. Error codes include PHONE_NUMBER, EXTERNAL_WEBSITE, EMAIL_ADDRESS, QR_CODE, TEXT_OVERLAY, THIRD_PARTY_LOGO, WATERMARK, NON_WHITE_BACKGROUND, LOW_RESOLUTION, BLUR, PIXELATION, COMPRESSION_ARTIFACT, DISTORTION, BAD_CROP, BAD_COMPOSITION, WRONG_PRODUCT, DUPLICATE, MISSING_IMAGE, BROKEN_URL, PLACEHOLDER, SOURCE_UNVERIFIED, RIGHTS_UNVERIFIED. Severity is Critical, High, Medium, or Low.

## IMG01 boundary
This audit does not edit, clean, crop, replace, AI-generate, or overwrite any image. Remediation suggestions are limited to KEEP, BACKGROUND_CLEAN, AUTHORIZED_TEXT_CLEAN, REPLACE_FROM_VERIFIED_SOURCE, RECOVER_EXISTING_ASSET, REQUEST_HIGH_RESOLUTION_SOURCE, MANUAL_REVIEW, RIGHTS_REVIEW, and MISSING_IMAGE_RECOVERY.
