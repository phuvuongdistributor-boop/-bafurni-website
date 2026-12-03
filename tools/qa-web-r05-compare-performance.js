const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const baseUrl = process.env.WEB_R05_BASE_URL || "http://127.0.0.1:4180";
const outputRoot = path.resolve(process.env.WEB_R05_OUTPUT || path.join(__dirname, "..", "WEB_R05_PRODUCT_COMPARISON"));
const outputFile = path.join(outputRoot, "COMPARE_INTERACTION_PERFORMANCE.json");
const executablePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profiles = [
  { name: "desktop", viewport: { width: 1440, height: 900 }, isMobile: false, dpr: 1, download: 10 * 1024 * 1024 / 8, upload: 5 * 1024 * 1024 / 8, latency: 40 },
  { name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, dpr: 2, download: 1.6 * 1024 * 1024 / 8, upload: 750 * 1024 / 8, latency: 150 }
];
const codes = ["TQ01", "TQ05"];
const runsPerProfile = 3;

function quantile(values, q) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * q;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return lower === upper ? sorted[lower] : sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

async function run(browser, profile, run) {
  const context = await browser.newContext({ viewport: profile.viewport, isMobile: profile.isMobile, deviceScaleFactor: profile.dpr });
  const page = await context.newPage();
  const requests = [];
  const consoleErrors = [];
  const pageErrors = [];
  page.on("request", (request) => requests.push({ url: request.url(), method: request.method(), startedAt: Date.now() }));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("pageerror", (error) => pageErrors.push(String(error)));
  try {
    const client = await context.newCDPSession(page);
    await client.send("Network.emulateNetworkConditions", { offline: false, downloadThroughput: profile.download, uploadThroughput: profile.upload, latency: profile.latency });
    await page.goto(`${baseUrl}/danh-muc/ghe-van-phong?comparePerf=${run}`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector('[data-compare-select="TQ01"]', { state: "visible", timeout: 30000 });
    await page.evaluate(() => window.localStorage.clear());
    const navigation = await page.evaluate(() => performance.getEntriesByType("navigation")[0] ? ({ ttfb: performance.getEntriesByType("navigation")[0].responseStart - performance.getEntriesByType("navigation")[0].startTime }) : ({ ttfb: null }));
    const compareEngineBefore = requests.filter((item) => item.url.includes("compare-engine.js") || item.url.includes("/data/web-r05/compare/")).length;
    const selectionStart = await page.evaluate(() => performance.now());
    await page.locator('[data-compare-select="TQ01"]').click();
    await page.waitForFunction(() => document.querySelector('[data-compare-bar]')?.hidden === false, { timeout: 10000 });
    await page.locator('[data-compare-select="TQ05"]').click();
    await page.waitForFunction(() => {
      const bar = document.querySelector('[data-compare-bar]');
      const link = bar?.querySelector('a.ba-compare-action--primary');
      return bar?.hidden === false && link?.getAttribute("href")?.includes("TQ05");
    }, { timeout: 15000 });
    const selectionEnd = await page.evaluate(() => performance.now());
    const selectedRequestUrls = requests.filter((item) => item.url.includes("/data/web-r05/compare/")).map((item) => item.url);
    const compareLink = page.locator('[data-compare-bar] a[href*="compare.html"]');
    const openStart = Date.now();
    await compareLink.click();
    await page.waitForSelector("#compare-root .ba-compare-table", { state: "visible", timeout: 20000 });
    const openEnd = Date.now();
    const result = await page.evaluate(() => ({
      selected: window.BACompare?.getState()?.codes || [],
      tableColumns: document.querySelectorAll(".ba-compare-table thead th").length,
      domNodes: document.querySelectorAll("*").length,
      bodyOverflowX: getComputedStyle(document.body).overflowX,
      compareTableOverflowX: getComputedStyle(document.querySelector(".ba-compare-table-wrap")).overflowX
    }));
    return {
      profile: profile.name,
      run,
      status: 200,
      ttfb: navigation.ttfb,
      compareEngineRequestsBeforeSelection: compareEngineBefore,
      recordRequests: selectedRequestUrls,
      recordRequestCount: selectedRequestUrls.length,
      selectionLatencyMs: selectionEnd - selectionStart,
      compareOpenLatencyMs: openEnd - openStart,
      ...result,
      consoleErrors,
      pageErrors,
      requestFailures: []
    };
  } catch (error) {
    return { profile: profile.name, run, status: null, measured: false, error: String(error), consoleErrors, pageErrors };
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(outputRoot, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath, args: ["--disable-gpu", "--no-sandbox"] });
  const runs = [];
  for (const profile of profiles) for (let runIndex = 1; runIndex <= runsPerProfile; runIndex += 1) {
    const result = await run(browser, profile, runIndex);
    runs.push(result);
    console.log(`${profile.name} compare ${runIndex}/${runsPerProfile}`);
  }
  await browser.close();
  const summary = Object.fromEntries(profiles.map((profile) => {
    const subset = runs.filter((item) => item.profile === profile.name);
    return [profile.name, {
      selectionLatencyMs: { median: quantile(subset.map((item) => item.selectionLatencyMs), .5), p75: quantile(subset.map((item) => item.selectionLatencyMs), .75) },
      compareOpenLatencyMs: { median: quantile(subset.map((item) => item.compareOpenLatencyMs), .5), p75: quantile(subset.map((item) => item.compareOpenLatencyMs), .75) },
      ttfb: { median: quantile(subset.map((item) => item.ttfb), .5), p75: quantile(subset.map((item) => item.ttfb), .75) }
    }];
  }));
  const output = { generatedAt: new Date().toISOString(), baseUrl, networkProfiles: profiles, selectedCodes: codes, runsPerProfile, runs, summary, blockers: runs.filter((item) => item.measured === false || item.error || item.consoleErrors?.length || item.pageErrors?.length || item.compareEngineRequestsBeforeSelection !== 0 || item.recordRequestCount !== codes.length) };
  fs.writeFileSync(outputFile, JSON.stringify(output, null, 2));
  console.log(JSON.stringify({ outputFile, blockers: output.blockers.length }));
})().catch((error) => { console.error(error); process.exitCode = 1; });
