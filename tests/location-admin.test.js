const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const http = require('node:http');
const { createAdminServer } = require('../tools/location-admin');

test('本机录入服务：访问限制、校验、保存生成、过期版本和清除', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'food-admin-test-'));
  for (const folder of ['tools', 'miniprogram/utils']) fs.mkdirSync(path.join(root, folder), { recursive: true });
  for (const file of ['tools/build-miniprogram-data.js', 'miniprogram/utils/location.js']) {
    fs.copyFileSync(path.join(__dirname, '..', file), path.join(root, file));
  }
  const source = path.join(root, 'tools/foods.json');
  const record = { sourceRecordId: '0001', restaurantName: '测试分店', reason: '保留推荐理由' };
  fs.writeFileSync(source, JSON.stringify(record) + '\n');
  const server = createAdminServer({ root });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const html = await (await fetch(origin)).text();
    const token = html.match(/name="admin-token" content="([a-f0-9]+)"/)[1];
    const headers = { 'X-Admin-Token': token, 'Content-Type': 'application/json' };
    const post = data => fetch(`${origin}/api/location`, { method: 'POST', headers, body: JSON.stringify(data) });
    await t.test('无令牌、外部网页和伪造主机不能访问', async () => {
      assert.equal((await fetch(`${origin}/api/foods`)).status, 403);
      assert.equal((await fetch(`${origin}/api/foods`, { headers: { ...headers, Origin: 'https://example.com' } })).status, 403);
      const hostStatus = await new Promise((resolve, reject) => {
        http.get(`${origin}/api/foods`, { headers: { ...headers, Host: 'malicious.example' } }, response => {
          response.resume();
          resolve(response.statusCode);
        }).on('error', reject);
      });
      assert.equal(hostStatus, 403);
      assert.ok(!html.includes('__ADMIN_TOKEN__'));
      for (const file of ['app.js', 'style.css']) assert.equal((await fetch(`${origin}/${file}`)).status, 200);
      assert.equal((await fetch(`${origin}/tools/foods.json`)).status, 404);
    });
    const [food] = (await (await fetch(`${origin}/api/foods`, { headers })).json()).foods;
    const data = { id: food.id, version: food.version, address: '测试地址·二层', locationName: '测试地图名称', latitude: 39.9, longitude: 116.4 };
    const original = fs.readFileSync(source, 'utf8');
    await t.test('错误输入不会写入，必须提供有效版本', async () => {
      for (const bad of [{ ...data, latitude: 100 }, { ...data, address: '' }, { ...data, version: '' }]) {
        assert.equal((await post(bad)).status, 400);
        assert.equal(fs.readFileSync(source, 'utf8'), original);
      }
    });
    let version;
    await t.test('保存位置，自动生成数据并保留其他字段', async () => {
      const response = await post(data);
      assert.equal(response.status, 200);
      version = (await response.json()).version;
      const saved = JSON.parse(fs.readFileSync(source, 'utf8'));
      assert.equal(saved.address, data.address);
      assert.equal(saved.reason, record.reason);
      assert.equal(saved.coordinateSystem, 'gcj02');
      const built = require(path.join(root, 'miniprogram/data/foods.js'));
      assert.equal(built[0].latitude, 39.9);
      assert.equal(built[0]._id, '0001');
    });
    await t.test('过期页面不能覆盖新数据', async () => {
      assert.equal((await post(data)).status, 409);
      assert.equal(JSON.parse(fs.readFileSync(source, 'utf8')).address, data.address);
    });
    await t.test('清除坐标保留地址并重新生成', async () => {
      assert.equal((await post({ id: food.id, version, clear: true })).status, 200);
      const saved = JSON.parse(fs.readFileSync(source, 'utf8'));
      assert.equal(saved.address, data.address);
      assert.equal(saved.latitude, undefined);
      assert.ok(!fs.readFileSync(path.join(root, 'miniprogram/data/foods.js'), 'utf8').includes('latitude'));
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
