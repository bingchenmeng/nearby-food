/**
 * 按需下载宋体（思源宋体 SC 子集，SIL OFL 授权，可自由分发）
 *
 * 为什么不在小程序包里直接带字体：主包有 2MB 限制，塞 1.3MB 字体进去所有人
 * 都得下载，而我们只有一部分人想看宋体。所以做成“想要就点一下下载”。
 *
 * 缓存策略：字体文件挂在云存储，loadFontFace 每次冷启动都要一个临时链接。
 * 临时链接是有期限的（链接里的 t 参数就是到期时间），所以这里做三层：
 *   1. 记住上一次能用的 URL，但**按链接自己的 t 判断**还能不能用，不看我们猜的时长
 *   2. 链接过期就重新解析（先试客户端直取，失败再走云函数）
 *   3. 加载失败（403 / 签名过期）时丢掉缓存重取一次；还失败就交给调用方退回黑体
 */
const FONT_FAMILY = 'FoodSerif';
const FONT_FILE_ID =
  'cloud://cloud1-d7gf7iqage0a21941.636c-cloud1-d7gf7iqage0a21941-1511111577/fonts/serif-subset.woff2';

const STATE_KEY = 'shiyu_font_state';
const URL_KEY = 'shiyu_font_url';

// 链接里没带 t 参数时的兜底有效期（保守取 90 分钟）
const FALLBACK_TTL = 90 * 60 * 1000;
// 到期前 5 分钟就换新链接，别卡着最后一秒
const REFRESH_MARGIN = 5 * 60 * 1000;

let loaded = false; // 本次会话是否已经 loadFontFace 成功

function state() {
  try {
    return wx.getStorageSync(STATE_KEY) || null;
  } catch (e) {
    return null;
  }
}

function setState(value) {
  try {
    wx.setStorageSync(STATE_KEY, value);
  } catch (e) {}
}

/**
 * 从临时链接里取到期时间（毫秒）。云存储的 t 参数是秒级时间戳，也兼容毫秒写法。
 * 取不到就返回 0，交给兜底 TTL 判断。
 */
function urlDeadline(url) {
  const matched = /[?&]t=(\d{9,13})/.exec(url || '');
  if (!matched) return 0;
  const raw = Number(matched[1]);
  return raw > 1e12 ? raw : raw * 1000;
}

function cachedUrl() {
  try {
    const cached = wx.getStorageSync(URL_KEY);
    if (!cached || !cached.url) return '';

    let expireAt = urlDeadline(cached.url);
    // t 正常是「到期时间」；万一哪天变成「签发时间」，它会是过去很久的值，
    // 这时按签发时间 + 2 小时算，避免每次启动都白跑一次网络请求
    if (expireAt && expireAt < Date.now() - 24 * 60 * 60 * 1000) expireAt += 2 * 60 * 60 * 1000;
    if (!expireAt) expireAt = (Number(cached.at) || 0) + FALLBACK_TTL;

    if (Date.now() < expireAt - REFRESH_MARGIN) return cached.url;
  } catch (e) {}
  return '';
}

function rememberUrl(url) {
  try {
    wx.setStorageSync(URL_KEY, { url, at: Date.now() });
  } catch (e) {}
}

function forgetUrl() {
  try {
    wx.removeStorageSync(URL_KEY);
  } catch (e) {}
}

function isDownloaded() {
  const s = state();
  return !!(s && s.done);
}

async function resolveUrl(force) {
  if (!force) {
    const cached = cachedUrl();
    if (cached) return cached;
  }

  // 1) 客户端直取：只有存储权限为「所有用户可读」时才成功
  try {
    const res = await wx.cloud.getTempFileURL({ fileList: [FONT_FILE_ID] });
    const item = (res.fileList || [])[0];
    if (item && item.tempFileURL) {
      rememberUrl(item.tempFileURL);
      return item.tempFileURL;
    }
  } catch (e) {
    // 权限不允许，继续走云函数
  }

  // 2) 云函数用管理员身份取（不受存储权限限制）
  const res = await wx.cloud.callFunction({ name: 'getFoods', data: { font: true } });
  const result = res.result || {};
  const url = result.url || '';
  if (!url) {
    // status 非 0：云存储里没有这个文件；否则是云函数还没更新/没部署
    throw new Error(result.status
      ? `云存储里取不到 fonts/serif-subset.woff2（status ${result.status}）`
      : '字体文件还没上传到云存储');
  }
  rememberUrl(url);
  return url;
}

function loadFace(url) {
  return new Promise((resolve, reject) => {
    wx.loadFontFace({
      family: FONT_FAMILY,
      source: `url("${url}")`,
      global: true,
      scopes: ['webview', 'native'],
      success: resolve,
      fail: reject
    });
  });
}

/**
 * 加载字体进当前会话。已加载过会直接返回。
 */
async function load() {
  if (isDownloaded() && loaded) return true;

  try {
    await loadFace(await resolveUrl());
  } catch (err) {
    // 临时链接过期（控制台报 403）是最常见的原因：丢掉缓存，重新取一条再来一次
    console.warn('宋体第一次加载失败，重新取临时链接', err);
    forgetUrl();
    await loadFace(await resolveUrl(true));
  }

  loaded = true;
  setState({ done: true, at: Date.now() });
  return true;
}

module.exports = {
  FONT_FAMILY,
  FONT_FILE_ID,
  isDownloaded,
  load,
  sizeLabel: '约 1.3MB'
};
