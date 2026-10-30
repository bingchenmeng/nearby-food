/**
 * 把 tools/foods.json 打包进小程序数据包
 *
 * 目的：小程序不再依赖云数据库也能显示最新数据 —— 改完表格后重新生成这个文件，
 *       在微信开发者工具里点一次「编译」就能看到，不需要上传图片、不需要粘 syncFoods payload。
 *
 * 云端仍然有用：getFoods 负责把 imageFileID 换成临时链接，所以图片照旧走云存储。
 * 云函数挂了 / 云库没同步时，页面用这个文件兜底，内容照常显示（图片显示渐变占位）。
 *
 * 用法：node tools/build-miniprogram-data.js
 */
const fs = require('fs');
const path = require('path');
const { getStoreLocation } = require('../miniprogram/utils/location');

const SRC = path.join(__dirname, 'foods.json');
const OUT = path.join(__dirname, '..', 'miniprogram', 'data', 'foods.js');

function readFoods() {
  const raw = fs.readFileSync(SRC, 'utf8');
  return raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

/**
 * 按记录 ID 稳定排序输出。
 *
 * 为什么不按 createdAt：多人一起加店时，任何一条新记录的 createdAt 都会变，
 * 按它排序会让整张表的行序跟着抖动，diff 一大片、还容易和别人的改动冲突。
 * 按 sourceRecordId 排，新增一条店就只多一行。展示顺序由 index.js 在运行时决定。
 */
function sortById(foods) {
  return foods.slice().sort((a, b) =>
    String(a.sourceRecordId || '').localeCompare(String(b.sourceRecordId || ''))
  );
}

function build() {
  const foods = sortById(readFoods());

  if (!foods.length) {
    throw new Error('tools/foods.json 是空的，先跑 tools/xlsx2json.py');
  }

  // 本地记录的 _id 一律用 sourceRecordId：收藏、分享路径、详情页 id 三处保持一致，
  // 也不会因为重导数据换成云端随机 _id 而丢收藏。
  const records = foods.map(item => {
    const id = String(item.sourceRecordId || '').trim() || String(item.restaurantName || '').trim();
    const hasCoordinate = ['latitude', 'longitude'].some(key =>
      item[key] !== undefined && item[key] !== null && item[key] !== ''
    );
    if (hasCoordinate && !getStoreLocation(item)) {
      throw new Error(`店铺 ${id} 的位置无效：请填写完整的 GCJ-02 纬度、经度，且不能为 (0, 0)`);
    }
    return Object.assign({}, item, { _id: id });
  });

  const body = records.map(item => `  ${JSON.stringify(item)}`).join(',\n');

  const output = `/**
 * 小程序内置数据（编译即生效，不依赖云数据库）
 *
 * ⚠️ 自动生成，不要手改。
 * 来源：tools/foods.json（由 tools/xlsx2json.py 从金山表格导出）
 * 重新生成：node tools/build-miniprogram-data.js
 *
 * 目前 ${records.length} 条。
 */
module.exports = [
${body}
];
`;

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, output, 'utf8');

  console.log(`已生成 ${path.relative(path.join(__dirname, '..'), OUT)}：${records.length} 条`);
}

build();
