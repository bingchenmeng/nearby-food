#!/usr/bin/env node
/**
 * 用「一个 fileID 模板」批量生成全部图片的 fileID，并回填 tools/foods.json。
 *
 * 原理：同一云开发环境里所有文件的 fileID 前缀完全一致，只有路径不同。
 *   模板: cloud://<env>.<bucket>/food-images/0001.jpeg
 *   其它: cloud://<env>.<bucket>/food-images/0002.jpeg ...
 *
 * 用法:
 *   node tools/fill-images-from-template.js "cloud://xxx.xxx/food-images/0001.jpeg"
 *   node tools/fill-images-from-template.js "<fileID>" --dir food-images
 */
const fs = require('fs');
const path = require('path');

const fileId = process.argv[2];
if (!fileId || !fileId.startsWith('cloud://')) {
  console.error('用法: node tools/fill-images-from-template.js "cloud://<env>.<bucket>/<路径>/<文件名>"');
  process.exit(1);
}

const dirIndex = process.argv.indexOf('--dir');
const cloudDir = dirIndex > -1 ? process.argv[dirIndex + 1] : null;

// 拆出「前缀目录」和「文件名」
const slashIndex = fileId.lastIndexOf('/');
const fileIdPrefix = fileId.slice(0, slashIndex + 1); // .../food-images/

// 如果模板里带目录，但实际文件在别的目录，允许用 --dir 覆盖
const targetPrefix = cloudDir
  ? fileIdPrefix.replace(/[^/]+\/$/, cloudDir + '/')
  : fileIdPrefix;

const imagesDir = path.join('tools', 'images');
const localFiles = fs.existsSync(imagesDir)
  ? fs.readdirSync(imagesDir).filter(f => /^\d{4}\./.test(f)).sort()
  : [];

if (!localFiles.length) {
  console.error('没找到 tools/images 下的 0001.jpeg 这类文件');
  process.exit(1);
}

const map = {};
localFiles.forEach(name => {
  map[name] = targetPrefix + name;
});

const foodsPath = path.join('tools', 'foods.json');
const lines = fs
  .readFileSync(foodsPath, 'utf8')
  .split('\n')
  .filter(line => line.trim());

let filled = 0;
const updated = lines.map(line => {
  const doc = JSON.parse(line);
  const recordId = String(doc.sourceRecordId || '').trim();
  const hit = Object.keys(map).find(name => name.replace(/\.[^.]+$/, '') === recordId);
  doc.imageFileID = hit ? map[hit] : '';
  if (doc.imageFileID) filled += 1;
  return doc;
});

fs.writeFileSync(
  foodsPath,
  updated.map(doc => JSON.stringify(doc)).join('\n') + '\n',
  'utf8'
);

// 同步给 importFoods 云函数
const dataJs =
  '// 一次性数据导入用的数据包，导入完可以删掉这个函数\nmodule.exports = ' +
  JSON.stringify(updated, null, 2) +
  ';\n';
fs.writeFileSync(path.join('cloudfunctions', 'importFoods', 'data.js'), dataJs, 'utf8');

console.log(`前缀: ${targetPrefix}`);
console.log(`共 ${updated.length} 条记录，写入图片 fileID ${filled} 条`);
console.log(`已同步 cloudfunctions/importFoods/data.js`);

const missing = updated.filter(d => !d.imageFileID).map(d => d.sourceRecordId);
if (missing.length) console.log(`没有图片的记录: ${missing.join(', ')}`);
