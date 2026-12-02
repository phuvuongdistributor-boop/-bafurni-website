const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = "http://127.0.0.1:4176";
const outputFile = path.resolve(__dirname, "..", "..", "WEB_R04_TAXONOMY_NAVIGATION", "BROWSER_QA.json");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

async function inspect(browser, pathname, checks) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  const requests = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("requestfailed", (request) => requestFailures.push({ url: request.url(), error: request.failure()?.errorText || "unknown" }));
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(`${baseUrl}${pathname}`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForTimeout(1200);
  const result = await page.evaluate((expected) => {
    const categoryQa = window.BA_CATEGORY_QA || null;
    const detailQa = window.BA_PRODUCT_DETAIL_QA || null;
    return {
      title: document.title,
      expected,
      categoryQa,
      detailQa,
      productCards: document.querySelectorAll(".pf-product-card").length,
      relatedCards: document.querySelectorAll(".sf-related .pf-product-card").length,
      resultCopy: document.querySelector("[data-result-copy]")?.textContent || "",
      horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      crawlableProductLinks: [...document.querySelectorAll('a[href*="product-detail.html?code="]')].length,
      imageCount: document.querySelectorAll(".sf-gallery img").length
    };
  }, checks);
  await page.close();
  return {
    pathname,
    ...result,
    consoleErrors,
    pageErrors,
    requestFailures,
    dataRequests: requests.filter((url) => /\/data\/(web-r02|web-r04)\//.test(url)),
    fullCatalogRequests: requests.filter((url) => /product-category-all|productdb|bridge/i.test(url))
  };
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const results = [];
  results.push(await inspect(browser, "/", { page: "homepage", expectedFeatured: 8 }));
  results.push(await inspect(browser, "/danh-muc/ghe-van-phong", { page: "category", expectedCount: 305 }));
  results.push(await inspect(browser, "/danh-muc/ghe-van-phong?function=ghe-truong-phong", { page: "subcategory", expectedCount: 40 }));
  results.push(await inspect(browser, "/danh-muc/ban-van-phong", { page: "category", expectedCount: 478 }));
  results.push(await inspect(browser, "/danh-muc/tu-locker", { page: "category", expectedCount: 102 }));
  results.push(await inspect(browser, "/product-detail.html?code=TQ05", { page: "detail", expectedCode: "TQ05", expectedRelated: 4 }));
  await browser.close();
  const summary = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    browser: executablePath,
    routes: results,
    consoleErrors: results.reduce((sum, item) => sum + item.consoleErrors.length, 0),
    pageErrors: results.reduce((sum, item) => sum + item.pageErrors.length, 0),
    requestFailures: results.reduce((sum, item) => sum + item.requestFailures.length, 0),
    categoryRoutesAvoidedFullCatalog: results.filter((item) => item.pathname.includes("/danh-muc/")).every((item) => item.fullCatalogRequests.length === 0),
    source: "local static browser QA; not a Lighthouse/CWV certification"
  };
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, JSON.stringify(summary, null, 2), "utf8");
  console.log(JSON.stringify(summary, null, 2));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
