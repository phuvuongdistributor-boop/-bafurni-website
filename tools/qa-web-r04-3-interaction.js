const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R043_BASE_URL || "http://127.0.0.1:4179";
const outputRoot = process.env.WEB_R043_OUTPUT
  ? path.resolve(process.env.WEB_R043_OUTPUT)
  : path.resolve(__dirname, "..", "WEB_R04_3_MOBILE_LCP_GALLERY");
const outputFile = path.join(outputRoot, "INTERACTION_GATE.json");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, mobile: false, dpr: 1, download: 10 * 1024 * 1024 / 8, upload: 5 * 1024 * 1024 / 8, latency: 40 },
  { name: "mobile", viewport: { width: 390, height: 844 }, mobile: true, dpr: 2, download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 }
];
const runCount = 5;

function metricInit() {
  return () => {
    window.__r043 = { fcp: null, lcp: null, lcpElement: null, cls: 0, firstProduct: null, longTasks: [] };
    const describe = (node) => node instanceof Element ? `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}${node.className ? `.${String(node.className).split(/\\s+/).slice(0, 2).join(".")}` : ""}` : null;
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => {
        if (entry.name === "first-contentful-paint") window.__r043.fcp = entry.startTime;
      })).observe({ type: "paint", buffered: true });
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => {
        window.__r043.lcp = entry.startTime;
        window.__r043.lcpElement = describe(entry.element);
      })).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => {
        if (!entry.hadRecentInput) window.__r043.cls += entry.value;
      })).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((list) => list.getEntries().forEach((entry) => window.__r043.longTasks.push({ startTime: entry.startTime, duration: entry.duration })))
        .observe({ type: "longtask", buffered: true });
    } catch (error) {
      window.__r043.observerError = String(error);
    }
    const markFirst = () => {
      if (window.__r043.firstProduct != null) return;
      const element = document.querySelector(".pf-product-card");
      if (element) window.__r043.firstProduct = performance.now();
    };
    // addInitScript can run before <html> exists; observe the document node so
    // the measurement harness itself never raises a page error.
    new MutationObserver(markFirst).observe(document, { childList: true, subtree: true });
    markFirst();
  };
}

async function measure(browser, profile, run) {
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
    await page.addInitScript(metricInit());
    await page.goto(`${baseUrl}/category.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForFunction(() => window.BA_CATEGORY_QA?.visibleCount >= 2606, { timeout: 60000 });
    const navigation = await page.evaluate(() => ({
      fcp: window.__r043?.fcp,
      lcp: window.__r043?.lcp,
      lcpElement: window.__r043?.lcpElement,
      cls: window.__r043?.cls,
      firstProduct: window.__r043?.firstProduct,
      renderedCount: window.BA_CATEGORY_QA?.renderedCount,
      domNodes: document.querySelectorAll("*").length,
      resources: performance.getEntriesByType("resource").length
    }));
    const interactionStart = await page.evaluate(() => {
      window.__r043.interactionStart = performance.now();
      document.querySelector("[data-load-all]")?.click();
      return window.__r043.interactionStart;
    });
    await page.waitForFunction(() => window.BA_CATEGORY_QA?.renderedCount >= 2606, { timeout: 60000 });
    const interaction = await page.evaluate((start) => {
      const longTasks = (window.__r043?.longTasks || []).filter((entry) => entry.startTime >= start);
      return {
        interactionLatency: performance.now() - start,
        postInteractionLcp: window.__r043?.lcp,
        longTaskCount: longTasks.length,
        longTaskDuration: longTasks.reduce((sum, entry) => sum + entry.duration, 0),
        renderedCount: window.BA_CATEGORY_QA?.renderedCount,
        domNodes: document.querySelectorAll("*").length,
        productCards: document.querySelectorAll(".pf-product-card").length,
        resources: performance.getEntriesByType("resource").length,
        uniqueCodes: new Set([...document.querySelectorAll(".pf-product-card")].map((card) => card.dataset.productCode).filter(Boolean)).size
      };
    }, interactionStart);
    const scroll = await page.evaluate(() => new Promise((resolve) => {
      const intervals = [];
      let last = performance.now();
      let frames = 0;
      const step = () => {
        const now = performance.now();
        if (frames > 0) intervals.push(now - last);
        last = now;
        window.scrollBy(0, 220);
        frames += 1;
        if (frames >= 30) {
          resolve({ frames, maxFrameMs: intervals.length ? Math.max(...intervals) : 0, p75FrameMs: intervals.sort((a, b) => a - b)[Math.floor(intervals.length * 0.75)] || 0, over50msFrames: intervals.filter((value) => value > 50).length });
          return;
        }
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }));
    return { profile: profile.name, run, navigation, interaction, scroll, consoleErrors, pageErrors, requestFailures, measured: interaction.renderedCount === 2606 && interaction.uniqueCodes === 2606 };
  } catch (error) {
    return { profile: profile.name, run, measured: false, error: String(error), consoleErrors, pageErrors, requestFailures };
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(outputRoot, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const runs = [];
  for (const profile of profiles) {
    for (let run = 1; run <= runCount; run += 1) {
      runs.push(await measure(browser, profile, run));
      console.log(`${profile.name} view-all ${run}/${runCount}`);
    }
  }
  await browser.close();
  const output = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    runCount,
    networkProfiles: profiles.map(({ name, viewport, mobile, dpr, latency, download }) => ({ name, viewport, mobile, dpr, latencyMs: latency, downloadBytesPerSecond: download })),
    route: "/category.html -> click [data-load-all]",
    runs,
    blockers: runs.filter((run) => !run.measured).map((run) => ({ profile: run.profile, run: run.run, error: run.error || "all SKUs not rendered uniquely" })),
    note: "Navigation LCP is captured before Xem tất cả; postInteractionLcp is reported separately and is not used as the navigation LCP gate."
  };
  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2), "utf8");
  console.log(JSON.stringify({ outputFile, blockers: output.blockers.length }, null, 2));
})().catch((error) => { console.error(error); process.exitCode = 1; });
