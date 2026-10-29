const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();

/**
 * 表格维护版导入：只读模式的「后台」。
 *
 * 用途：维护者改完金山表格 → 跑 tools/xlsx2json.py → 在云开发控制台「云函数测试」
 *      把 foods 数组粘进来调用本函数，按 sourceRecordId 做 upsert，不会产生重复记录。
 *
 * 安全：
 *   - 必须带上 SYNC_TOKEN，前端页面没有任何入口调用它，普通用户也猜不到 token
 *   - 默认 upsert，绝不删除任何数据
 *   - mode: 'replace' 才会把「表格里已删掉的记录」下架（status 改成 hidden），不是物理删除
 */

// 改成一串自己的随机字符，然后同步改 tools/sync.sh 里的 TOKEN
const SYNC_TOKEN = 'shiyu-sync-2026-6f3a91';

const FIELDS = [
  'restaurantName',
  'dishName',
  'mealType',
  'province',
  'city',
  'district',
  'cuisine',
  'reason',
  'recommender',
  'soloFriendly',
  'environment',
  'notes',
  'source',
  'verifiedAt',
  'verifiedNote',
  'verificationStatus',
  'sourceRecordId',
  'imageFileID',
  'priceValue',
  'priceText',
  'tasteTags'
];

function pick(record) {
  const doc = {};
  FIELDS.forEach(field => {
    if (record[field] !== undefined && record[field] !== null && record[field] !== '') {
      doc[field] = record[field];
    }
  });
  return doc;
}

exports.main = async (event) => {
  const { token, foods, mode = 'upsert', dryRun = false } = event || {};

  if (token !== SYNC_TOKEN) {
    return { success: false, message: 'token 不正确' };
  }

  if (!Array.isArray(foods) || !foods.length) {
    return { success: false, message: 'foods 必须是非空数组' };
  }

  const collection = db.collection('foods');
  const now = new Date().toISOString();

  const stats = { added: 0, updated: 0, unchanged: 0, hidden: 0, skipped: 0, errors: [] };
  const seenIds = [];

  for (const record of foods) {
    const sourceRecordId = String(record.sourceRecordId || '').trim();

    // 店名是唯一硬性要求；菜品缺失（表里只填了店名的行）照样同步，只是卡片上菜品行为空
    if (!record.restaurantName) {
      stats.skipped += 1;
      stats.errors.push(`缺少店名：${JSON.stringify(record).slice(0, 80)}`);
      continue;
    }

    if (!record.dishName) {
      stats.warn = (stats.warn || 0) + 1;
    }

    const doc = pick(record);

    try {
      // 先按表格记录ID找，找不到再按「店名+菜品」兜底（兼容早期导入的数据）
      let existing = null;

      if (sourceRecordId) {
        const byId = await collection.where({ sourceRecordId }).limit(1).get();
        existing = (byId.data || [])[0] || null;
      }

      if (!existing) {
        const byName = await collection
          .where({ restaurantName: doc.restaurantName, dishName: doc.dishName })
          .limit(1)
          .get();
        existing = (byName.data || [])[0] || null;
      }

      if (existing) {
        seenIds.push(existing._id);

        if (dryRun) {
          stats.updated += 1;
          continue;
        }

        await collection.doc(existing._id).update({
          data: Object.assign({}, doc, {
            status: 'published',
            updatedAt: now,
            // 图片沿用已上传的 fileID，表格里没有就保留原值
            imageFileID: doc.imageFileID || existing.imageFileID || ''
          })
        });
        stats.updated += 1;
      } else {
        if (dryRun) {
          stats.added += 1;
          continue;
        }

        const result = await collection.add({
          data: Object.assign({}, doc, {
            status: 'published',
            reportCount: 0,
            createdAt: now,
            updatedAt: now
          })
        });
        seenIds.push(result._id);
        stats.added += 1;
      }
    } catch (e) {
      stats.errors.push(`${record.restaurantName || '?'}: ${e.message}`);
    }
  }

  // 表格里删掉的记录：不物理删除，只是下架（status=hidden），随时能恢复
  if (mode === 'replace' && !dryRun) {
    try {
      // 重新取一个干净的查询对象，避免带上循环里最后一次 where 条件
      const all = await db.collection('foods').limit(200).get();
      const stale = (all.data || []).filter(
        item => seenIds.indexOf(item._id) === -1 && item.status !== 'hidden'
      );

      for (const item of stale) {
        await db.collection('foods').doc(item._id).update({
          data: { status: 'hidden', updatedAt: now }
        });
        stats.hidden += 1;
      }
    } catch (e) {
      stats.errors.push(`下架阶段失败: ${e.message}`);
    }
  }

  return { success: true, dryRun, mode, stats };
};
