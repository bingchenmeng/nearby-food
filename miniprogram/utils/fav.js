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

/**
 * 一次性迁移：早期收藏是按云端 _id 存的，现在页面统一拿 sourceRecordId 当 id。
 * 传进来的云端记录同时带 _id 和 sourceRecordId，把旧 key 下的收藏搬到新 key，重复执行安全。
 */
function migrateLegacy(cloudFoods) {
  if (!Array.isArray(cloudFoods) || !cloudFoods.length) return 0;

  const all = readAll();
  let moved = 0;

  cloudFoods.forEach(item => {
    const oldId = item && item._id;
    const newId = item && item.sourceRecordId;
    if (!oldId || !newId || oldId === newId) return;

    ['want', 'been'].forEach(type => {
      const idx = all[type].indexOf(oldId);
      if (idx === -1) return;
      all[type].splice(idx, 1);
      if (all[type].indexOf(newId) === -1) all[type].push(newId);
      moved += 1;
    });
  });

  if (moved) {
    writeAll(all);
    console.log(`收藏已迁移 ${moved} 条到记录 ID`);
  }
  return moved;
}

module.exports = {
  KEY,
  readAll,
  migrateLegacy,
  getState,
  toggle,
  counts,
  statMap
};
