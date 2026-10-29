#!/usr/bin/env node
/**
 * 把 tools/foods.json（JSON Lines）打包成 syncFoods 云函数「测试」要粘贴的参数。
 *
 * 用法：
 *   node tools/make-sync-payload.js                  # 全量 upsert（31 条都过一遍）
 *   node tools/make-sync-payload.js --only 0032      # 只同步某几条，逗号分隔
 *   node tools/make-sync-payload.js --mode replace   # 表格里删掉的记录一并下架
 *   node tools/make-sync-payload.js --dry-run        # 只看会改多少条，不落库
 *   node tools/make-sync-payload.js --list           # 只列出现有记录，不改文件
 *
 * 生成后：微信开发者工具 → 云开发控制台 → 云函数 → syncFoods → 测试 → 粘贴整个文件内容。
 */
const fs = require('fs');
const path = require('path');

const TOKEN = 'shiyu-sync-2026-6f3a91'; // 要和 cloudfunctions/syncFoods/index.js 里一致

const args = process.argv.slice(2);
const pickArg = name => (args.includes(name) ? args[args.indexOf(name) + 1] : null);

const mode = pickArg('--mode') || 'upsert';
const dryRun = args.includes('--dry-run');
const only = pickArg('--only');
const onlyIds = only
  ? String(only)
      .split(',')
      .map(item => item.trim())
      .filter(Boolean)
      .map(id => id.padStart(4, '0'))
  : null;

const src = path.join(__dirname, 'foods.json');
const out = path.join(__dirname, 'sync-payload.json');

const all = fs
  .readFileSync(src, 'utf8')
  .split('\n')
  .map(line => line.trim())
  .filter(Boolean)
  .map(line => JSON.parse(line));

if (args.includes('--list')) {
  all.forEach(item => {
    const flag = item.imageFileID ? '🖼 ' : '  ';
    console.log(
      `${flag}${item.sourceRecordId || '----'}  ${item.restaurantName}  |  ${item.dishName || '(无菜品名)'}`
    );
  });
  console.log(`\n共 ${all.length} 条`);
  process.exit(0);
}

// 记录ID 重复 = 同步时后一条会覆盖前一条，先拦住
const idCount = {};
all.forEach(item => {
  const id = item.sourceRecordId || '(无ID)';
  idCount[id] = (idCount[id] || 0) + 1;
});
const dups = Object.keys(idCount).filter(id => idCount[id] > 1);
if (dups.length) {
  console.log(`⚠️  记录ID 重复：${dups.join(', ')} —— 同步时会互相覆盖，先回表格改成唯一ID`);
}

let foods = all;

if (onlyIds) {
  const found = foods.filter(item => onlyIds.includes(item.sourceRecordId));
  const missing = onlyIds.filter(id => !found.some(item => item.sourceRecordId === id));

  if (missing.length) {
    console.log(`⚠️  foods.json 里找不到这些ID：${missing.join(', ')}（表格里是不是没保存/没导出？）`);
  }
  if (!found.length) {
    console.log('✗ 一条都没匹配上，没生成 payload');
    process.exit(1);
  }

  foods = found;
}

// 字段名对齐表头解析后的结构，createdAt/status 由云函数负责
const payload = { token: TOKEN, mode: mode === 'replace' && onlyIds ? 'upsert' : mode, dryRun, foods };

if (onlyIds && mode === 'replace') {
  console.log('ℹ️  指定了 --only，replace 模式下架逻辑已自动关闭（只更新选中的记录）');
}

fs.writeFileSync(out, JSON.stringify(payload, null, 2), 'utf8');

const withImage = foods.filter(f => f.imageFileID).length;
console.log(`✓ 生成 ${out}`);
console.log(`  本次同步 ${foods.length} 条 / 表格共 ${all.length} 条，带图 ${withImage}，无图 ${foods.length - withImage}`);
foods.forEach(item => {
  console.log(`   · ${item.sourceRecordId || '----'}  ${item.restaurantName} — ${item.dishName || '(无菜品名)'}`);
});
console.log(`  mode=${payload.mode} dryRun=${dryRun}  文件大小 ${(fs.statSync(out).size / 1024).toFixed(1)} KB`);
