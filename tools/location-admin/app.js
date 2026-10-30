const $ = id => document.getElementById(id);
const token = document.querySelector('meta[name="admin-token"]').content;
const state = { foods: [], selected: null, filter: 'all', dirty: false, busy: false };

async function api(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { 'X-Admin-Token': token, 'Content-Type': 'application/json' } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || '请求失败，请重试。');
  return data;
}

function message(text, error = false) {
  $('message').textContent = text;
  $('message').hidden = !text;
  $('message').classList.toggle('error', error);
}

function setDirty(value) {
  state.dirty = value;
  $('dirty-state').textContent = value ? '有未保存修改' : '';
}

function renderList() {
  const query = $('search').value.trim().toLowerCase();
  const visible = state.foods.filter(food =>
    `${food.id} ${food.name} ${food.district} ${food.address}`.toLowerCase().includes(query) &&
    (state.filter === 'all' || (state.filter === 'done' ? food.hasLocation : !food.hasLocation))
  );
  $('progress').textContent = `${state.foods.filter(food => food.hasLocation).length} / ${state.foods.length} 家已录入位置`;
  $('list-count').textContent = `找到 ${visible.length} 家店`;
  $('stores').replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'list-empty';
    empty.textContent = '没有匹配的店铺，试试其他关键词或筛选条件。';
    $('stores').append(empty);
  }
  for (const food of visible) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `store${state.selected?.id === food.id ? ' selected' : ''}`;
    button.disabled = state.busy;
    button.setAttribute('aria-pressed', String(state.selected?.id === food.id));
    const title = document.createElement('span');
    title.className = 'store-title';
    title.textContent = food.name;
    const detail = document.createElement('span');
    detail.className = 'store-detail';
    const meta = document.createElement('span');
    meta.textContent = `${food.id} · ${food.district || '地区待补充'}`;
    const status = document.createElement('span');
    status.className = food.hasLocation ? 'store-done' : '';
    status.textContent = food.hasLocation ? '已录入' : '待补充';
    detail.append(meta, status);
    button.append(title, detail);
    button.addEventListener('click', () => selectFood(food));
    $('stores').append(button);
  }
}

function selectFood(food, force = false) {
  if (state.busy) return;
  if (!force && state.selected?.id === food.id) return;
  if (!force && state.dirty && !window.confirm('当前修改还未保存，确定放弃并切换店铺吗？')) return;
  state.selected = food;
  $('empty').hidden = true;
  $('form').hidden = false;
  $('store-name').textContent = food.name;
  $('store-meta').textContent = `记录 ${food.id} · ${food.district || '地区待补充'}`;
  $('store-status').textContent = food.hasLocation ? '已录入位置' : '待补充位置';
  $('store-status').classList.toggle('done', food.hasLocation);
  $('location-name').value = food.locationName || food.name;
  $('address').value = food.address;
  $('latitude').value = food.latitude;
  $('longitude').value = food.longitude;
  $('confirmed').checked = false;
  $('clear').hidden = !food.hasLocation;
  setDirty(false);
  message('');
  renderList();
}

function setBusy(value) {
  state.busy = value;
  for (const element of $('form').querySelectorAll('input,textarea,button')) element.disabled = value;
  $('reload').disabled = value;
  $('save').textContent = value ? '正在保存…' : '保存位置';
  renderList();
}

async function loadFoods({ preserveSelection = true } = {}) {
  const { foods } = await api('/api/foods');
  const id = preserveSelection && state.selected?.id;
  state.foods = foods;
  const food = foods.find(item => item.id === id);
  if (food) selectFood(food, true);
  else {
    state.selected = null;
    $('form').hidden = true;
    $('empty').hidden = false;
    setDirty(false);
    renderList();
  }
}

async function save(clear = false) {
  if (!state.selected || state.busy) return;
  const food = state.selected;
  if (clear && !window.confirm('清除这家店已保存的坐标？详细地址会保留，未保存修改会被放弃。')) return;
  message('');
  const values = clear ? { clear: true } : {
    locationName: $('location-name').value.trim(), address: $('address').value.trim(),
    latitude: $('latitude').value, longitude: $('longitude').value
  };
  setBusy(true);
  try {
    const result = await api('/api/location', { method: 'POST', body: JSON.stringify({ id: food.id, version: food.version, ...values }) });
    // POST 已成功，更新本地状态后再刷新列表；后续 GET 失败也不能显示为“保存失败”。
    Object.assign(food, clear ? { latitude: '', longitude: '', hasLocation: false } : {
      ...values, latitude: Number(values.latitude), longitude: Number(values.longitude), hasLocation: true
    }, { version: result.version });
    setDirty(false);
    setBusy(false);
    selectFood(food, true);
    message(result.message);
  } catch (error) {
    setBusy(false);
    message(error.message, true);
  }
}

$('search').addEventListener('input', renderList);
document.querySelectorAll('.filter').forEach(button => {
  button.addEventListener('click', () => {
    state.filter = button.dataset.filter;
    document.querySelectorAll('.filter').forEach(item => {
      const active = item === button;
      item.classList.toggle('active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    renderList();
  });
});
$('form').addEventListener('input', event => {
  if (event.target.id !== 'confirmed') {
    $('confirmed').checked = false;
    setDirty(true);
    message('');
  }
});
$('form').addEventListener('submit', event => { event.preventDefault(); save(); });
$('reset').addEventListener('click', () => {
  if (!state.dirty || window.confirm('放弃当前未保存的修改，恢复已保存位置？')) selectFood(state.selected, true);
});
$('clear').addEventListener('click', () => save(true));
$('reload').addEventListener('click', async () => {
  if (state.busy || (state.dirty && !window.confirm('刷新会放弃未保存的修改，确定继续吗？'))) return;
  $('reload').disabled = true;
  try { await loadFoods(); } catch (error) {
    if (state.selected) message(error.message, true);
    else $('stores').textContent = `读取失败：${error.message} 请点击刷新重试。`;
  } finally { $('reload').disabled = false; }
});
window.addEventListener('beforeunload', event => {
  if (state.dirty || state.busy) { event.preventDefault(); event.returnValue = ''; }
});
loadFoods().catch(error => {
  $('progress').textContent = '数据读取失败';
  $('stores').textContent = `读取失败：${error.message} 请点击刷新重试。`;
});
