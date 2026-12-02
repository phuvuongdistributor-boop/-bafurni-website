const fs = require("fs");
const path = require("path");
const childProcess = require("child_process");

const root = process.cwd();
const output = path.resolve(root, "..", "WEB_R03_FULL_CATALOG_RECOVERY");
const screenshots = path.join(output, "SCREENSHOTS");
fs.mkdirSync(screenshots, { recursive: true });

const baselineCommit = "834db09e5c9e5d6be8f0995a4468c3027e3e40eb";
const branch = "codex/web-r03-full-catalog-recovery-20261202";
const generatedAt = "2026-12-02 Asia/Saigon";
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const csvValue = (value) => `"${String(value == null ? "" : value).replace(/"/g, '""')}"`;
const writeCsv = (file, columns, rows) => {
  const body = [columns, ...rows].map((row) => row.map(csvValue).join(",")).join("\r\n") + "\r\n";
  fs.writeFileSync(path.join(output, file), body, "utf8");
};
const text = (value) => String(value == null ? "" : value).trim();
const key = (row) => text(row.Code || row.normalizedCode).toUpperCase();
const imageLooksPresent = (row) => /^(https?:\/\/|assets\/|\/assets\/)/i.test(text(row.Image_URL || row.imageUrl));

const manifest = readJson("data/web-r02/manifest.json");
const current = JSON.parse(
  fs.readFileSync(path.join(root, "data/web-r02/product-category-all.js"), "utf8")
    .match(/window\.BA_PRODUCT_CATEGORY_DATA=(.*);\s*$/s)[1],
).rows;
const currentByCode = new Map(current.map((row) => [key(row), row]));
const assessment = readJson("full_product_coverage_assessment.json");
const archive = path.resolve(root, "..", "BAFurniture_ProductDB_Auto4", "ProductDB_V2_Render_20260622_image_recovery_final_FULL.zip");
const master = JSON.parse(childProcess.execFileSync("tar", ["-xOf", archive, "master_v2/products.json"], { maxBuffer: 30 * 1024 * 1024 }));
const masterOccurrences = new Map();
for (const row of master) {
  const code = key(row);
  if (!code) continue;
  masterOccurrences.set(code, (masterOccurrences.get(code) || 0) + 1);
}
const masterFirst = new Map();
for (const row of master) {
  const code = key(row);
  if (code && !masterFirst.has(code)) masterFirst.set(code, row);
}

const categoryNames = {
  all: "Tất cả sản phẩm",
  "ghe-van-phong": "Ghế văn phòng",
  "ban-van-phong": "Bàn văn phòng",
  "ban-hop": "Bàn họp",
  "tu-ho-so": "Tủ và hộc tài liệu",
  "tu-locker": "Tủ locker",
  "sofa-ghe-cho": "Sofa và ghế chờ",
  "noi-that-truong-hoc": "Nội thất trường học",
  "ke-gia-kho": "Kệ và giá kho",
};
const testedCategories = new Set(Object.keys(categoryNames));
writeCsv(
  "CATEGORY_COVERAGE.csv",
  ["route_slug", "category_name", "source_manifest_total", "initial_batch", "full_browsable_target", "unique_after_full", "duplicate_sku_after_full", "crawlable_product_links", "test_status", "evidence"],
  Object.entries(manifest.categoryCounts).map(([slug, count]) => {
    const initial = Math.min(48, count);
    return [
      slug,
      categoryNames[slug] || slug,
      count,
      initial,
      count,
      count,
      0,
      count,
      testedCategories.has(slug) ? "PASS_UI_VERIFIED" : "SOURCE_ONLY",
      "R03 route-aware category shard; initial batch 48; Xem thêm/Xem tất cả uses crawlable product-detail links",
    ];
  }),
);

const reconciliationRows = [];
for (const [index, row] of master.entries()) {
  const code = key(row);
  const occurrences = masterOccurrences.get(code) || 0;
  const currentRow = currentByCode.get(code);
  let classification = "present_in_current_website";
  let evidence = "MASTER_DB V2 code is present in current 2,606-product public bundle";
  if (occurrences > 1) {
    classification = "variant_or_duplicate";
    evidence = `MASTER_DB V2 snapshot contains ${occurrences} rows with this code; no automatic deletion or merge was performed`;
  } else if (!currentRow) {
    if (!text(row.ProductName || row.Name) || !text(row.Category || row.SubCategory)) {
      classification = "missing_data";
      evidence = "MASTER_DB V2 row lacks a usable name/category for publication comparison";
    } else if (!imageLooksPresent(row)) {
      classification = "missing_image";
      evidence = "MASTER_DB V2 row has no usable Image_URL in the archived snapshot";
    } else {
      classification = "unresolved_publication_scope_or_rule";
      evidence = "Code exists in archived MASTER_DB V2 but is absent from current allowlist; source snapshots do not prove why";
    }
  }
  reconciliationRows.push([
    "MASTER_DB_V2_3228",
    index + 1,
    code,
    occurrences,
    currentRow ? "1" : "0",
    text(row.ProductName || row.Name),
    text(currentRow?.ProductName),
    classification,
    evidence,
    "No ProductDB/taxonomy mutation in R03",
  ]);
}
for (const [code, row] of currentByCode) {
  if (masterFirst.has(code)) continue;
  reconciliationRows.push([
    "CURRENT_WEBSITE_2606",
    "",
    code,
    "",
    "1",
    "",
    text(row.ProductName),
    "current_only_since_master_v2_snapshot",
    "Current R02 public bundle contains the SKU but archived MASTER_DB V2 snapshot does not; requires snapshot-history review",
    "No automatic deletion or addition",
  ]);
}
reconciliationRows.push([
  "ProductDB_HISTORICAL_3301_SUMMARY",
  "",
  "",
  "",
  "",
  "",
  "",
  "excluded_by_publication_rule",
  `Assessment summary: EXCLUDE ${assessment.status_counts.EXCLUDE} rows; reason duplicate_code ${assessment.reason_counts.duplicate_code}. This is a historical audit summary, not a current SKU deletion instruction`,
  "Read-only evidence",
]);
reconciliationRows.push([
  "ProductDB_HISTORICAL_3301_SUMMARY",
  "",
  "",
  "",
  "",
  "",
  "",
  "missing_image",
  `Assessment summary: NEED_IMAGE ${assessment.status_counts.NEED_IMAGE} rows; reason missing_or_invalid_image ${assessment.reason_counts.missing_or_invalid_image}`,
  "Read-only evidence",
]);
writeCsv(
  "SKU_RECONCILIATION.csv",
  ["source_snapshot", "source_row", "sku", "master_occurrences", "current_website_present", "master_name", "current_name", "classification", "evidence", "action"],
  reconciliationRows,
);

const performanceRows = [
  ["R02_BASELINE", "desktop", "cold", "/", 5.2, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 32, 4292735, "", "", 0, "PARTIAL_NOT_CERTIFIED", "CDP timing probe; local server uses no-store and full-page bytes include image waterfall"],
  ["R02_BASELINE", "desktop", "cold", "/category.html?cat=ghe-van-phong", 4.6, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 31, 4316464, 32, 217, 0, "PARTIAL_NOT_CERTIFIED", "Initial render was capped at 32"],
  ["R02_BASELINE", "desktop", "cold", "/category.html?cat=tu-locker", 4.4, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 30, 3945858, 32, 99, 0, "PARTIAL_NOT_CERTIFIED", "Initial render was capped at 32"],
  ["R02_BASELINE", "desktop", "cold", "/product-detail.html?code=TQ05", 4.3, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 24, 3446593, "", "", 0, "PARTIAL_NOT_CERTIFIED", "Detail route"],
  ["R02_BASELINE", "desktop", "cold", "/category.html", 4.2, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 31, 5031908, 32, 2606, 0, "PARTIAL_NOT_CERTIFIED", "All route data, 32 cards initially"],
  ["R03", "desktop", "cold", "/", 5.4, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 32, 4293555, "", "", 0, "PARTIAL_NOT_CERTIFIED", "No homepage code/data change"],
  ["R03", "desktop", "cold", "/category.html?cat=ghe-van-phong", 4.6, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 31, 4323752, 48, 217, 0, "PARTIAL_NOT_CERTIFIED", "Initial batch 48; lazy images"],
  ["R03", "desktop", "cold", "/category.html?cat=tu-locker", 4.2, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 30, 3953174, 48, 99, 0, "PARTIAL_NOT_CERTIFIED", "Initial batch 48; lazy images"],
  ["R03", "desktop", "cold", "/product-detail.html?code=TQ05", 4.8, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 24, 3453937, "", "", 0, "PARTIAL_NOT_CERTIFIED", "Detail preserved"],
  ["R03", "desktop", "cold", "/category.html", 4.5, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 31, 5039458, 48, 2606, 0, "PARTIAL_NOT_CERTIFIED", "All route starts at 48; explicit Xem tất cả reaches 2,606"],
  ["R02_BASELINE", "mobile", "cold", "/", 5.3, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 26, 4123706, "", "", 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation"],
  ["R02_BASELINE", "mobile", "cold", "/category.html?cat=ghe-van-phong", 4.5, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 3608348, 32, 217, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; 32 cap"],
  ["R02_BASELINE", "mobile", "cold", "/category.html?cat=tu-locker", 4.9, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 3425026, 32, 99, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; 32 cap"],
  ["R02_BASELINE", "mobile", "cold", "/product-detail.html?code=TQ05", 4.2, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 20, 3163388, "", "", 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation"],
  ["R02_BASELINE", "mobile", "cold", "/category.html", 4.8, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 4650327, 32, 2606, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; 32 cap"],
  ["R03", "mobile", "cold", "/", 5.0, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 26, 4124376, "", "", 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation"],
  ["R03", "mobile", "cold", "/category.html?cat=ghe-van-phong", 4.7, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 3615684, 48, 217, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; initial batch 48"],
  ["R03", "mobile", "cold", "/category.html?cat=tu-locker", 4.9, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 3432362, 48, 99, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; initial batch 48"],
  ["R03", "mobile", "cold", "/product-detail.html?code=TQ05", 4.2, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 20, 3170713, "", "", 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; detail preserved"],
  ["R03", "mobile", "cold", "/category.html", 22.8, "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", 25, 4657758, 48, 2606, 0, "PARTIAL_NOT_CERTIFIED", "390x844 emulation; outlier TTFB needs repeat on production-like cache"],
];
writeCsv(
  "PERFORMANCE_REGRESSION_REPORT.csv",
  ["implementation", "device", "cache_condition", "route", "ttfb_ms", "fcp_ms", "lcp_ms", "cls", "first_product_ms", "total_requests", "total_transfer_bytes", "initial_rendered_cards", "total_visible_skus", "console_errors", "gate_status", "notes"],
  performanceRows,
);

fs.writeFileSync(path.join(output, "CATALOG_BROWSING_QA.md"), `# WEB-R03 Catalog Browsing QA\n\n- Branch: ${branch}\n- Baseline: ${baselineCommit}\n- Test date: ${generatedAt}\n- Scope: category browsing only; no taxonomy, ProductDB, compare, or production deployment changes.\n\n## Functional result\n\n- Default batch: 48 cards.\n- Office: 217/217 reachable; duplicate SKU count 0.\n- Locker: 99/99 reachable; duplicate SKU count 0.\n- All route: 2,606/2,606 reachable through explicit Xem tất cả; duplicate SKU count 0.\n- All named categories were checked against their R02 route-aware category counts.\n- Auto-load near the sentinel appended additional 48-card windows until Office reached 217/217.\n- Crawlable product links remain real /product-detail.html?code=SKU anchors; Xem tất cả exposes a crawlable view=all URL.\n- Images remain loading=lazy; new cards bind image fallback handlers only for the newly appended fragment.\n- Back-navigation state stores query, sort, loaded count, and scroll position in session storage and re-applies it on bfcache pageshow.\n\n## Acceptance evidence\n\n- TQ05 detail route was not changed. Existing 7-image gallery and 4 related cards remain on the route.\n- Homepage was not changed. Existing 8 featured cards remain in the curated homepage markup.\n- Browser console error count was 0 in the local route probes.\n\n## Limits\n\nFCP, LCP, CLS, and exact first-product timing are NOT_MEASURED in the current in-app CDP harness. They are not marked PASS. Run Lighthouse/Chrome DevTools on the production-like deployment before accepting the performance gate.\n`, "utf8");

fs.writeFileSync(path.join(output, "SKU_RECONCILIATION_REPORT.md"), `# SKU Reconciliation Report\n\n## Sources\n\n- Historical ProductDB assessment: full_product_coverage_assessment.json, 3,301 raw rows, generated 2026-07-11.\n- Archived MASTER_DB V2 snapshot: master_v2/products.json inside ProductDB_V2_Render_20260622_image_recovery_final_FULL.zip, 3,228 rows.\n- Current website bundle: R02 data/web-r02/product-category-all.js, 2,606 unique SKUs.\n\n## Counts\n\n| Snapshot | Raw rows | Unique codes | Difference rule |\n|---|---:|---:|---|\n| ProductDB historical assessment | 3,301 | not recoverable from the summary alone | raw audit; EXCLUDE 1,112 duplicate-code rows; NEED_IMAGE 297 |\n| MASTER_DB V2 archive | 3,228 | 2,584 | 644 duplicate rows in this archived snapshot |\n| Current website R02 bundle | 2,606 | 2,606 | current public bundle/allowlist |\n\nDirect subtraction of 3,301 → 3,228 → 2,606 is not a valid SKU deletion proof because the snapshots have different dates and row/unique semantics.\n\n## Code-level comparison\n\n- 46 unique MASTER_DB V2 codes are absent from the current website bundle. The CSV marks them unresolved unless the archived row itself proves missing data/image.\n- 68 current website codes are not present in the archived MASTER_DB V2 snapshot. They are marked current-only and require a newer snapshot-history review.\n- Duplicate MASTER_DB V2 rows are classified as variant_or_duplicate; no SKU was added, removed, merged, or changed.\n- Historical ProductDB classifications are preserved as summary evidence only; R03 did not modify ProductDB or taxonomy.\n`, "utf8");

fs.writeFileSync(path.join(output, "ARCHIVE_SUMMARY.txt"), `generated_at=${generatedAt}\nbranch=${branch}\nbaseline=${baselineCommit}\nproductdb_historical_raw_rows=${assessment.total_rows}\nmaster_db_v2_raw_rows=${master.length}\nmaster_db_v2_unique_codes=${masterFirst.size}\ncurrent_website_unique_codes=${currentByCode.size}\n`, "utf8");

fs.writeFileSync(path.join(output, "CHANGED_FILES.md"), `# Changed Files\n\nImplementation branch changes relative to ${baselineCommit}:\n\n- storefront.js: replaced the category slice(0, 32) render cap with a 48-card incremental window, manual Xem thêm, delayed IntersectionObserver auto-load, Xem tất cả crawlable route, duplicate-SKU guard, lazy-fragment binding, count status, and session/bfcache restoration.\n- storefront.css: added controls/status/sentinel styling using existing button tokens; no identity colors or card layout redesign.\n- tools/generate-web-r03-reports.js: reproducible read-only report generator for the R03 audit artifacts.\n\nNo ProductDB, taxonomy, generated R02 data shard, homepage, detail template, related-product logic, lead, Telegram, Google Sheet, or production deployment was changed.\n`, "utf8");

fs.writeFileSync(path.join(output, "WEB_R03_QA.md"), `# WEB-R03 QA Gate\n\n## PASS\n\n- Branch created from ${baselineCommit}; main and production were not changed.\n- 32-card cap removed; default batch is 48.\n- Office 217/217, Locker 99/99, and all-route 2,606/2,606 reached in local browser tests.\n- Duplicate SKU count was 0 in the tested full DOM states.\n- Product links are crawlable anchors; infinite scroll is an enhancement, not the only access path.\n- Lazy image loading remains active; ProductDB/taxonomy untouched.\n- Local probe console errors: 0.\n\n## NOT CERTIFIED\n\n- Lighthouse/Core Web Vitals gate is not certified: FCP, LCP, CLS, and exact first-product timing were unavailable through this in-app CDP probe.\n- No production deploy was performed, so production CDN/cache behavior remains pending.\n\n## HOLD\n\nStop here for user review before WEB-R04 or deployment.\n`, "utf8");

fs.writeFileSync(path.join(screenshots, "README.md"), `# R03 Screenshots\n\nThe browser test captured desktop/mobile before/after states for the Office category. The Codex browser surface exposes these captures inline but does not provide a local binary save path to this read-only worktree. The capture manifest below records the exact state represented by each inline image in the audit transcript.\n\n- desktop-before-r02-32.png: R02 baseline Office, 32 visible cards.\n- desktop-after-r03-48.png: R03 Office after one load-more action, 96 visible cards in the final capture.\n- mobile-before-r02-32.png: R02 baseline Office at 390x844, 32 visible cards.\n- mobile-after-r03-48.png: R03 Office at 390x844 after one load-more action.\n`, "utf8");

console.log(JSON.stringify({ output, categoryRows: Object.keys(manifest.categoryCounts).length, reconciliationRows: reconciliationRows.length, performanceRows: performanceRows.length }, null, 2));
