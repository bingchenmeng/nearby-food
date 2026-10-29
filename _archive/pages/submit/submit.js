const { splitTags, formatPrice } = require('../../utils/format');

Page({
  data: {
    cuisines: [
      '其他', '粤菜', '川菜', '湘菜', '贵州菜', '云南菜', '鲁菜',
      '新疆菜', '内蒙古风味', '日韩料理', '东南亚料理', '西餐',
      '火锅', '小吃', '奶茶饮品', '快餐简餐'
    ],
    form: {
      restaurantName: '',
      dishName: '',
      city: '北京',
      district: '海淀',
      cuisine: '其他',
      priceValue: '',
      tasteTagsText: '',
      reason: '',
      environment: '',
      notes: ''
    },
    localImage: '',
    submitting: false
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onCuisineChange(e) {
    this.setData({
      'form.cuisine': this.data.cuisines[Number(e.detail.value)]
    });
  },

  chooseImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: res => {
        this.setData({ localImage: res.tempFiles[0].tempFilePath });
      }
    });
  },

  removeImage() {
    this.setData({ localImage: '' });
  },

  async submit() {
    const form = this.data.form;

    if (!form.restaurantName.trim() || !form.dishName.trim() || !form.reason.trim()) {
      wx.showToast({ title: '请填写餐厅、菜品和推荐理由', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    wx.showLoading({ title: '正在发布…', mask: true });

    try {
      let imageFileID = '';

      if (this.data.localImage) {
        const ext = (this.data.localImage.match(/\.(\w+)$/) || [, 'jpg'])[1];
        const upload = await wx.cloud.uploadFile({
          cloudPath: `food-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`,
          filePath: this.data.localImage
        });
        imageFileID = upload.fileID;
      }

      const priceValue = form.priceValue.trim() === '' ? null : Number(form.priceValue);

      if (priceValue !== null && (!Number.isFinite(priceValue) || priceValue < 0)) {
        throw new Error('人均价格必须是非负数字');
      }

      const payload = {
        restaurantName: form.restaurantName.trim(),
        dishName: form.dishName.trim(),
        city: form.city.trim(),
        district: form.district.trim(),
        cuisine: form.cuisine,
        priceValue,
        priceText: formatPrice(priceValue, ''),
        tasteTags: splitTags(form.tasteTagsText),
        reason: form.reason.trim(),
        environment: form.environment.trim(),
        notes: form.notes.trim(),
        imageFileID
      };

      const res = await wx.cloud.callFunction({ name: 'addFood', data: payload });

      if (!res.result || !res.result.success) {
        throw new Error((res.result && res.result.message) || '投稿失败');
      }

      wx.hideLoading();
      wx.showModal({
        title: '已提交',
        content: (res.result && res.result.message) || '审核通过后会出现在首页',
        showCancel: false,
        success: () => wx.navigateBack()
      });
    } catch (e) {
      wx.hideLoading();
      console.error(e);
      wx.showModal({
        title: '发布失败',
        content: e.message || '请检查云函数是否部署成功。',
        showCancel: false
      });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
