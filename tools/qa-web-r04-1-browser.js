const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R041_BASE_URL || "http://127.0.0.1:4179";
const outputRoot = path.resolve(__dirname, "..", "..", "WEB_R04_1_TAXONOMY_QUALITY");
const screenshotRoot = path.join(outputRoot, "SCREENSHOTS");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
fs.mkdirSync(screenshotRoot, { recursive: true });

async function waitForPage(page, route) {
  if (route.includes("product-detail")) await page.waitForFunction(() => window.BA_PRODUCT_DETAIL_QA?.found === true, { timeout: 20000 });
  else await page.waitForFunction(() => window.BA_CATEGORY_QA?.visibleCount > 0, { timeout: 20000 });
  await page.waitForTimeout(500);
}

async function capture(page, filename, options = {}) { await page.screenshot({ path: path.join(screenshotRoot, filename), fullPage: options.fullPage !== false }); }

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const errors = []; const results = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on("console", (message) => { if (message.type() === "error") errors.push({ route: page.url(), type: "console", message: message.text() }); });
  page.on("pageerror", (error) => errors.push({ route: page.url(), type: "pageerror", message: String(error) }));
  const requested = []; page.on("request", (request) => requested.push(request.url()));

  await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" }); await page.waitForTimeout(600);
  await page.locator("details.pf-nav-catalog").evaluate((element) => { element.open = true; });
  await capture(page, "01-desktop-menu.png");
  results.push({ route: "homepage", featuredCards: await page.locator(".pf-product-card").count(), menuGroups: await page.locator(".pf-nav-catalog__group").count() });

  await page.goto(`${baseUrl}/danh-muc/ghe-van-phong`, { waitUntil: "domcontentloaded" }); await waitForPage(page, "/danh-muc/ghe-van-phong");
  await capture(page, "02-office-chair-before.png");
  const chairBefore = await page.evaluate(() => ({ qa: window.BA_CATEGORY_QA, result: document.querySelector("[data-result-copy]")?.textContent || "", materialOptions: [...document.querySelectorAll('select[data-live-filter="material"] option')].map((option) => option.textContent) }));
  const materialSelect = page.locator('select[data-live-filter="material"]');
  await materialSelect.selectOption({ index: 1 }); await page.waitForTimeout(500); await capture(page, "03-office-chair-material-filter.png");
  const chairAfter = await page.evaluate(() => ({ url: location.href, qa: window.BA_CATEGORY_QA, result: document.querySelector("[data-result-copy]")?.textContent || "" }));
  results.push({ route: "office-chair", before: chairBefore, after: chairAfter, normalizedMaterialOptionCount: chairBefore.materialOptions.length });

  await page.goto(`${baseUrl}/danh-muc/ban-hop`, { waitUntil: "domcontentloaded" }); await waitForPage(page, "/danh-muc/ban-hop"); await capture(page, "04-meeting-taxonomy.png");
  const meeting = await page.evaluate(() => ({ result: document.querySelector("[data-result-copy]")?.textContent || "", functions: [...document.querySelectorAll('select[data-live-filter="function"] option')].map((option) => option.textContent) }));
  results.push({ route: "meeting-table", ...meeting });

  await page.goto(`${baseUrl}/danh-muc/ban-van-phong`, { waitUntil: "domcontentloaded" }); await waitForPage(page, "/danh-muc/ban-van-phong");
  const deskSizeOptions = await page.locator('select[data-live-filter="size"] option').allTextContents();
  await page.locator('select[data-live-filter="size"]').selectOption({ index: 1 }); await page.waitForTimeout(400); await capture(page, "08-office-desk-size-filter.png");
  results.push({ route: "office-desk-size-filter", sizeOptions: deskSizeOptions, url: page.url(), result: await page.locator("[data-result-copy]").textContent(), qa: await page.evaluate(() => window.BA_CATEGORY_QA) });

  await page.goto(`${baseUrl}/danh-muc/tu-locker?function=tu-sat-gia-cong`, { waitUntil: "domcontentloaded" }); await waitForPage(page, "/danh-muc/tu-locker"); await capture(page, "05-locker-custom-steel.png");
  results.push({ route: "custom-steel-cabinet", url: page.url(), result: await page.locator("[data-result-copy]").textContent(), qa: await page.evaluate(() => window.BA_CATEGORY_QA) });

  await page.goto(`${baseUrl}/product-detail.html?code=TQ05`, { waitUntil: "domcontentloaded" }); await waitForPage(page, "/product-detail.html");
  results.push({ route: "detail-tq05", qa: await page.evaluate(() => window.BA_PRODUCT_DETAIL_QA), relatedCards: await page.locator(".sf-related .pf-product-card").count() });
  const categoryDataRequests = requested.filter((url) => url.includes("/data/") && url.includes("product-category"));
  const categoryFullCatalogRequests = categoryDataRequests.filter((url) => url.includes("product-category-all"));
  await context.close();

  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 });
  const mobile = await mobileContext.newPage();
  mobile.on("console", (message) => { if (message.type() === "error") errors.push({ route: mobile.url(), type: "console", message: message.text() }); });
  mobile.on("pageerror", (error) => errors.push({ route: mobile.url(), type: "pageerror", message: String(error) }));
  await mobile.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" }); await mobile.waitForTimeout(600); await mobile.locator("details.pf-nav-catalog").evaluate((element) => { element.open = true; }); await capture(mobile, "06-mobile-menu.png");
  await mobile.goto(`${baseUrl}/danh-muc/ghe-van-phong`, { waitUntil: "domcontentloaded" }); await waitForPage(mobile, "/danh-muc/ghe-van-phong"); await capture(mobile, "07-mobile-category.png");
  results.push({ route: "mobile-category", qa: await mobile.evaluate(() => window.BA_CATEGORY_QA), horizontalOverflow: await mobile.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth) });
  await mobileContext.close(); await browser.close();

  const summary = { generatedAt: new Date().toISOString(), baseUrl, results, categoryDataRequests, categoryFullCatalogRequests, errors, pass: errors.length === 0 && results.some((item) => item.route === "custom-steel-cabinet" && /160/.test(item.result || "")) };
  fs.writeFileSync(path.join(outputRoot, "BROWSER_QA.json"), JSON.stringify(summary, null, 2), "utf8"); console.log(JSON.stringify(summary, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
