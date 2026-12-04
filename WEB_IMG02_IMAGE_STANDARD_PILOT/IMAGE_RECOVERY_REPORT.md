# WEB-IMG02 Image Recovery Report

Date: 2026-12-04
Baseline: codex/web-img01-full-image-audit-20261204 @ 64833f0369a0e144bd0392f7df2ef958501ac62b

## Scope

- IMG01 identity-level inventory: 2036 unique identities; 249 MISSING; 2 BROKEN.
- IMG01 LOW_RESOLUTION identities re-evaluated: 1703.
- Recovery searched repository history/tree, local Windows workspaces, Drive metadata/search, and ProductDB current/archive trails.
- No production mapping, ProductDB, or active website asset was modified.

## Recovery outcome

- 1 missing/broken identity recovered to staging in this run (LK48-KD from Vinamax product-page HTML).
- 250 identities remain unrecovered after the scoped search.
- 2 pilot SKU(s) have existing local/source candidates staged for review; these are not production replacements.
- GHE_NHAP: 88 missing identities; archive evidence points to Excel/PDF local asset paths, but no corresponding file was found in accessible repo/local/Drive staging.
- Tủ Gia Công: 92 missing identities; ProductDB archive/current trails identify Vinamax product pages and expected local paths, but no bulk asset bundle was accessible.
- Tủ Gia Công 2: 68 missing identities; expected replacement paths are present in ProductDB trails, but no matching files were found in accessible staging.

## Rights boundary

Source availability, HTTP success, ProductDB labels, or prior labels such as READY/CLEANED are not treated as permission to edit or redistribute. The 12 pilot source records are held at RIGHTS_REVIEW and are not processed.

See MISSING_IMAGE_RECOVERY.csv for identity-level evidence and HIGH_RESOLUTION_RECOVERY.csv for the 1703 low-resolution records.
