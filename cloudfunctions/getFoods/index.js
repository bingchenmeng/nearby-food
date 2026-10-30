const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

/**
 * 只读模式（v2）：内容由维护者在「金山表格 → 导入」流程里更新，用户只能浏览。
 *
 * 可见性规则：
 *   - status 缺省（老数据 / 表格导入的数据）→ 可见
 *   - status === 'published' → 可见
 *   - status === 'hidden'    → 不返回（下架用）
 *
 * 云函数有管理员权限，取临时链接不受存储「仅创建者可读写」限制。
 * 这里统一把 imageFileID 换成可直接给 <image src> 用的 https 链接。
 */
function isVisible(doc) {
  return !doc.status || doc.status === 'published';
}

async function attachImageUrls(foods) {
  const ids = Array.from(
    new Set(
      foods
        .map(item => item.imageFileID)
        .filter(id => id && String(id).startsWith('cloud://'))
    )
  );

  if (!ids.length) {
    return foods.map(item => Object.assign({}, item, { imageUrl: '' }));
  }

  const urlMap = {};

  // getTempFileURL 单次最多 50 个
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    try {
      const res = await cloud.getTempFileURL({ fileList: chunk });
      (res.fileList || []).forEach(file => {
        if (file.fileID && file.tempFileURL) {
          urlMap[file.fileID] = file.tempFileURL;
        }
      });
    } catch (e) {
      console.error('getTempFileURL failed', e);
    }
  }

  return foods.map(item =>
    Object.assign({}, item, { imageUrl: urlMap[item.imageFileID] || '' })
  );
}

exports.main = async (event) => {
  const { id, limit = 100 } = event || {};

  // 单条详情
  if (id) {
    try {
      const result = await db.collection('foods').doc(String(id)).get();
      const food = result.data || null;
      if (!food || !isVisible(food)) return { food: null };

      const [withUrl] = await attachImageUrls([food]);
      return { food: withUrl };
    } catch (e) {
      return { food: null };
    }
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 100);

  try {
    const result = await db
      .collection('foods')
      .orderBy('createdAt', 'desc')
      .limit(safeLimit)
      .get();

    const visible = (result.data || []).filter(isVisible);
    const foods = await attachImageUrls(visible);
    return { foods };
  } catch (e) {
    // 老数据可能没有 createdAt 字段，兜底再来一次
    try {
      const result = await db.collection('foods').limit(safeLimit).get();
      const visible = (result.data || []).filter(isVisible);
      const foods = await attachImageUrls(visible);
      return { foods };
    } catch (e2) {
      console.error('getFoods failed', e2);
      return { foods: [], error: e2.message };
    }
  }
};
