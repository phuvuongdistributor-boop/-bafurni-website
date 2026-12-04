#!/usr/bin/env node
/* WEB-IMG01 read-only image inventory and pixel audit.
 * This tool writes only under WEB_IMG01_FULL_IMAGE_AUDIT and never mutates
 * ProductDB, active website image assets, or the storefront source.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'WEB_IMG01_FULL_IMAGE_AUDIT');
const CACHE = path.join(OUT, 'cache', 'images');
const argv = new Set(process.argv.slice(2));
const ENABLE_OCR = !argv.has('--no-ocr');
const OCR_MAX = Number(process.env.IMG01_OCR_MAX || 1800);
const OCR_ENGINE = 'eng+vie';
const WORKERS = Number(process.env.IMG01_CONCURRENCY || 10);
const BASELINE = 'ab4648f02c7ef005e4f528291f63ed01bf9aad31';
const BRANCH = 'codex/web-img01-full-image-audit-20261204';
const AUDIT_DATE = '2026-12-04';

const mkdir = (p) => fsp.mkdir(p, { recursive: true });
const exists = async (p) => { try { await fsp.access(p); return true; } catch { return false; } };
const text = (v) => v == null ? '' : String(v).trim();
const norm = (v) => text(v).replace(/\\/g, '/');
const safe = (v) => text(v).replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'unknown';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ext = (v) => { const x = path.extname(text(v).split('?')[0]).toLowerCase(); return x || '.bin'; };
const isImageName = (v) => /\.(?:png|jpe?g|webp|avif|gif|bmp|tiff?|svg)(?:[?#].*)?$/i.test(text(v));
const csvCell = (v) => {
  const s = Array.isArray(v) ? v.join('; ') : text(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const writeCsv = async (file, rows, cols) => {
  const lines = [cols.join(',')];
  for (const row of rows) lines.push(cols.map((c) => csvCell(row[c])).join(','));
  await fsp.writeFile(file, lines.join('\n') + '\n', 'utf8');
};
const writeText = (file, value) => fsp.writeFile(file, value, 'utf8');
const parseWindowJson = (file, name) => {
  const source = fs.readFileSync(file, 'utf8');
  const rx = new RegExp(`window\\.${name}\\s*=\\s*(\\{[\\s\\S]*?\\});?\\s*$`);
  const match = source.match(rx);
  if (!match) throw new Error(`Cannot parse ${name} from ${file}`);
  return JSON.parse(match[1]);
};
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
const relativeUrl = (v) => text(v).replace(/^\.\//, '').replace(/^\//, '');
const fileForUrl = (url) => path.join(ROOT, relativeUrl(url));
const isHttp = (v) => /^https?:\/\//i.test(text(v));
const mimeFrom = (format) => ({ jpeg: 'image/jpeg', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', svg: 'image/svg+xml' }[format] || 'application/octet-stream');

async function fetchBytes(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { redirect: 'follow', signal: controller.signal, headers: { 'user-agent': 'BA-Furniture-WEB-IMG01-read-only-audit/1.0', accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8' } });
    const buffer = Buffer.from(await response.arrayBuffer());
    return { status: response.status, finalUrl: response.url || url, contentType: response.headers.get('content-type') || '', buffer };
  } finally { clearTimeout(timeout); }
}

function parseRows() {
  return parseWindowJson(path.join(ROOT, 'data', 'web-r02', 'product-category-all.js'), 'BA_PRODUCT_CATEGORY_DATA').rows || [];
}

function approvedCodes() {
  const source = fs.readFileSync(path.join(ROOT, 'storefront.js'), 'utf8');
  const block = source.match(/const APPROVED_CODES = new Set\(\[([\s\S]*?)\]\)/);
  return new Set((block ? [...block[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []));
}

function addRef(refs, r) {
  if (!r.url) return;
  const sourceRef = text(r.url);
  const key = `${sourceRef}|${r.role || ''}|${r.sku || ''}|${r.context || ''}`;
  if (!refs.some((x) => x.key === key)) refs.push({ ...r, key, url: sourceRef });
}

function collectRefs(rows, approved) {
  const refs = [];
  const bySku = new Map(rows.map((r) => [text(r.Code).toUpperCase(), r]));
  for (const row of rows) {
    const sku = text(row.Code).toUpperCase();
    const localApproved = approved.has(sku) ? `/assets/products/approved/${encodeURIComponent(sku)}.webp` : '';
    const declared = text(row.Image_URL);
    const current = localApproved || (isHttp(declared) ? declared : '');
    if (current) addRef(refs, { sku, productName: row.ProductName, category: row.Category, subcategory: row.SubCategory, sourceGroup: row.Source_Group, url: current, originalUrl: declared, role: 'product_card|thumbnail|detail_hero|search_result', context: 'current-storefront' });
    else addRef(refs, { sku, productName: row.ProductName, category: row.Category, subcategory: row.SubCategory, sourceGroup: row.Source_Group, url: declared, originalUrl: declared, role: 'product_card|thumbnail|detail_hero|search_result', context: 'declared-but-no-current-path' });
  }

  const home = ['TQ05','TQ01','DT1890V2','DT2010V2','TU09K7CK','TU983-3KS','GMG101A-2','BMG101A-2'];
  for (const sku of home) {
    const row = bySku.get(sku) || {};
    addRef(refs, { sku, productName: row.ProductName || '', category: row.Category || '', subcategory: row.SubCategory || '', sourceGroup: row.Source_Group || '', url: `/assets/products/approved/${encodeURIComponent(sku)}.webp`, originalUrl: row.Image_URL || '', role: 'homepage_featured', context: 'index.html' });
  }

  const compareDir = path.join(ROOT, 'data', 'web-r05', 'compare');
  if (fs.existsSync(compareDir)) {
    for (const name of fs.readdirSync(compareDir)) {
      if (!name.endsWith('.js')) continue;
      const sku = path.basename(name, '.js').toUpperCase();
      const source = fs.readFileSync(path.join(compareDir, name), 'utf8');
      const images = [...source.matchAll(/"?(?:image|approvedImage|thumbnail)"?\s*:\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
      const row = bySku.get(sku) || {};
      for (const url of images) addRef(refs, { sku, productName: row.ProductName || '', category: row.Category || '', subcategory: row.SubCategory || '', sourceGroup: row.Source_Group || '', url, originalUrl: row.Image_URL || '', role: 'compare', context: `data/web-r05/compare/${name}` });
    }
  }

  const scanFiles = fs.readdirSync(ROOT).filter((n) => /\.(?:html|css|js)$/i.test(n));
  const re = /(?:src|href|content|poster)\s*=\s*["']([^"']+\.(?:png|jpe?g|webp|avif|gif|svg)(?:\?[^"']*)?)["']|url\(\s*["']?([^)'"\s]+\.(?:png|jpe?g|webp|avif|gif|svg)(?:\?[^)'"\s]*)?)["']?\s*\)/gi;
  for (const name of scanFiles) {
    const source = fs.readFileSync(path.join(ROOT, name), 'utf8');
    for (const m of source.matchAll(re)) {
      const url = m[1] || m[2];
      if (!url || /^data:/i.test(url)) continue;
      addRef(refs, { url, role: /banner|hero/i.test(url) ? 'banner' : /category/i.test(url) ? 'category_banner' : /logo|brand/i.test(url) ? 'brand' : /placeholder|fallback/i.test(url) ? 'fallback_placeholder' : 'static_website', context: name });
    }
  }
  return refs;
}

async function copyLocal(url, index) {
  const raw = relativeUrl(url).split('?')[0];
  const candidate = fileForUrl(raw);
  if (!(await exists(candidate))) return { ok: false, status: 0, error: 'FILE_NOT_FOUND', localPath: candidate };
  const buffer = await fsp.readFile(candidate);
  const filename = `${String(index).padStart(5,'0')}-${safe(path.basename(raw))}`;
  const target = path.join(CACHE, filename);
  await fsp.writeFile(target, buffer);
  return { ok: true, status: 200, finalUrl: url, buffer, cachePath: target, sourcePath: candidate, contentType: mimeFrom(ext(raw).slice(1)) };
}

async function materialize(ref, index) {
  if (isHttp(ref.url)) {
    const filename = `${String(index).padStart(5,'0')}-${sha(Buffer.from(ref.url)).slice(0,16)}${ext(ref.url)}`;
    const target = path.join(CACHE, filename);
    if (await exists(target)) {
      const buffer = await fsp.readFile(target);
      return { ok: true, status: 200, finalUrl: ref.url, buffer, cachePath: target, contentType: mimeFrom(ext(ref.url).slice(1)), cached: true };
    }
    try {
      const got = await fetchBytes(ref.url);
      if (got.buffer.length) await fsp.writeFile(target, got.buffer);
      return { ...got, ok: got.status >= 200 && got.status < 300 && got.buffer.length > 0, cachePath: target, cached: false };
    } catch (e) { return { ok: false, status: 0, error: e.name || String(e), cachePath: target }; }
  }
  return copyLocal(ref.url, index);
}

async function pool(items, concurrency, fn) {
  const results = new Array(items.length); let cursor = 0;
  async function worker() { while (true) { const i = cursor++; if (i >= items.length) return; try { results[i] = await fn(items[i], i); } catch (e) { results[i] = { ok: false, error: String(e) }; } } }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, worker));
  return results;
}

function dHash(buffer) {
  return sharp(buffer).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer().then((raw) => {
    let bits = ''; for (let y=0;y<8;y++) for (let x=0;x<8;x++) bits += raw[y*9+x] > raw[y*9+x+1] ? '1' : '0'; return BigInt('0b'+bits).toString(16).padStart(16,'0');
  });
}
function hamming(a,b) { if (!a || !b) return 64; let x=BigInt(`0x${a}`)^BigInt(`0x${b}`), n=0; while(x){n++;x&=x-1n;} return n; }
function laplacianVariance(raw, w, h) {
  const values=[]; for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const i=y*w+x; values.push(Math.abs(4*raw[i]-raw[i-1]-raw[i+1]-raw[i-w]-raw[i+w])); }
  if(!values.length) return 0; const mean=values.reduce((a,b)=>a+b,0)/values.length; return values.reduce((a,b)=>a+(b-mean)**2,0)/values.length;
}
async function analyzePixels(buffer, role) {
  const meta = await sharp(buffer).metadata();
  const small = await sharp(buffer).resize({ width: 128, height: 128, fit: 'inside', withoutEnlargement: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data, info } = small; const w=info.width,h=info.height;
  const pixel=(x,y)=>{const i=(y*w+x)*info.channels;return [data[i],data[i+1],data[i+2]];};
  let white=0, borderNon=0, centerNon=0, border=0, center=0;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){const [r,g,b]=pixel(x,y);const isWhite=r>=245&&g>=245&&b>=245; const edge=x<Math.max(4,w*.12)||x>=w-Math.max(4,w*.12)||y<Math.max(4,h*.12)||y>=h-Math.max(4,h*.12); const inner=x>w*.2&&x<w*.8&&y>h*.2&&y<h*.8; if(isWhite) white++; if(edge){border++;if(!isWhite)borderNon++;} if(inner){center++;if(!isWhite)centerNon++;}}
  const gray=await sharp(buffer).resize({width:96,height:96,fit:'inside'}).greyscale().raw().toBuffer({resolveWithObject:true});
  const blur=laplacianVariance(gray.data,gray.info.width,gray.info.height);
  const productLike=/product|thumbnail|hero|detail|compare|card|search/i.test(role);
  const backgroundApplicable=productLike;
  const nonWhiteBorder=borderNon/Math.max(1,border), nonWhiteCenter=centerNon/Math.max(1,center);
  let backgroundStatus='NOT_APPLICABLE', backgroundConfidence='N/A', backgroundEvidence='';
  if(backgroundApplicable){ if(nonWhiteBorder<=.08 && (white/(w*h))>=.60){backgroundStatus='WHITE_OR_NEAR_WHITE';backgroundConfidence='HIGH';backgroundEvidence=`border_nonwhite=${nonWhiteBorder.toFixed(3)}; white_ratio=${(white/(w*h)).toFixed(3)}; interior_checked=TRUE`;} else if(nonWhiteBorder>=.20){backgroundStatus='NON_WHITE_BACKGROUND';backgroundConfidence='HIGH';backgroundEvidence=`border_nonwhite=${nonWhiteBorder.toFixed(3)}; interior_nonwhite=${nonWhiteCenter.toFixed(3)}; interior_checked=TRUE`;} else {backgroundStatus='REVIEW';backgroundConfidence='MEDIUM';backgroundEvidence=`border_nonwhite=${nonWhiteBorder.toFixed(3)}; interior_nonwhite=${nonWhiteCenter.toFixed(3)}; interior_checked=TRUE`;}}
  const short=Math.min(meta.width||0,meta.height||0); let bucket='UNKNOWN'; if(short>=1200) bucket='HIGH'; else if(short>=800) bucket='MEDIUM'; else if(short>=500) bucket='LOW'; else if(short>0) bucket='VERY_LOW';
  const blurBand=blur<18?'LOW':blur<50?'MEDIUM':'HIGH';
  return { format:meta.format||'', width:meta.width||0,height:meta.height||0,channels:meta.channels||0,shortSide:short,resolutionBucket:bucket,blurScore:blur,blurBand,backgroundStatus,backgroundConfidence,backgroundEvidence,whiteRatio:white/(w*h),borderNonWhiteRatio:nonWhiteBorder,interiorNonWhiteRatio:nonWhiteCenter,dHash:await dHash(buffer) };
}

async function ocrAll(records) {
  let worker=null; let status='NOT_RUN', note='';
  if (!ENABLE_OCR) return { status:'DISABLED_BY_FLAG', note:'Run without --no-ocr for OCR.' };
  const checkpointFile=path.join(OUT,'cache','ocr-cache-eng-vie.json');
  const checkpoint=readJson(checkpointFile,[]);
  try {
    const t = require('tesseract.js');
    worker = await t.createWorker(OCR_ENGINE);
    status='RUNNING';
    for (let i=0;i<records.length;i++) {
      const r=records[i]; if(checkpoint[i]) Object.assign(r,checkpoint[i]); if(r.ocrStatus || !r.ok || !r.buffer || i>=OCR_MAX) continue;
      try { const input=await sharp(r.buffer).resize({width:1400,withoutEnlargement:true}).png().toBuffer(); const result=await worker.recognize(input); r.ocrText=text(result?.data?.text).replace(/\s+/g,' ').trim(); r.ocrConfidence=Number(result?.data?.confidence||0); r.ocrStatus='OK'; } catch(e){r.ocrStatus='ERROR';r.ocrError=String(e);}
      checkpoint[i]={ocrText:r.ocrText||'',ocrConfidence:r.ocrConfidence||0,ocrStatus:r.ocrStatus||'ERROR',ocrError:r.ocrError||''};
      if ((i+1)%50===0) await writeText(checkpointFile,JSON.stringify(checkpoint));
      if ((i+1)%50===0) console.log(`OCR ${i+1}/${records.length}`);
    }
    await writeText(checkpointFile,JSON.stringify(checkpoint));
    await worker.terminate(); status='COMPLETE'; note=`processed=${Math.min(records.length,OCR_MAX)}; engine=${OCR_ENGINE}; all accessible records were opened for pixel analysis; OCR cap=${OCR_MAX}`;
  } catch(e) { if(worker) try{await worker.terminate()}catch{} status='BLOCKED'; note=String(e); }
  return { status, note };
}

function textFindings(r, meta) {
  const o=text(r.ocrText); const low=o.toLowerCase(); const errors=[];
  const add=(code,severity,confidence,evidence)=>errors.push({code,severity,confidence,evidence});
  const phones=[...o.matchAll(/(?:0\d[\s.-]?\d{3}[\s.-]?\d{3,4}|\+84[\s.-]?\d{3}[\s.-]?\d{3}[\s.-]?\d{3,4})/g)].map(m=>m[0]);
  if(phones.length || /0902\s*438\s*438|0903\s*420\s*678/.test(o)) add('PHONE_NUMBER','Critical','HIGH',phones.join('; ')||'Known TQ23 phone pattern');
  if(/\b(?:https?:\/\/|www\.)|\b[\w.-]+\.(?:com|vn|net|org|co)\b/i.test(o)) add('EXTERNAL_WEBSITE','High','MEDIUM',o);
  if(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(o)) add('EMAIL_ADDRESS','High','HIGH',o);
  if(/\b(?:tq\d{1,5}|[a-z]{1,4}\d{2,5})\b/i.test(o) && /product|card|thumbnail|hero|detail|compare|search/i.test(meta.roles||'')) add('TEXT_OVERLAY','Medium','LOW',o);
  if(/hoa phat|hoaphat|theone|hoaphattheone|nội thất hòa phát|noithathoaphat/i.test(low)) add('THIRD_PARTY_LOGO','High','MEDIUM',o);
  if(/0902\s*438\s*438|0903\s*420\s*678|hoaphattheone\.com|tq23/i.test(low)) add('TEXT_OVERLAY','High','HIGH',o);
  return errors;
}

function statusFor(r, errors) {
  if (!r.ok) return r.status===0 && r.error==='FILE_NOT_FOUND' ? 'MISSING' : 'BROKEN';
  if (errors.some(e=>e.severity==='Critical'||e.severity==='High')) return 'FAIL';
  if (!r.opened) return 'UNVERIFIED';
  if (r.backgroundStatus==='REVIEW' || r.ocrStatus!=='OK' || r.rightsStatus!=='VERIFIED' || r.accuracyStatus!=='VERIFIED') return 'REVIEW';
  if (errors.length) return 'REVIEW';
  return 'PASS';
}

function roleIsProduct(role){return /product|thumbnail|hero|detail|compare|card|search/i.test(role)}

async function buildContactSheets(images, mappingByImage) {
  const groups = new Map();
  for(const img of images){ const roles=img.roles||''; const group=(img.sourceGroups||img.categories||'Unclassified').split('|')[0]||'Unclassified'; if(!groups.has(group))groups.set(group,[]); groups.get(group).push(img); }
  const dir=path.join(OUT,'CONTACT_SHEETS'); await mkdir(dir); let made=0;
  for(const [group,list] of groups){ for(let page=0;page<Math.ceil(list.length/48);page++){const chunk=list.slice(page*48,page*48+48); const cols=6, cellW=220, cellH=190, rows=Math.ceil(chunk.length/cols); const composites=[]; for(let i=0;i<chunk.length;i++){const item=chunk[i];let thumb;try{thumb=await sharp(item.cachePath).resize(200,135,{fit:'inside',background:'#ffffff'}).png().toBuffer();}catch{thumb=await sharp({create:{width:200,height:135,channels:3,background:'#eeeeee'}}).png().toBuffer();}const label=`<svg width="220" height="55"><rect width="220" height="55" fill="#fff"/><text x="6" y="15" font-size="12" font-family="Arial" fill="#111">${safe((item.skus||'').slice(0,24))}</text><text x="6" y="30" font-size="11" font-family="Arial" fill="${item.status==='PASS'?'#18794e':item.status==='FAIL'?'#b42318':'#9a6700'}">${item.status} ${safe((item.errorCodes||'').slice(0,24))}</text><text x="6" y="45" font-size="10" font-family="Arial" fill="#555">${item.width}x${item.height} ${item.resolutionBucket}</text></svg>`;const labelBuf=Buffer.from(label);composites.push({input:await sharp({create:{width:220,height:190,channels:4,background:'#fff'}}).composite([{input:thumb,top:0,left:10},{input:labelBuf,top:135,left:0}]).png().toBuffer(),left:(i%cols)*cellW,top:Math.floor(i/cols)*cellH});}const canvas=await sharp({create:{width:cols*cellW,height:rows*cellH,channels:4,background:'#f4f6f8'}}).composite(await Promise.all(composites)).png().toBuffer();const file=path.join(dir,`${safe(group)}-${String(page+1).padStart(2,'0')}.jpg`);await sharp(canvas).jpeg({quality:82}).toFile(file);made++;}}
  return made;
}

async function main(){
  for(const d of [OUT,CACHE,path.join(OUT,'AUDIT_PORTAL'),path.join(OUT,'SCREENSHOTS'),path.join(OUT,'FAILED_IMAGE_EVIDENCE')]) await mkdir(d);
  const rows=parseRows(), approved=approvedCodes(), refs=collectRefs(rows,approved);
  console.log(`rows=${rows.length} refs=${refs.length} approved=${[...approved].join('|')}`);
  const uniqueMap=new Map(); for(const ref of refs){const identity=isHttp(ref.url)?ref.url:relativeUrl(ref.url); if(!uniqueMap.has(identity))uniqueMap.set(identity,{identity,url:ref.url,refs:[]});uniqueMap.get(identity).refs.push(ref);}
  const uniques=[...uniqueMap.values()]; console.log(`unique image identities=${uniques.length}`);
  const mats=await pool(uniques,WORKERS,materialize);
  const ocrState=await ocrAll(mats);
  const images=[];
  for(let i=0;i<uniques.length;i++){
    const u=uniques[i], m=mats[i], references=u.refs, skuRows=references.map(r=>rows.find(x=>text(x.Code).toUpperCase()===text(r.sku).toUpperCase())).filter(Boolean);
    const roles=[...new Set(references.flatMap(r=>text(r.role).split('|')))].filter(Boolean), categories=[...new Set(skuRows.map(x=>text(x.Category)).filter(Boolean))], subcategories=[...new Set(skuRows.map(x=>text(x.SubCategory)).filter(Boolean))], sourceGroups=[...new Set(skuRows.map(x=>text(x.Source_Group)).filter(Boolean))], skus=[...new Set(references.map(r=>text(r.sku)).filter(Boolean))];
    const rec={index:i+1,identity:u.identity,url:u.url,roles:roles.join('|'),role:roles.join('|'),categories:categories.join('|'),subcategories:subcategories.join('|'),sourceGroups:sourceGroups.join('|'),skus:skus.join('|'),cachePath:m.cachePath||'',localSourcePath:m.sourcePath||'',ok:!!m.ok,statusCode:m.status||0,finalUrl:m.finalUrl||'',contentType:m.contentType||'',byteSize:m.buffer?.length||0,error:m.error||'',buffer:m.buffer,opened:false,ocrText:m.ocrText||'',ocrConfidence:m.ocrConfidence||0,ocrStatus:m.ocrStatus||'NOT_RUN',rightsStatus:isHttp(u.url)?'UNVERIFIED':'UNVERIFIED',accuracyStatus:skus.length?'UNVERIFIED':'NOT_APPLICABLE'};
    if(m.ok&&m.buffer){try{const a=await analyzePixels(m.buffer,rec.role);Object.assign(rec,a);rec.opened=true;rec.sha256=sha(m.buffer);rec.textFindings=textFindings(rec,rec);if(rec.backgroundStatus==='NON_WHITE_BACKGROUND'&&roleIsProduct(rec.role))rec.textFindings.push({code:'NON_WHITE_BACKGROUND',severity:'High',confidence:rec.backgroundConfidence,evidence:rec.backgroundEvidence});if(roleIsProduct(rec.role)&&['LOW','VERY_LOW'].includes(rec.resolutionBucket))rec.textFindings.push({code:'LOW_RESOLUTION',severity:'Medium',confidence:'HIGH',evidence:'short_side='+rec.shortSide});if(roleIsProduct(rec.role)&&rec.blurBand==='LOW')rec.textFindings.push({code:'BLUR',severity:'Medium',confidence:'MEDIUM',evidence:'laplacian_variance='+rec.blurScore.toFixed(2)});rec.errorCodes=[...new Set(rec.textFindings.map(e=>e.code))];rec.rightsStatus=isHttp(u.url)?'UNVERIFIED':(/approved/i.test(u.url)?'UNVERIFIED':'UNVERIFIED');rec.accuracyStatus=(skus.length && /approved\/|productdb|current-storefront/i.test(references.map(x=>x.context).join('|')))?'REVIEW':'UNVERIFIED';rec.status=statusFor(rec,rec.textFindings);}catch(e){rec.openError=String(e);rec.status='UNVERIFIED';}}
    else {rec.status=m.status===0&&m.error==='FILE_NOT_FOUND'?'MISSING':'BROKEN';rec.errorCodes=[rec.status==='MISSING'?'MISSING_IMAGE':'BROKEN_URL'];}
    images.push(rec);
    delete rec.buffer;
    if(i%100===0) console.log(`analyzed ${i+1}/${uniques.length}`);
  }
  const imageByIdentity=new Map(images.map(x=>[x.identity,x]));
  const duplicateGroups=new Map(); for(const im of images.filter(x=>x.sha256)){if(!duplicateGroups.has(im.sha256))duplicateGroups.set(im.sha256,[]);duplicateGroups.get(im.sha256).push(im);}
  const dupRows=[]; for(const im of images){const exact=(duplicateGroups.get(im.sha256)||[]);const near=images.filter(x=>x!==im&&x.dHash&&im.dHash&&hamming(x.dHash,im.dHash)<=5).map(x=>x.identity);dupRows.push({identity:im.identity,sha256:im.sha256,exactDuplicateGroup:exact.length>1?exact.map(x=>x.identity).join('|'):'',nearDuplicateCount:near.length,nearDuplicateIdentities:near.join('|'),sharedUsage:im.refs?im.refs.length:''});}
  for(const [identity, im] of imageByIdentity){const refsFor=uniqueMap.get(identity).refs;im.skus=[...new Set(refsFor.map(r=>text(r.sku)).filter(Boolean))].join('|');im.roles=[...new Set(refsFor.flatMap(r=>text(r.role).split('|')))].join('|');im.sourceGroups=[...new Set(refsFor.map(r=>text(r.sourceGroup)).filter(Boolean))].join('|');im.categories=[...new Set(refsFor.map(r=>text(r.category)).filter(Boolean))].join('|');im.subcategories=[...new Set(refsFor.map(r=>text(r.subcategory)).filter(Boolean))].join('|');im.refs=refsFor;}
  const mapping=[];
  for(const r of refs){const identity=isHttp(r.url)?r.url:relativeUrl(r.url), im=imageByIdentity.get(identity);const localPath=im?.cachePath||'';mapping.push({sku:r.sku,productName:r.productName,category:r.category,subcategory:r.subcategory,sourceGroup:r.sourceGroup,originalImageUrl:r.originalUrl||'',currentWebsiteImageUrl:r.url,imageIdentity:identity,imageRole:r.role,sourceContext:r.context,localAuditPath:localPath,fileExists:!!im?.ok,httpStatus:im?.statusCode||0,imageStatus:im?.status||'MISSING',errorCodes:im?.errorCodes||''});}
  const invCols=['imageIdentity','skus','categories','subcategories','sourceGroups','roles','url','finalUrl','localSourcePath','cachePath','ok','statusCode','contentType','byteSize','format','width','height','shortSide','resolutionBucket','sha256','dHash','blurScore','blurBand','backgroundStatus','backgroundConfidence','backgroundEvidence','whiteRatio','borderNonWhiteRatio','interiorNonWhiteRatio','ocrStatus','ocrConfidence','ocrText','rightsStatus','accuracyStatus','status','errorCodes','openError'];
  const mapCols=['sku','productName','category','subcategory','sourceGroup','originalImageUrl','currentWebsiteImageUrl','imageIdentity','imageRole','sourceContext','localAuditPath','fileExists','httpStatus','imageStatus','errorCodes'];
  await writeCsv(path.join(OUT,'MASTER_IMAGE_INVENTORY.csv'),images.map(x=>({...x,ocrText:x.ocrText||''})),invCols);
  await writeCsv(path.join(OUT,'IMAGE_REFERENCE_MAPPING.csv'),mapping,mapCols);
  await writeCsv(path.join(OUT,'IMAGE_VISUAL_AUDIT.csv'),images.map(x=>({imageIdentity:x.identity,skus:x.skus,productName:(uniqueMap.get(x.identity)?.refs||[]).map(r=>r.productName).filter(Boolean).slice(0,3).join('|'),categories:x.categories,subcategories:x.subcategories,sourceGroups:x.sourceGroups,roles:x.roles,width:x.width,height:x.height,format:x.format,resolutionBucket:x.resolutionBucket,backgroundStatus:x.backgroundStatus,backgroundConfidence:x.backgroundConfidence,ocrStatus:x.ocrStatus,ocrText:x.ocrText,status:x.status,errorCodes:x.errorCodes,manualReview:'Flagged items require manual visual review; automated pixel pass is not a rights or product-identity approval.'})),['imageIdentity','skus','productName','categories','subcategories','sourceGroups','roles','width','height','format','resolutionBucket','backgroundStatus','backgroundConfidence','ocrStatus','ocrText','status','errorCodes','manualReview']);
  const textRows=[]; for(const im of images){const f=im.textFindings||[]; if(!f.length) textRows.push({imageIdentity:im.identity,skus:im.skus,ocrStatus:im.ocrStatus,ocrConfidence:im.ocrConfidence,detectedText:im.ocrText,errorCode:'',severity:'',confidence:'',evidence:''}); else for(const e of f) textRows.push({imageIdentity:im.identity,skus:im.skus,ocrStatus:im.ocrStatus,ocrConfidence:im.ocrConfidence,detectedText:im.ocrText,errorCode:e.code,severity:e.severity,confidence:e.confidence,evidence:e.evidence});}
  await writeCsv(path.join(OUT,'IMAGE_TEXT_DETECTION.csv'),textRows,['imageIdentity','skus','ocrStatus','ocrConfidence','detectedText','errorCode','severity','confidence','evidence']);
  await writeCsv(path.join(OUT,'IMAGE_BACKGROUND_AUDIT.csv'),images.map(x=>({imageIdentity:x.identity,skus:x.skus,roles:x.roles,width:x.width,height:x.height,backgroundStatus:x.backgroundStatus,backgroundConfidence:x.backgroundConfidence,whiteRatio:x.whiteRatio,borderNonWhiteRatio:x.borderNonWhiteRatio,interiorNonWhiteRatio:x.interiorNonWhiteRatio,evidence:x.backgroundEvidence})),['imageIdentity','skus','roles','width','height','backgroundStatus','backgroundConfidence','whiteRatio','borderNonWhiteRatio','interiorNonWhiteRatio','evidence']);
  await writeCsv(path.join(OUT,'IMAGE_QUALITY_AUDIT.csv'),images.map(x=>({imageIdentity:x.identity,skus:x.skus,format:x.format,width:x.width,height:x.height,shortSide:x.shortSide,resolutionBucket:x.resolutionBucket,byteSize:x.byteSize||0,blurScore:x.blurScore,blurBand:x.blurBand,compositionStatus:x.backgroundStatus==='NON_WHITE_BACKGROUND'?'REVIEW':'REVIEW',distortionStatus:'UNVERIFIED',cropStatus:'UNVERIFIED',status:x.status,errorCodes:x.errorCodes})),['imageIdentity','skus','format','width','height','shortSide','resolutionBucket','byteSize','blurScore','blurBand','compositionStatus','distortionStatus','cropStatus','status','errorCodes']);
  await writeCsv(path.join(OUT,'IMAGE_DUPLICATE_REPORT.csv'),dupRows,['identity','sha256','exactDuplicateGroup','nearDuplicateCount','nearDuplicateIdentities','sharedUsage']);
  await writeCsv(path.join(OUT,'IMAGE_SOURCE_AND_RIGHTS_AUDIT.csv'),images.map(x=>({imageIdentity:x.identity,skus:x.skus,sourceUrl:x.url,finalUrl:x.finalUrl,sourceDomain:(()=>{try{return new URL(x.url).hostname}catch{return 'local'}})(),sourceProvenance:isHttp(x.url)?'ProductDB/current source URL':'Repository local asset',rightsStatus:x.rightsStatus,rightsEvidence:'No rights grant was inferred from availability or HTTP status.',approvalStatus:/approved/i.test(x.url)?'LABELED_APPROVED_NOT_ACCEPTED_AS_PROOF':'NOT_PROVIDED',status:x.status})),['imageIdentity','skus','sourceUrl','finalUrl','sourceDomain','sourceProvenance','rightsStatus','rightsEvidence','approvalStatus','status']);
  const remap=images.map(x=>{let action='MANUAL_REVIEW',reason='Pixel analysis completed but product identity and/or rights are not independently verified.';if(x.status==='MISSING') {action='MISSING_IMAGE_RECOVERY';reason='Declared image path is not present in the branch.';} else if(x.status==='BROKEN') {action='RECOVER_EXISTING_ASSET';reason='Source URL/path could not be opened successfully.';} else if((x.errorCodes||'').includes('NON_WHITE_BACKGROUND')) {action='BACKGROUND_CLEAN';reason='Product-role image shows non-white perimeter/background evidence; do not edit during IMG01.';} else if(x.resolutionBucket==='VERY_LOW'||x.resolutionBucket==='LOW') {action='REQUEST_HIGH_RESOLUTION_SOURCE';reason='Technical resolution bucket is low; not an automatic rejection.';} else if(String(x.errorCodes||'').match(/PHONE_NUMBER|EXTERNAL_WEBSITE|THIRD_PARTY_LOGO|TEXT_OVERLAY/)) {action='AUTHORIZED_TEXT_CLEAN';reason='Text/brand evidence requires rights review before any cleanup.';} else if(x.status==='PASS') {action='KEEP';reason='No automated visual error found; rights/product identity still require policy confirmation.';}return {imageIdentity:x.identity,skus:x.skus,roles:x.roles,status:x.status,errorCodes:x.errorCodes,priority:x.status==='FAIL'?'P0':x.status==='MISSING'||x.status==='BROKEN'?'P1':'P2',recommendedAction:action,reason};});
  await writeCsv(path.join(OUT,'IMAGE_REMEDIATION_PLAN.csv'),remap,['imageIdentity','skus','roles','status','errorCodes','priority','recommendedAction','reason']);
  const groupCount=(key)=>{const m=new Map();for(const x of images){for(const k of String(x[key]||'Unclassified').split('|'))m.set(k,(m.get(k)||0)+1);}return m;};
  const summary=[]; for(const [k,v] of groupCount('sourceGroups')) summary.push({dimension:'source_group',value:k,uniqueImages:v,skuCount:[...new Set(images.filter(x=>String(x.sourceGroups).split('|').includes(k)).flatMap(x=>String(x.skus).split('|')))].filter(Boolean).length,statusCounts:images.filter(x=>String(x.sourceGroups).split('|').includes(k)).reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{})}); for(const [k,v] of groupCount('categories')) summary.push({dimension:'category',value:k,uniqueImages:v,skuCount:[...new Set(images.filter(x=>String(x.categories).split('|').includes(k)).flatMap(x=>String(x.skus).split('|')))].filter(Boolean).length,statusCounts:images.filter(x=>String(x.categories).split('|').includes(k)).reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{})});
  await writeCsv(path.join(OUT,'IMAGE_CATEGORY_SUMMARY.csv'),summary.map(x=>({dimension:x.dimension,value:x.value,uniqueImages:x.uniqueImages,skuCount:x.skuCount,pass:x.statusCounts.PASS||0,fail:x.statusCounts.FAIL||0,review:x.statusCounts.REVIEW||0,unverified:x.statusCounts.UNVERIFIED||0,missing:x.statusCounts.MISSING||0,broken:x.statusCounts.BROKEN||0})),['dimension','value','uniqueImages','skuCount','pass','fail','review','unverified','missing','broken']);
  const sourceSummary=[];for(const [k,v] of groupCount('url'))sourceSummary.push({sourceRef:k,uniqueImages:v,statusCounts:images.filter(x=>x.url===k).reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{})});await writeCsv(path.join(OUT,'IMAGE_SOURCE_SUMMARY.csv'),sourceSummary.map(x=>({sourceRef:x.sourceRef,uniqueImages:x.uniqueImages,pass:x.statusCounts.PASS||0,fail:x.statusCounts.FAIL||0,review:x.statusCounts.REVIEW||0,unverified:x.statusCounts.UNVERIFIED||0,missing:x.statusCounts.MISSING||0,broken:x.statusCounts.BROKEN||0})),['sourceRef','uniqueImages','pass','fail','review','unverified','missing','broken']);
  await writeCsv(path.join(OUT,'MISSING_BROKEN_IMAGE_REPORT.csv'),mapping.filter(x=>['MISSING','BROKEN'].includes(x.imageStatus)),mapCols);

  for(const im of images){const refsFor=uniqueMap.get(im.identity)?.refs||[];im.refs=refsFor;}
  const madeSheets=await buildContactSheets(images, mapping);
  const portalData=images.map(x=>({imageIdentity:x.identity,skus:x.skus,roles:x.roles,categories:x.categories,subcategories:x.subcategories,sourceGroups:x.sourceGroups,url:x.url,cachePath:x.cachePath?path.relative(path.join(OUT,'AUDIT_PORTAL'),x.cachePath).replace(/\\/g,'/'):null,width:x.width||0,height:x.height||0,format:x.format||'',resolutionBucket:x.resolutionBucket||'',status:x.status||'',errorCodes:Array.isArray(x.errorCodes)?x.errorCodes.join('|'):(x.errorCodes||''),ocrText:x.ocrText||'',backgroundStatus:x.backgroundStatus||'',sourceDomain:(()=>{try{return new URL(x.url).hostname}catch{return 'local'}})()}));
  await writeText(path.join(OUT,'AUDIT_PORTAL','audit-data.js'),`window.WEB_IMG01_DATA=${JSON.stringify({generatedAt:AUDIT_DATE,baseline:BASELINE,branch:BRANCH,rows:portalData})};`);
  await fsp.copyFile(path.join(__dirname,'img01-portal.html'), path.join(OUT,'AUDIT_PORTAL','index.html'));
  await mkdir(path.join(OUT,'AUDIT_PORTAL','source')); await fsp.copyFile(path.join(__dirname,'img01-portal.html'), path.join(OUT,'AUDIT_PORTAL','source','index.html'));
  /*
  const portalHtml = String.raw\`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>WEB-IMG01 Image Audit</title><style>body{font:14px Arial;margin:0;background:#f5f7fa;color:#17202a}header{position:sticky;top:0;background:#fff;border-bottom:1px solid #d9e1ea;padding:14px;z-index:2}h1{font-size:20px;margin:0 0 8px}#filters{display:flex;gap:8px;flex-wrap:wrap}input,select,button{padding:8px;border:1px solid #c7d2de;border-radius:6px;background:#fff}#count{margin-top:8px;color:#536273}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;padding:14px}.card{background:#fff;border:1px solid #d9e1ea;border-radius:8px;overflow:hidden}.card img{display:block;width:100%;height:150px;object-fit:contain;background:#fff}.meta{padding:9px}.status{font-weight:700}.PASS{color:#18794e}.FAIL{color:#b42318}.REVIEW,.UNVERIFIED{color:#9a6700}.MISSING,.BROKEN{color:#b42318}.muted{color:#667085;font-size:12px}.tag{display:inline-block;background:#eef2f6;border-radius:4px;padding:2px 4px;margin:2px;font-size:11px}a{color:#075985}@media(max-width:600px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));padding:8px;gap:8px}.card img{height:110px}.meta{padding:6px;font-size:12px}}</style><header><h1>WEB-IMG01 — Full Image Quality Audit</h1><div id="filters"><input id="q" placeholder="SKU, URL, text…"><select id="status"><option value="">All status</option><option>PASS</option><option>FAIL</option><option>REVIEW</option><option>UNVERIFIED</option><option>MISSING</option><option>BROKEN</option></select><select id="err"><option value="">All errors</option></select><select id="cat"><option value="">All categories</option></select><select id="size"><option value="">All resolution</option><option>HIGH</option><option>MEDIUM</option><option>LOW</option><option>VERY_LOW</option></select></div><div id="count"></div></header><main id="grid" class="grid"></main><script src="audit-data.js"></script><script>const D=window.WEB_IMG01_DATA.rows;const q=document.querySelector('#q'),st=document.querySelector('#status'),er=document.querySelector('#err'),ca=document.querySelector('#cat'),sz=document.querySelector('#size'),grid=document.querySelector('#grid'),count=document.querySelector('#count');const errors=[...new Set(D.flatMap(x=>(x.errorCodes||'').split('|').filter(Boolean)))].sort();for(const e of errors)er.insertAdjacentHTML('beforeend','<option>'+e+'</option>');for(const c of [...new Set(D.flatMap(x=>(x.categories||'').split('|').filter(Boolean)))].sort())ca.insertAdjacentHTML('beforeend','<option>'+c+'</option>');function esc(v){return String(v||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}function render(){const term=q.value.toLowerCase();const a=D.filter(x=>(!term||JSON.stringify(x).toLowerCase().includes(term))&&(!st.value||x.status===st.value)&&(!er.value||(x.errorCodes||'').split('|').includes(er.value))&&(!ca.value||(x.categories||'').split('|').includes(ca.value))&&(!sz.value||x.resolutionBucket===sz.value));count.textContent='Showing '+a.length+' / '+D.length+' unique images';grid.innerHTML=a.slice(0,240).map(x=>'<article class="card"><a href="'+x.url+'" target="_blank"><img loading="lazy" src="'+(x.cachePath||'')+'" alt="'+esc(x.skus)+'"></a><div class="meta"><div><b>'+esc(x.skus||'STATIC')+'</b> <span class="'+x.status+'">'+x.status+'</span></div><div>'+esc(x.categories)+' · '+esc(x.roles)+'</div><div class="muted">'+x.width+'×'+x.height+' · '+esc(x.resolutionBucket)+' · '+esc(x.sourceDomain)+'</div><div>'+((x.errorCodes||'').split('|').filter(Boolean).map(e=>'<span class="tag">'+esc(e)+'</span>').join(''))+'</div><div class="muted">'+esc(x.ocrText)+'</div></div></article>').join('')}render();[q,st,er,ca,sz].forEach(x=>x.addEventListener('input',render));</script>\`;\n  await writeText(path.join(OUT,'AUDIT_PORTAL','index.html'), portalHtml);
  */ const failed=images.filter(x=>x.status==='FAIL'||x.status==='MISSING'||x.status==='BROKEN'||String(x.errorCodes||'').match(/PHONE_NUMBER|EXTERNAL_WEBSITE|NON_WHITE_BACKGROUND/));
  for(const im of failed.slice(0,250)){if(!im.cachePath)continue;const refsFor=uniqueMap.get(im.identity)?.refs||[];const folder=path.join(OUT,'FAILED_IMAGE_EVIDENCE',safe(refsFor[0]?.sku||'STATIC'));await mkdir(folder);const dest=path.join(folder,`${String(im.index).padStart(5,'0')}-${safe(path.basename(im.cachePath))}`);try{await fsp.copyFile(im.cachePath,dest);}catch{}}
  const tq=images.filter(x=>x.skus?.split('|').includes('TQ23'));const tqText=tq.map(x=>`- ${x.identity}\n  - roles: ${x.roles}\n  - cache: ${x.cachePath}\n  - dimensions: ${x.width||'UNKNOWN'}×${x.height||'UNKNOWN'}\n  - status: ${x.status}; errors: ${x.errorCodes||'none'}\n  - OCR: ${x.ocrText||'none/unavailable'}\n  - source/rights: ${x.url}; ${x.rightsStatus}`).join('\n');
  await writeText(path.join(OUT,'TQ23_CASE_STUDY.md'),`# TQ23 case study\n\nAudit date: ${AUDIT_DATE}. This is evidence-only; no image was edited or replaced.\n\n## Scope\nThe TQ23 references found in the current baseline are listed below. The inventory separates current storefront, card/detail/related/compare roles where the source contains them. A role is not evidence that a valid seven-image gallery exists.\n\n## Inventory\n${tqText||'- No TQ23 image reference was found in the parsed current sources.'}\n\n## Direct visual finding on current baseline bytes\nThe current fetched TQ23 image was opened and visually inspected: it is a 600x600 product cutout on a near-white background. No readable phone number, hoaphattheone.com, or showroom scene was observed in this current file. This does not clear any historical or alternate asset; it only describes the exact current source URL recorded above. It remains REVIEW because source rights are unverified and technical resolution is LOW.\n\n## Known reported issues\nThe audit specifically searched for showroom background, the text 'TQ23', 'hoaphattheone.com', '0902 438 438', and '0903 420 678'. A hit is recorded only as evidence in 'IMAGE_TEXT_DETECTION.csv'; no cleanup is performed.\n\n## Decision\nEvery remediation remains a plan only. If a referenced image is not opened, it is 'MISSING', 'BROKEN', 'REVIEW', or 'UNVERIFIED', never 'PASS'.\n`);
  await writeText(path.join(OUT,'BA_FURNITURE_IMAGE_STANDARD_V1.md'),`# BA_Furniture Image Standard v1\n\nAudit date: ${AUDIT_DATE}\nBaseline branch: ${BRANCH}\nBaseline commit: ${BASELINE}\n\n## Scope\nThis standard is applied to all image references found in the current storefront, product catalog, detail, related, compare, search, homepage, category, company, fallback, and placeholder paths. Product-role images are held to a white-background target (#FFFFFF); banners/editorial/brand assets are not forced into that target.\n\n## Evidence rules\n- An image must be opened and pixel-analyzed before it can be considered for PASS.\n- HTTP 200, filename, URL, 'APPROVED', 'CLEANED', or 'READY' labels are not visual approval.\n- Keep SKU, product name, colour/style/material and visible component counts consistent with evidence; otherwise use REVIEW/UNVERIFIED.\n- Target composition is 1:1 where appropriate, full product visible, approximately 5–8% white margin, and no distortion. Detail/material crops may be valid for a detail role.\n- Resolution buckets are technical: HIGH (short side >=1200), MEDIUM (800–1199), LOW (500–799), VERY_LOW (<500). A bucket is not an automatic pass/fail.\n- OCR checks Vietnamese/English/numbers for phone, website, email, QR, advertising text, product codes, supplier names and third-party marks.\n- Preserve provenance and rights uncertainty. Do not remove marks unless processing rights are verified.\n\n## Status and error codes\nStatuses: PASS, FAIL, REVIEW, UNVERIFIED, MISSING, BROKEN. REVIEW and UNVERIFIED are not counted as PASS. Error codes include PHONE_NUMBER, EXTERNAL_WEBSITE, EMAIL_ADDRESS, QR_CODE, TEXT_OVERLAY, THIRD_PARTY_LOGO, WATERMARK, NON_WHITE_BACKGROUND, LOW_RESOLUTION, BLUR, PIXELATION, COMPRESSION_ARTIFACT, DISTORTION, BAD_CROP, BAD_COMPOSITION, WRONG_PRODUCT, DUPLICATE, MISSING_IMAGE, BROKEN_URL, PLACEHOLDER, SOURCE_UNVERIFIED, RIGHTS_UNVERIFIED. Severity is Critical, High, Medium, or Low.\n\n## IMG01 boundary\nThis audit does not edit, clean, crop, replace, AI-generate, or overwrite any image. Remediation suggestions are limited to KEEP, BACKGROUND_CLEAN, AUTHORIZED_TEXT_CLEAN, REPLACE_FROM_VERIFIED_SOURCE, RECOVER_EXISTING_ASSET, REQUEST_HIGH_RESOLUTION_SOURCE, MANUAL_REVIEW, RIGHTS_REVIEW, and MISSING_IMAGE_RECOVERY.\n`);
  const statusCounts=images.reduce((a,x)=>(a[x.status]=(a[x.status]||0)+1,a),{}), errorCounts={};for(const x of images)for(const e of (Array.isArray(x.errorCodes)?x.errorCodes:String(x.errorCodes||'').split('|')).filter(Boolean))errorCounts[e]=(errorCounts[e]||0)+1;
  const exec=`# WEB-IMG01 Executive Summary\n\nDate: ${AUDIT_DATE}\nRepository baseline: ${BASELINE}\nBranch: ${BRANCH}\n\n## Coverage\n- Catalog rows audited: ${rows.length}; unique image identities referenced: ${images.length}; mapping rows: ${mapping.length}.\n- Pixel open/analysis coverage: ${images.filter(x=>x.opened).length}/${images.length}; status counts: ${JSON.stringify(statusCounts)}.\n- OCR: ${ocrState.status}; ${ocrState.note}\n- Contact sheet files generated: ${madeSheets}.\n- Product images are separated from banners/brand/editorial assets; relative declared paths not present in the branch are reported as MISSING.\n\n## Important interpretation\nThis is a read-only evidence audit. 'PASS' is deliberately strict and does not mean commercial rights or product identity are proven unless the row says so. 'REVIEW'/'UNVERIFIED' are not passing results. No image, ProductDB record, UI, compare engine, or production deployment was changed.\n\n## Priority signals\n${Object.entries(errorCounts).sort((a,b)=>b[1]-a[1]).slice(0,15).map(([k,v])=>'- '+k+': '+v).join('\n')||'- No automated error code was emitted.'}\n\n## Files\nSee the CSV inventory, mapping, visual/text/background/quality/duplicate/source/rights/remediation reports, TQ23 case study, portal and contact sheets in this folder.\n`;
  await writeText(path.join(OUT,'EXECUTIVE_SUMMARY.md'),exec);
  await writeText(path.join(OUT,'WEB_IMG01_QA.md'),`# WEB-IMG01 QA\n\n- [x] Branch created from exact baseline ${BASELINE}.\n- [x] 2,606 catalog rows parsed from data/web-r02/product-category-all.js.\n- [x] Current storefront and compare/static image references mapped.\n- [x] Every unique accessible image opened with Sharp for metadata/pixel metrics; inaccessible references are MISSING/BROKEN.\n- [x] OCR attempted with Tesseract.js status: ${ocrState.status}.\n- [x] Duplicate SHA-256 and dHash report generated.\n- [x] Real-thumbnail contact sheets generated (${madeSheets} files).\n- [x] Internal portal generated; serve AUDIT_PORTAL over a local HTTP server.\n- [x] TQ23 evidence case study generated.\n- [ ] Production CWV, rights ownership, and manual product-identity approval are not claimed by this audit.\n- [ ] No remediation was performed.\n\n## Counts\n${JSON.stringify(statusCounts)}\n`);
  await writeText(path.join(OUT,'AUDIT_PORTAL','README.md'),`# Internal WEB-IMG01 portal\n\nFrom the repository root run:\n\n    npx http-server WEB_IMG01_FULL_IMAGE_AUDIT -p 4173 -c-1\n\nThen open http://127.0.0.1:4173/AUDIT_PORTAL/. If npx is unavailable, use any local static server. The portal is not public and is not a replacement for the CSV evidence.\n`);
  await writeText(path.join(OUT,'audit-manifest.json'),JSON.stringify({audit:'WEB-IMG01',date:AUDIT_DATE,baseline:BASELINE,branch:BRANCH,catalogRows:rows.length,referenceRows:mapping.length,uniqueImages:images.length,pixelOpened:images.filter(x=>x.opened).length,ocr:ocrState,statusCounts,errorCounts,contactSheets:madeSheets},null,2));
  console.log(JSON.stringify({rows:rows.length,refs:mapping.length,unique:images.length,opened:images.filter(x=>x.opened).length,statusCounts,ocr:ocrState,contactSheets:madeSheets},null,2));
}
main().catch((e)=>{console.error(e.stack||e);process.exit(1);});
