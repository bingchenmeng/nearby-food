const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const db = cloud.database();
const _ = db.command;

const DAILY_LIMIT = 3; // 每个用户每天最多投稿数

function cleanText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

/**
 * 内容安全检测（微信平台对 UGC 的硬性要求）。
 * 需要在云开发控制台开启「云调用」权限；未开通时这里软失败，不阻塞投稿，
 * 但正式上线前必须改成硬失败（return 拦截）。
 */
async function checkTextSafety(content) {
  if (!content) return { ok: true };

  try {
    const res = await cloud.openapi.security.msgSecCheck({
      content: content.slice(0, 2500),
      version: 2,
      scene: 2,
      openid: cloud.getWXContext().OPENID
    });
    const suggest = res && res.result && res.result.suggest;
    if (suggest === 'risky') return { ok: false, reason: '内容可能包含违规信息' };
    return { ok: true };
  } catch (e) {
    console.warn('msgSecCheck 不可用（未开通云调用或未认证），已跳过:', e.errCode || e.message);
    return { ok: true, skipped: true };
  }
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();

  if (!OPENID) {
    return { success: false, message: '无法识别用户身份' };
  }

  const restaurantName = cleanText(event.restaurantName, 100);
  const dishName = cleanText(event.dishName, 200);
  const reason = cleanText(event.reason, 1000);

  if (!restaurantName || !dishName || !reason) {
    return { success: false, message: '餐厅、菜品和推荐理由为必填项' };
  }

  const rawPrice = event.priceValue;
  const price =
    rawPrice === null || rawPrice === '' || rawPrice === undefined
      ? null
      : Number(rawPrice);

  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 100000)) {
    return { success: false, message: '人均价格格式不正确' };
  }

  // 每人每天投稿上限，防止刷内容
  const DAY = 24 * 60 * 60 * 1000;
  const since = new Date(Date.now() - DAY).toISOString();

  const todayCount = await db
    .collection('foods')
    .where({ createdBy: OPENID, createdAt: _.gte(since) })
    .count()
    .catch(() => ({ total: 0 }));

  if ((todayCount.total || 0) >= DAILY_LIMIT) {
    return {
      success: false,
      message: `每天最多分享 ${DAILY_LIMIT} 条，明天再来吧`
    };
  }

  // 同店同菜的重复提交，直接拦截
  const duplicated = await db
    .collection('foods')
    .where({ createdBy: OPENID, restaurantName, dishName })
    .limit(1)
    .get()
    .catch(() => ({ data: [] }));

  if (duplicated.data && duplicated.data.length) {
    return { success: false, message: '你已经分享过这条记录了' };
  }

  // 内容安全检测
  const safety = await checkTextSafety(
    [restaurantName, dishName, reason, event.notes, event.environment].join('\n')
  );

  if (!safety.ok) {
    return { success: false, message: safety.reason };
  }

  const doc = {
    restaurantName,
    dishName,
    reason,

    city: cleanText(event.city, 40),
    district: cleanText(event.district, 60),
    cuisine: cleanText(event.cuisine, 40) || '其他',

    priceValue: price,
    priceText:
      cleanText(event.priceText, 40) ||
      (price === null ? '价格待补充' : `约 ${price} 元`),

    tasteTags: Array.isArray(event.tasteTags)
      ? event.tasteTags.map(tag => cleanText(tag, 20)).filter(Boolean).slice(0, 10)
      : [],

    environment: cleanText(event.environment, 1000),
    notes: cleanText(event.notes, 1000),
    imageFileID: cleanText(event.imageFileID, 500),

    mealType: '堂食',
    soloFriendly: '未填写',
    source: '用户投稿',

    verifiedAt: '',
    verificationStatus: '待核实',

    createdAt: new Date().toISOString(),
    createdBy: OPENID,

    // 关键：投稿不直接公开，进审核队列。管理员在云开发控制台改成 published 才展示
    status: 'pending',
    safetySkipped: !!safety.skipped,

    reportCount: 0
  };

  const result = await db.collection('foods').add({ data: doc });

  return {
    success: true,
    id: result._id,
    pending: true,
    message: '已提交，审核通过后会出现在首页'
  };
};
