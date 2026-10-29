const { resolveCloudImageUrls } = require('../../utils/format');
const fav = require('../../utils/fav');
const theme = require('../../utils/theme');
const font = require('../../utils/font');
const LOCAL_FOODS = require('../../data/foods');

const SEG_ORDER = ['all', 'want', 'been'];
const FEATURED_COUNT = 3;

function buildPriceLabel(food) {
  if (food.priceValue !== null && food.priceValue !== undefined && food.priceValue !== '') {
    return `人均 ¥${food.priceValue}`;
  }
  return '';
}

// 精选大卡：有图 + 有理由才拿得出手。
// 以前是「前 3 条」= 最新 3 条，结果 0021-0023 三条都没有图，首屏是一整屏渐变占位。
// 现在把挑选交给数据：先筛「有图且有理由」，再按信息完整度排（菜品名 > 价格 > 菜系），
// 同分保持原顺序（createdAt 倒序），保证大图卡上不会出现半空的记录。
function pickFeatured(list) {
  const EMPTY_REASON = ['', '暂无推荐理由'];

  const candidates = list.filter(
    food =>
      (food.imageUrl || food.imageFileID) &&
      food.reason &&
      EMPTY_REASON.indexOf(food.reason) === -1
  );

  const score = food => {
    let value = 0;
    if (food.dishName) value += 4;
    if (food.priceValue || food.priceLabel) value += 2;
    if (food.cuisine && food.cuisine !== '其他') value += 1;
    return value;
  };

  return candidates
    .map((food, index) => ({ food, index, score: score(food) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, FEATURED_COUNT)
    .map(item => item.food);
}

Page({
  data: {
    foods: [],
    filteredFoods: [],
    keyword: '',
    cuisines: ['全部'],
    activeCuisine: '全部',
    listMode: 'all',
    segIndex: 0,
    favCounts: { want: 0, been: 0 },
    loading: true,

    themeClass: '',
    displayCount: 0,

    // 外观设置（页内滑层，不走路由）
    settingsVisible: false,
    themes: theme.THEMES,
    fonts: theme.FONTS,
    themeId: 'moss',
    fontId: 'sans',
    fontReady: false,
    downloading: false,
    fontSize: font.sizeLabel,
    pinned: false,
    featuredCount: FEATURED_COUNT,

    randomVisible: false,
    random: null,
    rolling: false,
    favBounce: false
  },

  onShow() {
    theme.apply(this);
    this.syncAppearance();
    this.loadFoods();
  },

  syncAppearance() {
    this.setData({
      themeId: theme.getThemeId(),
      fontId: theme.getFontId(),
      fontReady: font.isDownloaded()
    });
  },

  // ---------- 外观设置 ----------

  openSettings() {
    this.syncAppearance();
    wx.vibrateShort({ type: 'light' });
    this.setData({ settingsVisible: true });
  },

  closeSettings() {
    this.setData({ settingsVisible: false });
  },

  onPickTheme(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.themeId) return;

    theme.setThemeId(id);
    wx.vibrateShort({ type: 'light' });
    theme.apply(this);
    this.syncAppearance();
  },

  async onPickFont(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.fontId && (id !== 'serif' || this.data.fontReady)) return;

    wx.vibrateShort({ type: 'light' });

    if (id !== 'serif') {
      theme.setFontId(id);
      theme.apply(this);
      this.syncAppearance();
      return;
    }

    if (this.data.downloading) return;

    if (!font.isDownloaded()) {
      this.setData({ downloading: true });
      wx.showLoading({ title: '正在下载宋体…', mask: true });
    }

    try {
      await font.load();
      theme.setFontId('serif');
      wx.hideLoading();
      wx.showToast({ title: '宋体已启用', icon: 'none' });
    } catch (err) {
      console.warn('宋体加载失败', err);
      wx.hideLoading();
      wx.showToast({ title: '下载失败，先退回黑体', icon: 'none' });
      theme.setFontId('sans');
    } finally {
      this.setData({ downloading: false });
      theme.apply(this);
      this.syncAppearance();
    }
  },

  resetAppearance() {
    theme.setThemeId('moss');
    theme.setFontId('sans');
    theme.apply(this);
    this.syncAppearance();
    wx.showToast({ title: '已恢复默认', icon: 'none' });
  },

  onHide() {
    this.clearTimers();
  },

  onUnload() {
    this.clearTimers();
  },

  clearTimers() {
    if (this.rollTimer) {
      clearInterval(this.rollTimer);
      this.rollTimer = null;
    }
    if (this.countTimer) {
      clearInterval(this.countTimer);
      this.countTimer = null;
    }
  },

  // 页面滚动：只切一个阴影状态。
  // 注意别再让它改高度 —— 以前这里是「大标题折叠」，折叠会让文档高度瞬间少一屏，
  // 吸顶区跟着弹上弹下，就是下拉时的抖动来源。
  onPageScroll(e) {
    const top = e.scrollTop;
    const pinned = this.data.pinned;

    if (!pinned && top > 170) {
      this.setData({ pinned: true });
    } else if (pinned && top < 110) {
      this.setData({ pinned: false });
    }
  },

  async onPullDownRefresh() {
    await this.loadFoods();
    wx.stopPullDownRefresh();
  },

  async loadFoods() {
    // 只有首屏没数据时才显示骨架屏；下拉刷新保留旧列表，页面高度不会突然变化
    this.setData({ loading: !this.data.foods.length });

    // 内容以本地数据包为准：改完表格 → node tools/build-miniprogram-data.js → 点编译就能看到。
    // 云端只做两件事：把 imageFileID 换成临时链接；把早期按 _id 存的收藏迁到记录 ID。
    let cloudFoods = [];

    try {
      const res = await wx.cloud.callFunction({
        name: 'getFoods',
        data: { limit: 100 }
      });
      cloudFoods = (res.result && res.result.foods) || [];
      fav.migrateLegacy(cloudFoods);
    } catch (e) {
      console.warn('云端数据读取失败，仅用本地数据渲染（图片显示占位）', e);
    }

    const cloudMap = {};
    cloudFoods.forEach(item => {
      if (item.sourceRecordId) cloudMap[item.sourceRecordId] = item;
    });

    try {
      const source = LOCAL_FOODS.length ? LOCAL_FOODS : cloudFoods;
      const urlMap = await resolveCloudImageUrls(source.map(item => item.imageFileID));
      const favMap = fav.statMap();

      const list = source.map(food => {
        const cloud = cloudMap[food.sourceRecordId] || {};
        return {
          ...food,
          _id: food._id || cloud._id,
          imageUrl: cloud.imageUrl || urlMap[food.imageFileID] || '',
          priceText: food.priceText || '价格待补充',
          priceLabel: buildPriceLabel(food),
          reason: food.reason || '暂无推荐理由',
          cuisine: food.cuisine || '其他',
          soloFriendly: food.soloFriendly || '',
          verificationStatus: food.verificationStatus || '待核实',
          favState: favMap[food._id] || ''
        };
      });

      // 展示顺序在这里定，不依赖 data/foods.js 里的行序：
      // 那个文件按记录 ID 稳定排序输出，多人加数据时 diff 只有新增的那几行。
      list.sort((a, b) => {
        const ta = String(a.createdAt || '');
        const tb = String(b.createdAt || '');
        if (ta !== tb) return ta < tb ? 1 : -1;
        return String(a._id || '').localeCompare(String(b._id || ''));
      });

      const cuisines = this.buildCuisines(list);
      const activeCuisine = cuisines.includes(this.data.activeCuisine)
        ? this.data.activeCuisine
        : '全部';

      this.setData({
        foods: list,
        cuisines,
        activeCuisine,
        favCounts: fav.counts(),
        loading: false
      });
      this.applyFilters();

      // 数字滚动只在第一次进来时跑
      if (!this.data.displayCount && list.length) {
        this.animateCount(list.length);
      }
    } catch (e) {
      console.error('加载美食失败', e);
      this.setData({ loading: false, foods: [], filteredFoods: [] });
      wx.showToast({ title: '加载失败，请检查 data/foods.js', icon: 'none' });
    }
  },

  animateCount(target) {
    if (this.countTimer) clearInterval(this.countTimer);

    const step = Math.max(1, Math.ceil(target / 16));
    let current = 0;

    this.countTimer = setInterval(() => {
      current = Math.min(target, current + step);
      this.setData({ displayCount: current });

      if (current >= target) {
        clearInterval(this.countTimer);
        this.countTimer = null;
      }
    }, 42);
  },

  buildCuisines(list) {
    const count = {};

    list.forEach(food => {
      const key = food.cuisine || '其他';
      count[key] = (count[key] || 0) + 1;
    });

    const sorted = Object.keys(count).sort((a, b) => count[b] - count[a]);
    return ['全部', ...sorted];
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value });
    this.applyFilters();
  },

  clearKeyword() {
    this.setData({ keyword: '' });
    this.applyFilters();
  },

  onCuisineTap(e) {
    this.setData({ activeCuisine: e.currentTarget.dataset.value });
    this.applyFilters();
  },

  onListModeTap(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ listMode: mode, segIndex: SEG_ORDER.indexOf(mode) });
    this.applyFilters();
  },

  applyFilters() {
    const keyword = this.data.keyword.trim().toLowerCase();
    const cuisine = this.data.activeCuisine;
    const listMode = this.data.listMode;

    const filteredFoods = this.data.foods.filter(food => {
      const cuisineMatch = cuisine === '全部' || food.cuisine === cuisine;

      const modeMatch =
        listMode === 'all' ||
        (listMode === 'want' && food.favState === 'want') ||
        (listMode === 'been' && food.favState === 'been');

      const text = [
        food.restaurantName,
        food.dishName,
        food.city,
        food.district,
        food.cuisine,
        food.reason,
        ...(food.tasteTags || [])
      ]
        .join(' ')
        .toLowerCase();

      return cuisineMatch && modeMatch && (!keyword || text.includes(keyword));
    });

    // 精选置顶：大图卡的条数跟着实际候选走，候选不足 3 条就让剩余条目直接用行卡
    const featured = pickFeatured(filteredFoods);
    const featuredIds = {};
    featured.forEach(food => {
      featuredIds[food._id] = true;
    });
    const rest = filteredFoods.filter(food => !featuredIds[food._id]);

    this.setData({
      filteredFoods: featured.concat(rest),
      featuredCount: featured.length
    });
  },

  openDetail(e) {
    // 长按已经弹了菜单，就别再跳详情
    if (this.suppressTap) return;

    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/detail/detail?id=${encodeURIComponent(id)}` });
  },

  // 长按卡片：快捷收藏
  onCardLongPress(e) {
    const id = e.currentTarget.dataset.id;
    const food = this.data.foods.find(item => item._id === id);
    if (!food) return;

    this.suppressTap = true;
    setTimeout(() => {
      this.suppressTap = false;
    }, 600);

    wx.vibrateShort({ type: 'light' });

    const actions = [];
    if (food.favState !== 'want') actions.push({ label: '加入想去', type: 'want' });
    if (food.favState !== 'been') actions.push({ label: '标记去过', type: 'been' });
    if (food.favState) actions.push({ label: '取消标记', type: food.favState });

    wx.showActionSheet({
      itemList: actions.map(action => action.label),
      success: res => {
        const action = actions[res.tapIndex];
        if (!action) return;
        const next = fav.toggle(id, action.type);
        this.applyFavState(id, next);
      }
    });
  },

  applyFavState(id, next) {
    const list = this.data.foods.map(food =>
      food._id === id ? { ...food, favState: next } : food
    );

    this.setData({
      foods: list,
      favCounts: fav.counts(),
      random:
        this.data.random && this.data.random._id === id
          ? { ...this.data.random, favState: next }
          : this.data.random
    });
    this.applyFilters();
  },

  // ---------- 今天吃啥 ----------

  currentPool() {
    return this.data.filteredFoods.length ? this.data.filteredFoods : this.data.foods;
  },

  goRandom() {
    const pool = this.currentPool();

    if (!pool.length) {
      wx.showToast({ title: '清单是空的，先下拉刷新', icon: 'none' });
      return;
    }

    this.startRoll(pool, 11);
  },

  reroll() {
    const pool = this.currentPool();
    if (!pool.length) return;
    this.startRoll(pool, 7);
  },

  // 抽卡动画：快速轮播 → 减速停下
  startRoll(pool, ticks) {
    if (this.rollTimer) clearInterval(this.rollTimer);

    this.setData({ randomVisible: true, rolling: true });

    let count = 0;

    this.rollTimer = setInterval(() => {
      count += 1;

      const index = Math.floor(Math.random() * pool.length);
      this.setData({ random: pool[index] });

      if (count >= ticks) {
        clearInterval(this.rollTimer);
        this.rollTimer = null;
        this.setData({ rolling: false, random: this.pickRandom(pool) });
        wx.vibrateShort({ type: 'medium' });
      }
    }, 62);
  },

  pickRandom(pool) {
    if (!pool.length) return null;
    if (pool.length === 1) return pool[0];

    const currentId = this.data.random && this.data.random._id;
    let next = pool[Math.floor(Math.random() * pool.length)];
    let guard = 0;

    while (next._id === currentId && guard < 8) {
      next = pool[Math.floor(Math.random() * pool.length)];
      guard += 1;
    }

    return next;
  },

  closeRandom() {
    if (this.rollTimer) {
      clearInterval(this.rollTimer);
      this.rollTimer = null;
    }
    this.setData({ randomVisible: false, rolling: false });
  },

  noop() {},

  goRandomDetail() {
    const item = this.data.random;
    if (!item) return;
    this.setData({ randomVisible: false });
    wx.navigateTo({ url: `/pages/detail/detail?id=${encodeURIComponent(item._id)}` });
  },

  toggleRandomFav() {
    const item = this.data.random;
    if (!item) return;

    const next = fav.toggle(item._id, 'want');
    wx.vibrateShort({ type: 'light' });
    this.applyFavState(item._id, next);
    this.setData({ favBounce: true });
    setTimeout(() => this.setData({ favBounce: false }), 320);
  },

  // ---------- 分享 ----------

  onShareAppMessage() {
    const count = this.data.foods.length || 31;
    const cover = this.data.foods.find(item => item.imageUrl);

    return {
      title: `这附近 ${count} 家，我替你吃过了`,
      path: '/pages/index/index',
      imageUrl: cover ? cover.imageUrl : ''
    };
  },

  onShareTimeline() {
    const count = this.data.foods.length || 31;
    return { title: `这附近 ${count} 家，我替你吃过了` };
  }
});
