const { resolveCloudImageUrls } = require('../../utils/format');
const fav = require('../../utils/fav');
const theme = require('../../utils/theme');

Page({
  data: {
    food: null,
    favState: '',
    loading: true,
    themeClass: ''
  },

  onLoad(options) {
    this.foodId = options.id || '';
    this.loadDetail();
  },

  onShow() {
    theme.apply(this);
    // 从别的页面回来时刷新收藏态（比如首页随机卡片里点过）
    if (this.foodId) this.setData({ favState: fav.getState(this.foodId) });
  },

  async loadDetail() {
    if (!this.foodId) return;

    try {
      const res = await wx.cloud.callFunction({
        name: 'getFoods',
        data: { id: this.foodId }
      });

      const food = res.result && res.result.food;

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
        favState: fav.getState(this.foodId),
        food: {
          ...food,
          metaLine: meta || '暂无地区信息',
          imageUrl: food.imageUrl || urlMap[food.imageFileID] || '',
          tasteTags: food.tasteTags || [],
          priceText: food.priceText || '价格待补充',
          priceLabel:
            food.priceValue !== null && food.priceValue !== undefined && food.priceValue !== ''
              ? `人均 ¥${food.priceValue}`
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
      return { title: '北科大周边亲测好吃的小店', path: '/pages/index/index' };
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
        : '北科大周边亲测好吃的小店'
    };
  }
});
