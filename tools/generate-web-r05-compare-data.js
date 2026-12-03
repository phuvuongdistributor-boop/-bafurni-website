const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const sourcePath = path.join(repoRoot, "data", "web-r04-1", "compare-index.js");
const outputDir = path.join(repoRoot, "data", "web-r05", "compare");
const sourceText = fs.readFileSync(sourcePath, "utf8");
const sourceJson = JSON.parse(sourceText.slice(sourceText.indexOf("= ") + 2, sourceText.lastIndexOf(";")));

const groupToCategory = {
  "Ghế văn phòng": "ghe-van-phong",
  "Bàn văn phòng": "ban-van-phong",
  "Tủ và hộc tài liệu": "tu-ho-so",
  "Tủ sắt và locker": "tu-locker",
  "Kệ và giá kho": "ke-gia-kho",
  "Bàn họp": "ban-hop",
  "Nội thất trường học": "noi-that-truong-hoc",
  "Nội thất y tế": "noi-that-y-te",
  "Sofa và ghế chờ": "sofa-ghe-cho",
  "Nội thất công cộng và công trình": "noi-that-cong-cong-cong-trinh",
  "Nội thất gia đình và gia dụng": "noi-that-gia-dinh-gia-dung",
  "Vách và phụ kiện": "vach-phu-kien"
};

const approvedRoot = path.join(repoRoot, "assets", "products", "approved");
const normalize = (value) => String(value == null ? "" : value)
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d")
  .replace(/Đ/g, "D")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-|-$/g, "");

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function approvedImage(sku) {
  const code = clean(sku).toUpperCase();
  const file = path.join(approvedRoot, `${code}.webp`);
  return fs.existsSync(file) ? `/assets/products/approved/${encodeURIComponent(code)}.webp` : "UNKNOWN";
}

function normalizeAttributes(attributes = {}) {
  return {
    legType: clean(attributes.legType) || "UNKNOWN",
    brand: clean(attributes.brand) || "UNKNOWN",
    doorCount: clean(attributes.doorCount) || "UNKNOWN",
    compartmentCount: clean(attributes.compartmentCount) || "UNKNOWN"
  };
}

function compatibilityKeys(row) {
  return (Array.isArray(row.function) ? row.function : [])
    .map((value) => normalize(value))
    .filter(Boolean);
}

function compareRecord(row) {
  const sku = clean(row.sku).toUpperCase();
  const numericPrice = Number(row.price);
  const priceKnown = Number.isFinite(numericPrice) && numericPrice > 0;
  const dimensions = row.dimensionsMm && typeof row.dimensionsMm === "object"
    ? {
      widthMm: Number.isFinite(Number(row.dimensionsMm.widthMm)) ? Number(row.dimensionsMm.widthMm) : "UNKNOWN",
      depthMm: Number.isFinite(Number(row.dimensionsMm.depthMm)) ? Number(row.dimensionsMm.depthMm) : "UNKNOWN",
      heightMm: Number.isFinite(Number(row.dimensionsMm.heightMm)) ? Number(row.dimensionsMm.heightMm) : "UNKNOWN",
      raw: clean(row.dimensionsMm.raw) || "UNKNOWN"
    }
    : "UNKNOWN";
  const categorySlug = groupToCategory[row.taxonomyGroup] || "";
  const functions = (Array.isArray(row.function) ? row.function : []).map(clean).filter(Boolean);
  return {
    schemaVersion: "web-r05-compare-v1",
    sku,
    name: clean(row.name) || "UNKNOWN",
    image: approvedImage(sku) !== "UNKNOWN" ? approvedImage(sku) : (row.imageVerified && clean(row.image) ? clean(row.image) : "UNKNOWN"),
    imageStatus: approvedImage(sku) !== "UNKNOWN" ? "approved_local" : (row.imageVerified ? "verified_source" : "UNKNOWN"),
    taxonomyGroup: clean(row.taxonomyGroup) || "UNKNOWN",
    categorySlug: categorySlug || "UNKNOWN",
    functions,
    compatibility: {
      domain: categorySlug || "UNKNOWN",
      keys: compatibilityKeys(row),
      rule: "same taxonomy group and at least one shared verified function key"
    },
    sizeRaw: clean(row.sizeRaw) || "UNKNOWN",
    dimensionsMm: dimensions,
    sizeBucket: clean(row.sizeBucket) || "UNKNOWN",
    material: Array.isArray(row.material) && row.material.length ? row.material.map(clean).filter(Boolean) : ["UNKNOWN"],
    materialRaw: clean(row.materialRaw) || "UNKNOWN",
    brand: normalizeAttributes(row.attributes).brand,
    price: priceKnown ? numericPrice : "UNKNOWN",
    priceStatus: priceKnown ? "VERIFIED_NUMERIC_VALUE" : "UNKNOWN",
    priceLabel: priceKnown ? "Giá tham khảo" : "Chưa có thông tin",
    attributes: normalizeAttributes(row.attributes),
    missingFields: Array.isArray(row.missingFields) ? row.missingFields : ["special_attributes"],
    readiness: clean(row.readiness) || "PARTIAL",
    source: "WEB-R04.1 Compare Data Readiness; ProductDB read-only"
  };
}

fs.mkdirSync(outputDir, { recursive: true });
const records = sourceJson.rows.map(compareRecord).filter((record) => record.sku);
const seen = new Set();
const unique = records.filter((record) => {
  if (seen.has(record.sku)) return false;
  seen.add(record.sku);
  return true;
});

for (const record of unique) {
  const filename = `${encodeURIComponent(record.sku)}.js`;
  fs.writeFileSync(path.join(outputDir, filename), `window.BA_COMPARE_RECORD = ${JSON.stringify(record)};\n`, "utf8");
}

const stats = {
  sourceVersion: sourceJson.version,
  schemaVersion: "web-r05-compare-v1",
  sourceRows: sourceJson.rows.length,
  uniqueRecords: unique.length,
  perSkuFiles: unique.length,
  missingPrice: unique.filter((record) => record.price === "UNKNOWN").length,
  missingImage: unique.filter((record) => record.image === "UNKNOWN").length,
  missingFunction: unique.filter((record) => !record.compatibility.keys.length).length,
  groups: Object.fromEntries([...unique.reduce((map, record) => map.set(record.taxonomyGroup, (map.get(record.taxonomyGroup) || 0) + 1), new Map())])
};
fs.writeFileSync(path.join(repoRoot, "data", "web-r05", "compare-build-stats.json"), `${JSON.stringify(stats, null, 2)}\n`, "utf8");
console.log(JSON.stringify(stats, null, 2));
