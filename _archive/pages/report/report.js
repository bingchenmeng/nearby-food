Page({
  data: {
    foodId: '',
    reason: '信息不准确',
    description: '',
    submitting: false
  },

  onLoad(options) {
    this.setData({ foodId: options.id || '' });
  },

  onReasonChange(e) {
    this.setData({ reason: e.detail.value });
  },

  onDescriptionInput(e) {
    this.setData({ description: e.detail.value });
  },

  async submitReport() {
    if (!this.data.foodId) {
      wx.showToast({ title: '缺少记录编号', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });

    try {
      const res = await wx.cloud.callFunction({
        name: 'reportFood',
        data: {
          foodId: this.data.foodId,
          reason: this.data.reason,
          description: this.data.description.trim()
        }
      });

      if (!res.result || !res.result.success) {
        throw new Error((res.result && res.result.message) || '举报提交失败');
      }

      wx.showToast({ title: '已收到反馈，谢谢', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 700);
    } catch (e) {
      console.error(e);
      wx.showToast({ title: '提交失败，请稍后重试', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
