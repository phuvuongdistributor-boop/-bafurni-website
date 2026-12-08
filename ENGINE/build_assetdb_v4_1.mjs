import fs from "node:fs/promises";
import { SpreadsheetFile, Workbook } from "@oai/artifact-tool";

const root = process.argv[2];
if (!root) throw new Error("Usage: node build_assetdb_v4_1.mjs <output-root>");
const outputRoot = root;
const source = JSON.parse(await fs.readFile(`${outputRoot}/06_REPORTS/ASSETDB_V4_1.json`, "utf8"));
const outDir = `${outputRoot}/15_ASSETDB`;
await fs.mkdir(outDir, { recursive: true });
await fs.copyFile(`${outputRoot}/06_REPORTS/ASSETDB_V4_1.json`, `${outDir}/ASSETDB_V4_1.json`);

const assetColumns = [
  "sku", "product_name", "category", "subcategory", "source_group", "website_status",
  "website_in_allowlist", "route", "status", "qa_status", "record_relation",
  "duplicate_product_row_count", "source_type", "source_path", "source_url",
  "source_provenance", "rights_status", "exact_variant", "prior_status",
  "prior_background_status", "prior_ocr_text", "master_clean_path",
  "marketing_watermark_path", "mask_path"
];
const rows = source.assets || [];
const matrix = [assetColumns, ...rows.map(r => assetColumns.map(k => r[k] ?? ""))];
const summary = [
  ["ASSETDB schema", source.schema || "ASSETDB_V4.1"],
  ["Generated at", source.summary?.generated_at || ""],
  ["ProductDB rows", source.summary?.productdb_rows ?? rows.length],
  ["Unique SKU jobs", source.summary?.unique_sku_jobs ?? ""],
  ["Duplicate ProductDB rows", source.summary?.duplicate_productdb_rows ?? ""],
  ["Unique job statuses", JSON.stringify(source.summary?.unique_job_statuses || {})],
  ["Row materialization statuses", JSON.stringify(source.summary?.row_materialization_statuses || {})],
  ["Successful unique outputs", source.summary?.successful_unique_outputs_with_two_files ?? ""],
  ["Reconstruction", source.summary?.reconstruction || ""],
  ["Scope", (source.summary?.scope || []).join("; ")],
];
const exceptionRows = rows.filter(r => r.status !== "SUCCESS");
const exceptionColumns = ["sku", "product_name", "category", "route", "status", "qa_status", "record_relation", "route_reason", "source_path", "source_url"];
const exceptionMatrix = [exceptionColumns, ...exceptionRows.map(r => exceptionColumns.map(k => r[k] ?? ""))];

const wb = Workbook.create();
const summarySheet = wb.worksheets.add("Summary");
const assetsSheet = wb.worksheets.add("Assets");
const exceptionSheet = wb.worksheets.add("Exceptions");
summarySheet.getRangeByIndexes(0, 0, summary.length, 2).values = summary;
assetsSheet.getRangeByIndexes(0, 0, matrix.length, assetColumns.length).values = matrix;
exceptionSheet.getRangeByIndexes(0, 0, exceptionMatrix.length, exceptionColumns.length).values = exceptionMatrix;

for (const sheet of [summarySheet, assetsSheet, exceptionSheet]) {
  sheet.showGridLines = false;
  sheet.freezePanes.freezeRows(1);
}
for (const [sheet, width] of [[summarySheet, 28], [assetsSheet, 20], [exceptionSheet, 20]]) {
  const used = sheet.getUsedRange();
  used.format.wrapText = true;
  used.format.verticalAlignment = "center";
  used.format.autofitRows();
  used.format.columnWidth = width;
}
for (const sheet of [summarySheet, assetsSheet, exceptionSheet]) {
  const header = sheet.getRangeByIndexes(0, 0, 1, sheet.getUsedRange().values[0].length);
  header.format = { fill: "#1F4E78", font: { bold: true, color: "#FFFFFF" }, wrapText: true };
  header.format.rowHeight = 28;
}
summarySheet.getRange("A1:B1").format = { fill: "#1F4E78", font: { bold: true, color: "#FFFFFF" } };

wb.recalculate();
const inspect = await wb.inspect({ kind: "workbook,sheet", maxChars: 5000, tableMaxRows: 3, tableMaxCols: 8 });
await fs.writeFile(`${outDir}/ASSETDB_V4_1_INSPECT.json`, JSON.stringify(inspect, null, 2));
const preview = await wb.render({ sheetName: "Summary", autoCrop: "all", scale: 1, format: "png" });
await fs.writeFile(`${outDir}/ASSETDB_V4_1_Summary.png`, new Uint8Array(await preview.arrayBuffer()));
const file = await SpreadsheetFile.exportXlsx(wb);
await file.save(`${outDir}/ASSETDB_V4_1.xlsx`);
console.log(JSON.stringify({ output: `${outDir}/ASSETDB_V4_1.xlsx`, assets: rows.length, exceptions: exceptionRows.length }));
