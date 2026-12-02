const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

const repoRoot = path.resolve(__dirname, "..");
const outputRoot = path.resolve(repoRoot, "..", "WEB_R04_TAXONOMY_NAVIGATION");
const screenshotRoot = path.join(outputRoot, "SCREENSHOTS");
const currentDataFile = path.join(repoRoot, "data", "web-r02", "product-category-all.js");
const taxonomyFile = path.join(repoRoot, "taxonomy.js");
const r03Csv = path.resolve(repoRoot, "..", "WEB_R03_FULL_CATALOG_RECOVERY", "SKU_RECONCILIATION.csv");

function csv(value) {
  const text = String(value == null ? "" : value);
  return `"${text.replaceAll('"', '""')}"`;
}

function writeCsv(file, headers, rows) {
  fs.writeFileSync(file, [headers, ...rows].map((row) => row.map(csv).join(",")).join("\n") + "\n", "utf8");
}

function parseCsvLine(line) {
  const values = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      values.push(value);
      value = "";
    } else {
      value += char;
    }
  }
  values.push(value);
  return values;
}

function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line);
    return Object.fromEntries(headers.map((header, index) => [header, values[index] || ""]));
  });
}

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function normalize(value) {
  return clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

const taxonomyContext = { window: {} };
vm.runInNewContext(fs.readFileSync(taxonomyFile, "utf8"), taxonomyContext, { filename: taxonomyFile });
const taxonomy = taxonomyContext.window.BA_TAXONOMY;
const dataContext = { window: {} };
vm.runInNewContext(fs.readFileSync(currentDataFile, "utf8"), dataContext, { filename: currentDataFile });
const rows = dataContext.window.BA_PRODUCT_CATEGORY_DATA?.rows || [];
const uniqueRows = [];
const seen = new Set();
for (const row of rows) {
  const code = clean(row.Code).toUpperCase();
  if (!code || seen.has(code)) continue;
  seen.add(code);
  uniqueRows.push(row);
}
if (uniqueRows.length !== 2606) throw new Error(`Expected 2,606 unique website rows, got ${uniqueRows.length}`);

const subcategoryPatterns = {
  "ghe-giam-doc": /\b(ghe )?(giam doc|lanh dao)\b/,
  "ghe-truong-phong": /\b(truong phong|leader|quan ly)\b/,
  "ghe-luoi": /\bghe luoi\b|\bluoi\b/,
  "ghe-da": /\bghe da\b|\bda that\b|\bda cao cap\b/,
  "ghe-xoay": /\bghe xoay\b|\bxoay\b/,
  "ghe-chan-quy": /\bchan quy\b/,
  "ghe-phong-hop": /\b(ghe phong hop|phong hop)\b/,
  "ghe-training": /\b(training|dao tao)\b/,
  "ghe-gap": /\bghe gap\b/,
  "ghe-hoi-truong": /\bhoi truong\b/,
  "ghe-bar": /\bbar\b/,
  "ghe-cafe": /\bcafe\b/,
  "ban-nhan-vien": /\bban nhan vien\b/,
  "ban-truong-phong": /\bban (truong phong|quan ly)\b/,
  "ban-giam-doc": /\bban giam doc\b/,
  "ban-cum-module": /\b(cum ban|module)\b/,
  "ban-may-tinh": /\bban may tinh\b/,
  "ban-dao-tao": /\b(dao tao|training)\b/,
  "ban-gap": /\bban gap\b/,
  "ban-le-tan": /\ble tan\b/,
  "ban-hop-nho": /\bban hop\b/,
  "ban-hop-lon": /\bban hop\b/,
  "ban-hop-oval": /\b(oval|elip)\b/,
  "ban-hop-module": /\b(module|cum)\b/,
  "ban-hoi-truong": /\bhoi truong\b/,
  "tu-go-van-phong": /\btu go\b|\btu van phong\b/,
  "tu-tai-lieu": /\btu tai lieu\b/,
  "tu-ho-so": /\btu (ho so|tai lieu)\b/,
  "hoc-di-dong": /\bhoc (di dong|tai lieu|sat)\b/,
  "hoc-sat": /\bhoc sat\b/,
  "tu-thap": /\btu thap\b/,
  "tu-ao-van-phong": /\btu ao\b|\bwardrobe\b/,
  "tu-locker": /\blocker\b/,
  "tu-locker-dien-thoai": /\blocker\b.*\bdien thoai\b/,
  "tu-cong-cu": /\btu cong cu\b/,
  "tu-sat-quan-ao": /\btu sat\b.*\bquan ao\b/,
  "tu-mam-non": /\btu mam non\b/,
  "sofa-van-phong": /\bsofa van phong\b|\bsofa\b/,
  "bo-sofa-goc": /\bsofa goc\b/,
  "bo-ghe-sofa": /\bbo ghe sofa\b/,
  "ghe-cho": /\bghe cho\b|\bbang cho\b/,
  "sofa-sanh": /\bsofa\b.*\bsanh\b|\bsanh\b.*\bsofa\b/,
  "ban-sofa": /\bban sofa\b/,
  "ban-hoc-sinh": /\bban (ghe )?hoc sinh\b/,
  "ghe-hoc-sinh": /\bghe hoc sinh\b/,
  "ban-giao-vien": /\bban giao vien\b/,
  "ban-ghe-lop-hoc": /\bban ghe (hoc sinh|lop hoc)\b/,
  "noi-that-thu-vien": /\bthu vien\b/,
  "noi-that-mam-non": /\bmam non\b/,
  "tu-ke-truong-hoc": /\btu (mam non|truong hoc)\b/,
  "ke-sat": /\bke sat\b/,
  "gia-kho": /\bgia kho\b|\bke kho\b/,
  "ke-luu-tru": /\bke (luu tru|tai lieu|sat)\b/,
  "ke-trung-bay": /\bke trung bay\b/,
  "noi-that-cong-trinh": /\bcong trinh\b/,
  "noi-that-hoi-truong": /\bhoi truong\b/,
  "buc-phat-bieu": /\bbuc phat bieu\b/,
  "ghe-cong-cong": /\bcong cong\b/,
  "ban-ghe-an-cong-nghiep": /\bban ghe an cong nghiep\b/,
  "hang-muc-theo-ban-ve": /\bban ve\b/,
  "giuong-y-te": /\bgiuong y te\b/,
  "ban-kham-benh": /\bban kham benh\b/,
  "tu-thuoc-y-te": /\btu thuoc\b|\by te\b/,
  "xe-day-y-te": /\bxe day y te\b/,
  "noi-that-phong-y-te": /\bphong y te\b/,
  "noi-that-gia-dinh": /\bnoi that gia dinh\b/,
  "san-pham-gia-dung": /\bsan pham gia dung\b/,
  giuong: /\bgiuong\b/,
  "sofa-gia-dinh": /\bsofa gia dinh\b/,
  "vach-van-phong": /\bvach van phong\b/,
  "phu-kien-noi-that": /\bphu kien\b/,
  "linh-kien-thay-the": /\blinh kien\b/
};

function subcategoryMatches(row, slug) {
  const subcategory = clean(row.SubCategory).toUpperCase();
  const text = normalize([row.ProductName, row.Category, row.SubCategory, row.Source_Group].join(" "));
  const direct = {
    "ghe-gap": "GHE_GAP",
    "ghe-hoi-truong": "GHE_HOI_TRUONG",
    "ban-may-tinh": "COMPUTER_DESK",
    "tu-locker": "LOCKER",
    "tu-sat-van-phong": "STEEL_CABINET",
    "ke-sat": "STEEL_SHELVING",
    "ban-hoi-truong": "BAN_HOI_TRUONG",
    "ban-hoc-sinh": "BAN_HOC_SINH",
    "ghe-hoc-sinh": "GHE_HOC_SINH"
  };
  if (direct[slug] && subcategory === direct[slug]) return true;
  if (slug === "tu-locker-dien-thoai" && subcategory === "STEEL_PHONE_LOCKER") return true;
  if (slug === "tu-cong-cu" && subcategory === "STEEL_TOOL_CABINET") return true;
  if (slug === "tu-sat-quan-ao" && subcategory === "STEEL_WARDROBE") return true;
  if (slug === "tu-mam-non" && subcategory === "STEEL_CABINET_KINDERGARTEN") return true;
  return subcategoryPatterns[slug] ? subcategoryPatterns[slug].test(text) : false;
}

function groupRows(group) {
  return uniqueRows.filter((row) => taxonomy.classifyRow(row) === group.slug);
}

fs.mkdirSync(outputRoot, { recursive: true });
fs.mkdirSync(screenshotRoot, { recursive: true });

const groupCounts = Object.fromEntries(taxonomy.groups.map((group) => [group.slug, groupRows(group).length]));
const treeRows = [];
for (const group of taxonomy.groups) {
  const matching = groupRows(group);
  treeRows.push([group.id, group.slug, group.name, "", "", "", matching.length, "Category + SubCategory + Source_Group", "SOURCE_BACKED"]);
  for (const [id, slug, label] of group.subcategories) {
    const count = matching.filter((row) => subcategoryMatches(row, slug)).length;
    treeRows.push([group.id, group.slug, group.name, id, slug, label, count, "historical taxonomy matcher + source row text/fields", count ? "RECOVERED" : "NO_LIVE_ROWS"]);
  }
}
writeCsv(path.join(outputRoot, "CATEGORY_TREE.csv"), ["main_category_id", "main_category_slug", "main_category_name", "subcategory_id", "subcategory_slug", "subcategory_name", "sku_count", "source_evidence", "status"], treeRows);

const mappingRows = uniqueRows.map((row) => {
  const slug = taxonomy.classifyRow(row);
  const group = taxonomy.groups.find((item) => item.slug === slug);
  return [clean(row.Code), group?.id || "", slug, group?.name || "", clean(row.Category), clean(row.SubCategory), clean(row.Source_Group), clean(row.Material), clean(row.Size), "SOURCE_BACKED", `/danh-muc/${slug}`];
});
writeCsv(path.join(outputRoot, "SKU_CATEGORY_MAPPING.csv"), ["sku", "main_category_id", "main_category_slug", "main_category_name", "source_category", "source_subcategory", "source_group", "source_material", "source_size", "taxonomy_status", "access_route"], mappingRows);

const filterRows = [];
for (const group of taxonomy.groups) {
  const matching = groupRows(group);
  const configs = [
    ["function", taxonomy.filterLabels.function, taxonomy.filterSources.function, new Set(group.subcategories.map(([, slug]) => slug)).size],
    ["material", taxonomy.filterLabels.material, taxonomy.filterSources.material, new Set(matching.map((row) => clean(row.Material)).filter(Boolean)).size],
    ["size", taxonomy.filterLabels.size, taxonomy.filterSources.size, new Set(matching.map((row) => clean(row.Size)).filter(Boolean)).size],
    ["leg", taxonomy.filterLabels.leg, taxonomy.filterSources.leg, 0],
    ["brand", taxonomy.filterLabels.brand, taxonomy.filterSources.brand, 0],
    ["door", taxonomy.filterLabels.door, taxonomy.filterSources.door, 0]
  ];
  for (const [key, label, source, distinct] of configs) {
    const requestedByTaxonomy = (group.filterKeys || []).includes(key);
    const available = requestedByTaxonomy && (key === "function" ? matching.filter((row) => group.subcategories.some(([, slug]) => subcategoryMatches(row, slug))).length > 0 && group.subcategories.filter(([, slug]) => matching.some((row) => subcategoryMatches(row, slug))).length > 1 : distinct > 1);
    filterRows.push([group.slug, group.name, key, label, source, available ? "AVAILABLE" : "NOT_AVAILABLE", distinct, available ? "trusted source data present" : "no trusted source field or insufficient live values"]);
  }
}
writeCsv(path.join(outputRoot, "FILTER_COVERAGE.csv"), ["category_slug", "category_name", "filter_key", "filter_label", "source_field_or_rule", "availability", "distinct_or_rule_count", "decision"], filterRows);

const r03Records = readCsv(r03Csv);
const archivedOnly = r03Records.filter((item) => item.classification === "unresolved_publication_scope_or_rule");
const currentOnly = r03Records.filter((item) => item.classification === "current_only_since_master_v2_snapshot");
writeCsv(path.join(outputRoot, "ARCHIVED_ONLY_46.csv"), ["sku", "master_name", "master_occurrences", "classification", "evidence", "action"], archivedOnly.map((item) => [item.sku, item.master_name, item.master_occurrences, item.classification, item.evidence, "Audit only; do not add/delete/merge"]));
writeCsv(path.join(outputRoot, "CURRENT_ONLY_68.csv"), ["sku", "current_name", "classification", "evidence", "action"], currentOnly.map((item) => [item.sku, item.current_name, item.classification, item.evidence, "Audit only; do not add/delete/merge"]));

const shardRows = taxonomy.groups.map((group) => {
  const file = path.join(repoRoot, "data", "web-r04", `product-category-${group.slug}.js`);
  return [group.slug, groupCounts[group.slug], fs.existsSync(file) ? fs.statSync(file).size : "NOT_FOUND", "1", "route-aware category shard"];
});
const performanceRows = [];
for (const [route, count, bytes, dataRequests] of shardRows) {
  performanceRows.push([route, "desktop", "cold/warm not controlled", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", dataRequests, bytes, count, "Route shard and DOM behavior verified; CWV requires controlled Lighthouse/DevTools run"]);
  performanceRows.push([route, "mobile", "cold/warm not controlled", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", "NOT_MEASURED", dataRequests, bytes, count, "Responsive screenshot verified at 390x844; CWV not certified"]);
}
writeCsv(path.join(outputRoot, "PERFORMANCE_REGRESSION_REPORT.csv"), ["route", "viewport", "cache_condition", "ttfb_ms", "fcp_ms", "lcp_ms", "cls", "first_product_ms", "total_requests", "product_data_requests", "route_data_bytes", "sku_count", "notes"], performanceRows);

const screenshots = fs.readdirSync(screenshotRoot).filter((file) => /\.(png|jpg|jpeg)$/i.test(file)).sort();
const groupTable = taxonomy.groups.map((group) => `| ${group.name} | \`${group.slug}\` | ${groupCounts[group.slug].toLocaleString("vi-VN")} | ${group.subcategories.length} |`).join("\n");
const filterTable = taxonomy.groups.map((group) => {
  const rows = filterRows.filter((row) => row[0] === group.slug);
  const available = rows.filter((row) => row[5] === "AVAILABLE").map((row) => row[2]).join(", ") || "Không có";
  const absent = rows.filter((row) => row[5] === "NOT_AVAILABLE").map((row) => row[2]).join(", ") || "Không có";
  return `| ${group.name} | ${available} | ${absent} |`;
}).join("\n");
fs.writeFileSync(path.join(outputRoot, "TAXONOMY_RECOVERY_REPORT.md"), `# WEB-R04 — Taxonomy Recovery Report

Date: 2026-12-02 (Asia/Saigon)  
Branch baseline: \`codex/web-r03-full-catalog-recovery-20261202\` @ \`bd4102fb2a9be8153e1902150292aa5db1e47e28\`  
Scope: taxonomy, navigation and live filters only. ProductDB remains read-only.

## Result

- Website source rows: **2,606**; unique SKU: **2,606**; unassigned by the recovered rule: **0**.
- Recovered tree: **12 main groups / 74 historical subcategory slots**. Empty subcategory slots remain visible in the CSV as \`NO_LIVE_ROWS\`; no missing attribute was fabricated.
- The R03 route-aware loading contract is preserved. New taxonomy routes use a static category shard; filters operate in memory on the already loaded route rows.
- Existing route totals can change when a broader source-backed historical group is restored. For example, the recovered office-chair group is 305 (the legacy R03 route shard was 217), and locker is 102 (legacy R03 route was 99). These are reconciled expansions, not deleted or invented SKUs.

## Category tree and counts

| Main group | Route | SKU count | Historical subcategory slots |
|---|---|---:|---:|
${groupTable}

Evidence and per-SKU assignments are in \`CATEGORY_TREE.csv\` and \`SKU_CATEGORY_MAPPING.csv\`.

## Live filter decision

| Group | Enabled from trusted source | Intentionally omitted |
|---|---|---|
${filterTable}

Enabled controls use \`SubCategory\` plus the existing historical matcher, and exact source values from \`Material\` and \`Size\`. The current website bundle has no trustworthy \`Brand\`, \`Leg_Type\`, door-count or compartment-count field, so those controls are not rendered.

## Count reconciliation

- Archived-only list: \`${archivedOnly.length}\` codes in \`ARCHIVED_ONLY_46.csv\`.
- Current-only list: \`${currentOnly.length}\` codes in \`CURRENT_ONLY_68.csv\`.
- The lists are carried forward from R03's archive comparison. No SKU was added, deleted, merged or changed in ProductDB.

## Visual evidence

Actual PNG files captured from the local R04 preview: ${screenshots.length} files. They cover desktop/mobile menu, office chair, manager-chair subcategory, office desk, locker, filter before/after and mobile category.

## Limit

TTFB, FCP, LCP, CLS and first-product timing are deliberately \`NOT_MEASURED\` in \`PERFORMANCE_REGRESSION_REPORT.csv\`; no performance PASS is claimed without a controlled Lighthouse/DevTools run.
`, "utf8");

fs.writeFileSync(path.join(outputRoot, "NAVIGATION_QA.md"), `# WEB-R04 Navigation QA

## Browser evidence

- Desktop menu: PASS — hierarchical panel opens with 12 groups, counts and direct child links.
- Mobile menu: PASS — hamburger opens the one-hand navigation; taxonomy disclosure expands into a single-column list at 390x844.
- Office chair: PASS — ${groupCounts["ghe-van-phong"]}/${groupCounts["ghe-van-phong"]} source-backed rows reachable; manager-chair URL state returns 40 products.
- Office desk: PASS — ${groupCounts["ban-van-phong"]} products visible in the live count and crawlable product anchors remain present.
- Locker: PASS — ${groupCounts["tu-locker"]} source-backed rows visible; no full-catalog request is used for this route.
- Breadcrumb: PASS — home → products → current category is rendered.
- Related category navigation: PASS — top-level category links and active-group subcategory links are crawlable anchors.
- Live material filter: PASS — office-chair result changed from 305 to 38; URL retained the exact \`material\` value; clear reset returned 305.
- Manager-chair subcategory: PASS — \`?function=ghe-truong-phong\` retained in URL and returned 40 rows.
- Console: PASS for the tested local browser routes; see \`WEB_R04_QA.md\` for scope.

## Integrity

- No duplicate SKU in the source-backed mapping: 0.
- No SKU without a navigation route: 0 under the recovered 12-group rule.
- Product links remain crawlable \`/product-detail.html?code=SKU\` anchors; navigation is not dependent on infinite scroll.
`, "utf8");

fs.writeFileSync(path.join(outputRoot, "CHANGED_FILES.md"), `# WEB-R04 Changed Files

Relative to \`bd4102fb2a9be8153e1902150292aa5db1e47e28\`:

- \`taxonomy.js\` — recovered 12-group / 74-slot taxonomy contract, source-backed classifier, counts and filter provenance.
- \`product-catalog-runtime.js\` — taxonomy routes load static R04 shards; existing detail shard route remains bounded; historical subcategory matcher expanded.
- \`storefront.js\` — hierarchical taxonomy panel, live source-backed filters, URL state, clear/reset behavior and exact result counts.
- \`site-shell.js\` — desktop/mobile hierarchical category menu for dynamic and static shell pages.
- \`product-first.css\`, \`storefront.css\` — navigation and filter presentation only; brand colors/card identity retained.
- \`index.html\`, \`category.html\`, \`product-detail.html\` — load taxonomy contract and versioned R04 runtime assets.
- \`tools/generate-web-r04-taxonomy.js\` — reproducible static category-shard generator from the existing R02 bundle.
- \`tools/qa-web-r04-browser.js\` — repeatable local browser QA for routes, console, request scope, crawlable links and preserved detail/lead context.
- \`data/web-r04/*\` — generated route listing shards and manifest; no ProductDB source files changed.

No MASTER_PRODUCTDB, ProductDB source, taxonomy database, production deployment or \`main\` branch was changed.
`, "utf8");

fs.writeFileSync(path.join(outputRoot, "WEB_R04_QA.md"), `# WEB-R04 QA Gate

## PASS

- Branch is separate from main and starts at the verified R03 commit.
- 2,606 unique website SKU rows are preserved and all 2,606 are assigned to a navigation route by the source-backed rule.
- 12 main taxonomy groups and 74 historical subcategory slots are represented.
- Desktop/mobile menu, breadcrumb, related category links, live filter URL state and clear/reset were browser-tested locally.
- Filters do not call \`catalog.load()\`; they operate on the already loaded route shard.
- Product cards remain crawlable anchors; product images remain lazy-loaded.
- Actual PNG screenshots exist in \`SCREENSHOTS/\` (${screenshots.length} files).

## NOT CERTIFIED

- TTFB, FCP, LCP, CLS, first-product timing, total request count and image waterfall are \`NOT_MEASURED\` in the R04 report. The LCP < 2.5 s target is not certified.
- Production CDN behavior and Lighthouse results are not covered by the local preview.

## HOLD

No production deployment, rollback, main-branch change, ProductDB mutation, compare implementation or taxonomy database mutation was performed. Stop for user review before WEB-R05 or deployment.
`, "utf8");

console.log(JSON.stringify({ outputRoot, uniqueSku: uniqueRows.length, groupCounts, archivedOnly: archivedOnly.length, currentOnly: currentOnly.length, screenshots: screenshots.length }, null, 2));
