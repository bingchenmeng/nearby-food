#!/usr/bin/env node
/**
 * 把「图片文件名 -> 云存储 fileID」的映射写进 tools/foods.json。
 *
 * 用法:
 *   node tools/apply-image-ids.js tools/image-ids.json
 *   node tools/apply-image-ids.js tools/image-ids.json -o tools/foods.upload.json
 *
 * image-ids.json 形如:
 *   { "0001.jpeg": "cloud://cloud1-xxx.xxx/food-images/0001.jpeg", ... }
 *
 * 逻辑: foods.json 里的 sourceRecordId 与文件名(去扩展名)对应，
 *       匹配到就把 imageFileID 填上；没匹配到的保持空字符串。
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
if (!args.length) {
  console.error('用法: node tools/apply-image-ids.js <image-ids.json> [-o out.json]');
  process.exit(1);
}

const mapPath = args[0];
const outIndex = args.indexOf('-o');
const outPath = outIndex > -1 ? args[outIndex + 1] : path.join('tools', 'foods.json');
const foodsPath = path.join('tools', 'foods.json');

const idMap = JSON.parse(fs.readFileSync(mapPath, 'utf8'));

// filename -> fileID，键统一变成不含扩展名的记录ID
const byRecordId = {};
Object.keys(idMap).forEach(key => {
  const recordId = String(key).replace(/\.[^.]+$/, '').trim();
  if (idMap[key]) byRecordId[recordId] = idMap[key];
});

const lines = fs
  .readFileSync(foodsPath, 'utf8')
  .split('\n')
  .filter(line => line.trim());

let filled = 0;
const updated = lines.map(line => {
  const doc = JSON.parse(line);
  const recordId = String(doc.sourceRecordId || '').trim();
  if (recordId && byRecordId[recordId]) {
    doc.imageFileID = byRecordId[recordId];
    filled += 1;
  }
  return doc;
});

fs.writeFileSync(
  outPath,
  updated.map(doc => JSON.stringify(doc)).join('\n') + '\n',
  'utf8'
);

console.log(`共 ${updated.length} 条记录，写入图片 fileID ${filled} 条 -> ${outPath}`);

const missing = updated
  .filter(doc => !doc.imageFileID)
  .map(doc => doc.sourceRecordId || '(无记录ID)');
if (missing.length) {
  console.log(`没匹配到图片的记录ID: ${missing.join(', ')}`);
}
