const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const outputRoot = path.join(root, "WEB_R04_3_MOBILE_LCP_GALLERY");
const screenshotRoot = path.join(outputRoot, "SCREENSHOTS");
const baseUrl = "http://127.0.0.1:4179";
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
fs.mkdirSync(screenshotRoot, { recursive: true });

async function waitFor(page, predicate, timeout = 30000) {
  await page.waitForFunction((source) => Boolean(Function(`return (${source})`)()), predicate, { timeout });
}

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath });
  const results = [];
  const errors = [];

  async function open(name, pathname, viewport, screenshotName) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    await page.goto(`${baseUrl}${pathname}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    results.push({ name, pathname, viewport, page, context, pageErrors, consoleErrors, screenshotName });
    return page;
  }

  const desktopHome = await open("homepage desktop", "/", { width: 1440, height: 900 }, "01-homepage-desktop-menu.png");
  await waitFor(desktopHome, "document.querySelectorAll('.pf-product-card').length >= 8");
  await desktopHome.locator(".pf-nav-catalog summary").click();
  await desktopHome.screenshot({ path: path.join(screenshotRoot, "01-homepage-desktop-menu.png") });
  const homeState = await desktopHome.evaluate(() => ({
    featured: document.querySelectorAll(".pf-product-card").length,
    menuGroups: document.querySelectorAll(".pf-nav-catalog__group").length,
    menuOpen: document.querySelector(".pf-nav-catalog")?.open === true
  }));

  const office = await open("office chair desktop", "/danh-muc/ghe-van-phong", { width: 1440, height: 900 }, "02-office-chair-desktop.png");
  await waitFor(office, "window.BA_CATEGORY_QA?.visibleCount > 0");
  await office.screenshot({ path: path.join(screenshotRoot, "02-office-chair-desktop.png") });
  const officeState = await office.evaluate(() => ({ qa: window.BA_CATEGORY_QA, filterCount: document.querySelectorAll("[data-live-filter]").length }));
  await office.locator("[data-load-more]").click();
  await waitFor(office, "window.BA_CATEGORY_QA?.renderedCount >= 96");
  await office.screenshot({ path: path.join(screenshotRoot, "03-office-after-load-more.png") });
  const officeBrowseState = await office.evaluate(() => ({ qa: window.BA_CATEGORY_QA, cards: document.querySelectorAll(".pf-product-card").length, uniqueCodes: new Set([...document.querySelectorAll(".pf-product-card")].map((card) => card.dataset.productCode)).size }));
  let officeFilterState = { selected: null, url: office.url(), resultCopy: null };
  const firstFilter = office.locator("[data-live-filter]").first();
  if (await firstFilter.count()) {
    const options = await firstFilter.locator("option").count();
    if (options > 1) {
      await firstFilter.selectOption({ index: 1 });
      await office.waitForFunction(() => window.BA_PRODUCT_CATALOG_QA?.rowsLoaded === window.BA_PRODUCT_CATALOG_QA?.expectedRows, { timeout: 60000 });
      await office.screenshot({ path: path.join(screenshotRoot, "03-office-filter-after.png") });
      officeFilterState = await office.evaluate(() => ({
        selected: document.querySelector("[data-live-filter]")?.value || "",
        url: location.href,
        resultCopy: document.querySelector("[data-result-copy]")?.textContent || ""
      }));
    }
  }

  const mobileHome = await open("homepage mobile menu", "/", { width: 390, height: 844 }, "04-homepage-mobile-menu.png");
  await waitFor(mobileHome, "document.querySelectorAll('.pf-product-card').length >= 8");
  await mobileHome.locator(".pf-header .nav-toggle").click();
  await mobileHome.screenshot({ path: path.join(screenshotRoot, "04-homepage-mobile-menu.png") });
  const mobileMenuState = await mobileHome.evaluate(() => ({
    expanded: document.querySelector(".pf-header .nav-toggle")?.getAttribute("aria-expanded"),
    navigationVisible: getComputedStyle(document.querySelector(".pf-header .pf-nav")).display !== "none"
  }));

  const locker = await open("locker mobile", "/danh-muc/tu-locker", { width: 390, height: 844 }, "05-locker-mobile.png");
  await waitFor(locker, "window.BA_CATEGORY_QA?.visibleCount > 0");
  await locker.screenshot({ path: path.join(screenshotRoot, "05-locker-mobile.png") });
  const lockerState = await locker.evaluate(() => ({ qa: window.BA_CATEGORY_QA, overflow: document.documentElement.scrollWidth > window.innerWidth }));

  const detail = await open("TQ05 mobile", "/product-detail.html?code=TQ05", { width: 390, height: 844 }, "06-tq05-mobile.png");
  await waitFor(detail, "window.BA_PRODUCT_DETAIL_QA?.found === true");
  await detail.screenshot({ path: path.join(screenshotRoot, "06-tq05-mobile.png") });
  const detailState = await detail.evaluate(() => ({
    qa: window.BA_PRODUCT_DETAIL_QA,
    related: document.querySelectorAll(".sf-related .pf-product-card").length,
    galleryImages: document.querySelectorAll(".sf-gallery img").length,
    overflow: document.documentElement.scrollWidth > window.innerWidth
  }));

  const all = await open("all catalog mobile", "/category.html", { width: 390, height: 844 }, "07-all-default-mobile.png");
  await waitFor(all, "window.BA_CATEGORY_QA?.visibleCount >= 2606");
  await all.screenshot({ path: path.join(screenshotRoot, "07-all-default-mobile.png") });
  const defaultState = await all.evaluate(() => ({ qa: window.BA_CATEGORY_QA, cards: document.querySelectorAll(".pf-product-card").length }));
  await all.evaluate(() => document.querySelector("[data-load-all]")?.click());
  await waitFor(all, "window.BA_CATEGORY_QA?.renderedCount >= 2606", 60000);
  await all.screenshot({ path: path.join(screenshotRoot, "08-all-after-view-all-mobile.png") });
  const allState = await all.evaluate(() => ({
    qa: window.BA_CATEGORY_QA,
    cards: document.querySelectorAll(".pf-product-card").length,
    codes: [...document.querySelectorAll(".pf-product-card")].map((card) => card.dataset.productCode || card.querySelector("a")?.href?.match(/code=([^&]+)/)?.[1] || "").filter(Boolean),
    url: location.href,
    overflow: document.documentElement.scrollWidth > window.innerWidth
  }));

  for (const item of results) {
    item.pageErrors.forEach((message) => errors.push({ page: item.name, type: "pageerror", message }));
    item.consoleErrors.forEach((message) => errors.push({ page: item.name, type: "console", message }));
    await item.context.close();
    delete item.page;
    delete item.context;
  }
  await browser.close();

  const uniqueCodes = new Set(allState.codes);
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    screenshots: fs.readdirSync(screenshotRoot).filter((name) => name.endsWith(".png")).sort(),
    homeState,
    officeState,
    officeBrowseState,
    officeFilterState,
    mobileMenuState,
    lockerState,
    detailState,
    defaultState,
    allState: { ...allState, uniqueCodes: uniqueCodes.size },
    errors,
    gates: {
      homepageFeatured8: homeState.featured === 8,
      desktopMenuOpen: homeState.menuOpen && homeState.menuGroups > 0,
      mobileMenuExpanded: mobileMenuState.expanded === "true",
      officeLoaded: officeState.qa?.visibleCount > 0,
      officeLoadMore96Unique: officeBrowseState.cards === 96 && officeBrowseState.uniqueCodes === 96,
      lockerLoaded: lockerState.qa?.visibleCount > 0,
      tq05Related4: detailState.related === 4,
      allDefaultInitial48: defaultState.cards === 48,
      allView2606: allState.cards === 2606 && uniqueCodes.size === 2606,
      noHorizontalOverflow: !lockerState.overflow && !detailState.overflow && !allState.overflow,
      noConsoleOrPageErrors: errors.length === 0
    }
  };
  fs.writeFileSync(path.join(outputRoot, "BROWSER_QA.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(JSON.stringify({ gates: report.gates, screenshots: report.screenshots.length, errors: errors.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
