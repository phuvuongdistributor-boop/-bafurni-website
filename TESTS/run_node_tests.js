const fs = require('fs');
const path = require('path');
const assert = require('assert');
const WORK = path.resolve(__dirname, '..');
const OUT = path.join(WORK, 'WEB_IMG03_0_AUTO_IMAGE_ENGINE');
const config = JSON.parse(fs.readFileSync(path.join(WORK, 'CONFIG', 'watermark_config.json'), 'utf8'));
assert.equal(config.text, '0929.878.666');
assert.equal(config.opacity, 0.08);
assert.equal(config.rotationDegrees, -50);
assert.equal(config.fontWeight, 600);
assert.equal(config.fontSizeRatio, 0.056);
assert.equal(config.repeat, 1);
assert.equal(config.position, 'exact image center');
const qa = fs.readFileSync(path.join(OUT, 'PILOT_4_SKU_QA.csv'), 'utf8').trim().split(/\r?\n/);
assert.equal(qa.length, 5);
for (const file of ['TQ23.webp', 'CT2010H5.webp']) {
  assert.ok(fs.existsSync(path.join(OUT, 'MASTER_CLEAN', file)), `missing master ${file}`);
  assert.ok(fs.existsSync(path.join(OUT, 'MARKETING_WATERMARK', file)), `missing marketing ${file}`);
}
for (const file of ['AT120_mask.png', 'LK48-KD_mask.png', 'TQ23_mask.png', 'CT2010H5_mask.png']) assert.ok(fs.existsSync(path.join(OUT, 'MASKS', file)), `missing mask ${file}`);
assert.ok(fs.existsSync(path.join(OUT, 'CONTACT_SHEETS', 'PILOT_4_SKU_ENGINE_REVIEW.jpg')));
console.log(JSON.stringify({status:'PASS', checks:9}));
