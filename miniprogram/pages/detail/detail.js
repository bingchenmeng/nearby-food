const { resolveCloudImageUrls } = require('../../utils/format');
const fav = require('../../utils/fav');
const theme = require('../../utils/theme');
const LOCAL_FOODS = require('../../data/foods');
// 位置模块缺失时（开发者工具没收录新文件 / 没重新编译）不能让整页崩，退化成「没有导航」
let locationUtil = null;
try {
  locationUtil = require('../../utils/location');
} catch (err) {
  console.error('utils/location.js 没被打进包，详情页暂时不显示导航；请重新编译（Ctrl+B）', err);
}
const getStoreLocation = (locationUtil && locationUtil.getStoreLocation) || function () { return null; };
const getLocationView = (locationUtil && locationUtil.getLocationView) || function () {
  return { address: '', canNavigate: false };
};

// 本地数据包按 _id（= sourceRecordId）建索引，详情页先查它
const LOCAL_MAP = {};
LOCAL_FOODS.forEach(item => {
  if (item._id) LOCAL_MAP[item._id] = item;
});

Page({
  data: {
    statusTop: 24,
    food: null,
    favState: '',
    loading: true,
    openingLocation: false,
    storeLocation: { address: '', canNavigate: false },
    themeClass: ''
  },

  onLoad(options) {
    try { const info = wx.getWindowInfo(); this.setData({ statusTop: info.statusBarHeight || 24 }); } catch (e) {}
    this.foodId = options.id || '';
    this.loadDetail();
  },

  onShow() {
    theme.apply(this);
    // 从别的页面回来时刷新收藏态（比如首页随机卡片里点过）
    if (this.foodId) this.setData({ favState: fav.getState(this.foodId) });
  },

  async loadDetail() {
    if (!this.foodId) { this.setData({ loading: false }); return; }

    let local = LOCAL_MAP[this.foodId] || null;
    let cloudFood = null;

    // 云端只用来补图片临时链接（以及兼容早期按云端 _id 分享出去的链接）
    try {
      const res = await wx.cloud.callFunction({
        name: 'getFoods',
        data: { id: this.foodId }
      });
      cloudFood = (res.result && res.result.food) || null;
    } catch (e) {
      console.warn('云端详情读取失败，使用本地数据', e);
    }

    if (!local && cloudFood) local = LOCAL_MAP[cloudFood.sourceRecordId] || null;
    const food = local
      ? Object.assign({}, local, { imageUrl: (cloudFood && cloudFood.imageUrl) || '' })
      : cloudFood;

    try {
      if (!food) {
        this.setData({ loading: false });
        wx.showToast({ title: '没有找到这条记录', icon: 'none' });
        return;
      }

      const urlMap = await resolveCloudImageUrls([food.imageFileID]);

      const meta = [food.city, food.district]
        .map(item => String(item || '').trim())
        .filter(Boolean)
        .join(' · ');

      this.setData({
        loading: false,
        storeLocation: getLocationView(food),
        favState: fav.getState(this.foodId),
        food: {
          ...food,
          metaLine: meta || '暂无地区信息',
          imageUrl: food.imageUrl || urlMap[food.imageFileID] || '',
          tasteTags: food.tasteTags || [],
          priceText: food.priceText || '价格待补充',
          priceLabel:
            food.priceValue !== null && food.priceValue !== undefined && food.priceValue !== ''
              ? `¥${food.priceValue}`
              : '',
          verificationStatus: food.verificationStatus || '待核实'
        }
      });
    } catch (e) {
      console.error(e);
      this.setData({ loading: false });
      wx.showToast({ title: '详情加载失败', icon: 'none' });
    }
  },

  goBack() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else wx.reLaunch({ url: '/pages/index/index' });
  },

  onNavigate() {
    const location = getStoreLocation(this.data.food);
    if (!location || !location.address || this.data.openingLocation) return;
    this.setData({ openingLocation: true });
    const failed = err => {
      console.warn('打开店铺地图失败', err);
      // 用户主动取消时不弹出错误。
      if (String((err && err.errMsg) || '').toLowerCase().includes('cancel')) return;
      wx.showModal({
        title: '暂时无法打开地图',
        content: '可以复制店名和地址，到地图软件搜索。',
        confirmText: '复制地址',
        success: res => {
          if (res.confirm) this.onCopyAddress();
        }
      });
    };
    try {
      wx.openLocation({
        ...location,
        scale: 18,
        fail: failed,
        complete: () => this.setData({ openingLocation: false })
      });
    } catch (err) {
      this.setData({ openingLocation: false });
      failed(err);
    }
  },

  onCopyAddress() {
    const food = this.data.food;
    if (!food || !String(food.address || '').trim()) {
      wx.showToast({ title: '地址待补充', icon: 'none' });
      return;
    }
    wx.setClipboardData({
      data: [food.locationName || food.restaurantName, food.address].filter(Boolean).join(' · '),
      fail: () => wx.showToast({ title: '复制失败，请重试', icon: 'none' })
    });
  },

  // 保留新版 UI 的事件名，录入工具和导航共用同一份校验。
  copyAddress() { this.onCopyAddress(); },
  openLocation() { this.onNavigate(); },

  onToggleFav(e) {
    const type = e.currentTarget.dataset.type;
    if (!this.foodId) return;

    const next = fav.toggle(this.foodId, type);
    this.setData({ favState: next });
    wx.vibrateShort({ type: 'light' });

    const tips = {
      want: '已加入想去',
      been: '已标记去过',
      '': '已取消'
    };
    wx.showToast({ title: tips[next] || '已更新', icon: 'none', duration: 900 });
  },

  onShareAppMessage() {
    const food = this.data.food;
    if (!food) {
      return { title: '附近美食 · 校园周边清单', path: '/pages/index/index' };
    }

    // 菜品名经常是一整串，只取第一道，分享标题才不会爆掉
    const firstDish = food.dishName ? String(food.dishName).split(/[，,、；;]/)[0].trim() : '';

    return {
      title: `${food.restaurantName}${firstDish ? ' · ' + firstDish : ''}`,
      path: `/pages/detail/detail?id=${encodeURIComponent(this.foodId)}`,
      imageUrl: food.imageUrl || ''
    };
  },

  onShareTimeline() {
    const food = this.data.food;
    return {
      title: food
        ? `${food.restaurantName}${food.priceText ? ' · ' + food.priceText : ''}`
        : '附近美食 · 校园周边清单'
    };
  }
});
