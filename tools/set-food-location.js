/** 开发人员本地录入店铺位置；唯一数据源仍为 tools/foods.json。 */
const fs = require('node:fs');
const path = require('node:path');
const { createInterface } = require('node:readline/promises');
const { execFileSync } = require('node:child_process');
const { getStoreLocation } = require('../miniprogram/utils/location');
const { createHash } = require('node:crypto');

const source = path.join(__dirname, 'foods.json');
const locationFields = ['latitude', 'longitude', 'coordinateSystem', 'locationName'];

function recordVersion(record) {
  return createHash('sha256').update(JSON.stringify(record)).digest('hex');
}

function saveLocation({ root = path.join(__dirname, '..'), id, values, version }) {
  const filename = path.join(root, 'tools/foods.json');
  const output = path.join(root, 'miniprogram/data/foods.js');
  const raw = fs.readFileSync(filename, 'utf8');
  const lines = raw.split(/\r?\n/);
  const matches = lines.flatMap((line, index) => {
    if (!line.trim()) return [];
    const record = JSON.parse(line);
    return String(record.sourceRecordId) === String(id) ? [{ record, index }] : [];
  });
  if (matches.length !== 1) throw new Error('店铺不存在或记录 ID 重复，请刷新列表。');
  const { record, index } = matches[0];
  if (version && version !== recordVersion(record)) {
    const error = new Error('这家店的数据已被其他操作更新，请刷新页面后重新核对。');
    error.statusCode = 409;
    throw error;
  }
  const next = updateRecord(record, values);
  const previousOutput = fs.existsSync(output) ? fs.readFileSync(output) : null;
  lines[index] = JSON.stringify(next);
  fs.writeFileSync(filename, lines.join(raw.includes('\r\n') ? '\r\n' : '\n'), 'utf8');
  try {
    execFileSync(process.execPath, [path.join(root, 'tools/build-miniprogram-data.js')], { encoding: 'utf8', stdio: 'pipe' });
  } catch (err) {
    fs.writeFileSync(filename, raw, 'utf8');
    if (previousOutput !== null) fs.writeFileSync(output, previousOutput);
    else if (fs.existsSync(output)) fs.unlinkSync(output);
    throw new Error('数据生成失败，已恢复保存前的数据。请检查其他店铺是否有无效坐标。');
  }
  return next;
}

function updateRecord(record, values) {
  if (values.clear) {
    const next = { ...record };
    locationFields.forEach(key => delete next[key]);
    return next; // 保留地址，仍可复制搜索。
  }
  const next = { ...record, ...values, coordinateSystem: 'gcj02' };
  const location = getStoreLocation(next);
  if (!location) throw new Error('坐标无效：纬度为 -90~90，经度为 -180~180；不能留空或使用 (0, 0)。');
  if (!location.address) throw new Error('请填写店铺详细地址，并核对分店。');
  return {
    ...record,
    latitude: location.latitude,
    longitude: location.longitude,
    coordinateSystem: 'gcj02',
    locationName: location.name,
    address: location.address
  };
}

async function main() {
  const args = process.argv.slice(2);
  const raw = fs.readFileSync(source, 'utf8');
  const lines = raw.split(/\r?\n/);
  const entries = lines.flatMap((line, index) => line.trim() ? [{ record: JSON.parse(line), index }] : []);
  if (args.includes('--list')) {
    entries.forEach(({ record }) => console.log(`${record.sourceRecordId}\t${record.restaurantName}\t${getStoreLocation(record) ? '已录入' : '待补充'}`));
    return;
  }
  if (args.includes('--help')) {
    console.log('node tools/set-food-location.js              交互式录入\nnode tools/set-food-location.js --list       查看店铺 ID\nnode tools/set-food-location.js --id 0001 --latitude 纬度 --longitude 经度 --address "详细地址" [--name "地图店名"]\nnode tools/set-food-location.js --id 0001 --clear  移除坐标，保留地址\n坐标须为 GCJ-02，保存后自动生成小程序数据。');
    return;
  }
  const allowed = new Set(['--id', '--latitude', '--longitude', '--address', '--name', '--clear']);
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!allowed.has(key)) throw new Error(`未知参数：${key}`);
    if (key === '--clear') { options.clear = true; continue; }
    if (args[i + 1] === undefined || args[i + 1].startsWith('--')) throw new Error(`${key} 缺少值`);
    options[key.slice(2)] = args[++i];
  }
  let rl;
  try {
    if (!args.length) {
      if (!process.stdin.isTTY) throw new Error('交互录入需要终端；也可以用 --help 查看参数方式。');
      rl = createInterface({ input: process.stdin, output: process.stdout });
      console.log('请先在腾讯地图/高德地图核对具体分店，取得 GCJ-02 坐标。不要使用百度 BD-09 或 GPS WGS-84 坐标。');
      options.id = (await rl.question('店铺记录 ID（如 0001，可用 --list 查询）：')).trim();
    }
    const matches = entries.filter(({ record }) => String(record.sourceRecordId) === String(options.id));
    if (matches.length !== 1) throw new Error('记录 ID 不存在或重复，请用 --list 核对。');
    const { record, index } = matches[0];
    if (rl) {
      console.log(`正在录入：${record.restaurantName}`);
      options.latitude = (await rl.question('纬度 latitude（北京通常为 39~40）：')).trim();
      options.longitude = (await rl.question('经度 longitude（北京通常为 116 左右）：')).trim();
      options.address = (await rl.question(`详细地址${record.address ? ` [${record.address}]` : ''}：`)).trim() || record.address;
      options.name = (await rl.question(`地图店名 [${record.restaurantName}]：`)).trim() || record.restaurantName;
    }
    const next = updateRecord(record, options.clear ? { clear: true } : {
      latitude: options.latitude,
      longitude: options.longitude,
      address: options.address,
      locationName: options.name || record.restaurantName
    });
    if (rl) {
      console.log(JSON.stringify(getStoreLocation(next), null, 2));
      if ((await rl.question('确认位置和分店无误并保存？输入 y：')).trim().toLowerCase() !== 'y') {
        console.log('已取消，未修改数据。');
        return;
      }
    }
    saveLocation({ id: record.sourceRecordId, values: options.clear ? { clear: true } : next, version: recordVersion(record) });
    console.log(`已更新 ${record.sourceRecordId} ${record.restaurantName}。请在开发者工具中编译，并成对提交 tools/foods.json 与 miniprogram/data/foods.js。`);
  } finally {
    if (rl) rl.close();
  }
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exitCode = 1; });
module.exports = { updateRecord, recordVersion, saveLocation };
