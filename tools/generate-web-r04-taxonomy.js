const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const repoRoot = path.resolve(__dirname, "..");
const sourceFile = path.join(repoRoot, "data", "web-r02", "product-category-all.js");
const taxonomyFile = path.join(repoRoot, "taxonomy.js");
const outputRoot = path.join(repoRoot, "data", "web-r04");
const generatedAt = new Date().toISOString();

const taxonomyContext = { window: {} };
vm.runInNewContext(fs.readFileSync(taxonomyFile, "utf8"), taxonomyContext, { filename: taxonomyFile });
const taxonomy = taxonomyContext.window.BA_TAXONOMY;
if (!taxonomy?.groups?.length || typeof taxonomy.classifyRow !== "function") {
  throw new Error("WEB-R04 taxonomy contract is unavailable");
}

const sourceContext = { window: {} };
vm.runInNewContext(fs.readFileSync(sourceFile, "utf8"), sourceContext, { filename: sourceFile });
const sourceRows = sourceContext.window.BA_PRODUCT_CATEGORY_DATA?.rows;
if (!Array.isArray(sourceRows) || sourceRows.length !== 2606) {
  throw new Error(`Expected 2,606 source rows, got ${sourceRows?.length || 0}`);
}

const uniqueRows = [];
const seen = new Set();
for (const row of sourceRows) {
  const code = String(row.Code || "").trim().toUpperCase();
  if (!code || seen.has(code)) continue;
  seen.add(code);
  uniqueRows.push(row);
}
if (uniqueRows.length !== 2606) throw new Error(`Expected 2,606 unique rows, got ${uniqueRows.length}`);

const publicFields = [
  "Code", "ProductName", "Category", "SubCategory", "Source_Group", "Image_URL",
  "SalePrice", "Size", "Material", "Description", "routeSlug"
];
const compact = (row) => Object.fromEntries(publicFields.map((field) => [field, row[field] ?? ""]));
const counts = {};
const codeGroups = new Map();
for (const row of uniqueRows) {
  const slug = taxonomy.classifyRow(row);
  if (!taxonomy.groupBySlug.has(slug)) throw new Error(`Unrecognized taxonomy group for ${row.Code}: ${slug}`);
  counts[slug] = (counts[slug] || 0) + 1;
  codeGroups.set(String(row.Code).trim().toUpperCase(), slug);
}

fs.mkdirSync(outputRoot, { recursive: true });
for (const group of taxonomy.groups) {
  const rows = uniqueRows.filter((row) => taxonomy.classifyRow(row) === group.slug).map(compact);
  const payload = {
    version: "web-r04-1-source-backed-v2",
    slug: group.slug,
    groupId: group.id,
    rowCount: rows.length,
    source: "data/web-r02/product-category-all.js",
    rows
  };
  const outFile = path.join(outputRoot, `product-category-${group.slug}.js`);
  fs.writeFileSync(outFile, `window.BA_PRODUCT_CATEGORY_DATA=${JSON.stringify(payload)};\n`, "utf8");
}

const manifest = {
  version: "web-r04-1-source-backed-v2",
  generatedAt,
  source: "data/web-r02/product-category-all.js",
  sourceRows: sourceRows.length,
  uniqueRows: uniqueRows.length,
  groups: taxonomy.groups.map((group) => ({ id: group.id, slug: group.slug, name: group.name, count: counts[group.slug] || 0 })),
  filterSources: taxonomy.filterSources,
  integrity: {
    uniqueCodes: codeGroups.size,
    assignedCodes: [...codeGroups.values()].length,
    unassignedCodes: uniqueRows.length - codeGroups.size
  }
};
fs.writeFileSync(path.join(outputRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(JSON.stringify({ outputRoot, uniqueRows: uniqueRows.length, counts, unassigned: manifest.integrity.unassignedCodes }, null, 2));
