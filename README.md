# nearby-food · 校园美食清单（只读版）

微信原生小程序 + 云开发。**内容由维护者一个人整理，其他人只能看。**
没有投稿、没有举报、没有评论 —— 用户侧只留一个搜索框，纯展示。

> 为什么这么定：个人主体做 UGC（用户投稿）在审核上有风险，而只读展示类小程序不需要这些资质。
> 代价是内容更新的活儿全在自己身上，所以下面配了一套「改表格 → 一键同步」的维护流程。

## 用户侧有什么

- 搜索（店名 / 菜品 / 菜系 / 口味 / 理由全文）
- 菜系筛选（按现有数据自动生成）
- 「想去 / 去过」本地收藏，首页可切 tab 只看自己的收藏（`wx.setStorageSync`，不上云）
- 🎲 **今天吃啥**：从当前筛选结果里随机抽一家，可「再来一次」或直接进详情；弹层里能一键收藏
- 分享给好友 / 分享到朋友圈（详情页底部有分享按钮，分享卡片带门店主图）
- 骨架屏、下拉刷新、无图占位

## 目录结构

```
nearby-food/
├── project.config.json
├── miniprogram/
│   ├── app.js / app.json / app.wxss / sitemap.json
│   ├── data/foods.js         # 内置数据（自动生成，页面内容以它为准）
│   ├── utils/format.js       # 图片临时链接、标签拆分
│   ├── utils/fav.js          # 想去 / 去过（本地 storage）
│   └── pages/{index,detail}/
├── cloudfunctions/
│   ├── getFoods/           # 列表 + 详情读取（唯一对用户开放的云函数）
│   └── syncFoods/          # 表格同步（token 保护，仅维护者用）
├── tools/
│   ├── xlsx2json.py        # 金山表格 → JSON Lines
│   ├── build-miniprogram-data.js # JSON Lines → miniprogram/data/foods.js
│   ├── make-sync-payload.js# JSON → syncFoods 测试参数（生成 sync-payload.json）
│   ├── apply-image-ids.js  # 图片 fileID 回填
│   ├── foods.json          # 75 条当前数据（唯一数据源，进版本库）
│   ├── image-ids.json      # 记录ID → 云存储 fileID（已上传的图）
│   └── images/             # 31 张原始图（不进版本库，见 .gitignore）
├── _archive/               # 已废弃：submit / report 页面、addFood / reportFood 云函数
└── 附近美食共享工作簿.xlsx  # 源表（不进版本库，各人自己放本地）
```

**以下文件不进版本库**（`.gitignore` 里）：源表 xlsx、`tools/images/`、`tools/sync-payload.json`、`project.private.config.json`。仓库里只留「能生成它们的东西」——源表和原图体积 57MB，真正生效的图片在云存储；payload 是一条命令就能重新生成的中间产物。

## 多人协作

2–3 人够用的最小规则，别上重流程。

**分支**：`master` 保护，不直推。改动走 `feat/xx`、`fix/xx`，当天合回。commit 前缀沿用现有的 `feat/fix/docs/style/data`。

**每次提交前自己过一遍**：

```bash
node tools/build-miniprogram-data.js   # 数据有变动才需要
```

然后在微信开发者工具里点一次「编译」，能跑起来再 push。

**数据只有一个入口**：`tools/foods.json`。谁改表格谁负责跑完整条链路，并且把 `tools/foods.json` 和 `miniprogram/data/foods.js` **一起提交**（生成物必须跟数据同一次提交，否则别人的编译结果和你的不一样）。两个人不要同时改数据文件，一人一天加店，另一人改样式。

`miniprogram/data/foods.js` 按 `sourceRecordId` 固定排序，新增一条店只多一行 diff；展示顺序（最新优先）由 `miniprogram/pages/index/index.js` 在运行时排，不依赖文件行序。

**云数据库只当图片索引**：小程序的内容来自包内 `data/foods.js`，云端 `foods` 集合只负责把 `imageFileID` 换成临时链接。**不要手动改云库内容**，否则会出现「有人看到 75 条、有人看到 31 条」。`syncFoods` 的 token 由一个人保管。

**云函数部署**：没有 CI，改 `cloudfunctions/` 的人自己右键「上传并部署：云端安装依赖」，并在 PR 里写明「已部署」。改完别人拉代码不需要再做一次。

**发版**：`git tag v1.3.0` 对应微信后台的版本号，出问题知道回滚到哪。

**微信平台侧**（不在代码里但要办）：公众平台 → 管理 → 成员管理，加「开发者」（能上传代码）和「体验者」（只能扫码玩体验版）；上传后在后台「版本管理」里设为体验版，别互相发开发版二维码。AppSecret 只给一个人，不进仓库。

### 新人第一次上手

1. `git clone <仓库地址>`，装好 Node ≥ 18 和 Python 3（跑 `tools/xlsx2json.py` 还要 `pip install openpyxl`）。
2. 微信开发者工具 → 导入项目 → 选 clone 下来的目录。`project.private.config.json` 各人本地自动生成，不用管，也不进仓库。
3. 需要云开发权限的，让管理员在公众平台把你加成「开发者」；只是改前端的人不给云开发权限也能跑起来（图片会显示渐变占位）。
4. 源表 `附近美食共享工作簿.xlsx` 和 `tools/images/` 不在仓库里，要找数据维护者拿。
5. 改完先点「编译」，页面能正常显示再 push。

> 2026-10-29 重写过一次历史（把 57MB 的源表和原图从所有提交里剔除）。在这之前 clone 过的副本请删掉重新 clone，否则推送会打架。

## 店铺位置录入与导航

位置由开发人员在本机维护，普通用户没有录入或修改入口。数据仍只写入
`tools/foods.json`，再生成 `miniprogram/data/foods.js`；本功能不需要部署云函数。

在仓库根目录打开终端：

**推荐使用网页录入**：Windows 双击仓库根目录的 `打开位置管理页面.cmd`，浏览器会自动打开。
在左侧搜索、选择店铺，填写地图店名、详细地址、纬度和经度，勾选核对确认后点击“保存位置”。
支持待补充/已录入筛选、撤销未保存修改、清除坐标；保存后自动生成小程序数据。
关闭网页前会提醒未保存修改。录入期间保留启动窗口，完成后按 Ctrl+C 停止。
无需安装额外依赖；手动启动命令为 `node tools/location-admin.js --open`。

页面只监听 `127.0.0.1`，每次启动使用随机端口和写入令牌，不对局域网开放。
不会部署到小程序中，也不会写入云数据库。页面保存前会检查店铺版本，避免覆盖其他操作的新数据。
**这不是带账号鉴权的在线管理后台**：同一电脑上能运行项目的人可以编辑自己的本地文件，
正式内容仍由 Git 仓库权限、团队合并和微信发布流程控制。随机令牌用于限制页面请求，不代表管理员身份。
如果未来改成联网或小程序内管理，必须另做登录和服务端管理员权限校验，不能直接把此服务对外开放。

也可双击 `录入店铺位置.cmd`，使用原来的命令行录入方式。

```bash
node tools/set-food-location.js --list  # 查看店铺记录 ID 与位置录入状态
node tools/set-food-location.js         # 按提示录入 ID、纬度、经度、详细地址，确认后保存
```

也可以直接编辑 `tools/foods.json` 中对应店铺的 `address`、`latitude`、`longitude`、
`locationName`（可选，默认店名）、`coordinateSystem: "gcj02"`，再运行
`node tools/build-miniprogram-data.js`。生成脚本会拒绝缺一项、越界或 `(0, 0)` 的坐标。
录入工具会自动执行生成；随后在微信开发者工具编译，核对位置后成对提交两个数据文件。
不要直接编辑生成的 `miniprogram/data/foods.js`。

**坐标必须为 GCJ-02**。可在腾讯地图的坐标拾取工具中搜索并核对具体分店，
将结果中的纬度、经度分别填入；不要把经纬度顺序填反，不要直接使用百度 BD-09
或原始 GPS WGS-84 坐标。没有核实位置的店铺保持空白，不用示例坐标代替。
需要清除坐标时运行 `node tools/set-food-location.js --id 0001 --clear`（将 ID 换成实际店铺）；
此操作保留详细地址，用户仍能复制地址搜索。

详情页的“到这去”调用 `wx.openLocation` 打开微信位置卡片，用户再使用卡片提供的
路线/导航入口；外部地图选项取决于手机系统、微信版本和已安装应用，不能保证直接唤起
指定地图 App。小程序不调用 `wx.getLocation`，不收集用户当前坐标。
只有地址时“复制地址”可用，坐标完整有效时“到这去”可用；地图打开失败可复制地址。

重新导入表格时，原表未提供坐标且记录 ID、店名相同、地址未变的记录，会保留输出文件中
已录入的位置。换输出文件不会保留旧位置。表格也可新增“纬度”“经度”“位置名称”“坐标系”列；
表格提供的坐标优先，统一填 GCJ-02。店铺迁址或换店名后必须重新核实位置。

验收：给一家店录入核实后的坐标 → 编译 → 详情页检查地址与地图落点 → 真机点击
“到这去”并测试导航 → 检查没有坐标的店铺仍可正常浏览、复制已有地址。
模拟器和自动检查不能代替手机上的地图跳转验收。上线前核对微信后台的接口权限、
隐私配置及审核提示，以实际后台要求为准。

自动检查：`node --test tests/*.test.js` 和
`python -B -m unittest discover -s tests -p "test_*.py"`。

## 部署（一次性）

### 1. 云函数

开发者工具里右键 `cloudfunctions/getFoods` 和 `syncFoods`，各选
**「上传并部署：云端安装依赖」**。

### 2. 删掉旧的三个云函数（重要）

云开发控制台 → 云函数，删除：`addFood`、`reportFood`、`importFoods`。

- `addFood` / `reportFood`：只读模式不需要，留着等于开着没人用的写入接口。
- `importFoods`：**必须删**。它内嵌了旧数据并且带清库逻辑，留在线上是隐患。

### 3. 数据库权限

`foods` 集合 → 权限设置 → 自定义安全规则：

```json
{
  "read": true,
  "write": false
}
```

客户端只读，写入只能走云函数（`syncFoods` 用服务端权限，不受这条规则限制）。

### 4. 服务类目

个人主体在小程序后台「设置 → 基本设置 → 服务类目」里，只选**纯信息展示/工具类**的类目，
不要选餐饮、点餐、生活服务交易这类需要资质的。只读展示 + 无支付，类目审核最容易过。

## 改完表格 → 点编译（现在的常规流程）

小程序的内容来自包内文件 `miniprogram/data/foods.js`，**不是云数据库**。
所以改完表格只要跑三条命令，最后在微信开发者工具里点一次「编译」就生效：

```bash
python3 tools/xlsx2json.py "附近美食共享工作簿(2).xlsx" \
  -o tools/foods.json --extract-images tools/images --image-map tools/image-map.json
node tools/apply-image-ids.js tools/image-ids.json   # 已上传图片的 fileID 填回去
node tools/build-miniprogram-data.js                 # 生成 miniprogram/data/foods.js
```

- 列表、搜索、筛选、抽卡、收藏全部立刻生效，**不用碰云数据库、不用粘 payload**
- 图片仍走云存储：`getFoods` 现在只负责把 `imageFileID` 换成临时链接。没上传的图显示渐变占位，不影响其他内容
- 云库同步（`syncFoods`）退居「可选」：只有想让旧版本小程序也看到新数据时才需要跑
- 包会大一点：75 条约 55KB，离 2MB 主包上限还很远
- 记录 ID 统一用表格里的「记录ID」，收藏和分享链接都按它走

## 新增一条美食（最常见的场景）

先在金山表格最下面加一行，填这些字段（其余留空也行）：

| 必填 | 字段 | 说明 |
| --- | --- | --- |
| ✅ | 记录ID | 接着往下编，比如 `0032`。**不能和已有重复** |
| ✅ | 店名 | |
| ✅ | 推荐理由 | 卡片上显示的那段 |
| 建议 | 菜品名 / 菜系 / 区县 / 人均价格 | 不填会显示「价格待补充」之类占位 |
| 建议 | 最近核实日期 / 信息状态 | 「已核实」会让卡片显示 ✓ |

然后按图片情况选一条路：

### A. 没照片（最快，1 分钟）

```bash
# 表格就放在仓库根目录（现在这份是「附近美食共享工作簿(2).xlsx」）
python3 tools/xlsx2json.py "附近美食共享工作簿(2).xlsx" \
  -o tools/foods.json --extract-images tools/images --image-map tools/image-map.json
node tools/apply-image-ids.js tools/image-ids.json   # 把已上传图片的 fileID 填回去
node tools/build-miniprogram-data.js                # 编译即生效
```

点一次「编译」就能看到。想同步云库的话，再跑 `node tools/make-sync-payload.js --only 0032`，把
`tools/sync-payload.json` 粘进 `syncFoods` 测试里执行。页面会显示渐变占位块，不难看。

### B. 有照片，不想折腾脚本

1. 开发者工具 → 云开发控制台 → **存储** → 上传到 `images/` 目录
2. 点开文件，复制它的 **File ID**（`cloud://cloud1-.../images/0032.jpeg`）
3. 控制台 → 数据库 → `foods` → 找到这条记录 → 把 File ID 粘进 `imageFileID` 字段

### C. 有照片，且一次加好几条

1. WPS 里把图插进表格的「图片」单元格
2. 跑上面那条 `xlsx2json.py`，图会被导出成 `tools/images/0032.jpeg`
3. 开发者工具 Console 里粘这段上传（一次最多 9 张，分几次选）：

```js
wx.chooseMedia({
  count: 9, mediaType: ['image'], sourceType: ['album'],
  success: async res => {
    for (const f of res.tempFiles) {
      const name = f.tempFilePath.split(/[\\/]/).pop();
      try {
        const r = await wx.cloud.uploadFile({ cloudPath: 'images/' + name, filePath: f.tempFilePath });
        console.log(JSON.stringify({ [name]: r.fileID }));
      } catch (e) { console.error('FAIL', name, e); }
    }
  }
});
```

4. 把打印出来的 `{"0032.jpeg":"cloud://..."}` 合并进 `tools/image-ids.json`
5. `node tools/apply-image-ids.js tools/image-ids.json`（自动回填 `foods.json`）
6. `node tools/build-miniprogram-data.js` → 点编译，图就出来了（想同步云库再加 `node tools/make-sync-payload.js --only 0032`）

### 修改 / 删除已有记录

- **改**：表格里改完 → `node tools/build-miniprogram-data.js` → 点编译。要同步云库再加 `--only 记录ID`
- **删**：表格里删掉那一行 → 重新导出 + `node tools/build-miniprogram-data.js`（本地包直接少一条）；
  云库要跟着下架就再跑 `node tools/make-sync-payload.js --mode replace`，多出来的记录置 `status: hidden`
  （不是物理删除，随时能改回来）
- **临时下架（只影响云库）**：数据库里把那条的 `status` 改成 `hidden`；本地包要下架就在表格里删行

### 常用小命令

```bash
node tools/make-sync-payload.js --list     # 列出现有记录，看 ID 和有没有图
node tools/make-sync-payload.js --dry-run  # 试运行，返回 stats 但不落库
```

## 同步机制说明（syncFoods 做了什么）

`syncFoods` 收到 payload 后，逐条按 `sourceRecordId` 找数据库里的记录：
找到就更新（图片 fileID 沿用已有的，除非 payload 里带了新的），没找到就新增。
所以**同一份表格重复跑一百次也不会出现重复记录**。

返回的 `stats` 长这样：

```json
{ "added": 0, "updated": 31, "unchanged": 0, "hidden": 0, "skipped": 0, "warn": 3 }
```

- `skipped`：连店名都没有的行，直接忽略
- `warn`：有店名但缺菜品名（能同步，只是卡片上菜品行是空的）
- `hidden`：只在 `mode: replace` 时出现，表格里已删掉的记录被下架
- 同时跑两个 payload 不会互相覆盖，但别并行跑，容易撞车

## 图片怎么进云存储

WPS 的图是内嵌的（`=DISPIMG("ID_xxx",1)`），不是外链，只能先导出再上传。

1. 开发者工具 **调试器 Console** 里粘贴（模拟器弹出选文件框，一次最多 9 张，分 3 次选完 `tools/images`）：

```js
wx.chooseMedia({
  count: 9,
  mediaType: ['image'],
  sourceType: ['album'],
  success: async res => {
    for (const f of res.tempFiles) {
      const name = f.tempFilePath.split(/[\\/]/).pop();
      try {
        const r = await wx.cloud.uploadFile({
          cloudPath: 'images/' + name,
          filePath: f.tempFilePath
        });
        console.log(JSON.stringify({ [name]: r.fileID }));
      } catch (e) {
        console.error('FAIL', name, e);
      }
    }
  }
});
```

2. Console 里打印的 `{"0001.jpeg":"cloud://..."}` 收进 `tools/image-ids.json`（合并成一个大对象）。
3. 回填：`node tools/apply-image-ids.js tools/image-ids.json`。
4. 走上面的「日常维护流程」第 4 步同步。

> 注意：云存储目录是 `images/`，早前文档里写的 `food-images/` 是笔误，别再用。

## 验收清单

- [ ] 首页能加载、搜索能命中、菜系筛选生效
- [ ] 卡片点进详情，图片正常显示（云函数返回临时链接）
- [ ] 首页和详情页**没有任何输入框、按钮**（除搜索框）
- [ ] 真机上打开首页无报错
- [ ] `addFood` / `reportFood` / `importFoods` 在控制台已删除
- [ ] `syncFoods` 用 dryRun 跑一遍，数字对得上再正式跑

## 已知数据问题（下次改表格时顺手修）

- 表里「城市」列实际填的是区县（海淀 / 东城区），代码映射成 `district`，页面渲染「北京 · 海淀」
- 「人均价格」是自由文本，13 条抽不出数字，只有 `priceText`
- 52 条无图（其中 8 条本地已导出、还没传云存储）：0034 / 0035 / 0036 / 0037 / 0045 / 0049 / 0073 / 0074
- 「菜系」有 25 条是空的或被填成「其他」，筛选里会挤成一大坨「其他」，建议补成真实菜系
- 缺菜品名 4 条：0022 / 0023 / 0025 / 0072；缺推荐理由 4 条：0022 / 0023 / 0050 / 0072
- 0022 胶东海鲜、0023 火旺达东北菜、0072 山河屯铁锅炖：基本只有店名，建议补全或删掉
- 「记录ID」0046 在表里没补零（写成 `046`），导出时已归一成 `0046`，建议把表格单元格也改过来
- 「最近核实日期」37 条空着，卡片不显示「已核实」；「推荐人」取值也还很杂（快乐大 / 111 / 吃吃吃）
- `getFoods` 单次最多取 100 条（`safeLimit` 上限），到 100 条就得改分页

## 刻意没做

- 用户投稿、举报、评论、评分（只读模式的代价，也是过审的保障）
- 用户当前位置、距离排序、地图内嵌（坐标由维护者本机录入，见「店铺位置录入与导航」）
- 商家合作、付费推广

## 后续演进

当前一行 = 一家门店的一道推荐菜。要做「一家店多道菜」时，再拆 `restaurants` / `dishes` 两个集合。

## 视觉与交互（v2 打磨）

**布局**：v2 是「前 3 条精选大图卡 + 第 4 条起紧凑行卡」。现已改成统一行卡（左图右文，全列表同一节奏），顶部 hero + 底部固定「帮我选一家」，见下面「新版布局与浏览器原型」。

**配色**：默认米色底 `#F6F2E8` / 墨绿 `#35603F` / 霁黄 `#B9762F` / 墨字 `#1D221C`，但不再写死 —— 全部走 `app.wxss` 的 CSS 变量，见「主题与字体」。

**品牌**：`assets/` 里放了 4 个 SVG（碗+筷子 logo、空碗插画、放大镜、心形），全部 base64 内联进 wxss 的 `background-image` —— 小程序 `<image>` 对 svg 支持不一致，base64 是唯一稳的写法。

**动效**：
- 抽卡：点「吃啥」先把弹层推上来，然后 62ms 一轮快速轮播店名（图轻微模糊 + 标题半透明），11 轮后减速停住 + 中震动
- 入场：卡片 `cardIn`（位移 + 淡入），图片 `imgIn`（模糊 + 降饱和 → 清晰），前 3 条按 `index * 60ms` 错开
- 按压：`hover-class="pressed"`，scale 0.978，90ms
- 收藏：心形 `scale(1)→1.28→0.94→1` 弹一下
- 数字：首次进入统计条从 0 滚到实际条数
- 吸顶：滚动超过 170rpx 后吸顶区加阴影。**刻意不做折叠/展开**：折叠会瞬间改文档高度，吸顶条跟着弹，就是之前的抖动来源。

**长按卡片**可以唤起快捷菜单（想去 / 去过 / 取消标记），不用进详情。

**预览图**：`docs/theme-preview.png`（六套主题的配色示意，Pillow 生成，非真机截图）；真机效果以微信开发者工具为准。浏览器交互稿见 `prototype/index.html`。

## 主题与字体（v3）

页面根节点挂 `theme-xxx font-xxx`，配色全部走 CSS 变量（25 个 token，定义在 `app.wxss`），加主题只要多写一段 `.theme-新名字 { ... }`。

| 主题 | 底色 | 强调色 | 说明 |
| --- | --- | --- | --- |
| `moss` 米白墨绿 | #F6F2E8 | #35603F | 默认 |
| `rice` 宣纸朱砂 | #F7F1E4 | #A63C2B | 配宋体最好看 |
| `bean` 豆浆焦糖 | #FAF6EF | #7A5230 | 暖色 |
| `night` 夜宵墨黑 | #16181A | #7FB08A | 夜间，`--on-accent` 反色处理 |
| `whale` 云白纸页 | #FAF7EE | #276A8C | 冷调 · 蓝墨 |
| `whale-night` 暮蓝墨色 | #273846 | #8FC4E0 | 夜间 · 冷调 |

`whale` / `whale-night` 是「云鲸纸面」那套：除了 22 个配色 token 外多三个 `--paper-edge` / `--glow-a` / `--glow-b`，在 `app.wxss` 和 `index.wxss` 末尾各有一段只挂在这两个主题下的「纸感」规则（双层阴影 + 四角不等圆角 + 顶部光斑），其它主题完全不受影响。因为 `accent` 在这套里有五处是当字色用的，所以取深湖蓝而不是浅天蓝——浅天蓝在米白底上对比度只有 2.6，读不了。

预览（示意图，用 Pillow 按同款 token 画的，非真机截图）：`docs/theme-preview.png`，左亮右暗。

字体只有两档：`sans`（黑体）/ `serif`（宋体，只作用于标题——hero、店名、详情标题、板块标题）。**正文永远黑体**，这是中文排版的常规做法，长段落用宋体在手机上读起来累。

字体栈：`"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", "Source Han Serif SC", serif`。iOS 命中系统宋体，安卓多数机型没有宋体会退回 sans —— 这是平台的限制，不是 bug。要两端一致必须 `wx.loadFontFace` 加载云存储里的字体子集，几 MB，第一版不做。

入口：首页右上角 `Aa` 按钮 → 首页内的设置弹层（`pages/settings` 是旧版遗留页，未在 `app.json` 注册，不用它）。偏好只存本机（`shiyu_theme` / `shiyu_font`），不同步。

改主题时记得 `theme.apply(this)` 已经处理了导航栏颜色和窗口底色（`wx.setNavigationBarColor` + `wx.setBackgroundColor`），新增页面只需在 `onShow` 里调一次。

## 宋体：按需下载（v4）

小程序主包有 2MB 限制，1.3MB 的字体塞进去所有人都得下。所以做成「想用的人点一下下载」。

- 字体文件：`tools/fonts/serif-subset.woff2`（1.3MB，思源宋体 SC 可变字体按 `wght=600` 实例化后子集化）
- 授权：SIL OFL 1.1，可自由分发（版权行 `© 2017-2022 Adobe`）
- 覆盖：GB2312 一二级 6763 字 + ASCII + 常用标点 + 数据里出现的全部字符，共 7171 字
- 字体族名：`FoodSerif`，CSS 里排在系统衬线之前，没加载成功会自动退回系统宋体/黑体

### 上线前要做的两步

1. 云开发控制台 → 存储 → 建 `fonts/` 目录 → 上传 `tools/fonts/serif-subset.woff2`
   （上传后的 fileID 必须是 `cloud://cloud1-d7gf7iqage0a21941.636c-cloud1-d7gf7iqage0a21941-1511111577/fonts/serif-subset.woff2`，路径不对的话改 `utils/font.js` 和 `cloudfunctions/getFoods/index.js` 里的 `FONT_FILE_ID`）
2. 重新部署 `getFoods`（新增了 `{ font: true }` 分支，用管理员身份取字体临时链接）

### 取链接的两条路

`utils/font.js` 先试客户端 `wx.cloud.getTempFileURL`（存储权限为「所有用户可读」时才通），
失败就退回云函数 `getFoods { font: true }`。

链接受**临时链接自己的到期时间**约束（URL 里的 `t=` 参数），缓存时按它判断还剩多久，
到期前 5 分钟就换新的；不带 `t` 的链接才用 90 分钟兜底。别用本地「缓存了多久」判断 ——
控制台里的 `Failed to load font ... 403` 就是这个链接过期了。

### 失败兜底

`loadFontFace` 失败（403 / 签名过期）时会丢掉缓存**重取一次**再试；
还是失败才抛错，页面 toast「下载失败，先退回黑体」，字号设置自动回到 `sans`，不影响浏览。


## 新版布局与浏览器原型

`codex/nearby-food-ui` 从 `main` 新建，包含小程序首页和详情布局。双击 `prototype/index.html` 可离线体验浏览器交互原型（独立设计数据）；详见 [UI 实现说明](docs/UI实现说明.md) 和 [原型使用说明](prototype/使用说明.md)。


最新视觉基准为用户提供的原图和拆分模块，详见 [原图还原说明](docs/原图还原说明.md)。旧版自拟布局已替换，HTML 可单独离线打开。


地址管理与导航现已整合到本分支，详见 [地址录入与导航整合说明](docs/地址录入与导航整合说明.md)。
