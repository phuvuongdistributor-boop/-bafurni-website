/* WEB-IMG02 staging-only recovery and 12-SKU pilot audit.
 * This script never edits ProductDB, website mappings, production assets, or source files.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const REPO = path.resolve(__dirname, '..');
const AUDIT = path.join(REPO, 'WEB_IMG01_FULL_IMAGE_AUDIT');
const OUT = path.join(REPO, 'WEB_IMG02_IMAGE_STANDARD_PILOT');
const DIRS = ['ORIGINAL', 'RECOVERED', 'PILOT_PROCESSED', 'BEFORE_AFTER', 'CONTACT_SHEETS'];
for (const d of DIRS) fs.mkdirSync(path.join(OUT, d), { recursive: true });

function readText(p) { return fs.readFileSync(p, 'utf8'); }
function writeText(name, value) { fs.writeFileSync(path.join(OUT, name), value, 'utf8'); }
function safe(s) { return String(s || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown'; }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function escCsv(v) { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function csv(rows, columns) { return [columns.join(','), ...rows.map(r => columns.map(c => escCsv(r[c])).join(','))].join('\n') + '\n'; }

// RFC-4180 parser sufficient for the audit exports, including quoted newlines.
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] || ''])));
}
function loadCsv(name) { return parseCsv(readText(path.join(AUDIT, name))); }
function firstBySku(rows, sku) {
  return rows.find(r => (r.skus || '').split('|').includes(sku) || r.sku === sku) || {};
}
function firstByIdentity(rows, id) { return rows.find(r => r.imageIdentity === id) || {}; }

async function download(url) {
  if (!url || !/^https?:\/\//i.test(url)) return { ok: false, status: 0, error: 'not-http-url' };
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'BA-Furniture-WEB-IMG02-staging-audit/1.0' } });
    const ab = await res.arrayBuffer();
    return { ok: res.ok, status: res.status, finalUrl: res.url, bytes: Buffer.from(ab), contentType: res.headers.get('content-type') || '', error: res.ok ? '' : `HTTP_${res.status}` };
  } catch (e) { return { ok: false, status: 0, error: String(e.message || e) }; }
}

async function imageMeta(buf) {
  if (!buf || !buf.length) return { exists: false };
  try {
    const img = sharp(buf); const meta = await img.metadata();
    const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const channels = info.channels; const w = info.width; const h = info.height;
    let border = 0, white = 0, total = 0;
    const borderBand = Math.max(1, Math.round(Math.min(w, h) * 0.03));
    for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 240))) for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 240))) {
      const i = (y * w + x) * channels; const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      const isWhite = a > 245 && r > 245 && g > 245 && b > 245;
      const isBorder = x < borderBand || y < borderBand || x >= w - borderBand || y >= h - borderBand;
      if (isWhite) white++; if (isBorder && !isWhite) border++; total++;
    }
    return { exists: true, width: meta.width || 0, height: meta.height || 0, format: meta.format || '', bytes: buf.length, sha256: sha256(buf), whiteRatio: total ? white / total : 0, borderNonWhiteRatio: total ? border / Math.max(1, Math.round(total * 0.25)) : 0 };
  } catch (e) { return { exists: false, bytes: buf.length, sha256: sha256(buf), error: String(e.message || e) }; }
}

function resolutionBucket(shortSide) { if (!shortSide) return ''; if (shortSide >= 1200) return 'HIGH'; if (shortSide >= 800) return 'MEDIUM'; if (shortSide >= 500) return 'LOW'; return 'VERY_LOW'; }
function extFrom(url, contentType, fallback = '.bin') {
  const m = String(url || '').match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i); if (m) return '.' + m[1].toLowerCase();
  const c = String(contentType || '').toLowerCase(); if (c.includes('jpeg')) return '.jpg'; if (c.includes('png')) return '.png'; if (c.includes('webp')) return '.webp'; if (c.includes('avif')) return '.avif'; return fallback;
}

const inventory = loadCsv('MASTER_IMAGE_INVENTORY.csv');
const missing = loadCsv('MISSING_BROKEN_IMAGE_REPORT.csv');
const visual = loadCsv('IMAGE_VISUAL_AUDIT.csv');
const mapping = loadCsv('IMAGE_REFERENCE_MAPPING.csv');
const rightsAudit = loadCsv('IMAGE_SOURCE_AND_RIGHTS_AUDIT.csv');
const textAudit = loadCsv('IMAGE_TEXT_DETECTION.csv');

const pilot = [
  { sku: 'TQ23', role: 'Ghế giám đốc', priority: 'reported TQ23 case' },
  { sku: 'SG550', role: 'Ghế nhân viên', priority: 'LOW_RESOLUTION' },
  { sku: 'SL601S', role: 'Ghế chân quỳ / ghế họp', priority: 'LOW_RESOLUTION' },
  { sku: 'DT1890H2', role: 'Bàn giám đốc', priority: 'LOW_RESOLUTION' },
  { sku: 'AT120', role: 'Bàn nhân viên', priority: 'LOW_RESOLUTION; background REVIEW' },
  { sku: 'CT2010H5', role: 'Bàn họp', priority: 'VERY_LOW; PDF source in ProductDB' },
  { sku: 'TU09CK', role: 'Tủ hồ sơ sắt', priority: 'LOW_RESOLUTION' },
  { sku: 'AT1260', role: 'Tủ hồ sơ gỗ', priority: 'LOW_RESOLUTION' },
  { sku: 'LK48-KD', role: 'Tủ locker', priority: 'MISSING_IMAGE; Vinamax source trail' },
  { sku: 'GTT15DL', role: 'Kệ kho', priority: 'LOW_RESOLUTION' },
  { sku: 'BHS20-2', role: 'Bàn ghế trường học', priority: 'LOW_RESOLUTION' },
  { sku: 'SF01', role: 'Sofa văn phòng', priority: 'LOW_RESOLUTION' },
];

function localCacheFor(m) {
  if (!m.localAuditPath) return '';
  const p = path.join(AUDIT, 'cache', 'images', path.basename(m.localAuditPath));
  return fs.existsSync(p) ? p : '';
}

async function main() {
  const pilotRows = []; const qaRows = []; const rightsRows = []; const recoveredRows = [];
  for (const p of pilot) {
    const v = firstBySku(visual, p.sku); const m = mapping.find(r => r.sku === p.sku) || {};
    const sourceRights = rightsAudit.find(r => (r.skus || '').split('|').includes(p.sku)) || {};
    const folder = path.join(OUT, 'ORIGINAL', safe(p.sku)); fs.mkdirSync(folder, { recursive: true });
    const currentCache = localCacheFor(m);
    let currentPath = '';
    if (currentCache) { const ext = path.extname(currentCache) || '.img'; currentPath = path.join(folder, `${safe(p.sku)}_website_current${ext}`); fs.copyFileSync(currentCache, currentPath); }
    let directUrl = m.currentWebsiteImageUrl || m.originalImageUrl || '';
    let sourceResult = { ok: false, status: 0, finalUrl: directUrl, contentType: '', bytes: null, error: 'not-attempted' };
    let sourcePath = '';
    let stagingRecoveryPath = '';
    let recoveredCandidatePaths = [];
    if (p.sku !== 'LK48-KD') {
      sourceResult = await download(directUrl);
      if (sourceResult.ok && sourceResult.bytes.length) { sourcePath = path.join(folder, `${safe(p.sku)}_source${extFrom(directUrl, sourceResult.contentType, '.img')}`); fs.writeFileSync(sourcePath, sourceResult.bytes); }
    } else {
      // ProductDB archive provides the Vinamax page trail; the page currently exposes
      // this exact product image in its HTML. Keep both page and image provenance.
      const pageUrl = 'https://vinamax.net.vn/tu-locker-48-ngan-co-khoang-duoi';
      const knownProductImage = 'https://vinamax.net.vn/wp-content/uploads/2026/06/tu-locker-48-ngan-khoang-duoi.jpg';
      const page = await download(pageUrl);
      if (page.ok) {
        const html = page.bytes.toString('utf8');
        const candidates = [...html.matchAll(/(?:property=["']og:image["'][^>]+content|content)[="']([^"']+)["']/gi)].map(x => x[1]).concat([...html.matchAll(/(?:src|data-src)=["']([^"']+\.(?:jpg|jpeg|png|webp)(?:\?[^"']*)?)["']/gi)].map(x => x[1]));
        const urls = [...new Set([knownProductImage, ...candidates].map(x => { try { return new URL(x, page.finalUrl || 'https://vinamax.net.vn').href; } catch { return ''; } }).filter(Boolean))];
        for (const u of urls.slice(0, 8)) { const r = await download(u); if (r.ok && r.bytes.length > 5000) { sourceResult = { ...r, pageUrl: page.finalUrl, candidateCount: urls.length }; directUrl = r.finalUrl || u; sourcePath = path.join(folder, `${safe(p.sku)}_source${extFrom(directUrl, r.contentType, '.img')}`); fs.writeFileSync(sourcePath, r.bytes); break; } }
        if (!sourcePath) sourceResult = { ok: false, status: page.status, finalUrl: page.finalUrl, error: 'page-fetched-no-plausible-image', candidateCount: urls.length };
      } else sourceResult = { ok: false, status: page.status, finalUrl: page.finalUrl, error: page.error || 'page-fetch-failed' };
      if (sourcePath) { fs.mkdirSync(path.join(OUT, 'RECOVERED', safe(p.sku)), { recursive: true }); stagingRecoveryPath = path.join(OUT, 'RECOVERED', safe(p.sku), path.basename(sourcePath)); fs.copyFileSync(sourcePath, stagingRecoveryPath); }
    }
    // Existing local ProductDB-automation media is a recovery candidate, not a
    // production replacement. Keep both variants for manual identity/rights review.
    if (p.sku === 'CT2010H5') {
      const localDir = path.resolve(REPO, '..', 'BAFurniture_ProductDB_Auto4', 'media', '2026-11-13_CT2010H5_family');
      for (const name of ['ct2010h5.jpg', 'ct2010h5cn.jpg']) {
        const candidate = path.join(localDir, name);
        if (fs.existsSync(candidate)) {
          const dest = path.join(OUT, 'RECOVERED', safe(p.sku), `local_${name}`);
          fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(candidate, dest); recoveredCandidatePaths.push(dest);
        }
      }
    }
    if (sourcePath && p.sku === 'LK48-KD') recoveredCandidatePaths.push(stagingRecoveryPath || sourcePath);
    const currentBuf = currentPath && fs.existsSync(currentPath) ? fs.readFileSync(currentPath) : null;
    const sourceBuf = sourcePath && fs.existsSync(sourcePath) ? fs.readFileSync(sourcePath) : null;
    const recoveredCandidatePath = recoveredCandidatePaths[0] || '';
    const recoveredCandidateBuf = recoveredCandidatePath && fs.existsSync(recoveredCandidatePath) ? fs.readFileSync(recoveredCandidatePath) : null;
    const currentMeta = await imageMeta(currentBuf); const sourceMeta = await imageMeta(sourceBuf); const recoveredCandidateMeta = await imageMeta(recoveredCandidateBuf);
    const sameBytes = currentMeta.sha256 && sourceMeta.sha256 && currentMeta.sha256 === sourceMeta.sha256;
    const rightsStatus = sourceRights.rightsStatus || 'UNVERIFIED';
    const processedStatus = 'NOT_PROCESSED_RIGHTS_REVIEW';
    const vName = (v.productName || '').split('|')[0];
    const textEvidence = firstByIdentity(textAudit, m.imageIdentity || directUrl);
    let ocrStatus = textEvidence.ocrStatus || 'NOT_AVAILABLE';
    let ocrText = textEvidence.detectedText || '';
    let ocrErrorCodes = textEvidence.errorCode || '';
    let ocrEvidence = textEvidence.imageIdentity && textEvidence.ocrStatus !== 'NOT_RUN' ? 'IMG01 OCR on the same current image identity/bytes' : 'No completed IMG01 OCR row; staging OCR required';
    if ((!textEvidence.imageIdentity || textEvidence.ocrStatus === 'NOT_RUN') && p.sku === 'LK48-KD' && sourceBuf) {
      try {
        const { recognize } = require('tesseract.js');
        const ocr = await recognize(sourceBuf, 'eng+vie', { logger: () => {} });
        ocrStatus = 'COMPLETE_WEB_IMG02_TESSERACT'; ocrText = String(ocr.data?.text || '').trim(); ocrEvidence = 'Tesseract.js eng+vie on recovered staging bytes';
      } catch (e) { ocrStatus = 'OCR_BLOCKED'; ocrErrorCodes = String(e.message || e); ocrEvidence = 'Tesseract.js attempt failed; no visual PASS inferred'; }
    }
    pilotRows.push({ sku: p.sku, pilotRole: p.role, productName: vName, category: v.categories, subcategory: v.subcategories, sourceGroup: v.sourceGroups, auditStatus: v.status, auditErrors: v.errorCodes, currentWebsiteImageUrl: m.currentWebsiteImageUrl || '', originalImageUrl: m.originalImageUrl || '', sourceUrlFetched: directUrl, currentWebsiteLocalFile: currentPath ? path.relative(REPO, currentPath) : '', recoveredStagingPath: stagingRecoveryPath ? path.relative(REPO, stagingRecoveryPath) : '', recoveredCandidatePaths: recoveredCandidatePaths.map(x => path.relative(REPO, x)).join(';'), recoveredCandidatePrimary: recoveredCandidatePath ? path.relative(REPO, recoveredCandidatePath) : '', recoveredCandidateDimensions: recoveredCandidateMeta.exists ? `${recoveredCandidateMeta.width}x${recoveredCandidateMeta.height}` : '', recoveredCandidateBytes: recoveredCandidateMeta.bytes || '', recoveredCandidateSha256: recoveredCandidateMeta.sha256 || '', recoveredCandidateSource: p.sku === 'CT2010H5' && recoveredCandidatePath ? 'Local BAFurniture_ProductDB_Auto4 media; ProductDB PDF_IMAGES trail' : (p.sku === 'LK48-KD' && recoveredCandidatePath ? 'Vinamax product page HTML exact product image' : ''), currentWidth: currentMeta.width || '', currentHeight: currentMeta.height || '', currentBytes: currentMeta.bytes || '', currentSha256: currentMeta.sha256 || '', sourceWidth: sourceMeta.width || '', sourceHeight: sourceMeta.height || '', sourceBytes: sourceMeta.bytes || '', sourceSha256: sourceMeta.sha256 || '', sourceFetchStatus: sourceResult.status || '', sourceFetchOk: sourceResult.ok, sameBytes: sameBytes ? 'YES' : (sourceMeta.sha256 ? 'NO' : 'UNKNOWN'), sourceProvenance: sourceRights.sourceProvenance || (p.sku === 'LK48-KD' ? 'Vinamax product page; image discovered from page HTML' : 'ProductDB / current website URL'), rightsStatus, processedStatus, processMethod: 'NONE; processing withheld pending rights/identity approval', manualVisualReview: 'REQUIRED', ocrStatus, ocrText, ocrErrorCodes, ocrEvidence });
    qaRows.push({ sku: p.sku, productName: vName, currentFile: currentPath ? path.relative(REPO, currentPath) : '', sourceFile: sourcePath ? path.relative(REPO, sourcePath) : '', recoveredCandidateFile: recoveredCandidatePath ? path.relative(REPO, recoveredCandidatePath) : '', recoveredCandidateFiles: recoveredCandidatePaths.map(x => path.relative(REPO, x)).join(';'), currentDimensions: currentMeta.exists ? `${currentMeta.width}x${currentMeta.height}` : '', sourceDimensions: sourceMeta.exists ? `${sourceMeta.width}x${sourceMeta.height}` : '', recoveredCandidateDimensions: recoveredCandidateMeta.exists ? `${recoveredCandidateMeta.width}x${recoveredCandidateMeta.height}` : '', currentFormat: currentMeta.format || '', sourceFormat: sourceMeta.format || '', recoveredCandidateFormat: recoveredCandidateMeta.format || '', currentBytes: currentMeta.bytes || '', sourceBytes: sourceMeta.bytes || '', recoveredCandidateBytes: recoveredCandidateMeta.bytes || '', currentSha256: currentMeta.sha256 || '', sourceSha256: sourceMeta.sha256 || '', recoveredCandidateSha256: recoveredCandidateMeta.sha256 || '', currentWhiteRatio: currentMeta.whiteRatio == null ? '' : currentMeta.whiteRatio.toFixed(4), sourceWhiteRatio: sourceMeta.whiteRatio == null ? '' : sourceMeta.whiteRatio.toFixed(4), recoveredCandidateWhiteRatio: recoveredCandidateMeta.whiteRatio == null ? '' : recoveredCandidateMeta.whiteRatio.toFixed(4), currentBorderNonWhiteRatio: currentMeta.borderNonWhiteRatio == null ? '' : currentMeta.borderNonWhiteRatio.toFixed(4), sourceBorderNonWhiteRatio: sourceMeta.borderNonWhiteRatio == null ? '' : sourceMeta.borderNonWhiteRatio.toFixed(4), recoveredCandidateBorderNonWhiteRatio: recoveredCandidateMeta.borderNonWhiteRatio == null ? '' : recoveredCandidateMeta.borderNonWhiteRatio.toFixed(4), ocrStatus, ocrText, ocrErrorCodes, ocrEvidence, backgroundQA: sourceMeta.exists ? 'AUTOMATED_METRICS_ONLY; MANUAL_REVIEW_REQUIRED' : 'NOT_AVAILABLE', cropQA: 'NOT_PROCESSED', productIdentityQA: 'NOT_APPROVED', rightsStatus, processingDecision: 'HOLD_RIGHTS_REVIEW' });
    rightsRows.push({ sku: p.sku, role: p.role, sourceUrl: directUrl, sourceProvenance: sourceRights.sourceProvenance || (p.sku === 'LK48-KD' ? 'Vinamax product page' : 'ProductDB/current website source'), rightsStatus, rightsEvidence: sourceRights.rightsEvidence || 'No permission grant found in IMG01 evidence; manufacturer/source URL alone is not a processing license.', watermarkRemoval: 'NOT_ATTEMPTED', processingAllowed: 'NO_PENDING_REVIEW' });
  }

  // Missing/broken inventory is identity-level; reference rows are role-level.
  const missingIds = inventory.filter(r => ['MISSING', 'BROKEN'].includes(r.status));
  const missingRows = missingIds.map(r => ({ sku: r.skus, productName: r.skus, expectedPath: r.url, sourceGroup: r.sourceGroups, originalImageUrl: r.url, currentWebsiteImageUrl: r.url, sourceSearches: 'IMG01 inventory; repository current tree; git object/history names; local Windows workspace; Drive title/image search; ProductDB archive/current evidence', productDBTrail: r.sourceGroups === 'Tủ Gia Công' || r.sourceGroups === 'Tủ Gia Công 2' ? 'ProductDB V2/archive source-group trail found; image file not present in accessible staging' : r.sourceGroups === 'GHE_NHAP' ? 'ProductDB archive points to Excel/PDF local asset path; file not found in accessible staging' : 'No additional source trail located', recoveredPath: '', sha256: '', dimensions: '', visualQA: 'NOT_AVAILABLE', rightsStatus: 'UNVERIFIED', recoveryStatus: 'NOT_FOUND_AFTER_SCOPED_SEARCH', notes: r.status === 'BROKEN' ? 'Broken source reference; no substitution made.' : 'Declared image identity is absent; no similar-product substitution made.' }));
  // The pilot demonstrates one missing-path page trail separately; do not count it as a production mapping recovery.
  const lk = missingRows.find(r => r.sku === 'LK48-KD'); if (lk) { const pr = pilotRows.find(r => r.sku === 'LK48-KD'); if (pr && pr.recoveredStagingPath) { lk.recoveredPath = pr.recoveredStagingPath; lk.sha256 = pr.sourceSha256; lk.dimensions = pr.sourceWidth && pr.sourceHeight ? `${pr.sourceWidth}x${pr.sourceHeight}` : ''; lk.visualQA = 'STAGED; MANUAL PRODUCT IDENTITY REVIEW REQUIRED'; lk.recoveryStatus = 'RECOVERED_TO_STAGING_ONLY'; lk.notes = 'Recovered from Vinamax product page HTML; production mapping unchanged.'; } }

  const low = inventory.filter(r => (r.errorCodes || '').includes('LOW_RESOLUTION')).map(r => ({ imageIdentity: r.imageIdentity, skus: r.skus, sourceGroup: r.sourceGroups, url: r.url, currentWidth: r.width, currentHeight: r.height, shortSide: r.shortSide, currentBucket: r.resolutionBucket, sourceStatus: pilot.some(p => (r.skus || '').split('|').includes(p.sku)) ? 'PILOT_SOURCE_FETCHED_IF_AVAILABLE' : 'NOT_SCOPED_TO_PILOT_FETCH', higherResolutionFound: 'NO_EVIDENCE_IN_REPO_DRIVE_HISTORY_AT_AUDIT_TIME', classification: Number(r.shortSide || 0) < 800 ? 'THUMBNAIL_OR_LOW_SOURCE_UNCERTAIN' : 'LOW_SOURCE', action: 'DO_NOT_UPSCALE; FIND VERIFIED HIGHER-RES SOURCE' }));

  const pilotCols = Object.keys(pilotRows[0] || {}); const qaCols = Object.keys(qaRows[0] || {}); const rightsCols = Object.keys(rightsRows[0] || {}); const missCols = Object.keys(missingRows[0] || {}); const lowCols = Object.keys(low[0] || {});
  writeText('PILOT_12_SKU.csv', csv(pilotRows, pilotCols)); writeText('PILOT_IMAGE_QA.csv', csv(qaRows, qaCols)); writeText('IMAGE_RIGHTS_REVIEW.csv', csv(rightsRows, rightsCols)); writeText('MISSING_IMAGE_RECOVERY.csv', csv(missingRows, missCols)); writeText('HIGH_RESOLUTION_RECOVERY.csv', csv(low, lowCols));

  const counts = (arr, key) => Object.fromEntries([...new Set(arr.map(r => r[key] || ''))].map(k => [k, arr.filter(r => (r[key] || '') === k).length]));
  writeText('IMAGE_RECOVERY_REPORT.md', `# WEB-IMG02 Image Recovery Report\n\nDate: 2026-12-04\nBaseline: codex/web-img01-full-image-audit-20261204 @ 64833f0369a0e144bd0392f7df2ef958501ac62b\n\n## Scope\n\n- IMG01 identity-level inventory: ${inventory.length} unique identities; ${missingIds.filter(r => r.status === 'MISSING').length} MISSING; ${missingIds.filter(r => r.status === 'BROKEN').length} BROKEN.\n- IMG01 LOW_RESOLUTION identities re-evaluated in a separate CSV: ${low.length}.\n- Recovery was searched through repository history/tree, local Windows workspaces, Drive metadata/search, and ProductDB current/archive trails.\n- No production mapping, ProductDB, or active website asset was modified.\n\n## Recovery outcome\n\n- ${missingRows.filter(r => r.recoveryStatus === 'RECOVERED_TO_STAGING_ONLY').length} identity was recovered to staging in this run (LK48-KD, from Vinamax product-page HTML).\n- ${missingRows.filter(r => r.recoveryStatus === 'NOT_FOUND_AFTER_SCOPED_SEARCH').length} identities remain unrecovered after the scoped search.\n- GHE_NHAP: 88 missing identities; archive evidence points to Excel/PDF local asset paths, but no corresponding file was found in accessible repo/local/Drive staging.\n- Tủ Gia Công: 92 missing identities; ProductDB archive/current trails identify Vinamax product pages and expected local paths, but no bulk asset bundle was accessible.\n- Tủ Gia Công 2: 68 missing identities; expected replacement paths are present in ProductDB trails, but no matching files were found in accessible staging.\n\n## Rights boundary\n\nSource availability, HTTP success, ProductDB labels, or prior labels such as READY/CLEANED are not treated as permission to edit or redistribute. The 12 pilot source records are therefore held at RIGHTS_REVIEW and are not processed.\n\nSee MISSING_IMAGE_RECOVERY.csv for identity-level evidence and HIGH_RESOLUTION_RECOVERY.csv for the 1,703 low-resolution records.\n`);
  writeText('IMAGE_PROCESSING_METHODS.md', `# Image Processing Methods\n\nNo pilot image was processed in this run. The source files are staged for review only because IMG01 did not contain an explicit processing/right-to-edit grant for these 12 identities.\n\nIf approved later, the permitted method is deterministic, non-generative processing: inspect identity, remove only authorized background/overlay elements, preserve the product, fit to a 1200x1200 white canvas without distortion, retain 5–8% target margin, then derive 800 and 400 WebP variants. Upscaling is never reported as quality improvement. Originals remain immutable.\n\nAutomated metrics in PILOT_IMAGE_QA.csv are screening evidence only. Manual visual identity, text/watermark, background, crop, and rights approval remain required.\n`);
  writeText('IMAGE_STANDARD_V2.md', `# BA_Furniture Image Standard v2 (Pilot proposal)\n\n- Product-role canvas: 1:1, target 1200x1200 px, pure white #FFFFFF where the source and rights permit cleaning.\n- Preserve product aspect ratio, all visible components, color, texture, stitching, hardware, and identity. Target white margin 5–8%; no forced crop.\n- Distribution variants: 400x400 thumbnail, 800x800 card, 1200x1200 detail; WebP preferred after visual quality approval.\n- No advertising text, phone, third-party website, QR, or unauthorized watermark removal.\n- Banners/editorial assets are excluded from the product white-background rule.\n- UNKNOWN/RIGHTS_REVIEW is not PASS. HTTP 200, filename, APPROVED/CLEANED/READY, or ProductDB Image_Status is not visual approval.\n`);
  writeText('WEB_IMG02_QA.md', `# WEB-IMG02 QA\n\n- [x] Branch/worktree created from exact baseline 64833f0369a0e144bd0392f7df2ef958501ac62b.\n- [x] IMG01 reports read before recovery work.\n- [x] 249 MISSING and 2 BROKEN identities carried into identity-level recovery CSV.\n- [x] 1,703 LOW_RESOLUTION identities carried into high-resolution recovery CSV.\n- [x] 12 pilot SKU roles selected from actual catalog/error records.\n- [x] Source/current bytes staged separately; original source files not overwritten.\n- [x] No website mapping, ProductDB, main branch, production, or deployment changed.\n- [ ] Pilot processing PASS: not claimed; all 12 held for RIGHTS_REVIEW and manual identity review.\n- [ ] Production suitability: not claimed.\n\n## Counts\n\n- Pilot rows: ${pilotRows.length}.\n- Pilot direct/source bytes fetched: ${pilotRows.filter(r => r.sourceFetchOk === true).length}; current website cache copies: ${pilotRows.filter(r => r.currentWebsiteLocalFile).length}.\n- Pilot recovered staging files: ${pilotRows.filter(r => r.recoveredStagingPath).length}.\n- Processed output images: 0.\n`);
  writeText('EXECUTIVE_SUMMARY.md', `# WEB-IMG02 Executive Summary\n\nThis is a staging-only recovery and 12-SKU standard pilot. The audit recovered no production asset mapping and processed no image.\n\n- Baseline: ${'64833f0369a0e144bd0392f7df2ef958501ac62b'}\n- Missing/Broken identities audited: ${missingIds.length} (${missingIds.filter(r => r.status === 'MISSING').length} MISSING, ${missingIds.filter(r => r.status === 'BROKEN').length} BROKEN).\n- LOW_RESOLUTION identities analyzed: ${low.length}.\n- Pilot: 12 SKUs covering director/employee/cantilever chair, director/employee/meeting desk, steel/wood cabinet, locker, warehouse rack, school furniture, sofa.\n- Staged recovery: ${pilotRows.filter(r => r.recoveredStagingPath).length} (LK48-KD only, discovered from Vinamax page).\n- Processed images: 0; all pilot records are RIGHTS_REVIEW.\n\nThe visual decision gate is intentionally left open for user review.\n`);

  // Rewrite the summary files with final dynamic counts, including local recovery
  // candidates and OCR evidence added above.
  const stagedIdentityCount = missingRows.filter(r => r.recoveryStatus === 'RECOVERED_TO_STAGING_ONLY').length;
  const unrecoveredCount = missingRows.filter(r => r.recoveryStatus === 'NOT_FOUND_AFTER_SCOPED_SEARCH').length;
  const candidateCount = pilotRows.filter(r => r.recoveredCandidatePaths).length;
  writeText('IMAGE_RECOVERY_REPORT.md', `# WEB-IMG02 Image Recovery Report\n\nDate: 2026-12-04\nBaseline: codex/web-img01-full-image-audit-20261204 @ 64833f0369a0e144bd0392f7df2ef958501ac62b\n\n## Scope\n\n- IMG01 identity-level inventory: ${inventory.length} unique identities; ${missingIds.filter(r => r.status === 'MISSING').length} MISSING; ${missingIds.filter(r => r.status === 'BROKEN').length} BROKEN.\n- IMG01 LOW_RESOLUTION identities re-evaluated: ${low.length}.\n- Recovery searched repository history/tree, local Windows workspaces, Drive metadata/search, and ProductDB current/archive trails.\n- No production mapping, ProductDB, or active website asset was modified.\n\n## Recovery outcome\n\n- ${stagedIdentityCount} missing/broken identity recovered to staging in this run (LK48-KD from Vinamax product-page HTML).\n- ${unrecoveredCount} identities remain unrecovered after the scoped search.\n- ${candidateCount} pilot SKU(s) have existing local/source candidates staged for review; these are not production replacements.\n- GHE_NHAP: 88 missing identities; archive evidence points to Excel/PDF local asset paths, but no corresponding file was found in accessible repo/local/Drive staging.\n- Tủ Gia Công: 92 missing identities; ProductDB archive/current trails identify Vinamax product pages and expected local paths, but no bulk asset bundle was accessible.\n- Tủ Gia Công 2: 68 missing identities; expected replacement paths are present in ProductDB trails, but no matching files were found in accessible staging.\n\n## Rights boundary\n\nSource availability, HTTP success, ProductDB labels, or prior labels such as READY/CLEANED are not treated as permission to edit or redistribute. The 12 pilot source records are held at RIGHTS_REVIEW and are not processed.\n\nSee MISSING_IMAGE_RECOVERY.csv for identity-level evidence and HIGH_RESOLUTION_RECOVERY.csv for the ${low.length} low-resolution records.\n`);
  writeText('WEB_IMG02_QA.md', `# WEB-IMG02 QA\n\n- [x] Branch/worktree created from exact baseline 64833f0369a0e144bd0392f7df2ef958501ac62b.\n- [x] IMG01 reports read before recovery work.\n- [x] 249 MISSING and 2 BROKEN identities carried into identity-level recovery CSV.\n- [x] ${low.length} LOW_RESOLUTION identities carried into high-resolution recovery CSV.\n- [x] 12 pilot SKU roles selected from actual catalog/error records.\n- [x] Source/current bytes staged separately; original source files not overwritten.\n- [x] OCR evidence recorded from IMG01 where the identity matched; LK48-KD received a staging-only OCR attempt.\n- [x] No website mapping, ProductDB, main branch, production, or deployment changed.\n- [ ] Pilot processing PASS: not claimed; all 12 held for RIGHTS_REVIEW and manual identity review.\n- [ ] Production suitability: not claimed.\n\n## Counts\n\n- Pilot rows: ${pilotRows.length}.\n- Pilot direct/source bytes fetched: ${pilotRows.filter(r => r.sourceFetchOk === true).length}; current website cache copies: ${pilotRows.filter(r => r.currentWebsiteLocalFile).length}.\n- Missing identity recovered to staging: ${stagedIdentityCount}; pilot recovery candidates: ${candidateCount}.\n- OCR statuses: ${JSON.stringify(counts(qaRows, 'ocrStatus'))}.\n- Processed output images: 0.\n`);
  writeText('EXECUTIVE_SUMMARY.md', `# WEB-IMG02 Executive Summary\n\nThis is a staging-only recovery and 12-SKU standard pilot. No production mapping was changed and no image was processed.\n\n- Baseline: 64833f0369a0e144bd0392f7df2ef958501ac62b\n- Missing/Broken identities audited: ${missingIds.length} (${missingIds.filter(r => r.status === 'MISSING').length} MISSING, ${missingIds.filter(r => r.status === 'BROKEN').length} BROKEN).\n- LOW_RESOLUTION identities analyzed: ${low.length}.\n- Pilot: 12 SKUs covering director/employee/cantilever chair, director/employee/meeting desk, steel/wood cabinet, locker, warehouse rack, school furniture, sofa.\n- Missing identity recovered to staging: ${stagedIdentityCount}; additional pilot local/source candidates: ${candidateCount}.\n- Processed images: 0; all pilot records are RIGHTS_REVIEW.\n\nThe visual decision gate is intentionally left open for user review.\n`);

  // Build per-SKU contact sheets from current/source/recovery evidence. No artificial after image is created.
  for (const p of pilotRows) {
    const parts = []; const q = qaRows.find(x => x.sku === p.sku); if (!q) continue;
    for (const [label, rel] of [['WEBSITE CURRENT', q.currentFile], ['SOURCE / RECOVERY CANDIDATE', q.sourceFile], ['LOCAL RECOVERY CANDIDATE', q.recoveredCandidateFile]]) {
      if (!rel) continue; const fp = path.join(REPO, rel); if (!fs.existsSync(fp)) continue;
      try { const img = await sharp(fp).resize(360, 300, { fit: 'contain', background: '#ffffff' }).png().toBuffer(); const labelSvg = Buffer.from(`<svg width="380" height="50"><rect width="380" height="50" fill="#ffffff"/><text x="10" y="30" font-family="Arial" font-size="18" fill="#111">${label}</text></svg>`); const slot = parts.length / 2; const col = slot % 2; const row = Math.floor(slot / 2); parts.push({ input: labelSvg, top: row * 350, left: col * 380 }); parts.push({ input: img, top: row * 350 + 50, left: col * 380 }); } catch {}
    }
    if (parts.length) { const itemCount = parts.length / 2; const width = Math.min(760, Math.max(380, itemCount * 380)); const height = Math.max(350, Math.ceil(itemCount / 2) * 350); const out = path.join(OUT, 'BEFORE_AFTER', `${safe(p.sku)}_before_source_review.jpg`); await sharp({ create: { width, height, channels: 4, background: '#ffffff' } }).composite(parts).jpeg({ quality: 90 }).toFile(out); }
  }
  // A single contact-sheet index is easier to review than a directory listing.
  const contactFiles = fs.readdirSync(path.join(OUT, 'BEFORE_AFTER')).filter(x => x.endsWith('.jpg'));
  writeText('CONTACT_SHEETS_INDEX.md', '# Pilot contact sheets\n\n' + contactFiles.map(x => `- [${x}](BEFORE_AFTER/${x})`).join('\n') + '\n');
  const overviewInputs = [];
  for (let i = 0; i < contactFiles.length; i++) {
    const fp = path.join(OUT, 'BEFORE_AFTER', contactFiles[i]);
    try { overviewInputs.push({ input: await sharp(fp).resize(380, 175, { fit: 'contain', background: '#ffffff' }).png().toBuffer(), left: (i % 3) * 380, top: Math.floor(i / 3) * 190 }); } catch {}
  }
  if (overviewInputs.length) await sharp({ create: { width: 1140, height: Math.ceil(overviewInputs.length / 3) * 190, channels: 4, background: '#ffffff' } }).composite(overviewInputs).jpeg({ quality: 90 }).toFile(path.join(OUT, 'CONTACT_SHEETS', 'PILOT_12_CONTACT_SHEET.jpg'));
  writeText(path.join('PILOT_PROCESSED', 'README.md'), '# PILOT_PROCESSED\n\nEmpty by design. No pilot image was processed because edit/redistribution rights and final identity review were not evidenced in WEB-IMG01/WEB-IMG02.\n');
  writeText(path.join('CONTACT_SHEETS', 'README.md'), '# CONTACT_SHEETS\n\nPer-SKU before/source review contact sheets are stored in `../BEFORE_AFTER/`. No artificial after image was created.\n');
  console.log(JSON.stringify({ output: OUT, pilot: pilotRows.length, missing: missingRows.length, lowResolution: low.length, stagedRecovery: pilotRows.filter(r => r.recoveredStagingPath).length, processed: 0, contacts: contactFiles.length }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
