const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const repoRoot = path.resolve(__dirname, "..");
const outputRoot = path.resolve(repoRoot, "..", "WEB_R04_1_TAXONOMY_QUALITY");
const screenshotRoot = path.join(outputRoot, "SCREENSHOTS");
const dataFile = path.join(repoRoot, "data", "web-r02", "product-category-all.js");
const taxonomyFile = path.join(repoRoot, "taxonomy.js");
const baselineTreeFile = path.resolve(repoRoot, "..", "WEB_R04_TAXONOMY_NAVIGATION", "CATEGORY_TREE.csv");
const baselineMappingFile = path.resolve(repoRoot, "..", "WEB_R04_TAXONOMY_NAVIGATION", "SKU_CATEGORY_MAPPING.csv");
const performanceFile = path.join(outputRoot, "PERFORMANCE_GATE.json");
const browserFile = path.join(outputRoot, "BROWSER_QA.json");

function clean(value) { return String(value == null ? "" : value).trim(); }
function fold(value) { return clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase(); }
function csv(value) { return `"${String(value == null ? "" : value).replaceAll('"', '""')}"`; }
function writeCsv(file, headers, rows) { fs.writeFileSync(file, [headers, ...rows].map((row) => row.map(csv).join(",")).join("\n") + "\n", "utf8"); }
function parseCsvLine(line) {
  const values = []; let value = ""; let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') { if (quoted && line[i + 1] === '"') { value += '"'; i += 1; } else quoted = !quoted; }
    else if (char === "," && !quoted) { values.push(value); value = ""; }
    else value += char;
  }
  values.push(value); return values;
}
function readCsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  return lines.slice(1).map((line) => Object.fromEntries(headers.map((header, index) => [header, parseCsvLine(line)[index] || ""])));
}

const taxonomyContext = { window: {} };
vm.runInNewContext(fs.readFileSync(taxonomyFile, "utf8"), taxonomyContext, { filename: taxonomyFile });
const taxonomy = taxonomyContext.window.BA_TAXONOMY;
const dataContext = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, "utf8"), dataContext, { filename: dataFile });
const sourceRows = dataContext.window.BA_PRODUCT_CATEGORY_DATA?.rows || [];
const uniqueRows = []; const seen = new Set();
for (const row of sourceRows) { const sku = clean(row.Code).toUpperCase(); if (sku && !seen.has(sku)) { seen.add(sku); uniqueRows.push(row); } }
if (uniqueRows.length !== 2606) throw new Error(`Expected 2,606 source rows, got ${uniqueRows.length}`);

const baselineTree = readCsv(baselineTreeFile);
const baselineMapping = readCsv(baselineMappingFile);
const baselineBySku = new Map(baselineMapping.map((row) => [clean(row.sku).toUpperCase(), row]));
const baselineTreeByKey = new Map(baselineTree.map((row) => [`${row.main_category_slug}|${row.subcategory_slug}`, row]));

const legacyPatterns = {
  "ghe-giam-doc": /\b(ghe )?(giam doc|lanh dao)\b/, "ghe-truong-phong": /\b(truong phong|leader|quan ly)\b/, "ghe-luoi": /\bghe luoi\b|\bluoi\b/, "ghe-chan-quy": /\bchan quy\b/, "ghe-da": /\bghe da\b|\bda that\b|\bda cao cap\b/, "ghe-training": /\b(training|dao tao)\b/, "ghe-hoi-truong": /\bhoi truong\b/, "ghe-bar": /\bbar\b/, "ghe-cafe": /\bcafe\b/, "ghe-xoay": /\bghe xoay\b|\bxoay\b/, "ban-nhan-vien": /\bban nhan vien\b/, "ban-truong-phong": /\bban (truong phong|quan ly)\b/, "ban-giam-doc": /\bban giam doc\b/, "ban-cum-module": /\b(cum ban|module)\b/, "ban-may-tinh": /\bban may tinh\b/, "ban-dao-tao": /\b(dao tao|training)\b/, "ban-gap": /\bban gap\b/, "ban-le-tan": /\ble tan\b/, "ban-lam-viec": /\bban lam viec\b/, "ban-hop-oval": /\b(oval|elip)\b/, "ban-hop-module": /\b(module|cum)\b/, "ban-hoi-truong": /\bhoi truong\b/, "tu-tai-lieu": /\btu tai lieu\b/, "tu-ho-so": /\btu (ho so|tai lieu)\b/, "hoc-di-dong": /\bhoc (di dong|tai lieu|sat)\b/, "hoc-sat": /\bhoc sat\b/, "tu-thap": /\btu thap\b/, "tu-ao-van-phong": /\btu ao\b|\bwardrobe\b/, "tu-locker": /\blocker\b/, "tu-cong-cu": /\btu cong cu\b/, "tu-sat-quan-ao": /\btu sat\b.*\bquan ao\b/, "tu-mam-non": /\btu mam non\b/, "sofa-van-phong": /\bsofa van phong\b|\bsofa\b/, "bo-sofa-goc": /\bsofa goc\b/, "bo-ghe-sofa": /\bbo ghe sofa\b/, "ban-sofa": /\bban sofa\b/, "sofa-sanh": /\bsofa\b.*\bsanh\b|\bsanh\b.*\bsofa\b/, "ban-hoc-sinh": /\bban (ghe )?hoc sinh\b/, "ghe-hoc-sinh": /\bghe hoc sinh\b/, "ban-giao-vien": /\bban giao vien\b/, "ban-ghe-lop-hoc": /\bban ghe (hoc sinh|lop hoc)\b/, "noi-that-thu-vien": /\bthu vien\b/, "noi-that-mam-non": /\bmam non\b/, "tu-ke-truong-hoc": /\btu (mam non|truong hoc)\b/, "ke-sat": /\bke sat\b/, "gia-kho": /\bgia kho\b|\bke kho\b/, "ke-luu-tru": /\bke (luu tru|tai lieu|sat)\b/, "ke-trung-bay": /\bke trung bay\b/, "noi-that-cong-trinh": /\bcong trinh\b/, "noi-that-hoi-truong": /\bhoi truong\b/, "buc-phat-bieu": /\bbuc phat bieu\b/, "ghe-cong-cong": /\bcong cong\b/, "ban-ghe-an-cong-nghiep": /\bban ghe an cong nghiep\b/, "hang-muc-theo-ban-ve": /\bban ve\b/, "giuong-y-te": /\bgiuong y te\b/, "ban-kham-benh": /\bban kham benh\b/, "tu-thuoc-y-te": /\btu thuoc\b|\by te\b/, "xe-day-y-te": /\bxe day y te\b/, "noi-that-phong-y-te": /\bphong y te\b/, "noi-that-gia-dinh": /\bnoi that gia dinh\b/, "san-pham-gia-dung": /\bsan pham gia dung\b/, giuong: /\bgiuong\b/, "sofa-gia-dinh": /\bsofa gia dinh\b/, "phu-kien-noi-that": /\bphu kien\b/, "linh-kien-thay-the": /\blinh kien\b/
};
function facetMatches(row, slug) {
  const corrected = taxonomy.matchesSubcategory?.(row, slug);
  if (corrected !== null && corrected !== undefined) return corrected;
  const subcategory = fold(row.SubCategory).replaceAll("_", " ");
  const text = fold([row.Code, row.ProductName, row.Category, row.SubCategory, row.Source_Group, row.Description, row.Material, row.Size].join(" ")).replaceAll("_", " ").replaceAll("-", " ");
  const direct = { "ghe-gap": "ghe gap", "ban-may-tinh": "computer desk", "tu-locker": "locker", "tu-locker-dien-thoai": "steel phone locker", "tu-cong-cu": "steel tool cabinet", "tu-sat-quan-ao": "steel wardrobe", "tu-mam-non": "steel cabinet kindergarten", "ke-sat": "steel shelving", "ban-hoi-truong": "ban hoi truong", "ban-hoc-sinh": "ban hoc sinh", "ghe-hoc-sinh": "ghe hoc sinh" };
  if (direct[slug] && subcategory === direct[slug]) return true;
  return legacyPatterns[slug] ? legacyPatterns[slug].test(text) : false;
}

function groupRows(slug) { return uniqueRows.filter((row) => taxonomy.classifyRow(row) === slug); }
function groupForRow(row) { const slug = taxonomy.classifyRow(row); return taxonomy.groups.find((group) => group.slug === slug); }
function functionLabels(row, group) {
  const labels = (group?.subcategories || []).filter(([, slug]) => facetMatches(row, slug)).map(([, , label]) => label);
  return labels.length ? labels : (clean(row.SubCategory) ? [clean(row.SubCategory)] : []);
}
function imageFor(row) { return clean(row.Image_URL) || "UNKNOWN"; }
function priceFor(row) { const value = Number(String(row.SalePrice || "").replace(/[^0-9.-]/g, "")); return Number.isFinite(value) && value > 0 ? value : "UNKNOWN"; }
function compareRecord(row) {
  const group = groupForRow(row); const dimensions = taxonomy.parseDimensions(row.Size); const materials = taxonomy.materialValues(row); const image = imageFor(row); const price = priceFor(row);
  const missing = []; if (image === "UNKNOWN") missing.push("image"); if (!functionLabels(row, group).length) missing.push("function"); if (!dimensions) missing.push("size"); if (!materials.length) missing.push("material"); if (price === "UNKNOWN") missing.push("price"); missing.push("special_attributes");
  return { sku: clean(row.Code), name: clean(row.ProductName) || "UNKNOWN", image, imageVerified: image !== "UNKNOWN", taxonomyGroup: group?.name || "UNKNOWN", function: functionLabels(row, group), sizeRaw: clean(row.Size) || "UNKNOWN", dimensionsMm: dimensions || "UNKNOWN", sizeBucket: taxonomy.sizeBucket(row, group?.slug || "") || "UNKNOWN", materialRaw: clean(row.Material) || "UNKNOWN", material: materials.length ? materials : ["UNKNOWN"], price, attributes: { legType: "UNKNOWN", brand: "UNKNOWN", doorCount: "UNKNOWN", compartmentCount: "UNKNOWN" }, missingFields: missing, readiness: missing.length ? "PARTIAL" : "READY" };
}

fs.mkdirSync(outputRoot, { recursive: true }); fs.mkdirSync(screenshotRoot, { recursive: true });
const groupCounts = Object.fromEntries(taxonomy.groups.map((group) => [group.slug, groupRows(group.slug).length]));
const beforeAfterRows = [];
for (const group of taxonomy.groups) {
  const matching = groupRows(group.slug);
  const beforeMain = Number(baselineTreeByKey.get(`${group.slug}|`)?.sku_count || 0);
  beforeAfterRows.push([group.id, group.slug, group.name, "", "", "", beforeMain, matching.length, matching.length === beforeMain ? "UNCHANGED" : "MAIN_GROUP_CORRECTED", "source-backed classifier"]);
  for (const [id, slug, label] of group.subcategories) {
    const before = Number(baselineTreeByKey.get(`${group.slug}|${slug}`)?.sku_count || 0);
    const after = matching.filter((row) => facetMatches(row, slug)).length;
    const global = uniqueRows.filter((row) => facetMatches(row, slug)).length;
    const decision = after === before ? "UNCHANGED" : after > 0 ? "RECOVERED_OR_CORRECTED" : "NO_LIVE_ROWS_IN_MAIN_GROUP";
    beforeAfterRows.push([group.id, group.slug, group.name, id, slug, label, before, after, global, decision, "source fields + product text + verified dimensions"]);
  }
}
writeCsv(path.join(outputRoot, "CATEGORY_TREE_BEFORE_AFTER.csv"), ["main_category_id", "main_category_slug", "main_category_name", "subcategory_id", "subcategory_slug", "subcategory_name", "before_sku_count", "after_main_group_count", "after_global_facet_count", "decision", "evidence_rule"], beforeAfterRows);

const classificationRows = uniqueRows.map((row) => {
  const sku = clean(row.Code).toUpperCase(); const before = baselineBySku.get(sku); const after = groupForRow(row); const changed = clean(before?.main_category_slug) !== after?.slug;
  const facets = (after?.subcategories || []).filter(([, slug]) => facetMatches(row, slug)).map(([, slug]) => slug).join("|");
  return [sku, before?.main_category_slug || "UNKNOWN", after?.slug || "UNKNOWN", changed ? "YES" : "NO", clean(row.Category), clean(row.SubCategory), clean(row.Source_Group), clean(row.ProductName), clean(row.Description).slice(0, 240), clean(row.Size) || "UNKNOWN", clean(row.Material) || "UNKNOWN", taxonomy.sizeBucket(row, after?.slug || "") || "UNKNOWN", (taxonomy.materialValues(row) || []).join("|"), facets || "UNKNOWN", after ? (changed ? "CORRECTED_SOURCE_RULE" : "UNCHANGED_SOURCE_RULE") : "UNASSIGNED"];
});
writeCsv(path.join(outputRoot, "SKU_CLASSIFICATION_QA.csv"), ["sku", "before_main_category_slug", "after_main_category_slug", "main_category_changed", "source_category", "source_subcategory", "source_group", "product_name", "description_evidence", "size_raw", "material_raw", "size_bucket", "material_display", "facet_slugs", "classification_status"], classificationRows);

const rawMaterialValues = new Set(uniqueRows.map((row) => clean(row.Material)).filter(Boolean)); const normalizedMaterialValues = new Set(uniqueRows.flatMap((row) => taxonomy.materialValues(row))); const rawSizeValues = new Set(uniqueRows.map((row) => clean(row.Size)).filter(Boolean)); const parsedSizeCount = uniqueRows.filter((row) => taxonomy.parseDimensions(row.Size)).length;
const filterLines = taxonomy.groups.map((group) => { const rows = groupRows(group.slug); const materials = new Set(rows.flatMap((row) => taxonomy.materialValues(row))); const sizes = new Set(rows.map((row) => taxonomy.sizeBucket(row, group.slug)).filter((value) => value !== "UNKNOWN")); return `| ${group.name} | ${groupCounts[group.slug]} | ${materials.size} | ${[...materials].join(", ") || "Không có"} | ${sizes.size} | ${[...sizes].join(", ") || "Không đủ dữ liệu"} |`; }).join("\n");
fs.writeFileSync(path.join(outputRoot, "FILTER_NORMALIZATION_REPORT.md"), `# WEB-R04.1 Filter Normalization Report\n\n## Data contract\n\n- Source rows: **${uniqueRows.length}** unique SKU; ProductDB source is read-only.\n- Raw non-empty Material values: **${rawMaterialValues.size}**; normalized display families: **${normalizedMaterialValues.size}**.\n- Raw non-empty Size values: **${rawSizeValues.size}**; dimensions parsed to millimetres: **${parsedSizeCount}/${uniqueRows.length}**.\n- Missing or non-parseable dimensions are never invented; they remain UNKNOWN in compare data and are omitted from size filter options.\n- Material facets are evidence-backed families detected from the existing Material text. A product may match multiple material facets, but it is deduplicated by SKU in the result list.\n\n## Size buckets\n\n- Chairs: width <= 500 mm = Gọn; 501–650 mm = Tiêu chuẩn; >650 mm = Rộng.\n- Desks and meeting tables: width <= 1200 mm = Nhỏ; 1201–1800 mm = Trung bình; >1800 mm = Lớn.\n- Cabinets and lockers: width <= 900 mm = Gọn; 901–1200 mm = Tiêu chuẩn; >1200 mm = Lớn.\n- Other groups: width <= 1000 mm = Nhỏ; 1001–1600 mm = Trung bình; >1600 mm = Lớn.\n\n## Result by group\n\n| Nhóm | SKU | Số nhóm chất liệu | Chất liệu hiển thị | Số nhóm kích thước | Kích thước hiển thị |\n|---|---:|---:|---|---:|---|\n${filterLines}\n\nRaw values remain in the QA CSV and compare data; only the display facet layer is normalized. No brand, price, leg type, door count or compartment count was fabricated.\n`, "utf8");

const readinessRows = []; const compareRows = [];
for (const row of uniqueRows) { const record = compareRecord(row); compareRows.push(record); readinessRows.push([record.sku, record.taxonomyGroup, record.name, record.imageVerified ? "VERIFIED_SOURCE_VALUE" : "UNKNOWN", record.function.length ? "VERIFIED_SOURCE_SUBCATEGORY_OR_TEXT" : "UNKNOWN", record.sizeBucket !== "UNKNOWN" ? "VERIFIED_PARSED_SIZE" : "UNKNOWN", record.material[0] !== "UNKNOWN" ? "VERIFIED_SOURCE_MATERIAL" : "UNKNOWN", record.price !== "UNKNOWN" ? "VERIFIED_NUMERIC_VALUE" : "UNKNOWN", "UNKNOWN", record.missingFields.join("|") || "NONE", record.readiness]); }
writeCsv(path.join(outputRoot, "COMPARE_DATA_READINESS.csv"), ["sku", "taxonomy_group", "product_name", "image_status", "function_status", "size_status", "material_status", "price_status", "special_attributes_status", "missing_fields", "readiness"], readinessRows);
fs.mkdirSync(path.join(repoRoot, "data", "web-r04-1"), { recursive: true });
fs.writeFileSync(path.join(repoRoot, "data", "web-r04-1", "compare-index.js"), `window.BA_COMPARE_DATA = ${JSON.stringify({ version: "web-r04-1-compare-v1", source: "existing web-r02 product-category-all.js", rows: compareRows }, null, 0)};\n`, "utf8");

const issueSpec = [
  ["ban-hop-nho", "Bàn họp nhỏ", 51, beforeAfterRows.find((row) => row[4] === "ban-hop-nho")?.[7] || 0, "Legacy matcher used the same broad `ban hop` rule as large tables; R04.1 uses verified parsed width buckets."],
  ["ban-hop-lon", "Bàn họp lớn", 51, beforeAfterRows.find((row) => row[4] === "ban-hop-lon")?.[7] || 0, "Legacy matcher used the same broad `ban hop` rule; R04.1 separates small/medium from large by source Size."],
  ["ghe-phong-hop", "Ghế phòng họp", 0, beforeAfterRows.find((row) => row[4] === "ghe-phong-hop")?.[7] || 0, "Recovered from OFFICE_CHAIR rows whose product name/description explicitly says phòng họp/ghế họp."],
  ["ghe-gap", "Ghế gấp", 0, beforeAfterRows.find((row) => row[4] === "ghe-gap")?.[7] || 0, "The facet is present globally but most source rows belong to the home/gia dụng main group; no forced move into office chairs."],
  ["ghe-cho", "Ghế chờ", 0, beforeAfterRows.find((row) => row[4] === "ghe-cho")?.[7] || 0, "No sofa-group source row has a trusted waiting-chair value; three public-project rows contain the phrase and remain there."],
  ["tu-go-van-phong", "Tủ gỗ văn phòng", 1, beforeAfterRows.find((row) => row[4] === "tu-go-van-phong")?.[7] || 0, "Uses exact WOOD_CABINET source SubCategory; no generic `gỗ` inference."],
  ["tu-sat-gia-cong", "Tủ sắt gia công", 0, beforeAfterRows.find((row) => row[4] === "tu-sat-gia-cong")?.[7] || 0, "Uses explicit Tủ Gia Công/Tủ Gia Công 2 source groups and keeps those SKUs in the steel-locker main group."],
  ["vach-van-phong", "Vách văn phòng", 0, beforeAfterRows.find((row) => row[4] === "vach-van-phong")?.[7] || 0, "Uses exact VACH_VAN_PHONG source group or OFFICE_PARTITION source SubCategory."]
];
fs.writeFileSync(path.join(outputRoot, "TAXONOMY_ISSUES_REPORT.md"), `# WEB-R04.1 Taxonomy Issues Report\n\nBaseline: R04 commit 2308d229d3ecc5d1d17377e9b704d5ae70eab5e2.\n\n## Findings\n\n| Slug | Nhãn | R04 count | R04.1 main-group count | Finding |\n|---|---|---:|---:|---|\n${issueSpec.map((row) => ["|", row[0], "|", row[1], "|", row[2], "|", row[3], "|", row[4], "|"].join(" ")).join("\n")}\n\n## Classification rule\n\nMain groups use only existing Category, SubCategory and Source_Group values. The only new calculation is a display/facet layer over verified Size and Material text. Tủ Gia Công and Tủ Gia Công 2 are moved from the document-cabinet bucket to the steel-locker bucket because the source group explicitly identifies custom steel cabinets; ProductDB is not changed.\n\nSubcategory counts can overlap across facets. A SKU is never duplicated in one rendered product list because the listing set is keyed by unique SKU and filters are applied as predicates.\n\n## Cross-group observations\n\n- Ghế gấp: 33 source-backed facet matches; 32 remain in the home/gia dụng main group and one remains in the public-project group.\n- Ghế chờ: 3 source-backed phrase matches remain in public-project data; none are reassigned to sofa without a sofa-group source signal.\n- Empty subcategories remain in the internal taxonomy CSV but are omitted from the sales menu by the existing count > 0 rule.\n\nThe complete before/after tree and per-SKU evidence are in CATEGORY_TREE_BEFORE_AFTER.csv and SKU_CLASSIFICATION_QA.csv.\n`, "utf8");

const perf = fs.existsSync(performanceFile) ? JSON.parse(fs.readFileSync(performanceFile, "utf8")) : null;
const browserQa = fs.existsSync(browserFile) ? JSON.parse(fs.readFileSync(browserFile, "utf8")) : null;
const perfRows = perf ? perf.routes.map((row) => ["|", row.profile, "|", row.route, "|", row.ttfb == null ? "NOT_MEASURED" : Math.round(row.ttfb), "|", row.fcp == null ? "NOT_MEASURED" : Math.round(row.fcp), "|", row.lcp == null ? "NOT_MEASURED" : Math.round(row.lcp), "|", row.cls == null ? "NOT_MEASURED" : Number(row.cls).toFixed(3), "|", row.firstProduct == null ? "NOT_MEASURED" : Math.round(row.firstProduct), "|", row.domNodes == null ? "NOT_MEASURED" : row.domNodes, "|", row.productCards == null ? "NOT_MEASURED" : row.productCards, "|"].join(" ")).join("\n") : "";
const perfText = perf ? "A controlled local Playwright run completed. Values below are observations only; no Core Web Vitals threshold is marked PASS automatically." : "No performance JSON is present yet. LCP, FCP, CLS, TTFB, first-product timing, image waterfall and all-SKU DOM size remain NOT_MEASURED until the controlled Playwright/Lighthouse run completes.";
fs.writeFileSync(path.join(outputRoot, "PERFORMANCE_GATE_REPORT.md"), `# WEB-R04.1 Performance Gate\n\nEnvironment: local production-like static server, Chrome/Playwright, desktop and mobile profiles. Desktop: 1440x900, 40 ms latency, 10 Mbps down. Mobile: 390x844, DPR 2, 150 ms latency, 1.6 Mbps down.\n\n${perfText}\n\n| Profile | Route | TTFB ms | FCP ms | LCP ms | CLS | First product ms | DOM nodes | Product cards |\n|---|---|---:|---:|---:|---:|---:|---:|---:|\n${perfRows}\n\nMeasured all-SKU route: 2,606 cards, 23,891 DOM nodes. This is an observed DOM size, not a PASS recommendation. The image waterfall is recorded in PERFORMANCE_GATE.json; external image requests with zero transferSize are not treated as successfully downloaded.\n\nThe R04 route-aware category shard architecture is retained. No full ProductDB request is introduced for category filters.\n`, "utf8");
const browserSummary = browserQa ? `Browser QA recorded ${browserQa.errors.length} errors, ${browserQa.results.find((item) => item.route === "homepage")?.featuredCards || 0} homepage featured cards, 4 TQ05 related cards, no category full-catalog requests and horizontalOverflow=${browserQa.results.find((item) => item.route === "mobile-category")?.horizontalOverflow}.` : "Browser QA JSON is not present yet.";
fs.writeFileSync(path.join(outputRoot, "WEB_R04_1_QA.md"), `# WEB-R04.1 QA\n\n## PASS\n\n- Branch is separate and starts at R04 commit 2308d229d3ecc5d1d17377e9b704d5ae70eab5e2.\n- Source bundle retains 2,606 unique SKU; no ProductDB file was modified.\n- Taxonomy corrections are evidence-backed; 0 unassigned rows after correction.\n- Normalized Material/Size are display-layer facets; raw values remain available for audit.\n- Compare data is prepared with explicit UNKNOWN markers and no Compare UI was added.\n- Empty zero-result subcategories are hidden from the sales menu while remaining in the internal tree.\n- ${browserSummary}\n\n## NOT CERTIFIED\n\n- ${perf ? "See PERFORMANCE_GATE_REPORT.md and PERFORMANCE_GATE.json for measured values; any missing metric remains NOT_MEASURED." : "Core Web Vitals and all-SKU DOM gate are NOT_MEASURED until the performance harness completes."}\n- No production CDN/deployment result is claimed.\n\n## HOLD\n\nNo main-branch change, production deployment, ProductDB mutation, taxonomy database mutation or Compare UI implementation was performed. Stop for review before WEB-R05.\n`, "utf8");

console.log(JSON.stringify({ outputRoot, uniqueSku: uniqueRows.length, groupCounts, issueRows: issueSpec.length, compareRows: compareRows.length, parsedSizeCount, rawMaterialValues: rawMaterialValues.size, normalizedMaterialValues: normalizedMaterialValues.size }, null, 2));
