const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();

  if (!OPENID) {
    return { success: false, message: '无法识别用户身份' };
  }

  const foodId = String(event.foodId || '').trim();
  const reason = String(event.reason || '').trim().slice(0, 100);
  const description = String(event.description || '').trim().slice(0, 1000);

  if (!foodId || !reason) {
    return { success: false, message: '举报信息不完整' };
  }

  const target = await db
    .collection('foods')
    .doc(foodId)
    .get()
    .catch(() => null);

  if (!target || !target.data) {
    return { success: false, message: '记录不存在' };
  }

  await db.collection('reports').add({
    data: {
      foodId,
      reason,
      description,
      reporterOpenid: OPENID,
      status: 'pending',
      createdAt: new Date().toISOString()
    }
  });

  // 举报计数 +1，方便后续做自动隐藏策略
  await db
    .collection('foods')
    .doc(foodId)
    .update({ data: { reportCount: _.inc(1) } })
    .catch(() => null);

  return { success: true };
};
