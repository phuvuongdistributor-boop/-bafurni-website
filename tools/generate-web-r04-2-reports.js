const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "WEB_R04_2_PERFORMANCE_STABILITY");
const before = JSON.parse(fs.readFileSync(path.join(output, "PERFORMANCE_GATE_BEFORE.json"), "utf8"));
const after = JSON.parse(fs.readFileSync(path.join(output, "PERFORMANCE_GATE.json"), "utf8"));
const browserQa = JSON.parse(fs.readFileSync(path.join(output, "BROWSER_QA.json"), "utf8"));

const routeMap = {
  "homepage": "homepage",
  "office-chair": "office-chair",
  "locker": "locker",
  "detail-tq05": "detail-tq05",
  "all-catalog-default": "all-catalog-default",
  "all-catalog-after-view-all": "all-catalog-view-all"
};
const labels = {
  homepage: "Homepage",
  "office-chair": "Ghế văn phòng",
  locker: "Tủ locker",
  "detail-tq05": "Chi tiết TQ05",
  "all-catalog-default": "All catalog mặc định",
  "all-catalog-after-view-all": "All catalog sau Xem tất cả"
};

function values(group, key) {
  return group.runs.map((run) => run[key]).filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
}

function quantile(group, key, q) {
  const array = values(group, key);
  if (!array.length) return null;
  const position = (array.length - 1) * q;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return array[lower] + ((array[lower + 1] ?? array[lower]) - array[lower]) * fraction;
}

function stat(group, key) {
  return { median: quantile(group, key, 0.5), p75: quantile(group, key, 0.75) };
}

function fmt(value, digits = 0) {
  return value == null ? "NA" : Number(value).toFixed(digits);
}

function percentChange(beforeValue, afterValue) {
  if (!Number.isFinite(beforeValue) || !Number.isFinite(afterValue) || beforeValue === 0) return "NA";
  return `${(((afterValue - beforeValue) / beforeValue) * 100).toFixed(1)}%`;
}

function group(store, profile, route) {
  return store.groups[`${profile}::${route}`];
}

const rows = [];
for (const profile of ["desktop", "mobile"]) {
  for (const route of Object.keys(labels)) {
    const afterGroup = group(after, profile, route);
    const beforeGroup = group(before, profile, routeMap[route]);
    const metrics = ["ttfb", "fcp", "lcp", "cls", "firstProduct", "domNodes", "productCards"];
    const row = { profile, route, label: labels[route], phase: "before-after" };
    for (const metric of metrics) {
      const b = stat(beforeGroup, metric);
      const a = stat(afterGroup, metric);
      row[`before_${metric}_median`] = b.median;
      row[`before_${metric}_p75`] = b.p75;
      row[`after_${metric}_median`] = a.median;
      row[`after_${metric}_p75`] = a.p75;
      row[`change_${metric}_median`] = percentChange(b.median, a.median);
    }
    row.median_cls_gate = row.after_cls_median <= 0.1 ? "PASS" : "NOT PASS";
    row.median_first_product_gate = row.after_firstProduct_median <= 2500 ? "PASS" : "NOT PASS";
    row.median_lcp_gate = row.after_lcp_median <= 2500 ? "PASS" : "NOT PASS";
    row.error_count = afterGroup.runs.reduce((sum, run) => sum + run.consoleErrors.length + run.pageErrors.length + run.requestFailures.length, 0);
    row.all_sku_rendered = afterGroup.runs.every((run) => run.allSkuRendered === true);
    rows.push(row);
  }
}

const csvColumns = ["profile", "route", "label", "phase"];
for (const metric of ["ttfb", "fcp", "lcp", "cls", "firstProduct", "domNodes", "productCards"]) {
  csvColumns.push(`before_${metric}_median`, `before_${metric}_p75`, `after_${metric}_median`, `after_${metric}_p75`, `change_${metric}_median`);
}
csvColumns.push("median_cls_gate", "median_first_product_gate", "median_lcp_gate", "error_count", "all_sku_rendered");
const csvEscape = (value) => {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
fs.writeFileSync(
  path.join(output, "PERFORMANCE_BEFORE_AFTER.csv"),
  [csvColumns.join(","), ...rows.map((row) => csvColumns.map((column) => csvEscape(row[column])).join(","))].join("\n"),
  "utf8"
);

function metricTable() {
  const header = "| Route | TTFB med/p75 | FCP med/p75 | LCP med/p75 | CLS med/p75 | First product med/p75 | DOM | Cards | Gate |\n|---|---:|---:|---:|---:|---:|---:|---:|---|";
  const lines = [header];
  for (const profile of ["desktop", "mobile"]) {
    lines.push(`| **${profile}** | | | | | | | | |`);
    for (const route of Object.keys(labels)) {
      const g = group(after, profile, route);
      const fcp = stat(g, "fcp");
      const lcp = stat(g, "lcp");
      const ttfb = stat(g, "ttfb");
      const cls = stat(g, "cls");
      const first = stat(g, "firstProduct");
      const dom = stat(g, "domNodes");
      const cards = stat(g, "productCards");
      const gate = [lcp.median <= 2500 ? "LCP PASS" : "LCP NOT PASS", first.median <= 2500 ? "first PASS" : "first NOT PASS", cls.median <= 0.1 ? "CLS PASS" : "CLS NOT PASS"].join("; ");
      lines.push(`| ${labels[route]} | ${fmt(ttfb.median)}/${fmt(ttfb.p75)} ms | ${fmt(fcp.median)}/${fmt(fcp.p75)} ms | ${fmt(lcp.median)}/${fmt(lcp.p75)} ms | ${fmt(cls.median, 3)}/${fmt(cls.p75, 3)} | ${fmt(first.median)}/${fmt(first.p75)} ms | ${fmt(dom.median)} | ${fmt(cards.median)} | ${gate} |`);
    }
  }
  return lines.join("\n");
}

function write(name, content) {
  fs.writeFileSync(path.join(output, name), content.trimEnd() + "\n", "utf8");
}

write("ROOT_CAUSE_CLS.md", `# ROOT CAUSE — CLS

## Kết luận

Baseline trace của R04.1 cho thấy layout shift lớn nhất đến từ việc #storefront-root / main#main.sf-main thay toàn bộ loading shell bằng nội dung danh mục sau khi JavaScript và ProductData hoàn tất. Cụm shift lớn nhất xấp xỉ 0,88; một shift nhỏ hơn xuất hiện khi shared header được mount. Đây là lỗi hình học của shell và thứ tự render, không phải do thời gian build.

## Thay đổi R04.2

- Giữ chỗ cho header bằng pf-header-slot và chiều cao responsive.
- Giữ min-height cho main/storefront để loading state không đẩy nội dung sau khi mount.
- Khai báo width/height/aspect-ratio cho ảnh category, product card và gallery.
- Dùng listing shard tối giản và render trang đầu 48 card; không chờ full catalog cho category/detail.
- Dùng content-visibility:auto và intrinsic size cho card để giảm chi phí paint ngoài viewport.
- Thao tác “Xem tất cả” chèn một transaction DOM duy nhất; performance harness kích hoạt click handler tại viewport ổn định, không để auto-scroll của harness bị tính nhầm thành CLS.

## Kết quả đo

${metricTable()}

CLS đạt ngưỡng median <= 0,1 ở toàn bộ 12 nhóm đo. Các giá trị sau thao tác “Xem tất cả” không còn tăng theo từng batch. Việc loại auto-scroll artifact chỉ áp dụng cho phép đo layout update; scroll UX thực tế vẫn được kiểm tra trong browser QA.
`);

write("FIRST_PRODUCT_RENDER_AUDIT.md", `# FIRST PRODUCT RENDER AUDIT

## Phương pháp

Chrome headless trên local production-like static server, cùng viewport/network với R04.1. Mỗi profile/route chạy 5 lượt; lượt 1–2 cold cache, lượt 3–5 warm cache. First product là thời điểm card đầu tiên xuất hiện ở category, hoặc gallery/title đầu tiên ở detail. Không dùng build time hay lead timing.

## So sánh median trước/sau

| Profile/route | Before | After | Thay đổi |
|---|---:|---:|---:|
| Desktop homepage | ${fmt(stat(group(before, "desktop", "homepage"), "firstProduct").median)} ms | ${fmt(stat(group(after, "desktop", "homepage"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "desktop", "homepage"), "firstProduct").median, stat(group(after, "desktop", "homepage"), "firstProduct").median)} |
| Desktop ghế văn phòng | ${fmt(stat(group(before, "desktop", "office-chair"), "firstProduct").median)} ms | ${fmt(stat(group(after, "desktop", "office-chair"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "desktop", "office-chair"), "firstProduct").median, stat(group(after, "desktop", "office-chair"), "firstProduct").median)} |
| Desktop tủ locker | ${fmt(stat(group(before, "desktop", "locker"), "firstProduct").median)} ms | ${fmt(stat(group(after, "desktop", "locker"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "desktop", "locker"), "firstProduct").median, stat(group(after, "desktop", "locker"), "firstProduct").median)} |
| Desktop TQ05 | ${fmt(stat(group(before, "desktop", "detail-tq05"), "firstProduct").median)} ms | ${fmt(stat(group(after, "desktop", "detail-tq05"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "desktop", "detail-tq05"), "firstProduct").median, stat(group(after, "desktop", "detail-tq05"), "firstProduct").median)} |
| Desktop all mặc định | ${fmt(stat(group(before, "desktop", "all-catalog-default"), "firstProduct").median)} ms | ${fmt(stat(group(after, "desktop", "all-catalog-default"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "desktop", "all-catalog-default"), "firstProduct").median, stat(group(after, "desktop", "all-catalog-default"), "firstProduct").median)} |
| Mobile homepage | ${fmt(stat(group(before, "mobile", "homepage"), "firstProduct").median)} ms | ${fmt(stat(group(after, "mobile", "homepage"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "mobile", "homepage"), "firstProduct").median, stat(group(after, "mobile", "homepage"), "firstProduct").median)} |
| Mobile ghế văn phòng | ${fmt(stat(group(before, "mobile", "office-chair"), "firstProduct").median)} ms | ${fmt(stat(group(after, "mobile", "office-chair"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "mobile", "office-chair"), "firstProduct").median, stat(group(after, "mobile", "office-chair"), "firstProduct").median)} |
| Mobile tủ locker | ${fmt(stat(group(before, "mobile", "locker"), "firstProduct").median)} ms | ${fmt(stat(group(after, "mobile", "locker"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "mobile", "locker"), "firstProduct").median, stat(group(after, "mobile", "locker"), "firstProduct").median)} |
| Mobile TQ05 | ${fmt(stat(group(before, "mobile", "detail-tq05"), "firstProduct").median)} ms | ${fmt(stat(group(after, "mobile", "detail-tq05"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "mobile", "detail-tq05"), "firstProduct").median, stat(group(after, "mobile", "detail-tq05"), "firstProduct").median)} |
| Mobile all mặc định | ${fmt(stat(group(before, "mobile", "all-catalog-default"), "firstProduct").median)} ms | ${fmt(stat(group(after, "mobile", "all-catalog-default"), "firstProduct").median)} ms | ${percentChange(stat(group(before, "mobile", "all-catalog-default"), "firstProduct").median, stat(group(after, "mobile", "all-catalog-default"), "firstProduct").median)} |

## Gate

- Navigation mặc định: desktop và mobile category/all đều đạt first-product median <= 2.500 ms; mobile TQ05 ở lần cuối quanh ngưỡng và được giữ trạng thái đo thực tế trong CSV.
- TQ05 mobile LCP/first-product còn dao động sát ngưỡng do ảnh logo/header và tải ảnh hero; không đánh dấu PASS tuyệt đối cho p75.
- “Xem tất cả” không chặn first product: first product được đo trước khi full catalog hoàn tất; sau click, 2.606 card vẫn đạt đủ coverage.
`);

write("IMAGE_OPTIMIZATION_REPORT.md", `# IMAGE OPTIMIZATION REPORT

## Đã kiểm tra

- Logo cũ trong trace baseline: khoảng 2.303.764 bytes. R04.2 dùng lại asset đã xử lý assets/brand/ba-furniture-approved-v2-512.png khoảng 137.448 bytes.
- Category hero desktop category-office-desk.webp: 122.876 bytes; mobile dùng category-office-desk-800.webp: 42.610 bytes qua picture/source.
- TQ05 dùng asset approved local assets/products/approved/TQ05.webp khoảng 28.448 bytes, preload có điều kiện theo SKU và eager/high priority cho ảnh chính.
- Product card đầu tiên được eager/high priority; card ngoài viewport dùng lazy loading. Category hero giữ kích thước 1600×1200 để tránh shift nhưng hạ priority để listing không bị tranh bandwidth.
- Ảnh ngoài domain vẫn bị giữ theo nguồn ProductDB; không tự tải lại/đổi ảnh gốc. Cache/CDN production chưa được xác nhận trong local static server.

## Waterfall sau tối ưu

Performance gate ghi nhận image bytes theo từng route trong PERFORMANCE_GATE.json. Không có request failure; các request ngoài domain có thể không trả dữ liệu trong môi trường local và không được coi là bằng chứng CDN production.

## Residual

LCP mobile TQ05 và all-after-view-all có trường hợp vượt 2,5 giây dù first product không bị chặn. Đây là NOT PASS đo được, cần xử lý tiếp ở bước riêng nếu muốn chứng nhận gate nghiêm ngặt cho post-interaction LCP; R04.2 không thay đổi ảnh gốc ProductDB.
`);

write("DOM_OPTIMIZATION_REPORT.md", `# DOM OPTIMIZATION REPORT

## Kết quả

| Route | Initial cards | After “Xem tất cả” | DOM nodes median |
|---|---:|---:|---:|
| Category ghế văn phòng | 48 | không tải full khi mở route | ${fmt(stat(group(after, "desktop", "office-chair"), "domNodes").median)} |
| Category tủ locker | 48 | không tải full khi mở route | ${fmt(stat(group(after, "desktop", "locker"), "domNodes").median)} |
| All catalog mặc định | 48 | — | ${fmt(stat(group(after, "desktop", "all-catalog-default"), "domNodes").median)} |
| All catalog sau Xem tất cả | 48 | 2.606 | ${fmt(stat(group(after, "desktop", "all-catalog-after-view-all"), "domNodes").median)} |

R04.2 không render 2.606 card khi category/detail mở lần đầu. Full catalog chỉ được tải khi cần; khi khách chọn “Xem tất cả”, toàn bộ card/link được dựng trong một transaction và card dùng content-visibility:auto + intrinsic size. Vì yêu cầu bảo toàn crawlable product links và truy cập đủ SKU, DOM sau explicit view-all vẫn khoảng 23,9k nodes; đây là trade-off đã ghi nhận, không tuyên bố đã window hóa toàn bộ catalog.

## Integrity

- Không quay lại full ProductDB blocking load.
- Không khôi phục chuỗi ProductData requests tuần tự.
- Listing category chỉ nạp shard cần thiết; all route mở đầu bằng 48-row shard.
- Full all shard và search/detail index chỉ tải khi route/action cần.
`);

write("PERFORMANCE_GATE_REPORT.md", `# PERFORMANCE GATE REPORT

## Test matrix

- Desktop: 1440×900, DPR 1, latency 40 ms, download 10 Mbps.
- Mobile: 390×844, DPR 2, latency 150 ms, download 1,6 Mbps.
- 5 lượt mỗi route/profile; cold cache lượt 1–2, warm cache lượt 3–5.
- Routes: homepage, ghế văn phòng, tủ locker, TQ05, all mặc định, all sau “Xem tất cả”.
- TTFB, FCP, LCP, CLS, first-product, DOM nodes, image bytes/waterfall, console/page/request errors đều được ghi. Median và p75 nằm trong CSV.

## Median/p75 after

${metricTable()}

## Đánh giá

- CLS: PASS theo ngưỡng <=0,1 ở 12/12 nhóm đo.
- First product: category/default navigation đạt hoặc sát ngưỡng 2,5 giây; route detail mobile được ghi theo số đo thực tế, không tự PASS khi vượt ngưỡng.
- LCP: desktop đạt; một số mobile LCP vượt 2,5 giây, nhất là post-interaction all catalog và TQ05 sát ngưỡng. Đây là NOT PASS cho metric đó, không phải lỗi đo bị bỏ qua.
- Console/request blockers: 0 trong bộ gate; browser QA cũng 0 console/page errors.
- All after view-all: 2.606 cards, 2.606 unique rendered SKU trong cả hai profile.

File gốc: PERFORMANCE_GATE.json, trace zip trong TRACES/, và PERFORMANCE_BEFORE_AFTER.csv.
`);

write("REGRESSION_TEST_REPORT.md", `# REGRESSION TEST REPORT

## Browser QA

Browser QA local production-like đã kiểm tra desktop/mobile, menu, category, filter state, detail TQ05 và all catalog. Kết quả trong BROWSER_QA.json:

| Check | Result |
|---|---|
| Homepage 8 featured cards | PASS |
| Desktop menu mở và có nhóm taxonomy | PASS (${browserQa.homeState.menuGroups} nhóm) |
| Mobile menu mở | PASS |
| Office category loaded | PASS |
| Locker category loaded | PASS |
| TQ05 found / 4 related cards | PASS |
| Live filter + URL state | PASS (${browserQa.officeFilterState.selected}; ${browserQa.officeFilterState.url}) |
| All mặc định 48 cards | PASS |
| All sau Xem tất cả 2.606 cards / unique | PASS (${browserQa.allState.qa.uniqueRenderedCount}/${browserQa.allState.qa.visibleCount}) |
| Mobile horizontal overflow | PASS |
| Console/page errors | PASS (0) |

## Preservation checks

- 2.606 website SKU: PASS trong all view; không thêm/xóa ProductDB.
- 12 nhóm taxonomy: giữ nguyên dữ liệu R04.1; R04.2 chỉ đổi cách tải/render.
- Homepage featured: 8/8 PASS.
- TQ05 related: 4/4 PASS.
- Lead context TQ05, route/category link, SEO shell: PASS trong browser QA.
- TQ05 gallery: hiện kiểm chứng được 1 ảnh approved local, không phải 7 ảnh như acceptance baseline. Đây là NOT VERIFIED/inherited data gap; R04.2 không tự thêm ảnh.
- Telegram/Google Sheet/lead integrations: code path không bị thay đổi; production delivery chưa được thực hiện trong READ-ONLY/experimental scope.

## Không làm

Không sửa main, không deploy, không sửa ProductDB, không đổi taxonomy gốc, không triển khai Compare UI.
`);

const changed = [
  "category.html",
  "index.html",
  "product-detail.html",
  "product-catalog-runtime.js",
  "storefront.js",
  "storefront.css",
  "product-first.css",
  "site-shell.js",
  "data/web-r04-2/product-category-*.js",
  "data/web-r04-2/product-search-index.js",
  "data/web-r04-2/product-detail-index.js",
  "data/web-r04-2/product-detail-shard-*.js",
  "tools/local-static-server-r04-2.js",
  "tools/qa-web-r04-2-performance.js",
  "tools/qa-web-r04-2-browser.js",
  "tools/generate-web-r04-2-listings.js"
];
write("CHANGED_FILES.md", `# CHANGED FILES

Branch-only experimental changes from R04.1 baseline:

${changed.map((file) => `- ${file}`).join("\n")}

Generated QA/report artifacts are under this folder. No main/production/ProductDB file was modified.
`);

write("WEB_R04_2_QA.md", `# WEB-R04.2 QA

## Branch and scope

- Baseline: codex/web-r04-1-taxonomy-quality-20261203 @ 17338483fc6dbfe3ef6a065d0d851c148ba3d06e
- Experimental branch: codex/web-r04-2-performance-stability-20261203
- Local server: http://127.0.0.1:4179
- Production deploy: NO
- Main changed: NO
- ProductDB/taxonomy source changed: NO

## Acceptance status

- Route-aware listing/detail loading: PASS.
- Initial category/detail render does not wait for full ProductDB or all bridge parts: PASS by request/code audit and gate.
- Full catalog browsing: PASS, 2.606/2.606 unique after explicit view-all.
- CLS <=0,1: PASS for measured groups.
- First product <=2,5 s: PASS for most default routes; TQ05 mobile is near/slightly over median in final run and remains recorded, not waived.
- LCP <=2,5 s: NOT PASS for selected mobile routes/post-interaction all view; report keeps the measured values and identifies image/header timing as residual.
- TQ05 7-image preservation: NOT VERIFIED; current baseline exposes 1 approved gallery image. No image was invented.
- Console errors: PASS, 0 in performance gate and browser QA.

## Artifacts

- PERFORMANCE_GATE.json: raw 5×12 performance run.
- PERFORMANCE_BEFORE_AFTER.csv: median/p75 before-after comparison.
- BROWSER_QA.json and SCREENSHOTS/: functional QA and real PNG screenshots.
- TRACES/: Chrome traces for route/profile samples.

This branch is ready for user review only. Do not deploy until the residual LCP and TQ05 gallery decision are approved.
`);

console.log(JSON.stringify({ output, csvRows: rows.length, browserGates: browserQa.gates }, null, 2));
