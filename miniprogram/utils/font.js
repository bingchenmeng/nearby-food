/**
 * 按需下载宋体（思源宋体 SC 子集，SIL OFL 授权，可自由分发）
 *
 * 为什么不在小程序包里直接带字体：主包有 2MB 限制，塞 1.3MB 字体进去所有人
 * 都得下载，而我们只有一部分人想看宋体。所以做成“想要就点一下下载”。
 *
 * 缓存策略：字体文件本身挂在云存储，loadFontFace 每次冷启动都要重新取一次
 * 临时链接（链接 2 小时过期）。所以这里做两层：
 *   1. 记住上一次能用的 URL，还在有效期内就直接用
 *   2. 失效了再重新解析（先试客户端直取，失败再走云函数）
 */
const FONT_FAMILY = 'FoodSerif';
const FONT_FILE_ID =
  'cloud://cloud1-d7gf7iqage0a21941.636c-cloud1-d7gf7iqage0a21941-1511111577/fonts/serif-subset.woff2';

const STATE_KEY = 'shiyu_font_state';
const URL_KEY = 'shiyu_font_url';
const URL_TTL = 90 * 60 * 1000; // 保守取 90 分钟（实际 2 小时）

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

function cachedUrl() {
  try {
    const cached = wx.getStorageSync(URL_KEY);
    if (cached && cached.url && Date.now() - cached.at < URL_TTL) return cached.url;
  } catch (e) {}
  return '';
}

function rememberUrl(url) {
  try {
    wx.setStorageSync(URL_KEY, { url, at: Date.now() });
  } catch (e) {}
}

function isDownloaded() {
  const s = state();
  return !!(s && s.done);
}

async function resolveUrl() {
  const cached = cachedUrl();
  if (cached) return cached;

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
  const url = (res.result && res.result.url) || '';
  if (!url) throw new Error('字体文件还没上传到云存储');
  rememberUrl(url);
  return url;
}

/**
 * 加载字体进当前会话。已加载过会直接返回。
 */
async function load() {
  if (isDownloaded() && loaded) return true;

  const url = await resolveUrl();

  await new Promise((resolve, reject) => {
    wx.loadFontFace({
      family: FONT_FAMILY,
      source: `url("${url}")`,
      global: true,
      scopes: ['webview', 'native'],
      success: resolve,
      fail: reject
    });
  });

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
