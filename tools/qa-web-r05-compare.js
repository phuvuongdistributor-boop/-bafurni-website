const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R05_BASE_URL || "http://127.0.0.1:4180";
const outputRoot = process.env.WEB_R05_OUTPUT
  ? path.resolve(process.env.WEB_R05_OUTPUT)
  : path.resolve(__dirname, "..", "WEB_R05_PRODUCT_COMPARISON");
const screenshotDir = path.join(outputRoot, "SCREENSHOTS");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
fs.mkdirSync(screenshotDir, { recursive: true });

const scenarios = [
  { name: "2-ghế-cùng-công-năng", page: "/danh-muc/ghe-van-phong", codes: ["TQ01", "TQ05"] },
  { name: "4-ghế-cùng-công-năng", page: "/danh-muc/ghe-van-phong", codes: ["TQ01", "TQ05", "TQ22", "TQ23"] },
  { name: "2-bàn", page: "/danh-muc/ban-van-phong", codes: ["DT1890V2", "DT2010V2"] },
  { name: "2-locker", page: "/danh-muc/tu-locker", codes: ["TU983-3KS", "TU982-2K"] },
  { name: "2-kệ-kho", page: "/danh-muc/ke-gia-kho", codes: ["TK60", "TK100"] }
];

function unique(values) { return [...new Set(values)]; }

async function makePage(browser, options = {}) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1440, height: 900 }, deviceScaleFactor: options.dpr || 1 });
  await context.addInitScript(() => {
    if (!sessionStorage.getItem("ba_r05_qa_initialized")) {
      localStorage.clear();
      sessionStorage.setItem("ba_r05_qa_initialized", "true");
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text()}`); });
  page.on("pageerror", (error) => errors.push(`page: ${String(error)}`));
  page.on("requestfailed", (request) => errors.push(`request: ${request.url()} — ${request.failure()?.errorText || "unknown"}`));
  return { context, page, errors };
}

async function selectCodes(page, codes) {
  for (let index = 0; index < codes.length; index += 1) {
    const button = page.locator(`[data-compare-select="${codes[index]}"]`).first();
    await button.waitFor({ state: "visible", timeout: 30000 });
    await button.click();
    await page.waitForFunction((expected) => document.querySelectorAll(".ba-compare-chip").length === expected, index + 1);
  }
}

async function runScenario(browser, scenario) {
  console.log(`scenario:start ${scenario.name}`);
  const { context, page, errors } = await makePage(browser);
  try {
    await page.goto(`${baseUrl}${scenario.page}`, { waitUntil: "networkidle", timeout: 60000 });
    await selectCodes(page, scenario.codes);
    const state = await page.evaluate(() => ({
      selected: [...document.querySelectorAll(".ba-compare-chip > span")].map((node) => node.textContent.trim()),
      compareHref: document.querySelector(".ba-compare-action--primary")?.getAttribute("href"),
      buttonStates: [...document.querySelectorAll("[data-compare-select]")].filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.dataset.compareSelect)
    }));
    const result = { name: scenario.name, page: scenario.page, requested: scenario.codes, state, errors, passed: state.selected.length === scenario.codes.length && !errors.length };
    console.log(`scenario:done ${scenario.name} ${result.passed ? "PASS" : "FAIL"}`);
    return result;
  } catch (error) {
    console.log(`scenario:error ${scenario.name} ${String(error)}`);
    return { name: scenario.name, page: scenario.page, requested: scenario.codes, state: null, errors: [...errors, String(error)], passed: false };
  } finally {
    await context.close();
  }
}

async function runSpecial(browser) {
  const result = {};
  const open = async (url, viewport, needsButtons = true) => makePage(browser, { viewport, dpr: viewport.width < 600 ? 2 : 1 }).then(async (value) => {
    await value.page.goto(`${baseUrl}${url}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    if (needsButtons) await value.page.waitForSelector("[data-compare-select]", { state: "visible", timeout: 30000 });
    return value;
  });

  let current = await open("/", { width: 1440, height: 900 });
  console.log("special:incompatible-open");
  try {
    await current.page.locator('[data-compare-select="TQ01"]').click();
    await current.page.locator('[data-compare-select="DT1890V2"]').click();
    await current.page.waitForFunction(() => document.querySelector(".ba-compare-bar [data-compare-status]")?.textContent.includes("không cùng công năng"), { timeout: 15000 });
    result.incompatible = { chips: await current.page.locator(".ba-compare-chip").count(), status: await current.page.locator(".ba-compare-bar [data-compare-status]").innerText() };
  } finally { await current.context.close(); }

  current = await open("/", { width: 1440, height: 900 });
  console.log("special:duplicate-open");
  try {
    await current.page.locator('[data-compare-select="TQ01"]').click();
    await current.page.waitForFunction(() => document.querySelectorAll(".ba-compare-chip").length === 1);
    await current.page.locator('[data-compare-select="TQ01"]').click();
    result.duplicate = { chips: await current.page.locator(".ba-compare-chip").count() };
  } finally { await current.context.close(); }

  current = await open("/danh-muc/ghe-van-phong", { width: 390, height: 844 });
  console.log("special:fifth-open");
  try {
    await selectCodes(current.page, ["TQ01", "TQ05", "TQ22", "TQ23"]);
    const fifth = current.page.locator('[data-compare-select][aria-pressed="false"]').first();
    result.fifth = { disabled: await fifth.isDisabled(), chipsBefore: await current.page.locator(".ba-compare-chip").count() };
    console.log("special:fifth-state", JSON.stringify(result.fifth));
    if (!result.fifth.disabled) await fifth.click();
    result.fifth.chipsAfter = await current.page.locator(".ba-compare-chip").count();
    console.log("special:fifth-after", result.fifth.chipsAfter);
    await current.page.locator("[data-compare-clear]").click();
    console.log("special:cleared-click");
    result.clearAll = { chips: await current.page.locator(".ba-compare-chip").count() };
  } finally { await current.context.close(); }

  current = await open("/danh-muc/ghe-van-phong", { width: 390, height: 844 });
  console.log("special:reload-open");
  try {
    await selectCodes(current.page, ["TQ01", "TQ05"]);
    console.log("special:reload-selected");
    await current.page.screenshot({ path: path.join(screenshotDir, "compare-mobile-selection.png"), fullPage: false });
    console.log("special:reload-screenshot");
    result.reload = { storedCodes: await current.page.evaluate(() => JSON.parse(localStorage.getItem("ba_compare_selection") || "[]").length), method: "localStorage persistence before navigation" };
    const compareHref = await current.page.locator(".ba-compare-action--primary").getAttribute("href");
    await current.page.goto(`${baseUrl}${compareHref}`, { waitUntil: "domcontentloaded" });
    await current.page.waitForSelector(".ba-compare-table");
    await current.page.screenshot({ path: path.join(screenshotDir, "compare-mobile-table.png"), fullPage: true });
    result.shareUrl = {
      href: compareHref,
      products: await current.page.locator(".ba-compare-product").count(),
      columns: await current.page.locator(".ba-compare-table thead th").count(),
      rows: await current.page.locator(".ba-compare-table tbody tr").count()
    };
    await current.page.locator('[data-compare-quote="TQ01"]').click();
    result.lead = { open: await current.page.locator("#quote-wizard").getAttribute("open"), sku: await current.page.locator('#quote-form [name="product_code"]').inputValue() };
  } finally { await current.context.close(); }

  current = await open("/danh-muc/ghe-van-phong", { width: 1440, height: 900 });
  console.log("special:desktop-screenshots-open");
  try {
    await selectCodes(current.page, ["TQ01", "TQ05"]);
    await current.page.screenshot({ path: path.join(screenshotDir, "compare-desktop-selection.png"), fullPage: false });
    const desktopCompareHref = await current.page.locator(".ba-compare-action--primary").getAttribute("href");
    await current.page.goto(`${baseUrl}${desktopCompareHref}`, { waitUntil: "domcontentloaded" });
    await current.page.waitForSelector(".ba-compare-table");
    await current.page.screenshot({ path: path.join(screenshotDir, "compare-desktop-table.png"), fullPage: true });
  } finally { await current.context.close(); }

  current = await open("/product-detail.html?code=TQ05", { width: 390, height: 844 });
  console.log("special:detail-related-open");
  try {
    await current.page.locator('[data-compare-select="TQ05"]').first().click();
    await current.page.waitForFunction(() => document.querySelectorAll(".ba-compare-chip").length === 1);
    const relatedButton = current.page.locator(".sf-related [data-compare-select]").first();
    const relatedCode = await relatedButton.getAttribute("data-compare-select");
    await relatedButton.click();
    await current.page.waitForFunction(() => document.querySelectorAll(".ba-compare-chip").length === 2);
    result.detailRelated = { detailSku: "TQ05", relatedSku: relatedCode, chips: await current.page.locator(".ba-compare-chip").count() };
  } finally { await current.context.close(); }

  current = await open("/category.html?q=TQ05", { width: 1440, height: 900 });
  console.log("special:search-open");
  try {
    const searchButton = current.page.locator('[data-compare-select="TQ05"]').first();
    await searchButton.click();
    await current.page.waitForFunction(() => document.querySelectorAll(".ba-compare-chip").length === 1);
    result.search = { query: "TQ05", selected: await current.page.locator(".ba-compare-chip > span").first().innerText() };
  } finally { await current.context.close(); }

  current = await open("/compare.html?sku=TQ01&sku=NOT-REAL", { width: 1440, height: 900 }, false);
  console.log("special:stale-open");
  try {
    result.staleSku = { products: await current.page.locator(".ba-compare-product").count(), alert: await current.page.locator(".ba-compare-alert").innerText().catch(() => "") };
  } finally { await current.context.close(); }
  return result;
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const scenarioResults = [];
  for (const scenario of scenarios) scenarioResults.push(await runScenario(browser, scenario));
  console.log("special:start");
  const special = await runSpecial(browser);
  await browser.close();
  const output = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    scenarios: scenarioResults,
    special,
    errors: unique(scenarioResults.flatMap((result) => result.errors || [])),
    blockers: scenarioResults.filter((result) => !result.passed).map((result) => result.name)
  };
  fs.writeFileSync(path.join(outputRoot, "FUNCTIONAL_QA.json"), `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ outputFile: path.join(outputRoot, "FUNCTIONAL_QA.json"), blockers: output.blockers.length, errors: output.errors.length }, null, 2));
})();
