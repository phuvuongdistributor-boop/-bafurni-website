# WEB-IMG01 Executive Summary

Date: 2026-12-04
Repository baseline: ab4648f02c7ef005e4f528291f63ed01bf9aad31
Branch: codex/web-img01-full-image-audit-20261204

## Coverage
- Catalog rows audited: 2606; unique image identities referenced: 2036; mapping rows: 5316.
- Pixel open/analysis coverage: 1784/2036; status counts: {"MISSING":249,"REVIEW":1535,"FAIL":249,"BROKEN":2,"UNVERIFIED":1}.
- OCR: COMPLETE; processed=2036; engine=eng+vie; all accessible records were opened for pixel analysis; OCR cap=10000
- Contact sheet files generated: 52.
- Product images are separated from banners/brand/editorial assets; relative declared paths not present in the branch are reported as MISSING.

## Important interpretation
This is a read-only evidence audit. 'PASS' is deliberately strict and does not mean commercial rights or product identity are proven unless the row says so. 'REVIEW'/'UNVERIFIED' are not passing results. No image, ProductDB record, UI, compare engine, or production deployment was changed.

## Priority signals
- LOW_RESOLUTION: 1703
- MISSING_IMAGE: 249
- NON_WHITE_BACKGROUND: 244
- TEXT_OVERLAY: 8
- EXTERNAL_WEBSITE: 5
- THIRD_PARTY_LOGO: 5
- PHONE_NUMBER: 4
- BROKEN_URL: 2

## Files
See the CSV inventory, mapping, visual/text/background/quality/duplicate/source/rights/remediation reports, TQ23 case study, portal and contact sheets in this folder.
