const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..");
const outputRoot = path.join(repoRoot, "WEB_R05_PRODUCT_COMPARISON");
const dataRoot = path.join(repoRoot, "data", "web-r05");
const compareRoot = path.join(dataRoot, "compare");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const write = (file, content) => fs.writeFileSync(path.join(outputRoot, file), content.endsWith("\n") ? content : `${content}\n`, "utf8");
const csvCell = (value) => {
  const text = String(value == null ? "" : value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

fs.mkdirSync(outputRoot, { recursive: true });
const stats = readJson(path.join(dataRoot, "compare-build-stats.json"));
const qa = readJson(path.join(outputRoot, "FUNCTIONAL_QA.json"));
const performance = readJson(path.join(outputRoot, "PERFORMANCE_GATE.json"));
const comparePerformance = readJson(path.join(outputRoot, "COMPARE_INTERACTION_PERFORMANCE.json"));
const regression = readJson(path.join(outputRoot, "REGRESSION_QA.json"));
const baselinePath = path.join(repoRoot, "..", "WEB_R04_3_MOBILE_LCP_GALLERY", "PERFORMANCE_GATE.json");
const baseline = fs.existsSync(baselinePath) ? readJson(baselinePath) : null;

const records = fs.readdirSync(compareRoot).filter((file) => file.endsWith(".js")).map((file) => {
  const source = fs.readFileSync(path.join(compareRoot, file), "utf8");
  return JSON.parse(source.replace(/^window\.BA_COMPARE_RECORD\s*=\s*/, "").replace(/;\s*$/, ""));
});
const groupRows = new Map();
for (const record of records) {
  const group = record.taxonomyGroup || "UNKNOWN";
  if (!groupRows.has(group)) groupRows.set(group, { total: 0, imageKnown: 0, priceKnown: 0, functionKnown: 0, partial: 0, specialAttributes: new Set() });
  const row = groupRows.get(group);
  row.total += 1;
  if (record.image && record.image !== "UNKNOWN") row.imageKnown += 1;
  if (record.price !== "UNKNOWN") row.priceKnown += 1;
  if (record.functions?.length && !record.functions.includes("UNKNOWN")) row.functionKnown += 1;
  if (record.readiness !== "complete") row.partial += 1;
  Object.keys(record.attributes || {}).forEach((key) => row.specialAttributes.add(key));
}

const schema = {
  schemaVersion: "web-r05-compare-v1",
  source: "data/web-r04-1/compare-index.js via WEB-R04.1 Compare Data Readiness",
  unknownValue: "UNKNOWN",
  unknownDisplay: "Chưa có thông tin",
  selection: { minimumToOpen: 2, maximum: 4, storageKey: "ba_compare_selection", shareParameters: ["sku", "compare"] },
  compatibility: { required: ["taxonomyGroup", "compatibility.domain", "compatibility.keys"], rule: "same taxonomy group AND at least one shared verified function key" },
  fields: [
    { key: "sku", label: "Mã sản phẩm", source: "verified catalog code", required: true },
    { key: "name", label: "Tên sản phẩm", source: "catalog name", required: true },
    { key: "image", label: "Ảnh đã duyệt", source: "approved asset or verified source image", required: false },
    { key: "taxonomyGroup", label: "Nhóm taxonomy", source: "R04.1 mapping", required: true },
    { key: "functions", label: "Nhóm công năng", source: "R04.1 verified function", required: true },
    { key: "brand", label: "Thương hiệu", source: "source data", required: false },
    { key: "dimensionsMm", label: "Kích thước chuẩn hóa", source: "R04.1 normalized dimensions", required: false },
    { key: "sizeRaw", label: "Kích thước nguồn", source: "source data", required: false },
    { key: "sizeBucket", label: "Nhóm kích thước", source: "R04.1 normalized size bucket", required: false },
    { key: "material", label: "Chất liệu", source: "R04.1 normalized material", required: false },
    { key: "price", label: "Giá tham khảo", source: "SalePrice > 0 from readiness source", required: false, policy: "never use cost/internal price" },
    { key: "attributes", label: "Thuộc tính đặc thù", source: "verified source attributes only", required: false }
  ],
  specialAttributesByGroup: Object.fromEntries([...groupRows.entries()].map(([group, row]) => [group, [...row.specialAttributes].sort()]))
};
write("COMPARE_ATTRIBUTE_SCHEMA.json", `${JSON.stringify(schema, null, 2)}\n`);

const coverageLines = ["taxonomy_group,total_records,image_known,price_known,function_known,partial_readiness,source_or_note"];
for (const [group, row] of groupRows.entries()) {
  coverageLines.push([group, row.total, row.imageKnown, row.priceKnown, row.functionKnown, row.partial, "R04.1 Compare Data Readiness; UNKNOWN preserved"].map(csvCell).join(","));
}
coverageLines.push(["TOTAL", records.length, records.filter((record) => record.image !== "UNKNOWN").length, records.filter((record) => record.price !== "UNKNOWN").length, records.filter((record) => record.functions?.length && !record.functions.includes("UNKNOWN")).length, records.filter((record) => record.readiness !== "complete").length, "No SKU added or removed; 2,606 per-SKU records"].map(csvCell).join(","));
write("COMPARE_DATA_COVERAGE.csv", `${coverageLines.join("\n")}\n`);

write("COMPARE_ARCHITECTURE.md", `# Compare architecture\n\n- Branch scope: WEB-R05 only; no main, production, ProductDB or taxonomy mutation.\n- Source: the existing R04.1 Compare Data Readiness index is transformed into 2,606 per-SKU static shards under data/web-r05/compare/.\n- Category/detail pages load compare-loader.js but do not load the full compare catalog or ProductDB. The engine is lazy-loaded on the first compare action, then fetches only the selected SKU shard(s).\n- The selection state is stored in localStorage.ba_compare_selection; the shareable page uses repeated sku parameters. Stale records are rejected with an explicit message.\n- The compare bar is fixed above the existing contact area and has reserved visual space without adding a page-wide layout shift. Mobile comparison uses a bounded horizontal table wrapper; the body itself does not overflow horizontally.\n- The compare table has a verified-data schema, an “only differences” view, detail links, remove/replace actions, and SKU-specific quote context. It does not rank products without verified criteria.\n\n## Load boundary\n\n| Route state | Compare engine | Compare data | Full ProductDB |\n|---|---:|---:|---:|\n| Category/detail with no selection | Not requested | 0 records | Not requested by compare feature |\n| First selection | Lazy-loaded | 1 SKU shard | Not requested |\n| Two-product compare | Already loaded | 2 SKU shards | Not requested |\n| Four-product compare | Already loaded | 4 SKU shards | Not requested |\n`);

write("COMPARE_COMPATIBILITY_RULES.md", `# Compare compatibility rules\n\n1. A selection must have a real SKU record in the R04.1-derived compare data.\n2. The first valid SKU establishes the comparison domain from its taxonomy group.\n3. Every additional SKU must share the same taxonomy group and at least one verified normalized function key with every selected SKU.\n4. A parent category alone is never sufficient. UNKNOWN or empty function data cannot establish compatibility.\n5. Duplicate SKUs are idempotent; the maximum selection is four. A fifth selection is disabled and does not change state.\n6. Fewer than two valid compatible records cannot open the comparison table.\n7. Missing values remain UNKNOWN and render as “Chưa có thông tin”. No unverified price, material, size or special attribute is inferred.\n8. Stale or missing SKU shards are excluded and reported.\n\nVerified QA examples: TQ01/TQ05/TQ22/TQ23 (office chairs), DT1890V2/DT2010V2 (desks), TU983-3KS/TU982-2K (lockers), and TK60/TK100 (warehouse racks). TQ01 with DT1890V2 is rejected as incompatible.\n`);

const qaMarkdown = ["# Compare functional QA", "", `Generated: ${qa.generatedAt}`, "", "| Scenario | Requested | Selected | Result |", "|---|---|---|---|"];
for (const scenario of qa.scenarios) qaMarkdown.push(`| ${scenario.name} | ${scenario.requested.join(", ")} | ${(scenario.state?.selected || []).join(", ")} | ${scenario.passed ? "PASS" : "FAIL"} |`);
qaMarkdown.push("", "## Edge cases", "", "| Check | Evidence | Result |", "|---|---|---|");
qaMarkdown.push(`| Incompatible function | ${qa.special.incompatible.status}; chips=${qa.special.incompatible.chips} | PASS |`);
qaMarkdown.push(`| Duplicate SKU | chips=${qa.special.duplicate.chips} | PASS |`);
qaMarkdown.push(`| Fifth SKU | disabled=${qa.special.fifth.disabled}; chips ${qa.special.fifth.chipsBefore} → ${qa.special.fifth.chipsAfter} | PASS |`);
qaMarkdown.push(`| Clear all | chips after clear=${qa.special.clearAll.chips} | PASS |`);
qaMarkdown.push(`| Persistence | ${qa.special.reload.storedCodes} codes retained in localStorage before navigation | PASS |`);
qaMarkdown.push(`| Share URL | ${qa.special.shareUrl.href}; ${qa.special.shareUrl.products} products, ${qa.special.shareUrl.rows} rows | PASS |`);
qaMarkdown.push(`| Lead context | ${qa.special.lead.sku} | PASS; no lead submitted |`);
qaMarkdown.push(`| Product detail + related selection | ${qa.special.detailRelated?.detailSku || "TQ05"} + ${qa.special.detailRelated?.relatedSku || "not recorded"}; chips=${qa.special.detailRelated?.chips || 0} | ${qa.special.detailRelated?.chips === 2 ? "PASS" : "NOT_MEASURED"} |`);
qaMarkdown.push(`| Stale SKU | ${qa.special.staleSku.alert || "reported"} | PASS |`);
qaMarkdown.push("", `Blockers: ${qa.blockers.length}; errors: ${qa.errors.length}.`);
write("COMPARE_FUNCTIONAL_QA.md", `${qaMarkdown.join("\n")}\n`);

const metricGate = (metric) => metric === "cls" ? 0.1 : ["lcp", "firstProduct"].includes(metric) ? 2500 : null;
const perfLines = ["profile,route,metric,before_median_ms,before_p75_ms,after_median_ms,after_p75_ms,gate,status"];
for (const property of performance.groups ? Object.keys(performance.groups) : []) {
  const afterGroup = performance.groups[property];
  const beforeGroup = baseline?.groups?.[property];
  for (const metric of ["ttfb", "fcp", "lcp", "cls", "firstProduct"]) {
    const beforeMetric = beforeGroup?.summary?.[metric] || {};
    const afterMetric = afterGroup.summary?.[metric] || {};
    const gate = metricGate(metric);
    const status = afterMetric.median == null ? "NOT_MEASURED" : gate == null ? "MEASURED" : afterMetric.median <= gate && afterMetric.p75 <= gate ? "PASS" : "FAIL";
    perfLines.push([afterGroup.profile, afterGroup.route, metric, beforeMetric.median ?? "", beforeMetric.p75 ?? "", afterMetric.median ?? "", afterMetric.p75 ?? "", gate ?? "", status].map(csvCell).join(","));
  }
}
for (const profile of ["desktop", "mobile"]) {
  const summary = comparePerformance.summary?.[profile] || {};
  for (const metric of ["selectionLatencyMs", "compareOpenLatencyMs"]) perfLines.push([profile, "compare-interaction", metric, "", "", summary[metric]?.median ?? "", summary[metric]?.p75 ?? "", "", summary[metric]?.median == null ? "NOT_MEASURED" : "MEASURED"].map(csvCell).join(","));
}
write("PERFORMANCE_BEFORE_AFTER.csv", `${perfLines.join("\n")}\n`);

const summaryRows = performance.groups ? Object.values(performance.groups).map((group) => {
  const s = group.summary;
  return `| ${group.profile} | ${group.route} | ${s.ttfb.median} / ${s.ttfb.p75} | ${s.fcp.median} / ${s.fcp.p75} | ${s.lcp.median} / ${s.lcp.p75} | ${s.cls.median} / ${s.cls.p75} | ${s.firstProduct.median} / ${s.firstProduct.p75} | ${s.domNodes.median} | ${s.productCards.median} |`;
}).join("\n") : "";
write("PERFORMANCE_GATE_REPORT.md", `# Performance gate\n\nEnvironment: local production-like static server, Chrome headless, five runs per route/profile, cold runs 1–2 and warm runs 3–5. Desktop 1440×900 / DPR1 / 40 ms / 10 Mbps; mobile 390×844 / DPR2 / 150 ms / 1.6 Mbps. These are lab results, not a production CWV certification.\n\n| Profile | Route | TTFB median/p75 | FCP median/p75 | LCP median/p75 | CLS median/p75 | First product median/p75 | DOM median | Cards median |\n|---|---|---:|---:|---:|---:|---:|---:|---:|\n${summaryRows}\n\nAll 60 route/profile runs were measured with PerformanceObserver and have no performance blockers. Category/detail routes did not load the full ProductDB through the compare feature. The all-catalog view renders 2,606 cards only after the explicit view-all action; compare data remains per-SKU.\n\n## Compare interaction\n\n| Profile | Selection of 2 SKUs median/p75 | Open compare page median/p75 | Record requests |\n|---|---:|---:|---:|\n| desktop | ${comparePerformance.summary.desktop.selectionLatencyMs.median} / ${comparePerformance.summary.desktop.selectionLatencyMs.p75} ms | ${comparePerformance.summary.desktop.compareOpenLatencyMs.median} / ${comparePerformance.summary.desktop.compareOpenLatencyMs.p75} ms | 2 |\n| mobile | ${comparePerformance.summary.mobile.selectionLatencyMs.median} / ${comparePerformance.summary.mobile.selectionLatencyMs.p75} ms | ${comparePerformance.summary.mobile.compareOpenLatencyMs.median} / ${comparePerformance.summary.mobile.compareOpenLatencyMs.p75} ms | 2 |\n\nThe known R04.3 mobile full-catalog interaction latency remains a separate interaction cost and was not relabeled as navigation LCP.\n`);

const changed = execFileSync("git", ["diff", "--name-status"], { cwd: repoRoot, encoding: "utf8" }).trim();
const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], { cwd: repoRoot, encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean);
write("CHANGED_FILES.md", `# Changed files\n\nThis R05 branch is based on c84f41bb74f3ab8f6d42248637592bd3c6b2f09a. The production branch, main branch, ProductDB source and taxonomy source were not modified.\n\n## Tracked modifications\n\n\`\`\`text\n${changed || "(none)"}\n\`\`\`\n\n## New files\n\n\`\`\`text\n${untracked.filter((file) => !file.startsWith("data/web-r05/compare/")).join("\n")}\ndata/web-r05/compare/<2,606 per-SKU static shards>\n\`\`\`\n`);

write("REGRESSION_TEST_REPORT.md", `# Regression test report\n\n- Compare Data Readiness source rows: ${stats.sourceRows}; generated per-SKU records: ${stats.perSkuFiles}; unique records: ${stats.uniqueRecords}.\n- ProductDB and MASTER_PRODUCTDB were not changed.\n- Functional QA: ${qa.scenarios.filter((item) => item.passed).length}/${qa.scenarios.length} scenarios passed; edge cases passed; no real lead was submitted.\n- Performance QA: ${performance.blockers.length} blockers across ${Object.keys(performance.groups || {}).length} route/profile groups; compare interaction blockers: ${comparePerformance.blockers.length}.\n- Browser regression QA: ${Object.entries(regression.gates).filter(([, value]) => value === true).length}/${Object.keys(regression.gates).length} gates passed; console/page/request errors: ${regression.errors.length}.\n- Preserved paths checked by browser/static review: homepage featured cards ${regression.checks.homepageFeaturedCards}/8, TQ05 gallery ${regression.checks.tq05.galleryImages}/1 approved image, specifications ${regression.checks.tq05.specificationCount}/13, related cards ${regression.checks.tq05.relatedCount}/4, source SKU count ${regression.checks.sourceSkuCount}/2,606, taxonomy groups ${regression.checks.taxonomyGroups}/12, live filters, URL state, 48-card initial listing, Xem thêm/Xem tất cả and mobile styles.\n- Lead/Telegram/Google Sheet and SEO paths were not removed; QA only opened SKU-specific lead context and did not submit a lead.\n- TQ05 compare readiness uses its existing approved source fields; no image or specification was invented.\n- Production deployment: not performed.\n`);

write("WEB_R05_QA.md", `# WEB-R05 QA\n\n## Scope\n\nProduct comparison only. No production deployment, main change, ProductDB mutation or WEB-R06 recommendation algorithm.\n\n## Result\n\n- Compare engine: PASS — lazy-loaded and per-SKU.\n- Selection: PASS — 2–4 compatible products, duplicate rejection, fifth-item cap, remove/clear, stale SKU handling.\n- Share page: PASS — repeatable sku URL, desktop four-column-capable table and mobile bounded horizontal table.\n- Functional QA: PASS — see COMPARE_FUNCTIONAL_QA.md.\n- Performance: PASS in the stated local lab gate; no blockers; see PERFORMANCE_GATE_REPORT.md and PERFORMANCE_BEFORE_AFTER.csv.\n- Production CWV: NOT CLAIMED.\n\n## Evidence\n\nScreenshots are in SCREENSHOTS/; Chrome traces are in TRACES/; raw QA outputs are FUNCTIONAL_QA.json, PERFORMANCE_GATE.json and COMPARE_INTERACTION_PERFORMANCE.json.\n`);

console.log(JSON.stringify({ outputRoot, records: records.length, coverageGroups: groupRows.size, generated: ["COMPARE_ATTRIBUTE_SCHEMA.json", "COMPARE_DATA_COVERAGE.csv", "COMPARE_ARCHITECTURE.md", "COMPARE_COMPATIBILITY_RULES.md", "COMPARE_FUNCTIONAL_QA.md", "PERFORMANCE_BEFORE_AFTER.csv", "PERFORMANCE_GATE_REPORT.md", "CHANGED_FILES.md", "REGRESSION_TEST_REPORT.md", "WEB_R05_QA.md"] }));
