const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const outputRoot = path.join(root, "data", "web-r04-2");
const categoryNames = [
  "ghe-van-phong",
  "ban-van-phong",
  "ban-hop",
  "tu-ho-so",
  "tu-locker",
  "sofa-ghe-cho",
  "noi-that-truong-hoc",
  "ke-gia-kho",
  "noi-that-cong-cong-cong-trinh",
  "noi-that-y-te",
  "noi-that-gia-dinh-gia-dung",
  "vach-phu-kien"
];

function readRows(file) {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context, { filename: file });
  const payload = context.window.BA_PRODUCT_CATEGORY_DATA;
  if (!payload || !Array.isArray(payload.rows)) throw new Error(`Invalid source shard: ${file}`);
  return payload.rows;
}

function listingRow(row) {
  return {
    Code: row.Code || "",
    ProductName: row.ProductName || "",
    Category: row.Category || "",
    SubCategory: row.SubCategory || "",
    Source_Group: row.Source_Group || "",
    Image_URL: row.Image_URL || "",
    SalePrice: row.SalePrice || "",
    Size: row.Size || "",
    Material: row.Material || ""
  };
}

function detailRow(row) {
  return {
    Code: row.Code || "",
    ProductName: row.ProductName || "",
    Category: row.Category || "",
    SubCategory: row.SubCategory || "",
    Image_URL: row.Image_URL || "",
    SalePrice: row.SalePrice || "",
    Size: row.Size || "",
    Material: row.Material || "",
    Description: row.Description || "",
    Source_Group: row.Source_Group || "",
    Source_URL: row.Source_URL || ""
  };
}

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

function hasProductImage(row) {
  const code = String(row.Code || "").toUpperCase();
  const candidate = String(row.Image_URL || "");
  return APPROVED_CODES.has(code)
    || (/^https?:\/\//i.test(candidate) && !/\/images\/categories\//i.test(candidate));
}

function categoryRowScore(row) {
  const approved = APPROVED_CODES.has(String(row.Code || "").toUpperCase()) ? 100000000 : 0;
  const image = hasProductImage(row) ? 10000000 : 0;
  const price = Number(row.SalePrice || 0);
  return approved + image + price;
}

function writeShard(slug, rows, totalCount = rows.length) {
  const payload = {
    version: "web-r04-2-listing-v1",
    categorySlug: slug,
    rowCount: rows.length,
    totalCount,
    rows: rows.map(listingRow)
  };
  const filename = path.join(outputRoot, `product-category-${slug}.js`);
  fs.writeFileSync(filename, `window.BA_PRODUCT_CATEGORY_DATA=${JSON.stringify(payload)};`, "utf8");
  return { filename, rows: rows.length, bytes: fs.statSync(filename).size };
}

fs.mkdirSync(outputRoot, { recursive: true });
const allRows = readRows(path.join(root, "data", "web-r02", "product-category-all.js"));
const allRowsInStorefrontOrder = allRows
  .slice()
  .sort((first, second) => categoryRowScore(second) - categoryRowScore(first));
const summaries = [
  writeShard("all", allRows),
  writeShard("all-first", allRowsInStorefrontOrder.slice(0, 48), allRows.length)
];
for (const slug of categoryNames) {
  const source = path.join(root, "data", "web-r04", `product-category-${slug}.js`);
  summaries.push(writeShard(slug, readRows(source)));
}

const searchable = {};
for (const row of allRows) searchable[String(row.Code || "").toUpperCase()] = { description: row.Description || "" };
const searchFile = path.join(outputRoot, "product-search-index.js");
fs.writeFileSync(searchFile, `window.BA_PRODUCT_SEARCH_INDEX=${JSON.stringify({ version: "web-r04-2-search-v1", entries: searchable })};`, "utf8");

const indexContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "data", "web-r02", "product-catalog-index.js"), "utf8"), indexContext);
const sourceIndex = indexContext.window.BA_PRODUCT_CATALOG_INDEX;
const shardNames = [...new Set(Object.values(sourceIndex.products).map((item) => item.shard))];
const categoryNamesForDetails = [...new Set(Object.values(sourceIndex.products).map((item) => item.category))];
const shardIndex = new Map(shardNames.map((name, index) => [name, index]));
const categoryIndex = new Map(categoryNamesForDetails.map((name, index) => [name, index]));
const detailIndex = {
  version: "web-r04-2-detail-index-v1",
  shards: shardNames,
  categories: categoryNamesForDetails,
  products: Object.values(sourceIndex.products).map((item) => [item.code, shardIndex.get(item.shard), categoryIndex.get(item.category)]),
  firstShardByCategory: categoryNamesForDetails.map((name) => shardIndex.get(sourceIndex.detailFirstShardByCategory?.[name]))
};
const detailIndexFile = path.join(outputRoot, "product-detail-index.js");
fs.writeFileSync(detailIndexFile, `window.BA_PRODUCT_DETAIL_INDEX=${JSON.stringify(detailIndex)};`, "utf8");

const detailShardSummaries = [];
for (const shard of shardNames) {
  const sourceFile = path.join(root, "data", "web-r02", shard);
  const shardContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(sourceFile, "utf8"), shardContext);
  const shardId = String(shard.match(/product-detail-shard-(\d+)\.js/)?.[1] || "").padStart(2, "0");
  const rows = shardContext.window.BA_PRODUCT_DETAIL_SHARDS?.[shardId] || [];
  const destination = path.join(outputRoot, shard);
  fs.writeFileSync(destination, `window.BA_PRODUCT_DETAIL_SHARDS=${JSON.stringify({ [shardId]: rows.map(detailRow) })};`, "utf8");
  detailShardSummaries.push({ file: destination, rows: rows.length, bytes: fs.statSync(destination).size });
}
console.log(JSON.stringify({ summaries, searchBytes: fs.statSync(searchFile).size, detailIndexBytes: fs.statSync(detailIndexFile).size, detailShardSummaries }, null, 2));
