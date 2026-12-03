const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R041_BASE_URL || "http://127.0.0.1:4179";
const outputRoot = path.resolve(__dirname, "..", "..", "WEB_R04_1_TAXONOMY_QUALITY");
const outputFile = path.join(outputRoot, "PERFORMANCE_GATE.json");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const routes = [
  ["homepage", "/"],
  ["office-chair", "/danh-muc/ghe-van-phong"],
  ["locker", "/danh-muc/tu-locker"],
  ["detail-tq05", "/product-detail.html?code=TQ05"],
  ["all-catalog", "/category.html?view=all"]
];
const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, mobile: false, dpr: 1, download: 10 * 1024 * 1024 / 8, upload: 5 * 1024 * 1024 / 8, latency: 40 },
  { name: "mobile", viewport: { width: 390, height: 844 }, mobile: true, dpr: 2, download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 }
];

async function measure(browser, profile, routeName, pathname) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.mobile, deviceScaleFactor: profile.dpr });
  const page = await context.newPage();
  const consoleErrors = []; const pageErrors = []; const requestFailures = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("requestfailed", (request) => requestFailures.push({ url: request.url(), error: request.failure()?.errorText || "unknown" }));
  try {
    const client = await context.newCDPSession(page);
    await client.send("Network.emulateNetworkConditions", { offline: false, downloadThroughput: profile.download, uploadThroughput: profile.upload, latency: profile.latency });
    await page.addInitScript(() => {
      window.__r041 = { fcp: null, lcp: null, cls: 0, firstProduct: null };
      try {
        new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (entry.name === "first-contentful-paint") window.__r041.fcp = entry.startTime; }).observe({ type: "paint", buffered: true });
        new PerformanceObserver((list) => { const entries = list.getEntries(); if (entries.length) window.__r041.lcp = entries[entries.length - 1].startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__r041.cls += entry.value; }).observe({ type: "layout-shift", buffered: true });
      } catch {}
      const markProduct = () => { if (window.__r041.firstProduct == null && document.querySelector(".pf-product-card")) window.__r041.firstProduct = performance.now(); };
      const observeDocument = () => { if (document.documentElement) new MutationObserver(markProduct).observe(document.documentElement, { childList: true, subtree: true }); markProduct(); };
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observeDocument, { once: true }); else observeDocument();
      window.addEventListener("load", markProduct, { once: true });
    });
    const started = Date.now();
    const response = await page.goto(`${baseUrl}${pathname}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    const waitMs = routeName === "all-catalog" ? 45000 : 20000;
    try {
      await page.waitForFunction((name) => {
        if (name === "all-catalog") return window.BA_CATEGORY_QA?.visibleCount >= 2606;
        if (name === "detail-tq05") return window.BA_PRODUCT_DETAIL_QA?.found === true;
        return window.BA_CATEGORY_QA?.visibleCount > 0;
      }, routeName, { timeout: waitMs });
    } catch {}
    await page.waitForTimeout(1200);
    const result = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const images = resources.filter((entry) => entry.initiatorType === "img").map((entry) => ({ url: entry.name, start: entry.startTime, end: entry.responseEnd, duration: entry.duration, transferSize: entry.transferSize, decodedBodySize: entry.decodedBodySize }));
      return {
        fcp: window.__r041?.fcp ?? null,
        lcp: window.__r041?.lcp ?? null,
        cls: window.__r041?.cls ?? null,
        ttfb: navigation ? navigation.responseStart - navigation.startTime : null,
        firstProduct: window.__r041?.firstProduct ?? (document.querySelector(".pf-product-card") ? performance.now() : null),
        domNodes: document.querySelectorAll("*").length,
        productCards: document.querySelectorAll(".pf-product-card").length,
        resultCopy: document.querySelector("[data-result-copy]")?.textContent || "",
        categoryQa: window.BA_CATEGORY_QA || null,
        detailQa: window.BA_PRODUCT_DETAIL_QA || null,
        imageCount: images.length,
        imageBytes: images.reduce((sum, item) => sum + (item.transferSize || 0), 0),
        imageWaterfall: images.slice(0, 100),
        allSkuRendered: document.querySelectorAll(".pf-product-card").length >= 2606
      };
    });
    return { profile: profile.name, route: routeName, pathname, status: response?.status() || null, elapsedMs: Date.now() - started, ...result, consoleErrors, pageErrors, requestFailures, measured: result.ttfb !== null && result.fcp !== null && result.lcp !== null && result.firstProduct !== null };
  } catch (error) {
    return { profile: profile.name, route: routeName, pathname, status: null, measured: false, error: String(error), consoleErrors, pageErrors, requestFailures };
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const results = [];
  for (const profile of profiles) for (const [routeName, pathname] of routes) results.push(await measure(browser, profile, routeName, pathname));
  await browser.close();
  const summary = { generatedAt: new Date().toISOString(), baseUrl, executablePath, networkProfiles: profiles.map(({ name, viewport, mobile, dpr, latency, download }) => ({ name, viewport, mobile, dpr, latencyMs: latency, downloadBytesPerSecond: download })), routes: results, blockers: results.filter((item) => !item.measured).map((item) => ({ profile: item.profile, route: item.route, error: item.error || "PerformanceObserver metric unavailable" })), source: "local production-like Playwright run; no production CDN claim" };
  fs.mkdirSync(outputRoot, { recursive: true }); fs.writeFileSync(outputFile, JSON.stringify(summary, null, 2), "utf8"); console.log(JSON.stringify(summary, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
