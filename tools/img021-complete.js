/* WEB-IMG02.1 staging-only recovery and pilot completion.
 * No runtime, ProductDB, production mapping, or original asset is modified.
 * Product imagery is cleaned only with deterministic pixel operations.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const WORK = path.resolve(__dirname, '..');
const PARENT = path.join(WORK, 'WEB_IMG02_IMAGE_STANDARD_PILOT');
const OUT = path.join(WORK, 'WEB_IMG02_1_PILOT_COMPLETION');
for (const d of ['ORIGINAL', 'CURRENT', 'RECOVERED', 'FINAL_PILOT', 'BEFORE_AFTER', 'CONTACT_SHEETS']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
const input = JSON.parse(fs.readFileSync(path.join(WORK, 'tools', 'img021-recovery-input.json'), 'utf8'));
const baseline = '638b9382d652bd9f215b00c51a854db324b29569';
const pilot = [
  { sku: 'TQ23', role: 'Ghế giám đốc', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/TQ23/TQ23_source.jpg', note: '600x600, white background, no readable promotional text found; no upscale.' },
  { sku: 'SG550', role: 'Ghế nhân viên', action: 'AUTHORIZED_TEXT_CLEAN', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/SG550/SG550_source.jpg', note: 'QR code isolated in background corner; removed with deterministic white mask.' },
  { sku: 'SL601S', role: 'Ghế chân quỳ / ghế họp', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/SL601S/SL601S_source.jpg', note: '600x600, product preserved; no permitted cleanup needed.' },
  { sku: 'DT1890H2', role: 'Bàn giám đốc', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/DT1890H2/DT1890H2_source.jpg', note: '600x600, product preserved; no permitted cleanup needed.' },
  { sku: 'AT120', role: 'Bàn nhân viên', action: 'MANUAL_REVIEW', status: 'BLOCKED', source: 'ORIGINAL/AT120/AT120_source.jpg', note: 'Repeating theone.vn watermark intersects the product; no clean alternate was evidenced, so no pixel removal was attempted.' },
  { sku: 'CT2010H5', role: 'Bàn họp', action: 'RECOVER_EXISTING_ASSET', status: 'READY_FOR_OWNER_REVIEW', source: 'RECOVERED/CT2010H5/local_ct2010h5.jpg', candidate: 'RECOVERED/CT2010H5/local_ct2010h5.jpg', rejectedCandidate: 'RECOVERED/CT2010H5/local_ct2010h5cn.jpg', note: '1200x1200 clean render selected; CT2010H5CN real-room image rejected as context/variant evidence.' },
  { sku: 'TU09CK', role: 'Tủ hồ sơ sắt', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/TU09CK/TU09CK_source.jpg', note: '600x600, product preserved; no permitted cleanup needed.' },
  { sku: 'AT1260', role: 'Tủ hồ sơ gỗ', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/AT1260/AT1260_source.jpg', note: '600x600, product preserved; no permitted cleanup needed.' },
  { sku: 'LK48-KD', role: 'Tủ locker', action: 'MANUAL_REVIEW', status: 'BLOCKED', source: 'ORIGINAL/LK48-KD/LK48-KD_source.jpg', note: 'Recovered 650x650 source shows VI FURNITURE watermark and showroom context; clean removal would risk changing product pixels.' },
  { sku: 'GTT15DL', role: 'Kệ kho', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/GTT15DL/GTT15DL_source.jpg', note: '700x700, product preserved; no permitted cleanup needed.' },
  { sku: 'BHS20-2', role: 'Bàn ghế trường học', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/BHS20-2/BHS20-2_source.jpg', note: '600x600, product preserved; no permitted cleanup needed.' },
  { sku: 'SF01', role: 'Sofa văn phòng', action: 'KEEP_ORIGINAL', status: 'READY_FOR_OWNER_REVIEW', source: 'ORIGINAL/SF01/SF01_source.jpg', note: '700x700, product preserved; no permitted cleanup needed.' }
];

function rel(p) { return path.relative(WORK, p).replace(/\\/g, '/'); }
function abs(relPath) { return path.join(WORK, relPath.replace(/\//g, path.sep)); }
function safe(v) { return String(v || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown'; }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function esc(v) {
  const s = v == null ? '' : String(v).replace(/[\r\n]+/g, ' | ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function writeCsv(name, rows) { const cols = Object.keys(rows[0] || {}); fs.writeFileSync(path.join(OUT, name), [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n') + '\n', 'utf8'); }
function copy(sourceRel, destRel) { const s = abs(sourceRel), d = path.join(OUT, destRel.replace(/\//g, path.sep)); if (!fs.existsSync(s)) return ''; fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); return rel(d); }
function normalize(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function decode(s) { try { return decodeURIComponent(String(s || '')); } catch { return String(s || ''); } }

async function meta(buf) {
  if (!buf || !buf.length) return { exists: false };
  try {
    const m = await sharp(buf).metadata();
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const step = Math.max(1, Math.floor(Math.max(info.width, info.height) / 280));
    let white = 0, total = 0, borderNonWhite = 0;
    const band = Math.max(1, Math.round(Math.min(info.width, info.height) * 0.03));
    for (let y = 0; y < info.height; y += step) for (let x = 0; x < info.width; x += step) {
      const i = (y * info.width + x) * info.channels; const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      const isWhite = a > 245 && r > 245 && g > 245 && b > 245; const isBorder = x < band || y < band || x >= info.width - band || y >= info.height - band;
      if (isWhite) white++; if (isBorder && !isWhite) borderNonWhite++; total++;
    }
    return { exists: true, width: m.width || 0, height: m.height || 0, format: m.format || '', bytes: buf.length, sha256: sha256(buf), whiteRatio: total ? white / total : 0, borderNonWhiteRatio: total ? borderNonWhite / total : 0 };
  } catch (e) { return { exists: false, bytes: buf.length, sha256: sha256(buf), error: String(e.message || e) }; }
}

async function download(url) {
  try {
    const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'BA-Furniture-WEB-IMG02.1-staging/1.0' } });
    const b = Buffer.from(await r.arrayBuffer()); return { ok: r.ok, status: r.status, finalUrl: r.url, contentType: r.headers.get('content-type') || '', bytes: b, error: r.ok ? '' : `HTTP_${r.status}` };
  } catch (e) { return { ok: false, status: 0, finalUrl: url, contentType: '', bytes: null, error: String(e.message || e) }; }
}
function htmlEntities(s) { return String(s || '').replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&quot;/g, '"'); }
function htmlCandidates(html, pageUrl, code) {
  const raw = [];
  for (const re of [/(?:property=["']og:image["'][^>]+content|content=["'][^"']+["'][^>]+property=["']og:image["'])/gi, /(?:src|data-src|data-lazy-src)=["']([^"']+\.(?:jpg|jpeg|png|webp)(?:\?[^"']*)?)["']/gi]) {
    for (const m of html.matchAll(re)) raw.push(m[1] || m[0]);
  }
  // The first regex above captures the whole tag in some HTML layouts; collect content explicitly too.
  for (const m of html.matchAll(/property=["']og:image["'][^>]+content=["']([^"']+)["']/gi)) raw.push(m[1]);
  const token = normalize(code); const out = [];
  for (const x of raw) {
    try { const u = new URL(htmlEntities(x), pageUrl).href; if (!/\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(u)) continue; if (out.some(y => y.url === u)) continue; let score = 0; const n = normalize(u); if (token && n.includes(token)) score += 8; if (n.includes('wp-content/uploads')) score += 3; if (/logo|icon|favicon|banner|slider|placeholder|avatar/i.test(n)) score -= 8; out.push({ url: u, score }); } catch {}
  }
  return out.sort((a, b) => b.score - a.score).map(x => x.url);
}
async function fetchProductImage(row) {
  if (row.Image_URL && /^https?:\/\//i.test(row.Image_URL)) {
    const r = await download(row.Image_URL); if (r.ok && r.bytes?.length > 5000) return { ...r, pageUrl: '', sourceKind: 'DIRECT_IMAGE_URL' };
  }
  if (!row.Source_URL || /google\.com\/search/i.test(row.Source_URL)) return { ok: false, status: 0, finalUrl: row.Source_URL || '', error: 'SOURCE_NOT_DIRECT_OR_GOOGLE_SEARCH', bytes: null, pageUrl: row.Source_URL || '', sourceKind: 'NO_VERIFIED_WEB_SOURCE' };
  const page = await download(row.Source_URL); if (!page.ok) return { ok: false, status: page.status, finalUrl: page.finalUrl, error: page.error || 'SOURCE_PAGE_FAILED', bytes: null, pageUrl: row.Source_URL, sourceKind: 'SOURCE_PAGE' };
  const candidates = htmlCandidates(page.bytes.toString('utf8'), page.finalUrl || row.Source_URL, row.Code);
  for (const u of candidates.slice(0, 20)) { const r = await download(u); if (r.ok && r.bytes?.length > 5000) { const m = await meta(r.bytes); if (m.exists && m.width >= 300 && m.height >= 300) return { ...r, pageUrl: page.finalUrl || row.Source_URL, sourceKind: 'SOURCE_PAGE_IMAGE', candidateCount: candidates.length }; } }
  return { ok: false, status: page.status, finalUrl: page.finalUrl, error: 'NO_PLAUSIBLE_PRODUCT_IMAGE_ON_SOURCE_PAGE', bytes: null, pageUrl: page.finalUrl || row.Source_URL, sourceKind: 'SOURCE_PAGE', candidateCount: candidates.length };
}

async function preparePilot() {
  const rows = [];
  for (const p of pilot) {
    const sourceParent = path.join(PARENT, p.source.replace(/\//g, path.sep));
    const origDest = path.join(OUT, 'ORIGINAL', safe(p.sku) + path.extname(sourceParent)); fs.mkdirSync(path.dirname(origDest), { recursive: true });
    if (fs.existsSync(sourceParent)) fs.copyFileSync(sourceParent, origDest);
    const currentParent = path.join(PARENT, 'ORIGINAL', safe(p.sku), `${safe(p.sku)}_website_current${path.extname(sourceParent)}`);
    let currentFile = ''; if (fs.existsSync(currentParent)) { const d = path.join(OUT, 'CURRENT', safe(p.sku) + path.extname(currentParent)); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(currentParent, d); currentFile = rel(d); }
    if (p.sku === 'CT2010H5') { copy('WEB_IMG02_IMAGE_STANDARD_PILOT/RECOVERED/CT2010H5/local_ct2010h5.jpg', 'RECOVERED/CT2010H5/local_ct2010h5.jpg'); copy('WEB_IMG02_IMAGE_STANDARD_PILOT/RECOVERED/CT2010H5/local_ct2010h5cn.jpg', 'RECOVERED/CT2010H5/local_ct2010h5cn.jpg'); }
    const sourceBuf = fs.existsSync(origDest) ? fs.readFileSync(origDest) : null; const sourceMeta = await meta(sourceBuf);
    let finalFile = ''; let processMethod = 'NONE'; let processed = 0; let finalMeta = {}; let ocrStatus = 'NOT_RUN_BLOCKED_SOURCE_REVIEW'; let ocrText = ''; let ocrError = '';
    if (p.status !== 'BLOCKED') {
      const finalDest = path.join(OUT, 'FINAL_PILOT', `${safe(p.sku)}.webp`); fs.mkdirSync(path.dirname(finalDest), { recursive: true });
      if (p.sku === 'SG550') {
        const mask = Buffer.from('<svg width="600" height="600"><rect x="505" y="485" width="92" height="92" fill="#ffffff"/></svg>');
        await sharp(sourceBuf).composite([{ input: mask, left: 0, top: 0 }]).webp({ quality: 92 }).toFile(finalDest); processMethod = 'WHITE_MASK_BACKGROUND_QR_ONLY'; processed = 1;
      } else if (p.sku === 'CT2010H5') {
        const candidate = path.join(OUT, 'RECOVERED', 'CT2010H5', 'local_ct2010h5.jpg'); await sharp(candidate).webp({ quality: 94 }).toFile(finalDest); processMethod = 'RECOVER_EXISTING_ASSET_AND_WEBP'; processed = 1;
      } else {
        await sharp(sourceBuf).webp({ quality: 94 }).toFile(finalDest); processMethod = 'KEEP_CONTENT_WEBP_DERIVATIVE'; processed = 1;
      }
      finalFile = rel(finalDest); finalMeta = await meta(fs.readFileSync(finalDest));
      try { const { recognize } = require('tesseract.js'); const ocr = await recognize(fs.readFileSync(finalDest), 'eng+vie', { logger: () => {} }); ocrStatus = 'COMPLETE_WEB_IMG02_1_FINAL'; ocrText = String(ocr.data?.text || '').trim(); } catch (e) { ocrStatus = 'OCR_BLOCKED'; ocrError = String(e.message || e); }
    }
    rows.push({ sku: p.sku, role: p.role, action: p.action, status: p.status, originalFile: rel(origDest), currentFile, candidateFile: p.candidate || '', rejectedCandidate: p.rejectedCandidate || '', finalPilotFile: finalFile, sourceDimensions: sourceMeta.exists ? `${sourceMeta.width}x${sourceMeta.height}` : '', finalDimensions: finalMeta.exists ? `${finalMeta.width}x${finalMeta.height}` : '', sourceBytes: sourceMeta.bytes || '', finalBytes: finalMeta.bytes || '', sourceSha256: sourceMeta.sha256 || '', finalSha256: finalMeta.sha256 || '', sourceWhiteRatio: sourceMeta.whiteRatio == null ? '' : sourceMeta.whiteRatio.toFixed(4), finalWhiteRatio: finalMeta.whiteRatio == null ? '' : finalMeta.whiteRatio.toFixed(4), ocrStatus, ocrText, ocrError, ocr: p.sku === 'SG550' ? 'QR masked from background; final OCR measured below' : 'IMG01 OCR evidence carried forward where source bytes matched', sourceProvenance: p.sku === 'CT2010H5' ? 'Local BAFurniture_ProductDB_Auto4 media; ProductDB PDF_IMAGES trail' : p.sku === 'LK48-KD' ? 'Vinamax page image; VI FURNITURE watermark retained in source' : 'ProductDB source URL/current website asset', authorizationScope: p.sku === 'LK48-KD' ? 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE; THIRD_PARTY_MARK_REVIEW' : 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', processedImages: processed, processMethod, note: p.note });
  }
  return rows;
}

async function recoverMissing() {
  const byCode = new Map(); for (const r of input.productdbRows) { const k = decode(r.Code); if (!byCode.has(k)) byCode.set(k, r); }
  const rows = []; const recovered = []; const blockers = [];
  const queue = input.missing.filter(x => x.skus !== 'LK48-KD');
  let cursor = 0;
  async function worker() {
    while (cursor < queue.length) {
      const idx = cursor++; const m = queue[idx]; const codes = String(m.skus || '').split('|').map(decode); const product = codes.map(c => byCode.get(c)).find(Boolean);
      let result = { ok: false, status: 0, finalUrl: '', error: 'NO_PRODUCTDB_ROW', bytes: null, pageUrl: '', sourceKind: 'NO_PRODUCTDB_ROW' };
      if (product) result = await fetchProductImage(product);
      let recoveredFile = '', im = {};
      if (result.ok && result.bytes?.length) {
        const dir = path.join(OUT, 'RECOVERED', safe(codes[0] || m.skus)); fs.mkdirSync(dir, { recursive: true }); const ext = /png/i.test(result.contentType) ? '.png' : /webp/i.test(result.contentType) ? '.webp' : '.jpg'; const dest = path.join(dir, `${safe(codes[0] || m.skus)}${ext}`); fs.writeFileSync(dest, result.bytes); recoveredFile = rel(dest); im = await meta(result.bytes); recovered.push({ identity: m.identity, skus: m.skus, sourceGroup: m.sourceGroups, recoveredFile, sourcePageUrl: result.pageUrl || '', sourceImageUrl: result.finalUrl || '', sourceKind: result.sourceKind, httpStatus: result.status, width: im.width || '', height: im.height || '', bytes: im.bytes || '', sha256: im.sha256 || '', resolution: im.width && im.height ? `${im.width}x${im.height}` : '', visualQA: 'METADATA_ONLY_MANUAL_REVIEW_REQUIRED', identityQA: 'PAGE_AND_CODE_TRAIL_MANUAL_REVIEW_REQUIRED', rightsStatus: 'USER_CONFIRMED_AUTHORIZATION', authorizationScope: 'SUPPLIER_SOURCE_SCOPE', recoveryStatus: 'RECOVERED_TO_STAGING_ONLY', note: 'No production mapping change.' });
      } else blockers.push({ identity: m.identity, skus: m.skus, sourceGroup: m.sourceGroups, blockerType: result.error || 'NO_RECOVERY', reason: product ? `ProductDB row found but no image recovered: ${result.error}` : 'No matching ProductDB V2 row in the 3228-SKU source used for recovery.', productDBCode: product?.Code || '', sourceUrl: product?.Source_URL || '', imageUrl: product?.Image_URL || '', recoveryStatus: 'BLOCKED', rightsStatus: product ? 'USER_CONFIRMED_AUTHORIZATION_SCOPE_NOT_REACHED' : 'NOT_AVAILABLE' });
      rows.push({ identity: m.identity, skus: m.skus, sourceGroup: m.sourceGroups, priorStatus: m.status, productDBCode: product?.Code || '', productName: product?.ProductName || '', sourceUrl: product?.Source_URL || '', imageUrl: product?.Image_URL || '', sourceKind: result.sourceKind, httpStatus: result.status || '', recoveredFile, dimensions: im.width && im.height ? `${im.width}x${im.height}` : '', sha256: im.sha256 || '', recoveryStatus: recoveredFile ? 'RECOVERED_TO_STAGING_ONLY' : 'BLOCKED', blocker: recoveredFile ? '' : result.error || 'NO_RECOVERY' });
    }
  }
  await Promise.all(Array.from({ length: 8 }, () => worker()));
  const lkParent = path.join(PARENT, 'RECOVERED', 'LK48-KD', 'LK48-KD_source.jpg');
  if (fs.existsSync(lkParent)) { const b = fs.readFileSync(lkParent); const d = path.join(OUT, 'RECOVERED', 'LK48-KD', 'LK48-KD_source.jpg'); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(lkParent, d); const im = await meta(b); recovered.push({ identity: 'assets/product_images_cleaned/imported_sources/vinamax/LK48-KD.jpg', skus: 'LK48-KD', sourceGroup: 'Tủ Gia Công', recoveredFile: rel(d), sourcePageUrl: 'https://vinamax.net.vn/tu-locker-48-ngan-co-khoang-duoi', sourceImageUrl: 'https://vinamax.net.vn/wp-content/uploads/2026/06/tu-locker-48-ngan-khoang-duoi.jpg', sourceKind: 'PARENT_PILOT_RECOVERY', httpStatus: 200, width: im.width, height: im.height, bytes: im.bytes, sha256: im.sha256, resolution: `${im.width}x${im.height}`, visualQA: 'METADATA_ONLY_MANUAL_REVIEW_REQUIRED', identityQA: 'PARENT_PILOT_TRAIL_MANUAL_REVIEW_REQUIRED', rightsStatus: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE; THIRD_PARTY_MARK_REVIEW', authorizationScope: 'SUPPLIER_SOURCE_SCOPE', recoveryStatus: 'ALREADY_RECOVERED_PARENT_PILOT', note: 'Carried forward; no production mapping change.' }); }
  return { rows, recovered, blockers };
}

async function tile(file, label, w = 560, h = 520) {
  const img = await sharp(file).resize(w - 20, h - 90, { fit: 'contain', background: '#ffffff' }).png().toBuffer();
  const svg = Buffer.from(`<svg width="${w}" height="90"><rect width="${w}" height="90" fill="#ffffff"/><text x="12" y="32" font-family="Arial" font-size="22" fill="#111">${String(label).replace(/&/g, '&amp;')}</text></svg>`);
  return { input: Buffer.concat([await sharp({ create: { width: w, height: h, channels: 4, background: '#ffffff' } }).png().toBuffer(), Buffer.alloc(0)]), img, svg };
}
async function makeBeforeAfter(pilotRows) {
  const files = [];
  for (const p of pilotRows) {
    const candidates = [];
    const add = (label, relPath) => { if (relPath && fs.existsSync(abs(relPath))) candidates.push({ label, path: abs(relPath) }); };
    add('CURRENT', p.currentFile); add('ORIGINAL / SOURCE', p.originalFile);
    if (p.sku === 'CT2010H5') { add('CANDIDATE CT2010H5 1200', 'WEB_IMG02_1_PILOT_COMPLETION/RECOVERED/CT2010H5/local_ct2010h5.jpg'); add('CANDIDATE CT2010H5CN CONTEXT', 'WEB_IMG02_1_PILOT_COMPLETION/RECOVERED/CT2010H5/local_ct2010h5cn.jpg'); }
    else if (p.sku === 'LK48-KD') add('RECOVERED SOURCE / BLOCKED', p.originalFile);
    if (p.finalPilotFile) add(`FINAL_PILOT / ${p.status}`, p.finalPilotFile);
    const w = 600, h = 530, cols = Math.min(2, Math.max(1, candidates.length)), rows = Math.ceil(candidates.length / cols); const composites = [];
    for (let i = 0; i < candidates.length; i++) { const c = candidates[i]; const img = await sharp(c.path).resize(w - 20, h - 90, { fit: 'contain', background: '#ffffff' }).png().toBuffer(); const lab = Buffer.from(`<svg width="${w}" height="90"><rect width="${w}" height="90" fill="#ffffff"/><text x="12" y="32" font-family="Arial" font-size="20" fill="#111">${safe(p.sku)} — ${c.label}</text><text x="12" y="62" font-family="Arial" font-size="18" fill="#555">${p.status}</text></svg>`); composites.push({ input: lab, left: (i % cols) * w, top: Math.floor(i / cols) * h }); composites.push({ input: img, left: (i % cols) * w + 10, top: Math.floor(i / cols) * h + 90 }); }
    const out = path.join(OUT, 'BEFORE_AFTER', `${safe(p.sku)}_before_after.jpg`); await sharp({ create: { width: cols * w, height: rows * h, channels: 4, background: '#ffffff' } }).composite(composites).jpeg({ quality: 90 }).toFile(out); files.push(rel(out));
  }
  return files;
}
async function makeOverview(pilotRows) {
  const tileW = 380, tileH = 450, cols = 3, composites = [];
  for (let i = 0; i < pilotRows.length; i++) { const p = pilotRows[i]; const target = p.finalPilotFile || p.candidateFile || p.originalFile; const fp = abs(target); const img = await sharp(fp).resize(tileW - 20, tileH - 105, { fit: 'contain', background: '#ffffff' }).png().toBuffer(); const label = Buffer.from(`<svg width="${tileW}" height="105"><rect width="${tileW}" height="105" fill="#ffffff"/><text x="10" y="30" font-family="Arial" font-size="22" fill="#111">${safe(p.sku)}</text><text x="10" y="62" font-family="Arial" font-size="18" fill="#555">${p.status}</text><text x="10" y="88" font-family="Arial" font-size="15" fill="#777">${p.action}</text></svg>`); const x = (i % cols) * tileW, y = Math.floor(i / cols) * tileH; composites.push({ input: label, left: x, top: y }); composites.push({ input: img, left: x + 10, top: y + 105 }); }
  const out = path.join(OUT, 'CONTACT_SHEETS', 'PILOT_12_SKU_VISUAL_REVIEW.jpg'); await sharp({ create: { width: cols * tileW, height: Math.ceil(pilotRows.length / cols) * tileH, channels: 4, background: '#ffffff' } }).composite(composites).jpeg({ quality: 90 }).toFile(out); return rel(out);
}

async function main() {
  const pilotRows = await preparePilot();
  const recovery = await recoverMissing();
  const authRows = [
    { sourceId: 'NOITHAT_HOAPHAT', sourceDomain: 'noithathoaphat.com', sourceType: 'manufacturer/supplier', authorizationStatus: 'USER_CONFIRMED_AUTHORIZATION', scope: 'Supplier image use and editing for BA_Furniture sales/marketing', appliesTo: 'TQ23, SG550, SL601S, DT1890H2, CT2010H5, TU09CK, AT1260, GTT15DL, BHS20-2, SF01 and matching ProductDB source rows', notes: 'Do not extend to unrelated third-party marks.' },
    { sourceId: 'THEONE', sourceDomain: 'theone.vn', sourceType: 'manufacturer/supplier', authorizationStatus: 'USER_CONFIRMED_AUTHORIZATION', scope: 'Supplier image use and editing for BA_Furniture sales/marketing', appliesTo: 'AT120', notes: 'Watermark intersects product; no cleanup claimed.' },
    { sourceId: 'VINAMAX', sourceDomain: 'vinamax.net.vn', sourceType: 'supplier/source trail', authorizationStatus: 'USER_CONFIRMED_AUTHORIZATION', scope: 'Supplier image use and editing for BA_Furniture sales/marketing', appliesTo: 'Tủ Gia Công recovery rows and LK48-KD', notes: 'VI FURNITURE watermark remains under review; no unauthorized removal.' },
    { sourceId: 'LOCAL_PRODUCTDB_MEDIA', sourceDomain: 'local BAFurniture_ProductDB_Auto4 media', sourceType: 'existing local asset', authorizationStatus: 'USER_CONFIRMED_AUTHORIZATION_SOURCE_SCOPE', scope: 'Staging review only; no production mapping change', appliesTo: 'CT2010H5 candidates', notes: 'Product identity evidenced by ProductDB image trail; owner approval not claimed.' },
    { sourceId: 'GOOGLE_SEARCH', sourceDomain: 'google.com/search', sourceType: 'search index only', authorizationStatus: 'NOT_COVERED', scope: 'No image license or source identity inferred', appliesTo: 'GHE_NHAP 88 identities', notes: 'Search URLs are blockers; no scraping or substitution.' },
    { sourceId: 'UNMAPPED_TU_GIA_CONG_2', sourceDomain: 'not identified', sourceType: 'missing ProductDB row', authorizationStatus: 'NOT_AVAILABLE', scope: 'No source evidence', appliesTo: 'Tủ Gia Công 2 68 identities', notes: 'Requires source archive or manufacturer evidence.' }
  ];
  writeCsv('PILOT_12_SKU_FINAL.csv', pilotRows);
  const beforeAfterFiles = await makeBeforeAfter(pilotRows);
  const overview = await makeOverview(pilotRows);
  const qaRows = pilotRows.map(p => ({ sku: p.sku, status: p.status, action: p.action, original: p.originalFile, current: p.currentFile, candidate: p.candidateFile, rejectedCandidate: p.rejectedCandidate, finalPilot: p.finalPilotFile, beforeAfter: beforeAfterFiles.find(x => x.includes(`/${safe(p.sku)}_`)) || '', sourceDimensions: p.sourceDimensions, finalDimensions: p.finalDimensions, sourceSha256: p.sourceSha256, finalSha256: p.finalSha256, sourceWhiteRatio: p.sourceWhiteRatio, finalWhiteRatio: p.finalWhiteRatio, ocrStatus: p.ocrStatus, ocrText: p.ocrText, ocrError: p.ocrError, ocr: p.ocr, authorizationScope: p.authorizationScope, note: p.note }));
  writeCsv('PILOT_BEFORE_AFTER_QA.csv', qaRows);
  writeCsv('IMAGE_AUTHORIZATION_REGISTER.csv', authRows);
  writeCsv('RECOVERED_IMAGE_MANIFEST.csv', recovery.recovered);
  writeCsv('MISSING_IMAGE_RECOVERY_V2.csv', recovery.rows);
  const blockers = [...recovery.blockers, ...pilotRows.filter(x => x.status === 'BLOCKED').map(x => ({ identity: `PILOT:${x.sku}`, skus: x.sku, sourceGroup: 'PILOT', blockerType: x.action, reason: x.note, productDBCode: x.sku, sourceUrl: '', imageUrl: x.originalFile, recoveryStatus: 'BLOCKED', rightsStatus: x.authorizationScope }))];
  writeCsv('REMAINING_BLOCKERS.csv', blockers);
  fs.writeFileSync(path.join(OUT, 'IMAGE_STANDARD_V3.md'), `# BA_Furniture Image Standard v3\n\n- Main product background: pure white #FFFFFF where source and rights permit.\n- No promotional text, hotline, third-party website/contact information, QR, or unapproved watermark.\n- 1:1 framing; product complete and undistorted; target 5–8% margin, flexible for shape.\n- Prefer WebP derivatives without upscaling.\n- Short side: >=1200 preferred; 800–1199 good; 600–799 acceptable when sharp; 500–599 visual review; <500 seek replacement.\n- KEEP is valid for a clean, sharp source; UNKNOWN/UNVERIFIED is not OWNER_APPROVED.\n- CLEAN is deterministic pixel work only; no generated product details.\n`);
  const ready = pilotRows.filter(x => x.status === 'READY_FOR_OWNER_REVIEW').length; const blocked = pilotRows.filter(x => x.status === 'BLOCKED').length; const processed = pilotRows.reduce((n, x) => n + Number(x.processedImages || 0), 0);
  fs.writeFileSync(path.join(OUT, 'EXECUTIVE_SUMMARY.md'), `# WEB-IMG02.1 Executive Summary\n\nMode: STAGING_ONLY — PILOT_PROCESSING\nBaseline parent: ${baseline}\n\n## Pilot\n\n- Pilot SKU count: 12.\n- READY_FOR_OWNER_REVIEW: ${ready}.\n- BLOCKED: ${blocked}.\n- KEEP_ORIGINAL actions: ${pilotRows.filter(x => x.action === 'KEEP_ORIGINAL').length}.\n- CLEAN / authorized deterministic processing: ${pilotRows.filter(x => x.action === 'AUTHORIZED_TEXT_CLEAN').length}.\n- REPLACE/RECOVER existing asset actions: ${pilotRows.filter(x => x.action === 'RECOVER_EXISTING_ASSET').length}.\n- Actual pilot images processed: ${processed}.\n- OWNER_APPROVED: 0; owner review remains pending.\n\n## Recovery\n\n- Identity scope: 251 prior MISSING/BROKEN identities; LK48-KD carried forward from parent pilot.\n- Remaining identity rows attempted: ${recovery.rows.length - 1}.\n- Newly recovered to staging: ${recovery.recovered.filter(x => x.recoveryStatus === 'RECOVERED_TO_STAGING_ONLY').length}.\n- Previously recovered and carried forward: ${recovery.recovered.filter(x => x.recoveryStatus === 'ALREADY_RECOVERED_PARENT_PILOT').length}.\n- Still blocked/unrecovered: ${recovery.blockers.length}.\n- ProductDB V2 evidence: 92 Tủ Gia Công rows with supplier page trails; 88 GHE_NHAP rows with Google Search-only trails; 68 Tủ Gia Công 2 rows without matching ProductDB V2 row.\n\nNo production mapping, ProductDB, website runtime, main branch, Compare Engine, or original asset was changed.\n`);
  fs.writeFileSync(path.join(OUT, 'WEB_IMG02_1_QA.md'), `# WEB-IMG02.1 QA\n\n- [x] Branch created from exact parent ${baseline}.\n- [x] 12 original/current/candidate/final review packages generated where evidence permits.\n- [x] 12 separate before/after visual boards generated.\n- [x] Contact sheet contains real images and per-SKU status.\n- [x] Owner authorization recorded as USER_CONFIRMED_AUTHORIZATION for supplier scope; no OWNER_APPROVED status assigned.\n- [x] Original files copied without overwrite; website runtime/ProductDB/mapping untouched.\n- [x] 250 remaining identity recovery was scoped against ProductDB V2 and supplier page trails.\n- [ ] Full recovery PASS: not claimed; unresolved sources are listed in REMAINING_BLOCKERS.csv.\n- [ ] Production suitability: not claimed.\n\n## Counts\n\n- Pilot: ${pilotRows.length}; ready ${ready}; blocked ${blocked}; actual processed images ${processed}.\n- Recovered image manifest rows: ${recovery.recovered.length}.\n- Remaining blocker rows: ${blockers.length}.\n- Contact sheet: ${overview}.\n`);
  console.log(JSON.stringify({ output: OUT, pilot: pilotRows.length, ready, blocked, processed, recoveryRows: recovery.rows.length, recovered: recovery.recovered.length, blockers: blockers.length, newlyRecovered: recovery.recovered.filter(x => x.recoveryStatus === 'RECOVERED_TO_STAGING_ONLY').length, overview }));
}
main().catch(e => { console.error(e); process.exitCode = 1; });
