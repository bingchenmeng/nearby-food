/**
 * 主题偏好
 *
 * 只存在本机 storage，不同步、不上云。换主题不影响任何数据。
 * 实现方式：页面根节点挂 theme-xxx 类，wxss 里用 CSS 变量接管配色。
 */
const THEME_KEY = 'shiyu_theme';

const THEMES = [
  {
    id: 'moss',
    name: '米白墨绿',
    desc: '默认 · 清爽',
    swatch: ['#FDFAF5', '#288455', '#FF512B'],
    bg: '#FDFAF5',
    nav: '#FDFAF5',
    dark: false
  },
  {
    id: 'rice',
    name: '宣纸朱砂',
    desc: '文气 · 宣纸质感',
    swatch: ['#F7F1E4', '#A63C2B', '#8C6A3F'],
    bg: '#F7F1E4',
    nav: '#F7F1E4',
    dark: false
  },
  {
    id: 'bean',
    name: '豆浆焦糖',
    desc: '暖 · 适合秋冬',
    swatch: ['#FAF6EF', '#7A5230', '#C08A3E'],
    bg: '#FAF6EF',
    nav: '#FAF6EF',
    dark: false
  },
  {
    id: 'night',
    name: '夜宵墨黑',
    desc: '夜间 · 不刺眼',
    swatch: ['#16181A', '#7FB08A', '#E0A45C'],
    bg: '#16181A',
    nav: '#202326',
    dark: true
  },
  {
    id: 'whale',
    name: '云白纸页',
    desc: '冷调 · 蓝墨',
    swatch: ['#FAF7EE', '#276A8C', '#D89A5C'],
    bg: '#FAF7EE',
    nav: '#FAF7EE',
    dark: false
  },
  {
    id: 'whale-night',
    name: '暮蓝墨色',
    desc: '夜间 · 冷调',
    swatch: ['#273846', '#8FC4E0', '#E0A45C'],
    bg: '#273846',
    nav: '#2C3F4D',
    dark: true
  }
];

function read(key, fallback) {
  try {
    const value = wx.getStorageSync(key);
    return value || fallback;
  } catch (e) {
    return fallback;
  }
}

function write(key, value) {
  try {
    wx.setStorageSync(key, value);
  } catch (e) {
    console.warn('主题保存失败', e);
  }
}

function getThemeId() {
  const id = read(THEME_KEY, 'moss');
  return THEMES.some(item => item.id === id) ? id : 'moss';
}

function setThemeId(id) {
  write(THEME_KEY, id);
}

function getTheme() {
  const id = getThemeId();
  return THEMES.find(item => item.id === id) || THEMES[0];
}

function classNames() {
  return `theme-${getThemeId()}`;
}

/**
 * 把主题应用到某个页面实例：类名 + 导航栏 + 窗口底色
 * 页面里 onShow 调一次即可（设置页改完返回，再进来会自动生效）
 */
function apply(page) {
  const theme = getTheme();

  if (page && page.setData) {
    page.setData({ themeClass: classNames() });
  }

  wx.setNavigationBarColor({
    frontColor: theme.dark ? '#ffffff' : '#000000',
    backgroundColor: theme.nav,
    fail: () => {}
  });

  if (wx.setBackgroundColor) {
    wx.setBackgroundColor({
      backgroundColor: theme.bg,
      backgroundColorTop: theme.bg,
      backgroundColorBottom: theme.bg,
      fail: () => {}
    });
  }
}

module.exports = {
  THEMES,
  THEME_KEY,
  getThemeId,
  setThemeId,
  getTheme,
  classNames,
  apply
};
