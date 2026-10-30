const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const location = require('../miniprogram/utils/location');
const { saveLocation } = require('../tools/set-food-location');

test('地址录入生成的数据能被新版详情读取并导航；清除坐标后仍可复制地址', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'food-ui-integration-'));
  try {
    for (const name of ['tools', 'miniprogram/utils']) fs.mkdirSync(path.join(root, name), { recursive: true });
    for (const name of ['tools/build-miniprogram-data.js', 'miniprogram/utils/location.js']) {
      fs.copyFileSync(path.join(__dirname, '..', name), path.join(root, name));
    }
    fs.writeFileSync(path.join(root, 'tools/foods.json'), JSON.stringify({sourceRecordId:'0001', restaurantName:'测试店', reason:'保留推荐理由', priceValue:50})+'\n');
    const calls = { maps:[], clipboard:[] };
    async function detail() {
      const file = path.join(root, 'miniprogram/data/foods.js');
      delete require.cache[require.resolve(file)];
      const foods = require(file);
      let page;
      vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../miniprogram/pages/detail/detail.js'), 'utf8'), {
        Page: definition => { page = definition; }, console,
        wx: { cloud: { callFunction:async()=>({result:{}}) }, openLocation:args=>calls.maps.push(args),
          setClipboardData:args=>calls.clipboard.push(args), showToast:()=>{} },
        require: name => {
          if (name.endsWith('/foods')) return foods;
          if (name.endsWith('/location')) return location;
          if (name.endsWith('/format')) return {resolveCloudImageUrls:async()=>({})};
          if (name.endsWith('/fav')) return {getState:()=>''};
          return {};
        }
      });
      page.data={...page.data};page.setData=patch=>Object.assign(page.data,patch);page.foodId='0001';
      await page.loadDetail();return page;
    }
    saveLocation({root,id:'0001',values:{address:'仅用于自动测试的地址',locationName:'测试分店地图名',latitude:39.9,longitude:116.4}});
    const page=await detail();
    assert.equal(page.data.food.reason,'保留推荐理由');
    assert.equal(page.data.storeLocation.canNavigate,true);
    assert.equal(page.data.storeLocation.name,'测试分店地图名');
    page.openLocation();page.openLocation();
    assert.equal(calls.maps.length,1);
    assert.equal(calls.maps[0].latitude,39.9);
    assert.equal(calls.maps[0].longitude,116.4);
    assert.equal(calls.maps[0].name,'测试分店地图名');
    calls.maps[0].complete();
    saveLocation({root,id:'0001',values:{clear:true}});
    const cleared=await detail();
    assert.equal(cleared.data.storeLocation.canNavigate,false);
    assert.equal(cleared.data.storeLocation.address,'仅用于自动测试的地址');
    cleared.openLocation();assert.equal(calls.maps.length,1);
    cleared.copyAddress();assert.match(calls.clipboard[0].data,/仅用于自动测试的地址/);
    assert.equal(cleared.data.food.priceLabel,'¥50');
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
});
