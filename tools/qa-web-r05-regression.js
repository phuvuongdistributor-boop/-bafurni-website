const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outputRoot = path.join(root, "WEB_R05_PRODUCT_COMPARISON");
const baseUrl = process.env.WEB_R05_BASE_URL || "http://127.0.0.1:4180";
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const errors = [];
  async function inspect(name, pathname, viewport, waitFor) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
    const page = await context.newPage();
    page.on("console", (message) => { if (message.type() === "error") errors.push({ page: name, type: "console", message: message.text() }); });
    page.on("pageerror", (error) => errors.push({ page: name, type: "pageerror", message: String(error) }));
    page.on("requestfailed", (request) => errors.push({ page: name, type: "request", message: `${request.url()} — ${request.failure()?.errorText || "unknown"}` }));
    await page.goto(`${baseUrl}${pathname}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction((source) => Boolean(Function(`return (${source})`)()), waitFor, { timeout: 60000 });
    return { context, page };
  }
  const home = await inspect("homepage", "/", { width: 1440, height: 900 }, "document.querySelectorAll('.pf-product-card').length >= 8");
  const homeState = await home.page.evaluate(() => ({ featured: document.querySelectorAll(".pf-product-card").length, compareButtons: document.querySelectorAll("[data-compare-select]").length }));
  await home.context.close();

  const detail = await inspect("TQ05 detail", "/product-detail.html?code=TQ05", { width: 390, height: 844 }, "window.BA_PRODUCT_DETAIL_QA?.found === true");
  const detailState = await detail.page.evaluate(() => ({
    found: window.BA_PRODUCT_DETAIL_QA?.found === true,
    galleryImages: document.querySelectorAll(".sf-gallery img").length,
    specificationCount: document.querySelectorAll(".sf-specs tbody tr, .sf-product-specs tr").length || window.BA_PRODUCT_DETAIL_QA?.specificationCount || 0,
    relatedCount: document.querySelectorAll(".sf-related .pf-product-card").length,
    compareButtons: document.querySelectorAll("[data-compare-select]").length,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth
  }));
  await detail.context.close();

  const office = await inspect("office category", "/danh-muc/ghe-van-phong", { width: 390, height: 844 }, "window.BA_CATEGORY_QA?.visibleCount > 0");
  const officeState = await office.page.evaluate(() => ({ visibleCount: window.BA_CATEGORY_QA?.visibleCount || 0, renderedCount: window.BA_CATEGORY_QA?.renderedCount || 0, compareButtons: document.querySelectorAll("[data-compare-select]").length, horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth }));
  await office.context.close();

  const all = await inspect("all catalog", "/category.html", { width: 390, height: 844 }, "window.BA_CATEGORY_QA?.visibleCount >= 2606");
  const allState = await all.page.evaluate(() => ({ initialCards: document.querySelectorAll(".pf-product-card").length, visibleCount: window.BA_CATEGORY_QA?.visibleCount || 0, expectedRows: window.BA_CATEGORY_QA?.expectedRows || 0, horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth }));
  await all.context.close();

  await browser.close();
  const compareBuildStats = JSON.parse(fs.readFileSync(path.join(root, "data/web-r05/compare-build-stats.json"), "utf8"));
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    checks: { sourceSkuCount: compareBuildStats.uniqueRecords, taxonomyGroups: Object.keys(compareBuildStats.groups).length, homepageFeaturedCards: homeState.featured, tq05: detailState, office: officeState, allCatalog: allState },
    gates: {
      skuCount2606: compareBuildStats.uniqueRecords === 2606,
      taxonomyGroups12: Object.keys(compareBuildStats.groups).length === 12,
      homepageFeatured8: homeState.featured === 8,
      tq05ApprovedGalleryImage: detailState.galleryImages === 1,
      tq05Specifications13: detailState.specificationCount === 13,
      tq05Related4: detailState.relatedCount === 4,
      allCatalogDataPresent: allState.visibleCount >= 2606,
      noHorizontalOverflow: !detailState.horizontalOverflow && !officeState.horizontalOverflow && !allState.horizontalOverflow,
      noConsolePageRequestErrors: errors.length === 0
    },
    errors
  };
  fs.writeFileSync(path.join(outputRoot, "REGRESSION_QA.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ gates: report.gates, errors: errors.length }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
