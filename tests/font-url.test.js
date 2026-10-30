/**
 * 宋体临时链接的有效期判断与 403 重试
 *
 * 背景：控制台出现过 `Failed to load font ... serif-subset.woff2?sign=..&t=..` 403，
 * 原因是缓存里那条临时链接已经过期。这里钉住三条行为：
 *   1. 按链接自己的 t 判断有效期，不按「缓存了多久」猜
 *   2. 过期就重新解析，没带 t 才用 90 分钟兜底
 *   3. loadFontFace 失败时丢掉缓存重取一次；还失败就抛错让页面退回黑体
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');

const FONT_PATH = require.resolve('../miniprogram/utils/font');

const nowSec = () => Math.floor(Date.now() / 1000);

function createHarness() {
  const storage = {};
  const net = { tempFileURL: 0, cloudFn: 0 };
  const faces = [];
  let seq = 0;
  let plan = () => ({ ok: true });

  function future() {
    seq += 1;
    return nowSec() + 3600 + seq;
  }

  global.wx = {
    getStorageSync: key => (storage[key] === undefined ? '' : storage[key]),
    setStorageSync: (key, value) => { storage[key] = value; },
    removeStorageSync: key => { delete storage[key]; },
    cloud: {
      getTempFileURL: async () => {
        net.tempFileURL += 1;
        return { fileList: [{ tempFileURL: `https://cdn/x.woff2?sign=s&t=${future()}` }] };
      },
      callFunction: async () => {
        net.cloudFn += 1;
        return { result: { url: `https://cdn/x.woff2?sign=f&t=${future()}` } };
      }
    },
    loadFontFace: options => {
      const url = options.source.replace(/^url\("|"\)$/g, '');
      faces.push(url);
      const decision = plan(url);
      setTimeout(() => (decision.ok ? options.success({ status: 'loaded' }) : options.fail({ errMsg: decision.errMsg })), 0);
    }
  };

  delete require.cache[FONT_PATH];

  return { storage, net, faces, font: require(FONT_PATH), setPlan: fn => { plan = fn; } };
}

test('缓存里的链接还没到期时不发网络请求', async () => {
  const h = createHarness();
  const valid = `https://cdn/x.woff2?sign=old&t=${nowSec() + 3600}`;
  h.storage.shiyu_font_url = { url: valid, at: Date.now() };

  assert.equal(await h.font.load(), true);
  assert.equal(h.net.tempFileURL, 0);
  assert.equal(h.faces[0], valid);
});

test('缓存里的 t 已过期必须重新解析', async () => {
  const h = createHarness();
  h.storage.shiyu_font_state = { done: true, at: Date.now() };
  h.storage.shiyu_font_url = { url: `https://cdn/x.woff2?sign=dead&t=${nowSec() - 900}`, at: Date.now() };

  await h.font.load();
  assert.equal(h.net.tempFileURL, 1);
  assert.ok(!h.faces[0].includes('sign=dead'), '过期的旧链接不能再用');
});

test('链接没带 t 参数时按 90 分钟兜底', async () => {
  const h = createHarness();
  h.storage.shiyu_font_url = { url: 'https://cdn/x.woff2', at: Date.now() - 91 * 60 * 1000 };

  await h.font.load();
  assert.equal(h.net.tempFileURL, 1);
});

test('第一次加载 403 时丢掉缓存重取并重试一次', async () => {
  const h = createHarness();
  let failed = false;
  h.setPlan(() => {
    if (failed) return { ok: true };
    failed = true;
    return { ok: false, errMsg: 'loadFontFace:fail 403' };
  });

  assert.equal(await h.font.load(), true);
  assert.equal(h.faces.length, 2, '失败后应重试一次');
  assert.equal(h.net.tempFileURL, 2, '重试前要重新取链接');
  assert.notEqual(h.faces[0], h.faces[1]);
});

test('两次都失败时抛错，且不记成已下载', async () => {
  const h = createHarness();
  h.setPlan(() => ({ ok: false, errMsg: 'loadFontFace:fail 403' }));

  await assert.rejects(() => h.font.load());
  assert.equal(h.faces.length, 2);
  assert.equal(h.storage.shiyu_font_state, undefined);
});
