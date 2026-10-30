// 店铺坐标统一使用 GCJ-02；空值不能被 Number() 当成 0。
function coordinate(value, limit) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

function getStoreLocation(food) {
  if (!food || (food.coordinateSystem && food.coordinateSystem !== 'gcj02')) return null;
  const latitude = coordinate(food.latitude, 90);
  const longitude = coordinate(food.longitude, 180);
  if (latitude === null || longitude === null || (latitude === 0 && longitude === 0)) return null;
  return {
    latitude,
    longitude,
    name: String(food.locationName || food.mapName || food.restaurantName || '').trim(),
    address: String(food.address || '').trim()
  };
}

function getLocationView(food) {
  const location = getStoreLocation(food);
  const address = food && typeof food.address === 'string' ? food.address.trim() : '';
  return {
    address,
    name: location ? location.name : '',
    latitude: location ? location.latitude : null,
    longitude: location ? location.longitude : null,
    canNavigate: !!(location && address)
  };
}

module.exports = { getStoreLocation, getLocationView };
