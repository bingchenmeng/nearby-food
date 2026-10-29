const theme = require('../../utils/theme');
const font = require('../../utils/font');

Page({
  data: {
    themes: theme.THEMES,
    fonts: theme.FONTS,
    themeId: 'moss',
    fontId: 'sans',
    fontReady: false,
    downloading: false,
    fontSize: font.sizeLabel,
    themeClass: ''
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    theme.apply(this);
    this.setData({
      themeId: theme.getThemeId(),
      fontId: theme.getFontId(),
      fontReady: font.isDownloaded()
    });
  },

  onPickTheme(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.themeId) return;

    theme.setThemeId(id);
    wx.vibrateShort({ type: 'light' });
    this.refresh();
  },

  async onPickFont(e) {
    const id = e.currentTarget.dataset.id;
    if (id === this.data.fontId && (id !== 'serif' || this.data.fontReady)) return;

    wx.vibrateShort({ type: 'light' });

    if (id === 'serif') {
      await this.ensureSerif();
      return;
    }

    theme.setFontId(id);
    this.refresh();
  },

  // 宋体：没装过就先下载，装完再切
  async ensureSerif() {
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
      wx.showToast({
        title: '下载失败，先退回黑体',
        icon: 'none'
      });
      theme.setFontId('sans');
    } finally {
      this.setData({ downloading: false });
      this.refresh();
    }
  },

  onReset() {
    theme.setThemeId('moss');
    theme.setFontId('sans');
    this.refresh();
    wx.showToast({ title: '已恢复默认', icon: 'none' });
  }
});
