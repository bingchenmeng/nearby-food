/**
 * 本地收藏：想去 / 去过
 *
 * 全部存在 wx storage，不上云、不产生任何用户内容，审核上等于不存在。
 * 结构：{ want: [recordId], been: [recordId] }，同一条只能在一侧。
 */
const KEY = 'shiyu_favs_v1';

function readAll() {
  try {
    const raw = wx.getStorageSync(KEY);
    if (!raw || typeof raw !== 'object') return { want: [], been: [] };
    return {
      want: Array.isArray(raw.want) ? raw.want : [],
      been: Array.isArray(raw.been) ? raw.been : []
    };
  } catch (e) {
    return { want: [], been: [] };
  }
}

function writeAll(data) {
  try {
    wx.setStorageSync(KEY, data);
  } catch (e) {
    console.warn('收藏保存失败', e);
  }
}

function getState(id) {
  if (!id) return '';
  const all = readAll();
  if (all.been.indexOf(id) > -1) return 'been';
  if (all.want.indexOf(id) > -1) return 'want';
  return '';
}

/**
 * 点同一个状态 = 取消；点另一个 = 转移（想去 ↔ 去过 互斥）
 * 返回切换后的状态，方便页面直接 setData
 */
function toggle(id, type) {
  if (!id || (type !== 'want' && type !== 'been')) return '';

  const all = readAll();
  const isIn = all[type].indexOf(id) > -1;

  // 先从两边都摘掉
  all.want = all.want.filter(item => item !== id);
  all.been = all.been.filter(item => item !== id);

  let next = '';
  if (!isIn) {
    all[type].push(id);
    next = type;
  }

  writeAll(all);
  return next;
}

function counts() {
  const all = readAll();
  return { want: all.want.length, been: all.been.length };
}

function statMap() {
  const all = readAll();
  const map = {};
  all.want.forEach(id => {
    map[id] = 'want';
  });
  all.been.forEach(id => {
    map[id] = 'been';
  });
  return map;
}

module.exports = {
  KEY,
  readAll,
  getState,
  toggle,
  counts,
  statMap
};
