/** 仅监听本机的开发人员位置录入页，无第三方依赖。 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { getStoreLocation } = require('../miniprogram/utils/location');
const { recordVersion, saveLocation } = require('./set-food-location');

function createAdminServer({ root = path.join(__dirname, '..') } = {}) {
  const token = randomBytes(32).toString('hex');
  const assets = path.join(__dirname, 'location-admin');
  const send = (res, status, body, type = 'application/json; charset=utf-8') => {
    res.writeHead(status, {
      'Content-Type': type, 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const server = http.createServer(async (req, res) => {
    try {
      const expectedHost = `127.0.0.1:${server.address().port}`;
      if (req.headers.host !== expectedHost || (req.headers.origin && req.headers.origin !== `http://${expectedHost}`)) {
        return send(res, 403, { error: '仅允许从本机录入页面访问。' });
      }
      const pathname = new URL(req.url, `http://${expectedHost}`).pathname;
      if (req.method === 'GET' && pathname === '/') {
        return send(res, 200, fs.readFileSync(path.join(assets, 'index.html'), 'utf8').replace('__ADMIN_TOKEN__', token), 'text/html; charset=utf-8');
      }
      const staticFiles = { '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
      if (req.method === 'GET' && Object.hasOwn(staticFiles, pathname)) {
        const [filename, type] = staticFiles[pathname];
        return send(res, 200, fs.readFileSync(path.join(assets, filename), 'utf8'), type);
      }
      if (!pathname.startsWith('/api/')) return send(res, 404, { error: '页面不存在。' });
      if (req.headers['x-admin-token'] !== token) return send(res, 403, { error: '页面已过期，请刷新后重试。' });
      if (req.method === 'GET' && pathname === '/api/foods') {
        const records = fs.readFileSync(path.join(root, 'tools/foods.json'), 'utf8').split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
        return send(res, 200, { foods: records.map(food => ({
          id: String(food.sourceRecordId), name: food.restaurantName,
          district: food.district || '', address: food.address || '',
          locationName: food.locationName || '', latitude: food.latitude ?? '', longitude: food.longitude ?? '',
          hasLocation: !!getStoreLocation(food), version: recordVersion(food)
        })) });
      }
      if (req.method === 'POST' && pathname === '/api/location') {
        if (!(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, { error: '请使用 JSON 提交。' });
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 8192) return send(res, 413, { error: '输入内容过长。' });
          chunks.push(chunk);
        }
        let data;
        try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return send(res, 400, { error: '输入格式错误。' }); }
        if (!data || typeof data.id !== 'string' || typeof data.version !== 'string' || !/^[a-f0-9]{64}$/.test(data.version)) {
          return send(res, 400, { error: '缺少店铺信息，请刷新页面后重试。' });
        }
        const clear = data.clear === true;
        if (!clear && (typeof data.address !== 'string' || data.address.trim().length > 300 ||
          typeof data.locationName !== 'string' || data.locationName.trim().length > 100)) {
          return send(res, 400, { error: '请填写地址（最多 300 字），地图店名最多 100 字。' });
        }
        const food = saveLocation({ root, id: data.id, version: data.version, values: clear ? { clear: true } : {
          latitude: data.latitude, longitude: data.longitude,
          address: data.address, locationName: data.locationName
        } });
        return send(res, 200, { ok: true, version: recordVersion(food), message: clear ? '坐标已清除，地址已保留。请在微信开发者工具点击编译。' : '位置已保存，小程序数据已生成。请在微信开发者工具点击编译。' });
      }
      return send(res, 404, { error: '接口不存在。' });
    } catch (error) {
      console.error(error.message);
      if (!res.headersSent) send(res, error.statusCode || 400, { error: error.message });
      else res.end();
    }
  });
  return server;
}

if (require.main === module) {
  const server = createAdminServer();
  server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    console.log(`店铺位置录入页面：${url}\n保持此窗口开启；使用完毕按 Ctrl+C 退出。`);
    if (process.argv.includes('--open') && process.platform === 'win32') {
      const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => console.log('请复制上方网址，在浏览器中打开。'));
      child.unref();
    }
  });
  server.on('error', error => { console.error(`无法启动录入页面：${error.message}`); process.exitCode = 1; });
}

module.exports = { createAdminServer };
