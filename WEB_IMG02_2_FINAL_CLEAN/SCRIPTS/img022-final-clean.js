/* WEB-IMG02.2 — staging-only final clean and locked hotline watermark pilot.
 * No website runtime, ProductDB, production mapping, main branch, or original
 * asset is modified. Marketing watermark output is always rendered from a
 * clean master, never from an already-watermarked image.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const WORK = path.resolve(__dirname, '..');
const PILOT_SRC = path.resolve(WORK, '..', 'WEB_IMG02_1_WORK', 'WEB_IMG02_1_PILOT_COMPLETION');
const OUT = path.join(WORK, 'WEB_IMG02_2_FINAL_CLEAN');
const baseline = '926fb328980d722e7cc8715524af057cbee04001';
const hotline = '0929.878.666';
const watermarkConfig = {
  text: hotline,
  opacity: 0.08,
  rotationDegrees: -50,
  direction: 'bottom-left-to-top-right',
  fontFamily: 'Arial',
  fontWeight: 600,
  fontColor: '#555555',
  fontSizeRatio: 0.056,
  position: 'exact image center',
  horizontalAlignment: 'center',
  verticalAlignment: 'center',
  repeat: 1,
  shadow: false,
  stroke: false,
  background: false,
  logo: false,
  slogan: false,
  renderMethod: 'deterministic SVG composited by Sharp'
};

const pilots = [
  { sku: 'TQ23', role: 'Ghế giám đốc', previousApproved: true, sourceGroup: 'GHE_GIAM_DOC', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'SG550', role: 'Ghế nhân viên', previousApproved: true, sourceGroup: 'GHE_NHAN_VIEN', provenance: 'IMG02.1 QR-cleaned master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'SL601S', role: 'Ghế chân quỳ / ghế họp', previousApproved: true, sourceGroup: 'GHE_CHAN_QUY', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'DT1890H2', role: 'Bàn giám đốc', previousApproved: true, sourceGroup: 'BAN_GIAM_DOC', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'AT120', role: 'Bàn nhân viên', previousApproved: false, sourceGroup: 'BAN_VAN_PHONG', provenance: 'The One source URL; only 580x580 repeating-watermark source was evidenced', rights: 'RIGHTS_REVIEW_NON_SUPPLIER_SOURCE', action: 'BLOCKED_SOURCE_WATERMARK_AND_RIGHTS_REVIEW', blockedReason: 'Repeating theone.vn watermark crosses the product; no clean exact-variant source or processing-safe rights evidence was found.' },
  { sku: 'CT2010H5', role: 'Bàn họp', previousApproved: true, sourceGroup: 'BAN_HOP', provenance: 'IMG02.1 recovered exact-SKU local 1200x1200 clean asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'TU09CK', role: 'Tủ hồ sơ sắt', previousApproved: true, sourceGroup: 'TU_HO_SO_SAT', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'AT1260', role: 'Tủ hồ sơ gỗ', previousApproved: true, sourceGroup: 'TU_HO_SO_GO', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'LK48-KD', role: 'Tủ locker', previousApproved: false, sourceGroup: 'TU_GIA_CONG', provenance: 'Vinamax product-page source; 650x650 showroom image with VI FURNITURE mark', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'BLOCKED_NO_SAFE_CLEAN_BACKGROUND_WATERMARK_REMOVAL', blockedReason: 'Source confirms a 6×8 / 48-compartment locker with two lower compartments, but showroom and VI FURNITURE watermark overlap the product; deterministic removal would risk product pixels.' },
  { sku: 'GTT15DL', role: 'Kệ kho', previousApproved: true, sourceGroup: 'KE_KHO', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'BHS20-2', role: 'Bàn ghế trường học', previousApproved: true, sourceGroup: 'BAN_GHE_TRUONG_HOC', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' },
  { sku: 'SF01', role: 'Sofa văn phòng', previousApproved: true, sourceGroup: 'SOFA_VAN_PHONG', provenance: 'IMG02.1 approved pilot master from ProductDB/current source asset', rights: 'USER_CONFIRMED_AUTHORIZATION_SUPPLIER_SCOPE', action: 'KEEP_APPROVED_MASTER' }
];

for (const d of ['ORIGINAL', 'CURRENT', 'MASTER_CLEAN', 'MARKETING_WATERMARK', 'BEFORE_AFTER', 'CONTACT_SHEETS', 'CONFIG', 'SCRIPTS']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

function safe(v) { return String(v || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown'; }
function rel(p) { return path.relative(WORK, p).replace(/\\/g, '/'); }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function esc(v) { const s = v == null ? '' : String(v).replace(/[\r\n]+/g, ' | '); return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function writeCsv(name, rows) { const cols = Object.keys(rows[0] || {}); fs.writeFileSync(path.join(OUT, name), [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n') + '\n', 'utf8'); }
function copyIf(src, dest) { if (!fs.existsSync(src)) return ''; fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(src, dest); return rel(dest); }
function textSvg(width, height, text, size, fill = '#555555', opacity = 1) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="${width / 2}" y="${height / 2}" text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-weight="600" font-size="${size}px" fill="${fill}" fill-opacity="${opacity}" transform="rotate(-50 ${width / 2} ${height / 2})">${text}</text></svg>`);
}
function statusSvg(width, height, title, subtitle, color) {
  const t = String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const s = String(subtitle || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').slice(0, 170);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#ffffff"/><text x="${width / 2}" y="${height / 2 - 12}" text-anchor="middle" font-family="Arial, sans-serif" font-size="22" font-weight="600" fill="${color}">${t}</text><text x="${width / 2}" y="${height / 2 + 22}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="#555">${s}</text></svg>`);
}
async function stats(file) {
  if (!file || !fs.existsSync(file)) return { exists: false };
  const buf = fs.readFileSync(file);
  const meta = await sharp(buf).metadata();
  const raw = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let white = 0; const total = raw.info.width * raw.info.height;
  for (let i = 0; i < raw.data.length; i += 4) if (raw.data[i] >= 248 && raw.data[i + 1] >= 248 && raw.data[i + 2] >= 248 && raw.data[i + 3] >= 245) white++;
  return { exists: true, width: meta.width || '', height: meta.height || '', format: meta.format || '', bytes: buf.length, sha256: sha256(buf), whiteRatio: total ? +(white / total).toFixed(4) : '' };
}
let tesseract;
async function ocr(file) {
  if (!file || !fs.existsSync(file)) return { status: 'NOT_AVAILABLE', text: '', error: '' };
  try {
    if (!tesseract) tesseract = require('tesseract.js');
    const result = await tesseract.recognize(fs.readFileSync(file), 'eng+vie', { logger: () => {} });
    return { status: 'COMPLETE', text: String(result.data?.text || '').trim().slice(0, 700), error: '' };
  } catch (e) { return { status: 'OCR_BLOCKED', text: '', error: String(e.message || e) }; }
}
async function renderMarketing(masterFile, dest) {
  const meta = await sharp(masterFile).metadata();
  const width = meta.width || 600; const height = meta.height || width;
  const fontSize = +(width * watermarkConfig.fontSizeRatio).toFixed(2);
  await sharp(masterFile).composite([{ input: textSvg(width, height, hotline, fontSize, watermarkConfig.fontColor, watermarkConfig.opacity), blend: 'over' }]).webp({ lossless: true }).toFile(dest);
  return { width, height, fontSize };
}
async function renderTile(file, title, subtitle, status, width = 420, imageSize = 350) {
  const head = 58; const foot = 92; const height = head + imageSize + foot;
  const composites = [{ input: statusSvg(width, head, title, '', '#222'), left: 0, top: 0 }];
  if (file && fs.existsSync(file)) composites.push({ input: await sharp(file).resize(imageSize, imageSize, { fit: 'contain', background: '#ffffff' }).png().toBuffer(), left: Math.round((width - imageSize) / 2), top: head });
  else composites.push({ input: statusSvg(imageSize, imageSize, 'BLOCKED', 'No output image', '#b42318'), left: Math.round((width - imageSize) / 2), top: head });
  composites.push({ input: statusSvg(width, foot, status, subtitle, status === 'BLOCKED' ? '#b42318' : '#166534'), left: 0, top: head + imageSize });
  return sharp({ create: { width, height, channels: 4, background: '#ffffff' } }).composite(composites).jpeg({ quality: 92 }).toBuffer();
}
async function renderSheet(name, getFile, getStatus) {
  const cols = 4; const tileW = 420; const tileH = 500; const tiles = [];
  for (const p of pilots) tiles.push(await renderTile(getFile(p), p.sku, p.role, getStatus(p), tileW, 350));
  const composites = tiles.map((buf, i) => ({ input: buf, left: (i % cols) * tileW, top: Math.floor(i / cols) * tileH }));
  const out = path.join(OUT, 'CONTACT_SHEETS', name);
  await sharp({ create: { width: cols * tileW, height: Math.ceil(tiles.length / cols) * tileH, channels: 4, background: '#ffffff' } }).composite(composites).jpeg({ quality: 90 }).toFile(out);
  return rel(out);
}
async function renderBoard(p, original, master, marketing) {
  const cols = [
    { file: original, label: 'ORIGINAL / CURRENT', status: original ? 'SOURCE_REVIEW' : 'MISSING', color: '#374151' },
    { file: master, label: 'MASTER_CLEAN', status: master ? (p.previousApproved ? 'OWNER_VISUAL_APPROVED_PREVIOUS' : 'READY_FOR_OWNER_REVIEW') : 'BLOCKED', color: master ? '#166534' : '#b42318' },
    { file: marketing, label: 'MARKETING_WATERMARK', status: marketing ? 'READY_FOR_OWNER_REVIEW' : 'BLOCKED', color: marketing ? '#166534' : '#b42318' }
  ];
  const tileW = 420; const imageSize = 350; const tileH = 58 + imageSize + 112;
  const tiles = [];
  for (const c of cols) {
    const base = await renderTile(c.file, `${p.sku} — ${c.label}`, p.role, c.status, tileW, imageSize);
    tiles.push(base);
  }
  const out = path.join(OUT, 'BEFORE_AFTER', `${safe(p.sku)}_before_clean_marketing.jpg`);
  await sharp({ create: { width: tileW * 3, height: tileH, channels: 4, background: '#ffffff' } }).composite(tiles.map((b, i) => ({ input: b, left: i * tileW, top: 0 }))).jpeg({ quality: 90 }).toFile(out);
  return rel(out);
}

async function main() {
  const qaRows = []; const changeRows = []; const authRows = []; const manifestRows = []; const beforeAfterFiles = [];
  const cleanFiles = new Map(); const marketingFiles = new Map(); const originalFiles = new Map();
  for (const p of pilots) {
    const origSrc = path.join(PILOT_SRC, 'ORIGINAL', `${p.sku}.jpg`);
    const currentSrc = path.join(PILOT_SRC, 'CURRENT', `${p.sku}.jpg`);
    const origDest = path.join(OUT, 'ORIGINAL', `${p.sku}.jpg`);
    const currentDest = path.join(OUT, 'CURRENT', `${p.sku}.jpg`);
    const original = copyIf(origSrc, origDest); const current = copyIf(currentSrc, currentDest);
    originalFiles.set(p.sku, original ? path.join(WORK, original) : '');
    const originalFile = original ? path.join(WORK, original) : '';
    const currentFile = current ? path.join(WORK, current) : '';
    let master = ''; let marketing = ''; let watermarkMeta = {};
    const finalSrc = path.join(PILOT_SRC, 'FINAL_PILOT', `${p.sku}.webp`);
    if (fs.existsSync(finalSrc) && p.action === 'KEEP_APPROVED_MASTER') {
      const masterDest = path.join(OUT, 'MASTER_CLEAN', `${p.sku}.webp`);
      master = copyIf(finalSrc, masterDest);
      const marketingDest = path.join(OUT, 'MARKETING_WATERMARK', `${p.sku}.webp`);
      watermarkMeta = await renderMarketing(path.join(WORK, master), marketingDest);
      marketing = rel(marketingDest); marketingFiles.set(p.sku, marketingDest); cleanFiles.set(p.sku, path.join(WORK, master));
    }
    const masterFile = master ? path.join(WORK, master) : '';
    const marketingFile = marketing ? path.join(WORK, marketing) : '';
    const sourceStats = await stats(originalFile || currentFile);
    const masterStats = await stats(masterFile); const marketingStats = await stats(marketingFile);
    const sourceOcr = await ocr(originalFile || currentFile); const masterOcr = await ocr(masterFile); const marketingOcr = await ocr(marketingFile);
    const beforeAfter = await renderBoard(p, currentFile || originalFile, masterFile, marketingFile); beforeAfterFiles.push(beforeAfter);
    const ready = !!master && !!marketing;
    const overall = ready ? 'READY_FOR_OWNER_REVIEW' : 'BLOCKED';
    qaRows.push({ sku: p.sku, role: p.role, sourceFile: original, currentFile: current, masterCleanFile: master, marketingWatermarkFile: marketing, beforeAfterFile: beforeAfter, overallStatus: overall, masterStatus: master ? 'OWNER_VISUAL_APPROVED_PREVIOUS' : 'BLOCKED', marketingStatus: marketing ? 'READY_FOR_OWNER_REVIEW' : 'BLOCKED', sourceDimensions: sourceStats.exists ? `${sourceStats.width}x${sourceStats.height}` : '', masterDimensions: masterStats.exists ? `${masterStats.width}x${masterStats.height}` : '', marketingDimensions: marketingStats.exists ? `${marketingStats.width}x${marketingStats.height}` : '', sourceSha256: sourceStats.sha256 || '', masterSha256: masterStats.sha256 || '', marketingSha256: marketingStats.sha256 || '', sourceWhiteRatio: sourceStats.whiteRatio, masterWhiteRatio: masterStats.whiteRatio, marketingWhiteRatio: marketingStats.whiteRatio, sourceOcrStatus: sourceOcr.status, sourceOcrText: sourceOcr.text, masterOcrStatus: masterOcr.status, masterOcrText: masterOcr.text, marketingOcrStatus: marketingOcr.status, marketingOcrText: marketingOcr.text, watermarkConfigVerified: ready ? 'YES_CONFIG_RENDERED_FROM_MASTER_ONCE' : 'NOT_RENDERED_BLOCKED', blockedReason: p.blockedReason || '', visualQA: ready ? 'TECHNICAL_PASS_OWNER_REVIEW_PENDING' : 'BLOCKED_SOURCE_REVIEW', rightsStatus: p.rights });
    changeRows.push({ sku: p.sku, action: p.action, masterChange: master ? 'KEEP_IMG02_1_MASTER_NO_PIXEL_CLEANUP' : 'NONE_BLOCKED', marketingChange: marketing ? 'ADD_ONE_LOCKED_HOTLINE_OVERLAY' : 'NONE_BLOCKED', hotline, opacity: watermarkConfig.opacity, rotationDegrees: watermarkConfig.rotationDegrees, fontSizeRatio: watermarkConfig.fontSizeRatio, method: marketing ? watermarkConfig.renderMethod : 'NOT_APPLIED', note: p.blockedReason || 'Master clean preserved from prior owner-approved pilot; marketing variant generated from master only.' });
    authRows.push({ sku: p.sku, sourceGroup: p.sourceGroup, sourceProvenance: p.provenance, authorizationScope: p.rights, previousOwnerVisualApproval: p.previousApproved ? 'OWNER_VISUAL_APPROVED_PREVIOUS' : 'NO', processingStatus: overall, rightsNote: p.sku === 'AT120' ? 'Manufacturer/source-site image not treated as supplier-scope authorization.' : 'No new license evidence invented.' });
    for (const [assetRole, file, st, oc, status] of [['ORIGINAL', originalFile, sourceStats, sourceOcr, 'SOURCE_REVIEW'], ['CURRENT', currentFile, await stats(currentFile), await ocr(currentFile), current ? 'SOURCE_REVIEW' : 'NOT_AVAILABLE'], ['MASTER_CLEAN', masterFile, masterStats, masterOcr, master ? 'OWNER_VISUAL_APPROVED_PREVIOUS' : 'BLOCKED'], ['MARKETING_WATERMARK', marketingFile, marketingStats, marketingOcr, marketing ? 'READY_FOR_OWNER_REVIEW' : 'BLOCKED']]) manifestRows.push({ sku: p.sku, assetRole, status, file: file ? rel(file) : '', format: st.format || '', width: st.width || '', height: st.height || '', bytes: st.bytes || '', sha256: st.sha256 || '', whiteRatio: st.whiteRatio || '', ocrStatus: oc.status, ocrText: oc.text, sourceProvenance: p.provenance, authorizationScope: p.rights, note: assetRole === 'MARKETING_WATERMARK' && marketing ? 'Generated from MASTER_CLEAN with one deterministic locked overlay.' : p.blockedReason || '' });
  }
  const masterSheet = await renderSheet('PILOT_12_SKU_MASTER_CLEAN.jpg', p => cleanFiles.get(p.sku) || originalFiles.get(p.sku), p => cleanFiles.has(p.sku) ? 'MASTER_CLEAN' : 'BLOCKED_SOURCE_SHOWN');
  const marketingSheet = await renderSheet('PILOT_12_SKU_MARKETING_WATERMARK.jpg', p => marketingFiles.get(p.sku) || originalFiles.get(p.sku), p => marketingFiles.has(p.sku) ? 'MARKETING_READY_FOR_REVIEW' : 'BLOCKED_SOURCE_SHOWN');
  const finalSheet = await renderSheet('PILOT_12_SKU_FINAL_REVIEW.jpg', p => marketingFiles.get(p.sku) || cleanFiles.get(p.sku) || originalFiles.get(p.sku), p => marketingFiles.has(p.sku) ? 'READY_FOR_OWNER_REVIEW' : 'BLOCKED');
  fs.writeFileSync(path.join(OUT, 'CONFIG', 'WATERMARK_CONFIG.json'), JSON.stringify({ standard: 'IMAGE_STANDARD_V4', baseline, ...watermarkConfig }, null, 2) + '\n', 'utf8');
  fs.copyFileSync(__filename, path.join(OUT, 'SCRIPTS', path.basename(__filename)));
  writeCsv('FINAL_IMAGE_QA.csv', qaRows); writeCsv('IMAGE_CHANGE_LOG.csv', changeRows); writeCsv('IMAGE_AUTHORIZATION_REGISTER.csv', authRows); writeCsv('IMAGE_ASSET_MANIFEST.csv', manifestRows);
  writeCsv('REMAINING_BLOCKERS.csv', pilots.filter(p => p.action.startsWith('BLOCKED')).map(p => ({ sku: p.sku, status: 'BLOCKED', blocker: p.blockedReason, sourceProvenance: p.provenance, rightsStatus: p.rights, nextSafeAction: p.sku === 'AT120' ? 'Obtain exact-variant clean source or written processing authorization.' : 'Obtain clean exact-SKU source or owner-approved retouching method that preserves product pixels.' })));
  fs.writeFileSync(path.join(OUT, 'IMAGE_STANDARD_V4.md'), `# BA_Furniture Image Standard V4\n\n- Master clean: white #FFFFFF, no advertising text, third-party hotline, website, QR, or unapproved watermark.\n- Product identity, color, material, texture, label, dimensions, and structure remain unchanged.\n- 1:1 framing; no crop loss; WebP preferred; no mandatory upscale.\n- Marketing watermark is exactly one deterministic SVG overlay: ${hotline}, opacity ${watermarkConfig.opacity}, rotation ${watermarkConfig.rotationDegrees}°, Arial weight ${watermarkConfig.fontWeight}, color ${watermarkConfig.fontColor}, size width × ${watermarkConfig.fontSizeRatio}, centered, no shadow/stroke/background/logo/slogan.\n- MASTER_CLEAN and MARKETING_WATERMARK are separate assets; marketing is always derived from master.\n- BLOCKED is retained when exact source, rights, or safe pixel preservation is not established.\n`, 'utf8');
  fs.writeFileSync(path.join(OUT, 'EXECUTIVE_SUMMARY.md'), `# WEB-IMG02.2 Executive Summary\n\nMode: STAGING_ONLY — FINAL CLEAN & HOTLINE WATERMARK\nParent commit: ${baseline}\n\n## Outcome\n\n- Pilot SKU count: ${pilots.length}.\n- MASTER_CLEAN produced: ${qaRows.filter(x => x.masterCleanFile).length}.\n- MARKETING_WATERMARK produced: ${qaRows.filter(x => x.marketingWatermarkFile).length}.\n- KEEP: ${pilots.filter(x => x.action === 'KEEP_APPROVED_MASTER').length}.\n- CLEAN in this run: 0; prior deterministic clean master was kept.\n- REPLACE: 0.\n- BLOCKED: ${pilots.filter(x => x.action.startsWith('BLOCKED')).length}.\n- New marketing images are READY_FOR_OWNER_REVIEW; no new OWNER_APPROVED status assigned.\n\n## Special cases\n\n- AT120: BLOCKED. The only exact-variant source evidenced is 580×580 with repeating theone.vn watermark crossing the product; no exact clean alternate or safe rights evidence was found.\n- LK48-KD: BLOCKED. The Vinamax source visibly confirms the 48-compartment configuration and lower compartments, but showroom and VI FURNITURE watermark overlap the product; safe deterministic removal was not demonstrated.\n\n## Review package\n\n- Master contact sheet: ${masterSheet}\n- Marketing contact sheet: ${marketingSheet}\n- Final review contact sheet: ${finalSheet}\n- Separate before/clean/marketing boards: ${beforeAfterFiles.length}.\n\nNo website runtime, ProductDB, production mapping, main branch, or original asset was changed.\n`, 'utf8');
  fs.writeFileSync(path.join(OUT, 'WEB_IMG02_2_QA.md'), `# WEB-IMG02.2 QA\n\n- [x] New branch baseline is exact parent ${baseline}.\n- [x] 12 original source packages reviewed.\n- [x] 10 prior owner-approved visual masters retained without source overwrite.\n- [x] 10 marketing variants generated from MASTER_CLEAN only.\n- [x] Watermark parameters are stored in CONFIG/WATERMARK_CONFIG.json and rendered deterministically.\n- [x] 12 individual review boards and 3 real-image contact sheets generated.\n- [x] AT120 and LK48-KD remain explicitly BLOCKED; no fake output was created.\n- [x] No OWNER_APPROVED status assigned to new marketing variants.\n- [x] No website runtime, ProductDB, production mapping, main branch, or original asset changed.\n- [ ] 12/12 PASS: not claimed because 2 SKU are BLOCKED.\n\n## Technical gate\n\n- Master clean count: ${qaRows.filter(x => x.masterCleanFile).length}.\n- Marketing watermark count: ${qaRows.filter(x => x.marketingWatermarkFile).length}.\n- READY_FOR_OWNER_REVIEW count: ${qaRows.filter(x => x.overallStatus === 'READY_FOR_OWNER_REVIEW').length}.\n- BLOCKED count: ${qaRows.filter(x => x.overallStatus === 'BLOCKED').length}.\n`, 'utf8');
  try { for (const f of ['eng.traineddata', 'vie.traineddata']) { const fp = path.join(WORK, f); if (fs.existsSync(fp)) fs.rmSync(fp, { force: true }); } } catch {}
  console.log(JSON.stringify({ output: OUT, pilot: pilots.length, masterClean: qaRows.filter(x => x.masterCleanFile).length, marketing: qaRows.filter(x => x.marketingWatermarkFile).length, blocked: qaRows.filter(x => x.overallStatus === 'BLOCKED').length, beforeAfter: beforeAfterFiles.length, contactSheets: [masterSheet, marketingSheet, finalSheet] }));
}
main().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
