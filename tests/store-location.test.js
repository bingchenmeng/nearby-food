const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync, spawnSync } = require('node:child_process');
const { getStoreLocation } = require('../miniprogram/utils/location');
const { updateRecord } = require('../tools/set-food-location');

// 仅测试用坐标，不写入真实店铺数据。
const sample = { sourceRecordId: '0001', restaurantName: '测试店', address: '测试地址', latitude: 39.9, longitude: 116.4, coordinateSystem: 'gcj02' };

test('旧记录、空值、非法类型和错误坐标系不会生成导航目的地', () => {
  for (const value of [undefined, null, '', ' ', false, {}, [], NaN, Infinity, 91]) {
    assert.equal(getStoreLocation({ ...sample, latitude: value }), null);
  }
  assert.equal(getStoreLocation({ ...sample, longitude: 181 }), null);
  assert.equal(getStoreLocation({ ...sample, latitude: 0, longitude: 0 }), null);
  assert.equal(getStoreLocation({ ...sample, coordinateSystem: 'bd09' }), null);
  assert.equal(getStoreLocation({ restaurantName: '旧记录' }), null);
  assert.deepEqual(getStoreLocation({ ...sample, latitude: '39.9' }), {
    latitude: 39.9, longitude: 116.4, name: '测试店', address: '测试地址'
  });
  assert.ok(getStoreLocation({ ...sample, latitude: 0 }));
});

test('本地录入保留原字段、要求详细地址，并能清除坐标', () => {
  const result = updateRecord({ ...sample, reason: '原推荐理由' }, {
    latitude: '40', longitude: '116', address: '新地址', locationName: '分店名'
  });
  assert.equal(result.latitude, 40);
  assert.equal(result.reason, '原推荐理由');
  assert.equal(result.locationName, '分店名');
  assert.throws(() => updateRecord(sample, { latitude: 40, longitude: 116, address: '' }));
  const cleared = updateRecord(result, { clear: true });
  assert.equal(cleared.address, '新地址');
  assert.equal(getStoreLocation(cleared), null);
});

test('真实录入命令能成对生成数据，错误 ID/坐标不改数据，生成失败可恢复', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nearby-location-'));
  try {
    for (const dir of ['tools', 'miniprogram/utils']) fs.mkdirSync(path.join(temp, dir), { recursive: true });
    for (const file of ['tools/set-food-location.js', 'tools/build-miniprogram-data.js', 'miniprogram/utils/location.js']) {
      fs.copyFileSync(path.join(__dirname, '..', file), path.join(temp, file));
    }
    const source = path.join(temp, 'tools/foods.json');
    const untouched = { sourceRecordId: '0002', restaurantName: '未修改店铺' };
    fs.writeFileSync(source, JSON.stringify({ sourceRecordId: '0001', restaurantName: '测试店' }) + '\n' + JSON.stringify(untouched) + '\n');
    const tool = path.join(temp, 'tools/set-food-location.js');
    const run = args => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });
    assert.equal(run(['--id', '0001', '--latitude', '39.9', '--longitude', '116.4', '--address', '测试地址']).status, 0);
    const built = require(path.join(temp, 'miniprogram/data/foods.js'));
    assert.equal(built[0].latitude, 39.9);
    assert.equal(built[0]._id, '0001');
    assert.deepEqual(built[1], { ...untouched, _id: '0002' });
    const saved = fs.readFileSync(source, 'utf8');
    for (const args of [
      ['--id', 'missing', '--clear'],
      ['--id', '0001', '--latitude', '116', '--longitude', '39', '--address', '错误'],
      ['--id', '0001', '--latitude', '', '--longitude', '116', '--address', '错误']
    ]) {
      assert.notEqual(run(args).status, 0);
      assert.equal(fs.readFileSync(source, 'utf8'), saved);
    }
    assert.equal(run(['--id', '0001', '--clear']).status, 0);
    assert.equal(getStoreLocation(JSON.parse(fs.readFileSync(source, 'utf8').split('\n')[0])), null);
    fs.writeFileSync(source, saved.replace(JSON.stringify(untouched), JSON.stringify({ ...untouched, latitude: 100 })));
    const invalid = fs.readFileSync(source, 'utf8');
    assert.notEqual(run(['--id', '0001', '--clear']).status, 0);
    assert.equal(fs.readFileSync(source, 'utf8'), invalid);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

function detailHarness() {
  let page;
  const calls = { maps: [], modals: [], clipboard: [], toasts: [] };
  const wx = {
    openLocation: options => calls.maps.push(options),
    showModal: options => calls.modals.push(options),
    setClipboardData: options => calls.clipboard.push(options),
    showToast: options => calls.toasts.push(options)
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../miniprogram/pages/detail/detail.js'), 'utf8'), {
    Page: definition => { page = definition; }, wx, console,
    require: name => {
      if (name.endsWith('/location')) return { getStoreLocation };
      if (name.endsWith('/foods')) return [];
      return {};
    }
  });
  page.data = { ...page.data, food: { ...sample } };
  page.setData = patch => Object.assign(page.data, patch);
  return { page, calls };
}

test('导航准确传入目的地，防重复点击，完成后允许重试', () => {
  const { page, calls } = detailHarness();
  page.onNavigate();
  page.onNavigate();
  assert.equal(calls.maps.length, 1);
  assert.equal(calls.maps[0].latitude, 39.9);
  assert.equal(calls.maps[0].longitude, 116.4);
  assert.equal(calls.maps[0].address, '测试地址');
  calls.maps[0].complete();
  page.onNavigate();
  assert.equal(calls.maps.length, 2);
});

test('导航取消不报错，失败可以复制地址，无位置时不调用地图', () => {
  const { page, calls } = detailHarness();
  page.onNavigate();
  calls.maps[0].fail({ errMsg: 'openLocation:fail cancel' });
  assert.equal(calls.modals.length, 0);
  calls.maps[0].fail({ errMsg: 'openLocation:fail unavailable' });
  calls.modals[0].success({ confirm: true });
  assert.equal(calls.clipboard[0].data, '测试店 · 测试地址');
  calls.maps[0].complete();
  page.data.food = { restaurantName: '无位置店铺' };
  page.onNavigate();
  assert.equal(calls.maps.length, 1);
});
