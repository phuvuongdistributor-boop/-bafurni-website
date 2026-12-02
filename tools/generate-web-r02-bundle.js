#!/usr/bin/env node

/*
 * Build-only generator for WEB-R02.
 *
 * It reads the existing generated ProductDB bridge parts and writes route-aware
 * read-only assets. It never reads or writes ProductDB/Portal and does not
 * remove any source SKU.
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data", "web-r02");
const VERSION = "web-r02-v1";
const BRIDGE_FILES = [
  "productdb-generated-bridge.js",
  ...Array.from({ length: 11 }, (_, index) => `productdb-generated-bridge.part${index + 2}.js`)
];
const APPROVED_CODES = new Set([
  "TQ05",
  "TQ01",
  "DT1890V2",
  "DT2010V2",
  "TU09K7CK",
  "TU983-3KS",
  "GMG101A-2",
  "BMG101A-2"
]);
const CATEGORY_DEFINITIONS = [
  { slug: "ghe-van-phong", dataSlug: "ghe-van-phong" },
  { slug: "ban-van-phong", dataSlug: "ban-van-phong" },
  { slug: "ban-hop", dataSlug: "ban-hop" },
  { slug: "tu-ho-so", dataSlug: "tu-hoc" },
  { slug: "tu-locker", dataSlug: "locker" },
  { slug: "sofa-ghe-cho", dataSlug: "sofa" },
  { slug: "noi-that-truong-hoc", dataSlug: "truong-hoc" },
  { slug: "ke-gia-kho", dataSlug: "ke-gia-kho" }
];

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function slugify(value) {
  return clean(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "san-pham";
}

function searchableText(row) {
  return slugify([
    row.Code,
    row.ProductName,
    row.Category,
    row.SubCategory,
    row.Source_Group,
    row.Material
  ].join(" ")).replace(/-/g, " ");
}

function rowGroup(row) {
  return clean(row.Source_Group).toUpperCase();
}

function rowSubCategory(row) {
  return clean(row.SubCategory).toUpperCase();
}

function rowCategory(row) {
  return clean(row.Category).toUpperCase();
}

function matchesCategory(row, requestedSlug) {
  const slug = requestedSlug === "tu-ho-so" ? "tu-hoc" : requestedSlug;
  const group = rowGroup(row);
  const subCategory = rowSubCategory(row);
  const category = rowCategory(row);
  const text = searchableText(row);
  if (slug === "ghe-van-phong") return group === "GHE_VAN_PHONG";
  if (slug === "ban-van-phong") return group === "BAN_VAN_PHONG" || group === "BAN_MAY_TINH";
  if (slug === "ban-hop") return group === "BAN_HOP" || subCategory === "MEETING_TABLE";
  if (slug === "locker") return subCategory === "LOCKER" || /\blocker\b/.test(text);
  if (slug === "tu-hoc") return subCategory !== "LOCKER" && ["TU_VAN_PHONG", "HOC_TU_PHU_GO", "HOC_SAT"].includes(group);
  if (slug === "sofa") return group === "SOFA" || category === "SOFA VĂN PHÒNG";
  if (slug === "truong-hoc") return group === "NOI_THAT_TRUONG_HOC";
  if (slug === "ke-gia-kho") return group === "GIA_KE_SAT" || category === "KỆ";
  return false;
}

function isProductImageUrl(value) {
  const url = clean(value);
  return /^https?:\/\//i.test(url) && !/\/images\/categories\//i.test(url);
}

function hasRenderableImage(row) {
  return APPROVED_CODES.has(clean(row.Code).toUpperCase()) || isProductImageUrl(row.Image_URL);
}

function categoryRowScore(row) {
  const approved = APPROVED_CODES.has(clean(row.Code).toUpperCase()) ? 100000000 : 0;
  const hasImage = hasRenderableImage(row) ? 10000000 : 0;
  return approved + hasImage + Number(row.SalePrice || 0);
}

function listingRow(row) {
  return {
    Code: row.Code,
    ProductName: row.ProductName,
    Category: row.Category,
    SubCategory: row.SubCategory,
    Source_Group: row.Source_Group,
    Image_URL: row.Image_URL,
    SalePrice: row.SalePrice,
    Size: row.Size,
    Material: row.Material,
    Description: row.Description,
    routeSlug: row.routeSlug
  };
}

function parseBridgeFile(file) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const match = source.match(/=(\[.*\]);\s*$/s);
  if (!match) throw new Error(`Cannot parse generated bridge file: ${file}`);
  return JSON.parse(match[1]);
}

function writeAsset(name, source) {
  fs.writeFileSync(path.join(OUT, name), source, "utf8");
}

function jsAsset(globalName, value) {
  return `window.${globalName}=${JSON.stringify(value)};\n`;
}

const allRows = BRIDGE_FILES.flatMap(parseBridgeFile);
const byCode = new Map();
for (const row of allRows) {
  const code = clean(row.Code).toUpperCase();
  if (!code || !clean(row.ProductName)) continue;
  if (byCode.has(code)) throw new Error(`Duplicate ProductDB code: ${code}`);
  byCode.set(code, row);
}
const rows = [...byCode.values()];

fs.mkdirSync(OUT, { recursive: true });

const categoryRows = { all: rows.map(listingRow) };
for (const definition of CATEGORY_DEFINITIONS) {
  categoryRows[definition.slug] = rows
    .filter((row) => matchesCategory(row, definition.dataSlug))
    .map(listingRow);
}
for (const [slug, categoryData] of Object.entries(categoryRows)) {
  writeAsset(
    `product-category-${slug}.js`,
    jsAsset("BA_PRODUCT_CATEGORY_DATA", {
      version: VERSION,
      slug,
      rowCount: categoryData.length,
      rows: categoryData
    })
  );
}

const primaryCategory = new Map();
for (const row of rows) {
  const definition = CATEGORY_DEFINITIONS.find((item) => matchesCategory(row, item.dataSlug));
  primaryCategory.set(clean(row.Code).toUpperCase(), definition?.slug || "all");
}

const detailGroups = new Map();
for (const row of rows) {
  const group = primaryCategory.get(clean(row.Code).toUpperCase()) || "ghe-van-phong";
  if (!detailGroups.has(group)) detailGroups.set(group, []);
  detailGroups.get(group).push(row);
}

const detailShardByCode = new Map();
const detailFirstShardByCategory = {};
let shardNumber = 0;
for (const [group, groupRows] of detailGroups.entries()) {
  groupRows.sort((a, b) => {
    const score = categoryRowScore(b) - categoryRowScore(a);
    return score || clean(a.Code).localeCompare(clean(b.Code), "vi");
  });
  for (let offset = 0; offset < groupRows.length; offset += 64) {
    const shardRows = groupRows.slice(offset, offset + 64);
    const shard = String(++shardNumber).padStart(2, "0");
    const file = `product-detail-shard-${shard}.js`;
    if (!detailFirstShardByCategory[group]) detailFirstShardByCategory[group] = file;
    writeAsset(
      file,
      `window.BA_PRODUCT_DETAIL_SHARDS=window.BA_PRODUCT_DETAIL_SHARDS||{};window.BA_PRODUCT_DETAIL_SHARDS[${JSON.stringify(shard)}]=${JSON.stringify(shardRows)};\n`
    );
    for (const row of shardRows) detailShardByCode.set(clean(row.Code).toUpperCase(), { shard, file });
  }
}

const productIndex = {};
for (const row of rows) {
  const code = clean(row.Code).toUpperCase();
  const definition = CATEGORY_DEFINITIONS.find((item) => matchesCategory(row, item.dataSlug));
  const shard = detailShardByCode.get(code);
  if (!shard) throw new Error(`Missing detail shard for ${code}`);
  productIndex[slugify(code)] = {
    code,
    shard: shard.file,
    shardId: shard.shard,
    category: definition?.slug || "ghe-van-phong"
  };
}

const categories = {
  all: { file: "/data/web-r02/product-category-all.js", count: categoryRows.all.length },
  ...Object.fromEntries(CATEGORY_DEFINITIONS.map((definition) => [
    definition.slug,
    { dataSlug: definition.dataSlug, file: `/data/web-r02/product-category-${definition.slug}.js`, count: categoryRows[definition.slug].length, detailShard: `/data/web-r02/${detailFirstShardByCategory[definition.slug] || "product-detail-shard-01.js"}` }
  ]))
};

writeAsset(
  "product-catalog-index.js",
  jsAsset("BA_PRODUCT_CATALOG_INDEX", {
    version: VERSION,
    logicalProductCount: rows.length,
    categories,
    products: productIndex,
    detailFirstShardByCategory
  })
);

const manifest = {
  version: VERSION,
  source: "existing productdb-generated-bridge*.js",
  logicalProductCount: rows.length,
  uniqueProductCodes: byCode.size,
  categoryCounts: Object.fromEntries(Object.entries(categoryRows).map(([slug, value]) => [slug, value.length])),
  detailShardCount: shardNumber,
  detailProductCount: detailShardByCode.size,
  generatedFiles: fs.readdirSync(OUT).sort(),
  generatedBytes: Object.fromEntries(fs.readdirSync(OUT).sort().map((name) => [name, fs.statSync(path.join(OUT, name)).size]))
};
fs.writeFileSync(path.join(OUT, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(JSON.stringify(manifest, null, 2));
