const fs = require("node:fs");
const path = require("node:path");

const workRoot = path.resolve(__dirname, "..");
const outputRoot = path.join(workRoot, "WEB_R04_3_MOBILE_LCP_GALLERY");
const beforePath = path.join(workRoot, "..", "WEB_R04_2_WORK", "WEB_R04_2_PERFORMANCE_STABILITY", "PERFORMANCE_GATE.json");
const afterPath = path.join(outputRoot, "PERFORMANCE_GATE.json");

const before = JSON.parse(fs.readFileSync(beforePath, "utf8"));
const after = JSON.parse(fs.readFileSync(afterPath, "utf8"));
const metrics = [
  ["ttfb", "ms"], ["fcp", "ms"], ["lcp", "ms"], ["cls", "score"],
  ["firstProduct", "ms"], ["domNodes", "nodes"], ["productCards", "cards"],
  ["imageCount", "requests"], ["imageBytes", "bytes"]
];

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function number(value) {
  return typeof value === "number" ? Number(value.toFixed(3)) : "";
}

const rows = ["profile,route,metric,unit,r04_2_median,r04_2_p75,r04_3_median,r04_3_p75,gate,status,notes"];
for (const [key, beforeGroup] of Object.entries(before.groups)) {
  const afterGroup = after.groups[key];
  if (!afterGroup) continue;
  for (const [metric, unit] of metrics) {
    const b = beforeGroup.summary?.[metric] || {};
    const a = afterGroup.summary?.[metric] || {};
    let gate = "OBSERVE";
    let status = "MEASURED";
    let notes = "";
    if (["lcp", "firstProduct"].includes(metric)) {
      gate = "<=2500 ms on default navigation";
      status = a.p75 <= 2500 ? "PASS" : "FAIL";
    } else if (metric === "cls") {
      gate = "<=0.1";
      status = a.p75 <= 0.1 ? "PASS" : "FAIL";
    }
    if (key === "mobile::detail-tq05" && metric === "imageCount") notes = "TQ05 main image is a preload and may be absent from img initiator count.";
    if (key.includes("all-catalog-after-view-all") && metric === "lcp") notes = "Navigation LCP only; Xem tất cả interaction is measured in INTERACTION_GATE.json.";
    rows.push([
      key.split("::")[0], key.split("::")[1], metric, unit,
      number(b.median), number(b.p75), number(a.median), number(a.p75), gate, status, notes
    ].map(csvCell).join(","));
  }
}
fs.writeFileSync(path.join(outputRoot, "PERFORMANCE_BEFORE_AFTER.csv"), `${rows.join("\n")}\n`);

const galleryRows = [
  ["asset_or_url", "source", "sha256", "http_status", "content_type", "width", "height", "watermark_status", "approval_status", "detail_gallery_used", "evidence"],
  ["/assets/products/approved/TQ05.webp", "approved_local current rendered asset", "4775A646652702D7947C619510E56ED46EBE69777696065A5850C2B48E222434", "local", "image/webp", 600, 600, "not_observed_visual", "approved", "yes", "production QA; historical data; current detail QA"],
  ["https://noithathoaphat.com/Uploads/images/ghe-van-phong/ghe-giam-doc/ghe-giam-doc-TQ05.jpg", "ProductDB Image_URL / source audit", "E089CAF750E804CACF2B58337DE515400E7B1B4CCA4811DAF49EE13AF60F4285", 200, "image/jpeg", 600, 600, "not_observed_visual", "source_verified", "no_direct_hotlink", "PRODUCT_IMAGE_PIPELINE_REPORT.md; downloaded source"],
  ["https://theone.vn/wp-content/uploads/2020/08/TQ05-1.jpg", "manufacturer/source audit", "4A8081207CF3B269CE4BF676DD20808561A0BC932C25FED91DD38921F11CC4BD", 200, "image/jpeg", 580, 580, "not_observed_visual", "source_verified", "no", "SOURCE_IMAGE_AUDIT.csv; downloaded source"],
  ["product-cards/TQ05.png", "approved product-card manifest", "", "local", "image/png", 1200, 1200, "not_applicable", "approved_card_only", "no", "IMAGE_MANIFEST.csv; card asset, not gallery evidence"],
  ["", "acceptance statement: 7 images", "", "", "", "", "", "unverified_no_asset", "not_approved", "no", "No seven distinct valid assets found in production/history/ProductDB evidence"]
].map((row) => row.map(csvCell).join(","));
fs.writeFileSync(path.join(outputRoot, "TQ05_GALLERY_INVENTORY.csv"), `${galleryRows.join("\n")}\n`);

console.log(JSON.stringify({ performance: path.join(outputRoot, "PERFORMANCE_BEFORE_AFTER.csv"), gallery: path.join(outputRoot, "TQ05_GALLERY_INVENTORY.csv") }, null, 2));
