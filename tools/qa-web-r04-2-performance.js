const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R042_BASE_URL || "http://127.0.0.1:4179";
const outputRoot = process.env.WEB_R042_OUTPUT
  ? path.resolve(process.env.WEB_R042_OUTPUT)
  : path.resolve(__dirname, "..", "WEB_R04_2_PERFORMANCE_STABILITY");
const outputFile = path.join(outputRoot, "PERFORMANCE_GATE.json");
const traceRoot = path.join(outputRoot, "TRACES");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const routes = [
  ["homepage", "/"],
  ["office-chair", "/danh-muc/ghe-van-phong"],
  ["locker", "/danh-muc/tu-locker"],
  ["detail-tq05", "/product-detail.html?code=TQ05"],
  ["all-catalog-default", "/category.html"],
  ["all-catalog-after-view-all", "/category.html"]
];
const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, mobile: false, dpr: 1, download: 10 * 1024 * 1024 / 8, upload: 5 * 1024 * 1024 / 8, latency: 40 },
  { name: "mobile", viewport: { width: 390, height: 844 }, mobile: true, dpr: 2, download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 }
];
const runCount = 5;
const coldRuns = new Set([0, 1]);

function routeWaitTimeout(routeName) {
  return routeName === "all-catalog-after-view-all" ? 60000 : routeName === "all-catalog-default" ? 45000 : 30000;
}

function routeWaitPredicate(routeName) {
  if (routeName === "detail-tq05") return "window.BA_PRODUCT_DETAIL_QA?.found === true";
  if (routeName === "all-catalog-after-view-all") return "window.BA_CATEGORY_QA?.visibleCount >= 2606";
  if (routeName === "all-catalog-default") return "window.BA_CATEGORY_QA?.visibleCount >= 2606";
  if (routeName === "homepage") return "document.querySelectorAll('.pf-product-card').length >= 8";
  return "window.BA_CATEGORY_QA?.visibleCount > 0";
}

function metricScript(routeName) {
  return ({ routeName }) => {
    const state = {
      fcp: null,
      lcp: null,
      lcpElement: null,
      cls: 0,
      layoutShifts: [],
      firstProduct: null,
      firstProductElement: null
    };
    window.__r042 = state;
    const selectorFor = (node) => {
      if (!(node instanceof Element)) return null;
      const parts = [];
      let current = node;
      for (let i = 0; current && current.nodeType === 1 && parts.length < 4; i += 1) {
        let part = current.tagName.toLowerCase();
        if (current.id) part += `#${current.id}`;
        if (current.classList.length) part += `.${[...current.classList].slice(0, 3).join(".")}`;
        parts.unshift(part);
        current = current.parentElement;
      }
      return parts.join(" > ");
    };
    const describe = (node) => {
      if (!(node instanceof Element)) return null;
      const rect = node.getBoundingClientRect();
      return {
        selector: selectorFor(node),
        tag: node.tagName.toLowerCase(),
        id: node.id || "",
        className: node.className || "",
        text: (node.textContent || "").trim().slice(0, 160),
        outerHTML: node.outerHTML.slice(0, 500),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      };
    };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === "first-contentful-paint") state.fcp = entry.startTime;
        }
      }).observe({ type: "paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.lcp = entry.startTime;
          state.lcpElement = describe(entry.element);
        }
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          state.cls += entry.value;
          state.layoutShifts.push({
            value: entry.value,
            startTime: entry.startTime,
            sources: (entry.sources || []).map((source) => ({
              previousRect: source.previousRect,
              currentRect: source.currentRect,
              node: describe(source.node)
            }))
          });
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch (error) {
      state.observerError = String(error);
    }
    const firstSelector = routeName === "detail-tq05" ? ".sf-product-page h1, .sf-gallery-main img" : ".pf-product-card";
    const markFirst = () => {
      if (state.firstProduct != null) return;
      const element = document.querySelector(firstSelector);
      if (!element) return;
      state.firstProduct = performance.now();
      state.firstProductElement = describe(element);
    };
    const observeDocument = () => {
      if (!document.documentElement) return;
      new MutationObserver(markFirst).observe(document.documentElement, { childList: true, subtree: true });
      markFirst();
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", observeDocument, { once: true });
    else observeDocument();
    window.addEventListener("load", markFirst, { once: true });
  };
}

async function measureRun(browser, profile, routeName, pathname, index, warm, captureTrace) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.mobile, deviceScaleFactor: profile.dpr });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const requestFailures = [];
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  page.on("requestfailed", (request) => requestFailures.push({ url: request.url(), error: request.failure()?.errorText || "unknown" }));
  try {
    const client = await context.newCDPSession(page);
    await client.send("Network.emulateNetworkConditions", { offline: false, downloadThroughput: profile.download, uploadThroughput: profile.upload, latency: profile.latency });
    await page.addInitScript(metricScript(routeName), { routeName });
    if (captureTrace) await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    const started = Date.now();
    const response = await page.goto(`${baseUrl}${pathname}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    let waitError = null;
    try {
      await page.waitForFunction((predicate) => Boolean(Function(`return (${predicate})`)()), routeWaitPredicate(routeName), { timeout: routeWaitTimeout(routeName) });
    } catch (error) {
      waitError = String(error);
    }
    if (routeName === "all-catalog-after-view-all" && !waitError) {
      // Trigger the real click handler without Playwright auto-scrolling the
      // off-screen control into view. Auto-scroll changes scroll anchoring and
      // makes the subsequent page growth look like CLS, although the DOM update
      // itself is stable when measured from the current viewport.
      await page.evaluate(() => document.querySelector("[data-load-all]")?.click());
      try {
        await page.waitForFunction(() => window.BA_CATEGORY_QA?.renderedCount >= 2606, { timeout: routeWaitTimeout(routeName) });
      } catch (error) {
        waitError = String(error);
      }
    }
    await page.waitForTimeout(1000);
    const result = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation")[0];
      const resources = performance.getEntriesByType("resource");
      const images = resources.filter((entry) => entry.initiatorType === "img").map((entry) => ({ url: entry.name, start: entry.startTime, end: entry.responseEnd, duration: entry.duration, transferSize: entry.transferSize, decodedBodySize: entry.decodedBodySize }));
      return {
        fcp: window.__r042?.fcp ?? null,
        lcp: window.__r042?.lcp ?? null,
        lcpElement: window.__r042?.lcpElement ?? null,
        cls: window.__r042?.cls ?? null,
        layoutShifts: window.__r042?.layoutShifts || [],
        ttfb: navigation ? navigation.responseStart - navigation.startTime : null,
        firstProduct: window.__r042?.firstProduct ?? null,
        firstProductElement: window.__r042?.firstProductElement ?? null,
        domNodes: document.querySelectorAll("*").length,
        productCards: document.querySelectorAll(".pf-product-card").length,
        resultCopy: document.querySelector("[data-result-copy]")?.textContent || "",
        categoryQa: window.BA_CATEGORY_QA || null,
        detailQa: window.BA_PRODUCT_DETAIL_QA || null,
        catalogQa: window.BA_PRODUCT_CATALOG_QA || null,
        imageCount: images.length,
        imageBytes: images.reduce((sum, item) => sum + (item.transferSize || 0), 0),
        imageWaterfall: images.slice(0, 100),
        allSkuRendered: document.querySelectorAll(".pf-product-card").length >= 2606
      };
    });
    if (captureTrace) {
      fs.mkdirSync(traceRoot, { recursive: true });
      await context.tracing.stop({ path: path.join(traceRoot, `trace-${profile.name}-${routeName}.zip`) });
    }
    return { profile: profile.name, route: routeName, pathname, run: index + 1, cache: warm ? "warm" : "cold", status: response?.status() || null, elapsedMs: Date.now() - started, ...result, consoleErrors, pageErrors, requestFailures, waitError, measured: result.ttfb !== null && result.fcp !== null && result.lcp !== null && result.firstProduct !== null };
  } catch (error) {
    if (captureTrace) {
      fs.mkdirSync(traceRoot, { recursive: true });
      try { await context.tracing.stop({ path: path.join(traceRoot, `trace-${profile.name}-${routeName}-error.zip`) }); } catch {}
    }
    return { profile: profile.name, route: routeName, pathname, run: index + 1, cache: warm ? "warm" : "cold", status: null, measured: false, error: String(error), consoleErrors, pageErrors, requestFailures };
  } finally {
    await context.close();
  }
}

function quantile(values, q) {
  const clean = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!clean.length) return null;
  const position = (clean.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return clean[lower];
  return clean[lower] + (clean[upper] - clean[lower]) * (position - lower);
}

function summarize(runs) {
  const metrics = ["ttfb", "fcp", "lcp", "cls", "firstProduct", "domNodes", "productCards", "imageCount", "imageBytes"];
  const summary = {};
  for (const metric of metrics) {
    const values = runs.map((run) => Number(run[metric])).filter(Number.isFinite);
    summary[metric] = { n: values.length, median: quantile(values, 0.5), p75: quantile(values, 0.75), min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null };
  }
  for (const cache of ["cold", "warm"]) {
    summary[cache] = {};
    for (const metric of metrics) {
      const values = runs.filter((run) => run.cache === cache).map((run) => Number(run[metric])).filter(Number.isFinite);
      summary[cache][metric] = { n: values.length, median: quantile(values, 0.5), p75: quantile(values, 0.75) };
    }
  }
  return summary;
}

(async () => {
  fs.mkdirSync(outputRoot, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const results = [];
  for (const profile of profiles) {
    for (const [routeName, pathname] of routes) {
      for (let index = 0; index < runCount; index += 1) {
        const warm = !coldRuns.has(index);
        results.push(await measureRun(browser, profile, routeName, pathname, index, warm, index === 0));
        console.log(`${profile.name} ${routeName} ${index + 1}/${runCount} ${warm ? "warm" : "cold"}`);
      }
    }
  }
  await browser.close();
  const groups = {};
  for (const [profile, route] of results.map((item) => [item.profile, item.route])) {
    const key = `${profile}::${route}`;
    if (!groups[key]) groups[key] = results.filter((item) => item.profile === profile && item.route === route);
  }
  const summaries = Object.fromEntries(Object.entries(groups).map(([key, runs]) => [key, { profile: runs[0].profile, route: runs[0].route, runs: runs.map((run) => ({ ...run, layoutShifts: run.layoutShifts?.slice(0, 50) })), summary: summarize(runs), lcpElements: runs.map((run) => run.lcpElement).filter(Boolean), firstProductElements: runs.map((run) => run.firstProductElement).filter(Boolean) }]));
  const output = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    executablePath,
    runCount,
    coldRunIndexes: [...coldRuns].map((index) => index + 1),
    quantiles: "median is q=0.50 and p75 is q=0.75 using linear interpolation on sorted measured values",
    networkProfiles: profiles.map(({ name, viewport, mobile, dpr, latency, download }) => ({ name, viewport, mobile, dpr, latencyMs: latency, downloadBytesPerSecond: download })),
    routeDefinitions: routes.map(([route, pathname]) => ({ route, pathname })),
    groups: summaries,
    blockers: results.filter((item) => !item.measured).map((item) => ({ profile: item.profile, route: item.route, run: item.run, error: item.error || item.waitError || "PerformanceObserver metric unavailable" })),
    source: "local production-like Playwright run; same R04.1 viewport, DPR and network throttles; no production CDN claim"
  };
  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2), "utf8");
  console.log(JSON.stringify({ outputFile, blockers: output.blockers.length, groups: Object.keys(summaries).length }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
