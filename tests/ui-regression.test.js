const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getLocationView } = require('../miniprogram/utils/location');

test('缺失、空白、非数值、越界坐标不允许导航；不以店名推测地址', () => {
  for (const [latitude, longitude] of [[null,116],['',116],['  ',116],[true,116],[91,116],[39,181],['abc',116]]) {
    assert.equal(getLocationView({address:'测试地址',latitude,longitude}).canNavigate, false);
  }
  assert.equal(getLocationView({restaurantName:'示例店',district:'海淀',latitude:39,longitude:116}).address, '');
  assert.equal(getLocationView({latitude:39,longitude:116}).canNavigate, false);
  assert.equal(getLocationView({address:'测试地址'}).canNavigate, false);
});

test('已录入地址及合法经纬度可导航，包括数值零和字符串坐标', () => {
  const location = getLocationView({address:' 测试地址 ', latitude:'0',longitude:116});
  assert.equal(location.address, '测试地址');
  assert.equal(location.latitude,0);
  assert.equal(location.canNavigate,true);
  assert.equal(getLocationView({address:'测试地址',latitude:0,longitude:0}).canNavigate,false);
  assert.equal(getLocationView({address:'测试地址',latitude:39,longitude:116,coordinateSystem:'bd09'}).canNavigate,false);
  assert.equal(getLocationView({address:'测试地址',latitude:39,longitude:116,locationName:'地图分店'}).name,'地图分店');
});

test('想去与去过互斥，同状态再次点击取消', () => {
  let data;
  global.wx={getStorageSync:()=>data,setStorageSync:(_,value)=>{data=value}};
  const fav = require('../miniprogram/utils/fav');
  assert.equal(fav.toggle('one','want'),'want');
  assert.deepEqual(fav.counts(),{want:1,been:0});
  assert.equal(fav.toggle('one','been'),'been');
  assert.deepEqual(fav.counts(),{want:0,been:1});
  assert.equal(fav.toggle('one','been'),'');
  assert.deepEqual(fav.counts(),{want:0,been:0});
});

test('搜索、菜系与收藏组合生效；零结果时随机池不退回全量', () => {
  let definition;
  global.Page=value=>{definition=value};
  require('../miniprogram/pages/index/index');
  const page={...definition,data:{...definition.data,
    foods:[{_id:'a',restaurantName:'示例面馆',dishName:'炸酱面',cuisine:'本地小吃',favState:'want'},
      {_id:'b',restaurantName:'示例川菜',dishName:'回锅肉',cuisine:'川菜',favState:'been'}],
    keyword:'面',activeCuisine:'本地小吃',listMode:'want'},
    setData(value){Object.assign(this.data,value)}};
  page.applyFilters();
  assert.deepEqual(page.data.filteredFoods.map(f=>f._id),['a']);
  page.data.activeCuisine='川菜';page.applyFilters();
  assert.deepEqual(page.currentPool(),[]);
  page.data.keyword='';page.data.listMode='been';page.applyFilters();
  assert.deepEqual(page.currentPool().map(f=>f._id),['b']);
});
