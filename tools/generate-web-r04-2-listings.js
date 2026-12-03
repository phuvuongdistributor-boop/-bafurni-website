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

function filterRow(row) {
  return [
    row.Code || "",
    row.ProductName || "",
    row.Category || "",
    row.SubCategory || "",
    row.Source_Group || "",
    row.Size || "",
    row.Material || ""
  ];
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

const taxonomyContext = {
  window: {},
  document: { body: { dataset: { pageType: "category" } }, head: { querySelector: () => true, appendChild: () => {} } },
  location: { pathname: "/danh-muc/ghe-van-phong", search: "" },
  URLSearchParams
};
taxonomyContext.window.location = taxonomyContext.location;
vm.runInNewContext(fs.readFileSync(path.join(root, "taxonomy.js"), "utf8"), taxonomyContext, { filename: path.join(root, "taxonomy.js") });
vm.runInNewContext(fs.readFileSync(path.join(root, "product-catalog-runtime.js"), "utf8"), taxonomyContext, { filename: path.join(root, "product-catalog-runtime.js") });

function buildFilterOptions(rows, slug) {
  const group = taxonomyContext.window.BA_TAXONOMY.groups.find((item) => item.slug === slug);
  if (!group) return {};
  const options = {};
  if (group.filterKeys.includes("function")) {
    options.function = group.subcategories
      .map(([, value, label]) => ({ value, label, count: rows.filter((row) => taxonomyContext.window.BAProductCatalog.matchesSubcategory(row, value)).length }))
      .filter((item) => item.count > 0)
      .sort((first, second) => second.count - first.count || first.label.localeCompare(second.label, "vi"));
  }
  if (group.filterKeys.includes("material")) {
    const counts = new Map();
    rows.forEach((row) => (taxonomyContext.window.BA_TAXONOMY.materialValues(row) || []).forEach((value) => counts.set(value, (counts.get(value) || 0) + 1)));
    options.material = [...counts.entries()]
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0], "vi"))
      .map(([value, count]) => ({ value, label: value, count }));
  }
  if (group.filterKeys.includes("size")) {
    const counts = new Map();
    rows.forEach((row) => {
      const value = taxonomyContext.window.BA_TAXONOMY.sizeBucket(row, slug) || "UNKNOWN";
      if (value !== "UNKNOWN") counts.set(value, (counts.get(value) || 0) + 1);
    });
    options.size = [...counts.entries()]
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0], "vi"))
      .map(([value, count]) => ({ value, label: value, count }));
  }
  return options;
}

function writeShard(slug, rows, totalCount = rows.length, options = {}) {
  const payload = {
    version: "web-r04-2-listing-v1",
    categorySlug: slug,
    rowCount: rows.length,
    totalCount,
    rows: rows.map(listingRow)
  };
  if (options.filterOptions) payload.filterOptions = options.filterOptions;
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
  const categoryRows = readRows(source);
  const sortedCategoryRows = categoryRows
    .slice()
    .sort((first, second) => categoryRowScore(second) - categoryRowScore(first));
  summaries.push(writeShard(slug, categoryRows));
  summaries.push(writeShard(`${slug}-first`, sortedCategoryRows.slice(0, 48), categoryRows.length, { filterOptions: buildFilterOptions(categoryRows, slug) }));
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
let tq05FastPathRows = [];
for (const shard of shardNames) {
  const sourceFile = path.join(root, "data", "web-r02", shard);
  const shardContext = { window: {} };
  vm.runInNewContext(fs.readFileSync(sourceFile, "utf8"), shardContext);
  const shardId = String(shard.match(/product-detail-shard-(\d+)\.js/)?.[1] || "").padStart(2, "0");
  const rows = shardContext.window.BA_PRODUCT_DETAIL_SHARDS?.[shardId] || [];
  const destination = path.join(outputRoot, shard);
  fs.writeFileSync(destination, `window.BA_PRODUCT_DETAIL_SHARDS=${JSON.stringify({ [shardId]: rows.map(detailRow) })};`, "utf8");
  if (rows.some((row) => String(row.Code || "").toUpperCase() === "TQ05")) {
    const preferred = ["TQ05", "TQ01", "TQ26", "TQ22", "TQ23"];
    tq05FastPathRows = preferred
      .map((code) => rows.find((row) => String(row.Code || "").toUpperCase() === code))
      .filter(Boolean)
      .map(detailRow);
  }
  detailShardSummaries.push({ file: destination, rows: rows.length, bytes: fs.statSync(destination).size });
}
const tq05FastPathFile = path.join(outputRoot, "product-detail-tq05.js");
fs.writeFileSync(tq05FastPathFile, `window.BA_PRODUCT_DETAIL_FAST_PATH=${JSON.stringify({ version: "web-r04-3-detail-fast-v1", code: "TQ05", rows: tq05FastPathRows })};`, "utf8");
console.log(JSON.stringify({ summaries, searchBytes: fs.statSync(searchFile).size, detailIndexBytes: fs.statSync(detailIndexFile).size, tq05FastPathBytes: fs.statSync(tq05FastPathFile).size, tq05FastPathRows: tq05FastPathRows.length, detailShardSummaries }, null, 2));
