App({
  onLaunch() {
    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
      return;
    }

    wx.cloud.init({
      env: 'cloud1-d7gf7iqage0a21941',
      traceUser: true
    });

    // 上次选了宋体就静默把字体装上；失败不影响使用，会退回系统衬线
    try {
      const theme = require('./utils/theme');
      const font = require('./utils/font');
      if (theme.getFontId() === 'serif') {
        font.load().catch(err => console.warn('宋体加载失败，已回退系统字体', err));
      }
    } catch (e) {
      console.warn('字体预加载跳过', e);
    }
  }
});
