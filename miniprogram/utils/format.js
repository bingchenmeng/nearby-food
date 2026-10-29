const PLACEHOLDER_IMAGE = '';

function splitTags(text) {
  return String(text || '')
    .split('、')
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, 10);
}

function formatPrice(priceValue, priceText) {
  if (priceText && String(priceText).trim()) return String(priceText).trim();
  if (priceValue === null || priceValue === undefined || priceValue === '') {
    return '价格待补充';
  }
  return `约 ${priceValue} 元`;
}

function splitCloudFileIds(fileIds) {
  const chunks = [];
  for (let i = 0; i < fileIds.length; i += 50) {
    chunks.push(fileIds.slice(i, i + 50));
  }
  return chunks;
}

async function resolveCloudImageUrls(fileIds) {
  const unique = Array.from(new Set(fileIds.filter(id => id && String(id).startsWith('cloud://'))));
  const map = {};

  if (!unique.length) return map;

  await Promise.all(
    splitCloudFileIds(unique).map(async chunk => {
      try {
        const res = await wx.cloud.getTempFileURL({ fileList: chunk });
        (res.fileList || []).forEach(item => {
          if (item.fileID && item.tempFileURL) {
            map[item.fileID] = item.tempFileURL;
          }
        });
      } catch (e) {
        console.warn('获取临时图片链接失败', e);
      }
    })
  );

  return map;
}

module.exports = {
  PLACEHOLDER_IMAGE,
  splitTags,
  formatPrice,
  resolveCloudImageUrls
};
