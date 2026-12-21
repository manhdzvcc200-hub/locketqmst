import { drawCustomFrame } from './studio.js';
import { giftInviteUrl } from './membership.js';
import { bundledCaptionCatalog, loadBundledFrameCatalog, filterCatalog } from './admin-catalog.js';

const $ = (s, root = document) => root.querySelector(s);
const make = (tag, cls = '', text = '') => { const element = document.createElement(tag); if (cls) element.className = cls; element.textContent = text; return element; };
const state = { csrfToken:'', user:null, captions:[], frames:[], editCaption:'', editFrame:'', savingContent:false, contentLoaded:false, page:1, query:'', usersVersion:0, usersPending:false, usersTotal:null, overviewVersion:0, liveRefreshPending:false, dashboardAuthenticated:false, codes:[], bannerLoaded:false, bannerDirty:false, catalogCaptions:bundledCaptionCatalog(), catalogFrames:[], catalogLoaded:false, catalogErrors:[], catalogLimits:{caption:24,frame:24} };
const scrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
const captionPalettes = {
  sakura: ['#ff758c', '#ff7eb3', '#ffffff'], sunset: ['#8e72d6', '#ee8cae', '#ffffff'],
  mint: ['#73d9bd', '#c3f2c4', '#21463f'], fire: ['#ff512f', '#f09819', '#ffffff'],
  gold: ['#f6b900', '#ffe585', '#473300'], ocean: ['#2193b0', '#6dd5ed', '#ffffff'],
  mystery: ['#20232b', '#564e67', '#ffffff'], vintage: ['#9c6f4a', '#d4b28b', '#fff8e8'],
};

function drawPreviewScene(context, x, y, width, height, index) {
  context.save(); context.beginPath(); context.rect(x, y, width, height); context.clip();
  const palettes = [['#d6e6e3','#f4edcf','#768c6e','#3d5e57'], ['#e8c2af','#f8dfba','#a78164','#61776b'], ['#c1d2db','#edf0d9','#7a8d8e','#455e69'], ['#d7dabb','#f8e3b7','#85976f','#4e6b58']];
  const colors = palettes[index % palettes.length], sky = context.createLinearGradient(x, y, x, y + height);
  sky.addColorStop(0, colors[0]); sky.addColorStop(1, colors[1]); context.fillStyle = sky; context.fillRect(x, y, width, height);
  context.fillStyle = '#fff2c9'; context.beginPath(); context.arc(x + width * .73, y + height * .27, width * .09, 0, Math.PI * 2); context.fill();
  context.fillStyle = colors[2]; context.beginPath(); context.moveTo(x, y + height * .7);
  context.bezierCurveTo(x + width * .2, y + height * .45, x + width * .45, y + height * .8, x + width, y + height * .53);
  context.lineTo(x + width, y + height); context.lineTo(x, y + height); context.closePath(); context.fill();
  context.fillStyle = colors[3]; context.beginPath(); context.moveTo(x, y + height * .88);
  context.bezierCurveTo(x + width * .25, y + height * .63, x + width * .7, y + height * .84, x + width, y + height * .72);
  context.lineTo(x + width, y + height); context.lineTo(x, y + height); context.closePath(); context.fill();
  context.fillStyle = '#ffffff15'; for (let i = 0; i < 70; i++) context.fillRect(x + ((i * 137) % 997) / 997 * width, y + ((i * 281) % 991) / 991 * height, 1, 1);
  context.restore();
}
function drawFramePreview(canvas, item) {
  const context = canvas.getContext('2d'), size = canvas.width;
  context.clearRect(0, 0, size, size);
  drawPreviewScene(context, 0, 0, size, size, 0);
  drawCustomFrame(context, { ...item, id:'admin-preview', name:item.name || 'Preview', enabled:true }, size);
}
function creativePreview(kind, item) {
  if (kind === 'caption') {
    const preview = make('div', `admin-content-preview caption-stage${item.style === 'pill' ? ' caption-stage-pill' : ''}`);
    preview.style.setProperty('--creative-bg', `linear-gradient(135deg, ${item.backgroundStart}, ${item.backgroundEnd})`);
    preview.style.setProperty('--creative-text', item.textColor);
    const pill = make('span', `admin-content-caption ${item.style || 'note'}`);
    if (item.emoji) pill.append(make('span', 'preview-emoji', item.emoji));
    pill.append(make('span', '', item.text)); preview.append(make('small', '', 'CAPTION PRESET'), pill); return preview;
  }
  const preview = make('div', 'admin-content-preview frame-stage'), canvas = make('canvas', '');
  canvas.width = canvas.height = 480; canvas.setAttribute('aria-label', item.name);
  drawFramePreview(canvas, item); preview.append(canvas); return preview;
}
function updateLibraryCounts() {
  for (const kind of ['caption','frame']) {
    const custom = kind === 'caption' ? state.captions : state.frames;
    const bundled = kind === 'caption' ? state.catalogCaptions : state.catalogFrames;
    $(`#${kind}-library-count`).textContent = `${custom.length} tùy chỉnh`;
    $(`#admin-overview-${kind === 'caption' ? 'captions' : 'frames'}`).textContent = kind === 'frame' && !state.catalogLoaded ? '…' : kind === 'frame' && state.catalogErrors.length ? `${bundled.length + custom.length}+` : String(bundled.length + custom.length);
  }
}
function renderCatalog(kind) {
  const root = $(`#admin-${kind}-presets`); root.replaceChildren();
  const all = kind === 'caption' ? state.catalogCaptions : state.catalogFrames;
  const items = filterCatalog(all, { query:$(`#admin-${kind}-search`).value,
    ...(kind === 'caption' ? {category:$('#admin-caption-category').value} : {kind:$('#admin-frame-kind').value}) });
  const visible = items.slice(0, state.catalogLimits[kind]);
  $(`#admin-${kind}-catalog-count`).textContent = kind === 'frame' && !state.catalogLoaded ? 'Đang tải file khung…' : `${items.length} ${kind === 'caption' ? 'caption' : 'khung'} có sẵn`;
  for (const item of visible) {
    const card = make('article', `admin-preset-card admin-catalog-card ${kind}`);
    if (kind === 'caption') {
      card.append(creativePreview(kind, item), make('strong', '', item.text), make('small', 'admin-catalog-meta', item.category));
      const copy = actionButton('Tùy biến bản sao');
      copy.addEventListener('click', () => { editCaption({...item, id:''}); $('#caption-editor-heading').textContent = 'Bản sao · ' + item.name; });
      card.append(copy);
    } else {
      const preview = make('a', 'admin-catalog-art'); preview.href = item.imageUrl; preview.target = '_blank'; preview.rel = 'noopener'; preview.setAttribute('aria-label', 'Mở file khung ' + item.name);
      const image = make('img'); image.src = item.thumbnailUrl; image.alt = item.name; image.loading = 'lazy'; image.decoding = 'async'; preview.append(image);
      card.append(preview, make('strong', '', item.name));
      card.append(make('small', 'admin-catalog-meta', [item.kind === 'booth' ? 'Photobooth' : 'Ảnh đơn', item.photoCount ? item.photoCount + ' ảnh' : '', item.width && item.height ? `${item.width} × ${item.height}` : ''].filter(Boolean).join(' · ')));
      const link = make('a', 'admin-button secondary', 'Tải file khung'); link.href = item.imageUrl; link.download = item.fileName; card.append(link);
    }
    root.append(card);
  }
  if (!items.length) root.append(make('p', 'admin-empty', kind === 'frame' && !state.catalogLoaded ? 'Đang tải file khung…' : 'Không có kết quả phù hợp.'));
  const error = $('#admin-frame-catalog-error');
  error.hidden = !state.catalogErrors.length;
  if (state.catalogErrors.length) error.querySelector('span').textContent = 'Chưa tải được danh mục ' + state.catalogErrors.map(value => value === 'booth' ? 'Photobooth' : 'ảnh đơn').join(' và ') + '. Các khung đã tải vẫn có thể xem và tải file.';
  $(`#admin-${kind}-more`).hidden = visible.length >= items.length;
  updateLibraryCounts();
}
async function loadCatalog() {
  if (state.catalogPromise) return state.catalogPromise;
  state.catalogPromise = loadBundledFrameCatalog().then(result => {
    state.catalogFrames = [...result.frames, ...state.catalogFrames.filter(item => result.errors.includes(item.kind))]; state.catalogErrors = result.errors; state.catalogLoaded = true;
    renderCatalog('frame');
  }).finally(() => { state.catalogPromise = undefined; });
  return state.catalogPromise;
}
for (const kind of ['caption','frame']) {
  const reset = () => {state.catalogLimits[kind] = 24; renderCatalog(kind);};
  $(`#admin-${kind}-search`).addEventListener('input', reset);
  $(`#admin-${kind}-more`).addEventListener('click', () => {state.catalogLimits[kind] += 24; renderCatalog(kind);});
  $(kind === 'caption' ? '#admin-caption-category' : '#admin-frame-kind').addEventListener('change', reset);
}
for (const category of [...new Set(state.catalogCaptions.map(item => item.category))]) {
  const option = make('option', '', category); option.value = category; $('#admin-caption-category').append(option);
}
$('#admin-frame-catalog-retry').addEventListener('click', async event => {event.currentTarget.disabled = true; try {await loadCatalog();} finally {event.currentTarget.disabled = false;}});
renderCatalog('caption'); renderCatalog('frame');

function renderItems(kind) {
  const list = kind === 'caption' ? state.captions : state.frames;
  const root = kind === 'caption' ? $('#admin-caption-list') : $('#admin-frame-list'); root.replaceChildren();
  updateLibraryCounts();
  if (!list.length) { root.append(make('p', 'admin-empty', 'Chưa có nội dung tùy chỉnh. Thư viện có sẵn ở phía trên vẫn đang được sử dụng trong studio.')); return; }
  list.forEach(item => {
    const card = make('article', `admin-content-card studio-card ${kind}`);
    card.dataset.creativeId = item.id;
    card.classList.toggle('is-editing', item.id === (kind === 'caption' ? state.editCaption : state.editFrame));
    const preview = creativePreview(kind, item);
    const copy = make('div', 'admin-content-copy');
    copy.append(make('strong', '', item.name));
    copy.append(make('p', '', kind === 'caption' ? (item.category || 'Tự tạo') : (item.label || (item.layout === 'strip' ? 'Dải ảnh' : 'Lưới 2 × 2'))));
    const badges = make('div', 'admin-account-meta');
    if (kind === 'caption') { if (item.featured) badges.append(make('span', 'admin-badge featured', 'Nổi bật')); badges.append(make('span', 'admin-badge', item.category)); }
    else badges.append(make('span', 'admin-badge', item.layout === 'strip' ? 'Dải ảnh' : 'Lưới 2 × 2'));
    badges.append(make('span', 'admin-badge' + (item.enabled ? ' online' : ''), item.enabled ? 'Đang hiển thị' : 'Đang ẩn'));
    card.append(preview, copy, badges);
    if (!item.enabled) card.setAttribute('aria-disabled', 'true');
    const actions = make('div', 'admin-card-actions'), edit = make('button', '', 'Sửa'), toggle = make('button', '', item.enabled ? 'Ẩn' : 'Hiện'), remove = make('button', 'danger', 'Xóa');
    edit.type = toggle.type = remove.type = 'button';
    edit.addEventListener('click', () => kind === 'caption' ? editCaption(item) : editFrame(item));
    toggle.addEventListener('click', async () => { item.enabled = !item.enabled; await saveContent(item.enabled ? 'Đã hiện nội dung.' : 'Đã ẩn nội dung.'); });
    remove.addEventListener('click', async () => {
      if (!await confirmAction({ heading:'Xóa nội dung?', copy:'Xóa “' + item.name + '” khỏi thư viện?', action:'Xóa nội dung' })) return;
      const idx = list.findIndex(value => value.id === item.id); if (idx >= 0) list.splice(idx, 1);
      await saveContent('Đã xóa nội dung khỏi thư viện.');
    });
    actions.append(edit, toggle, remove); card.append(actions); root.append(card);
  });
}
function renderCaptions() { renderItems('caption'); }
function renderFrames() { renderItems('frame'); }
function creativeControls(disabled) {
  document.querySelectorAll('#caption-form :is(button,input,select,textarea), #frame-form :is(button,input,select,textarea), .admin-content-list button').forEach(control=>{ control.disabled = disabled; });
}
async function loadContent() {
  if (state.contentPromise) return state.contentPromise;
  if (state.savingContent) return;
  creativeControls(true);
  state.contentPromise = (async()=>{
    const [content] = await Promise.all([api('/api/admin/content'), loadCatalog()]); state.captions = content.captions; state.frames = content.frames;
    state.contentLoaded = true; renderCaptions(); renderFrames();
  })().finally(()=>{ state.contentPromise = undefined; creativeControls(!state.contentLoaded); });
  return state.contentPromise;
}
async function saveContent(message) {
  if (!state.contentLoaded || state.savingContent) return false;
  state.savingContent = true;
  $('#admin-refresh').disabled = true;
  document.querySelectorAll('.admin-card-actions button, .admin-editor button').forEach(button => { button.disabled = true; });
  try {
    const c = await api('/api/admin/content', { method:'POST', body:{ captions:state.captions, frames:state.frames } });
    state.captions = c.captions; state.frames = c.frames; renderCaptions(); renderFrames(); status(message || 'Đã lưu thư viện sáng tạo.');
    return true;
  } catch (e) {
    status(errorMessage(e), true);
    state.savingContent = false;
    try { await loadContent(); } catch { /* Keep the draft in the editor when the server cannot be reached. */ }
    return false;
  } finally { state.savingContent = false; $('#admin-refresh').disabled = false; document.querySelectorAll('.admin-card-actions button, .admin-editor button').forEach(button => { button.disabled = false; }); }
}
function editCaption(item) {
  state.editCaption = item.id; const f = $('#caption-form');
  ['id','name','category','text','emoji','style','backgroundStart','backgroundEnd','textColor'].forEach(k => f.elements.namedItem(k).value = item[k] || '');
  f.elements.namedItem('palette').value = 'custom';
  f.elements.namedItem('featured').checked = item.featured; f.elements.namedItem('enabled').checked = item.enabled;
  $('#caption-editor-heading').textContent = item.id ? 'Đang chỉnh · ' + item.name : 'Bàn thiết kế caption';
  $('#admin-caption-list').querySelectorAll('[data-creative-id]').forEach(card => card.classList.toggle('is-editing', card.dataset.creativeId === item.id));
  updateCaptionPreview();
  f.scrollIntoView({ behavior:scrollBehavior, block:'start' });
}
function editFrame(item) {
  state.editFrame = item.id; const f = $('#frame-form');
  ['id','name','background','border','textColor','label','layout'].forEach(k => f.elements.namedItem(k).value = item[k] || '');
  f.elements.namedItem('decoration').value = item.decoration || 'none';
  $('#frame-editor-heading').textContent = item.id ? 'Đang chỉnh · ' + item.name : 'Bàn thiết kế khung';
  $('#admin-frame-list').querySelectorAll('[data-creative-id]').forEach(card => card.classList.toggle('is-editing', card.dataset.creativeId === item.id));
  f.elements.namedItem('enabled').checked = item.enabled; updateFramePreview(); f.scrollIntoView({ behavior:scrollBehavior, block:'start' });
}
function resetCaption() { state.editCaption = ''; const f = $('#caption-form'); f.reset(); f.elements.namedItem('id').value = ''; f.elements.namedItem('category').value = 'custom'; f.elements.namedItem('enabled').checked = true; $('#caption-editor-heading').textContent = 'Bàn thiết kế caption'; $('#admin-caption-presets').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', 'false')); updateCaptionPreview(); renderCaptions(); }
function resetFrame() { state.editFrame = ''; const f = $('#frame-form'); f.reset(); f.elements.namedItem('id').value = ''; f.elements.namedItem('enabled').checked = true; $('#frame-editor-heading').textContent = 'Bàn thiết kế khung'; $('#admin-frame-presets').querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', 'false')); updateFramePreview(); renderFrames(); }
function id(prefix) { return prefix + '-' + crypto.randomUUID().replaceAll('-', '').slice(0,16); }

$('#caption-reset').addEventListener('click', resetCaption);
$('#frame-reset').addEventListener('click', resetFrame);
function updateCaptionPreview() {
  const e = $('#caption-form').elements, preview = $('#caption-live-preview');
  preview.style.background = `linear-gradient(135deg, ${e.namedItem('backgroundStart').value}, ${e.namedItem('backgroundEnd').value})`;
  preview.style.color = e.namedItem('textColor').value;
  preview.dataset.style = e.namedItem('style').value;
  const emoji = e.namedItem('emoji').value, text = e.namedItem('text').value || 'Yêu bản thân mỗi ngày 🌸';
  $('[data-preview-emoji]', preview).textContent = emoji;
  $('[data-preview-emoji]', preview).hidden = !emoji;
  $('[data-preview-text]', preview).textContent = text;
  preview.setAttribute('aria-label', `Xem trước caption: ${[emoji, text].filter(Boolean).join(' ')}`);
  $('#caption-character-count').textContent = String(e.namedItem('text').value.length);
  document.querySelectorAll('[data-caption-color-text]').forEach(input => {
    if (input !== document.activeElement) { input.value = e.namedItem(input.dataset.captionColorText).value.toUpperCase(); input.setCustomValidity(''); }
  });
  document.querySelectorAll('[data-caption-emoji]').forEach(control => control.setAttribute('aria-pressed', String(control.dataset.captionEmoji === emoji)));
  document.querySelectorAll('[data-caption-palette]').forEach(control => {
    const colors = captionPalettes[control.dataset.captionPalette];
    control.setAttribute('aria-pressed', String(colors.every((color, index) => color.toLowerCase() === e.namedItem(['backgroundStart','backgroundEnd','textColor'][index]).value.toLowerCase())));
  });
}
function updateFramePreview() {
  const e = $('#frame-form').elements, preview = $('#frame-live-preview');
  drawFramePreview(preview, { name:e.namedItem('name').value || 'Preview', background:e.namedItem('background').value,
    border:e.namedItem('border').value, textColor:e.namedItem('textColor').value, label:e.namedItem('label').value,
    layout:e.namedItem('layout').value, decoration:e.namedItem('decoration').value });
}
$('#caption-form').addEventListener('input', updateCaptionPreview);
$('#caption-form').addEventListener('change', updateCaptionPreview);
$('#caption-form').querySelectorAll('input[type="color"]').forEach(input => input.addEventListener('input', () => {
  $('#caption-form').elements.namedItem('palette').value = 'custom';
}));
$('#frame-form').addEventListener('input', updateFramePreview);
$('#frame-form').addEventListener('change', updateFramePreview);
function applyCaptionPalette(value) {
  const colors = captionPalettes[value]; if (!colors) return;
  const e = $('#caption-form').elements;
  e.namedItem('palette').value = value;
  e.namedItem('backgroundStart').value = colors[0]; e.namedItem('backgroundEnd').value = colors[1]; e.namedItem('textColor').value = colors[2];
  updateCaptionPreview();
}
$('#caption-form').elements.namedItem('palette').addEventListener('change', event => applyCaptionPalette(event.target.value));
document.querySelectorAll('[data-caption-palette]').forEach(control => control.addEventListener('click', () => applyCaptionPalette(control.dataset.captionPalette)));
document.querySelectorAll('[data-caption-emoji]').forEach(control => control.addEventListener('click', () => {
  $('#caption-form').elements.namedItem('emoji').value = control.dataset.captionEmoji; updateCaptionPreview();
}));
document.querySelectorAll('[data-caption-color-text]').forEach(input => {
  const update = () => {
    const color = input.value.trim();
    input.setCustomValidity(/^#[0-9a-f]{6}$/i.test(color) ? '' : 'Nhập mã HEX gồm # và 6 ký tự, ví dụ #FF758C.');
    if (!input.validity.valid) return;
    const e = $('#caption-form').elements; e.namedItem(input.dataset.captionColorText).value = color;
    e.namedItem('palette').value = 'custom'; updateCaptionPreview();
  };
  input.addEventListener('input', update); input.addEventListener('change', update);
});
updateCaptionPreview();
updateFramePreview();

$('#caption-form').addEventListener('submit', async event => {
  event.preventDefault(); const f = event.currentTarget, e = f.elements;
  const item = { id:state.editCaption || id('caption'), name:e.namedItem('name').value.trim(), category:e.namedItem('category').value.trim() || 'custom',
    text:e.namedItem('text').value.trim(), emoji:e.namedItem('emoji').value.trim(), style:e.namedItem('style').value,
    backgroundStart:e.namedItem('backgroundStart').value.toLowerCase(), backgroundEnd:e.namedItem('backgroundEnd').value.toLowerCase(),
    textColor:e.namedItem('textColor').value.toLowerCase(), featured:e.namedItem('featured').checked, enabled:e.namedItem('enabled').checked };
  const i = state.captions.findIndex(x => x.id === item.id); if (i < 0) state.captions.push(item); else state.captions[i] = item;
  const button = f.querySelector('[type=submit]'); button.disabled = true;
  try { if (await saveContent('Đã lưu caption.')) resetCaption(); else state.editCaption = item.id; }
  finally { button.disabled = false; }
});
$('#frame-form').addEventListener('submit', async event => {
  event.preventDefault(); const f = event.currentTarget, e = f.elements;
  const item = { id:state.editFrame || id('frame'), name:e.namedItem('name').value.trim(), layout:e.namedItem('layout').value,
    background:e.namedItem('background').value.toLowerCase(), border:e.namedItem('border').value.toLowerCase(),
    textColor:e.namedItem('textColor').value.toLowerCase(), label:e.namedItem('label').value.trim(), decoration:e.namedItem('decoration').value, enabled:e.namedItem('enabled').checked };
  const i = state.frames.findIndex(x => x.id === item.id); if (i < 0) state.frames.push(item); else state.frames[i] = item;
  const button = f.querySelector('[type=submit]'); button.disabled = true;
  try { if (await saveContent('Đã lưu khung Photobooth.')) resetFrame(); else state.editFrame = item.id; }
  finally { button.disabled = false; }
});

const number = value => new Intl.NumberFormat('vi-VN').format(Number(value) || 0);
const errorMessage = error => error?.message || 'Chưa hoàn tất thao tác. Hãy thử lại.';
const userTier = user => ['free','gold','diamond'].includes(user?.tier) ? user.tier : user?.isGold ? 'gold' : 'free';
const tierLabel = tier => ({free:'Thường',gold:'Locket Gold',diamond:'Diamond'})[tier] || 'Thường';
const tierExpiry = user => user?.tierExpiresAt ?? user?.goldExpiresAt ?? null;
const configuredTier = user => ['free','gold','diamond'].includes(user?.configuredTier) ? user.configuredTier : userTier(user);
const planLabel = plan => ({ '3d':'3 ngày dùng thử', '30d':'30 ngày', '1y':'1 năm', lifetime:'Vĩnh viễn' })[plan] || '30 ngày';
function status(message, error = false) {
  const live = $('#admin-status'); live.textContent = message; live.classList.toggle('error', error);
}
function when(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('vi-VN', {dateStyle:'medium', timeZone:'Asia/Ho_Chi_Minh'}).format(date) : 'Không giới hạn';
}
async function api(path, options = {}) {
  const headers = {Accept:'application/json'};
  if (options.body !== undefined) { headers['Content-Type'] = 'application/json'; headers['X-CSRF-Token'] = state.csrfToken; }
  const response = await fetch(path, { method:options.method || 'GET', credentials:'same-origin', cache:'no-store', headers,
    signal:typeof globalThis.AbortSignal?.timeout === 'function' ? globalThis.AbortSignal.timeout(20_000) : undefined, ...(options.body === undefined ? {} : {body:JSON.stringify(options.body)}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 || /ADMIN_REQUIRED|ADMIN_FORBIDDEN|AUTH_REQUIRED/.test(data.error?.code || '')) location.replace('/');
    throw new Error(data.error?.message || 'Chưa kết nối được bảng quản trị. Hãy thử lại.');
  }
  return data;
}
function actionButton(text, className = 'admin-button secondary') {
  const button = make('button', className, text); button.type = 'button'; return button;
}
function safeAvatar(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
function emptyRow(message, retry) {
  const row = make('tr'), cell = make('td','admin-empty',message); cell.colSpan = 5;
  if (retry) { const button = actionButton('Thử lại'); button.addEventListener('click', retry); cell.append(button); }
  row.append(cell); return row;
}
let pendingConfirmation;
function confirmAction({heading,copy,action}) {
  if (pendingConfirmation) return Promise.resolve(false);
  const dialog = $('#admin-confirm'); $('#admin-confirm-heading').textContent = heading;
  $('#admin-confirm-copy').textContent = copy; $('#admin-confirm-submit').textContent = action;
  return new Promise(resolve => {
    pendingConfirmation = resolve; dialog.returnValue = ''; dialog.showModal();
    dialog.addEventListener('close', () => { pendingConfirmation = undefined; resolve(dialog.returnValue === 'confirm'); }, {once:true});
  });
}
function setRowPending(row, pending) { row.querySelectorAll('button,input,select').forEach(control => { control.disabled = pending; }); row.setAttribute('aria-busy', String(pending)); }
let activePlanMenu;
function closePlanMenu(restoreFocus = false) {
  const active = activePlanMenu; if (!active) return;
  active.menu.hidden = true; active.trigger.setAttribute('aria-expanded','false');
  document.removeEventListener('pointerdown',active.outside,true); window.removeEventListener('scroll',active.onScroll,true); window.removeEventListener('resize',active.onScroll);
  activePlanMenu = undefined;
  if (restoreFocus && active.trigger.isConnected) active.trigger.focus();
}
function planPicker(plan, user) {
  const picker = make('div','admin-plan-picker'); plan.className = 'admin-plan-value'; plan.tabIndex = -1; plan.setAttribute('aria-hidden','true');
  const name = user.displayName || user.uid, trigger = make('button','admin-plan-trigger'); trigger.type = 'button';
  trigger.setAttribute('aria-haspopup','menu'); trigger.setAttribute('aria-expanded','false'); trigger.setAttribute('aria-label','Thời hạn thành viên cho ' + name);
  const label = make('span','admin-plan-label',planLabel(plan.value)), icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24'); icon.setAttribute('aria-hidden','true'); const path = document.createElementNS('http://www.w3.org/2000/svg','path'); path.setAttribute('d','m7 10 5 5 5-5'); icon.append(path); trigger.append(label,icon);
  const menu = make('div','admin-plan-menu'); menu.id = id('admin-plan-menu'); menu.hidden = true; menu.setAttribute('role','menu'); menu.setAttribute('aria-label','Chọn thời hạn thành viên cho ' + name); trigger.setAttribute('aria-controls',menu.id);
  const options = [];
  function syncSelection() {
    label.textContent = planLabel(plan.value); trigger.setAttribute('aria-label','Thời hạn thành viên cho ' + name + ': ' + planLabel(plan.value));
    for (const option of options) option.setAttribute('aria-checked',String(option.dataset.plan === plan.value));
  }
  for (const value of ['30d','1y','lifetime']) {
    const option = make('button','admin-plan-option'); option.type = 'button'; option.tabIndex = -1; option.dataset.plan = value;
    option.setAttribute('role','menuitemradio'); option.append(make('span','',planLabel(value))); options.push(option);
    option.addEventListener('click',() => { plan.value = value; syncSelection(); closePlanMenu(true); }); menu.append(option);
  }
  function showMenu() {
    if (activePlanMenu?.menu === menu) { closePlanMenu(); return; }
    closePlanMenu(); const bounds = trigger.getBoundingClientRect(), width = Math.max(bounds.width,164), height = options.length * 44 + 12;
    const left = Math.max(8,Math.min(bounds.left,window.innerWidth - width - 8));
    const top = window.innerHeight - bounds.bottom >= height + 8 ? bounds.bottom + 6 : Math.max(8,bounds.top - height - 6);
    menu.style.left = left + 'px'; menu.style.top = top + 'px'; menu.style.minWidth = width + 'px'; menu.hidden = false;
    trigger.setAttribute('aria-expanded','true');
    const onScroll = () => closePlanMenu();
    const outside = event => { if (!picker.contains(event.target)) closePlanMenu(); };
    activePlanMenu = {menu,trigger,outside,onScroll}; document.addEventListener('pointerdown',outside,true); window.addEventListener('scroll',onScroll,true); window.addEventListener('resize',onScroll);
    (options.find(option => option.dataset.plan === plan.value) || options[0]).focus();
  }
  trigger.addEventListener('click',showMenu);
  trigger.addEventListener('keydown',event => {
    if (!['ArrowDown','ArrowUp','Enter',' '].includes(event.key)) return;
    event.preventDefault(); if (!activePlanMenu || activePlanMenu.menu !== menu) showMenu();
  });
  menu.addEventListener('keydown',event => {
    const current = options.indexOf(document.activeElement); let next;
    if (event.key === 'ArrowDown') next = (current + 1) % options.length;
    else if (event.key === 'ArrowUp') next = (current - 1 + options.length) % options.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    else if (event.key === 'Escape') { event.preventDefault(); closePlanMenu(true); return; }
    if (next !== undefined) { event.preventDefault(); options[next].focus(); }
  });
  menu.addEventListener('focusout',event => { if (!menu.contains(event.relatedTarget)) closePlanMenu(); });
  picker.append(plan,trigger,menu); syncSelection(); return picker;
}
function renderUser(user) {
  const tier = userTier(user), paid = tier !== 'free';
  const row = make('tr'); row.dataset.uid = user.uid; row.dataset.tier = tier;
  const identity = make('td'), member = make('div','admin-member'), avatar = make('span','admin-avatar'); avatar.setAttribute('aria-hidden','true');
  const avatarUrl = safeAvatar(user.avatar);
  if (avatarUrl) { const image = document.createElement('img'); image.src = avatarUrl; image.alt = ''; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; avatar.append(image); }
  else avatar.textContent = (user.displayName || user.username || '?').trim().slice(0,1).toLocaleUpperCase('vi-VN');
  const copy = make('div','admin-member-copy'), name = make('div','admin-member-name'), uploadCount = make('small','admin-upload-count',number(user.successfulUploads) + ' ảnh'); uploadCount.title = 'Số ảnh đăng thành công qua ứng dụng này'; name.append(make('strong','', user.displayName || 'Thành viên Locket'),uploadCount);
  copy.append(name,make('small','',user.username ? '@' + user.username.replace(/^@/,'') : 'Chưa có username'));
  copy.append(make('small','admin-uid-inline',user.uid)); member.append(avatar,copy); identity.append(member);
  const uidCell = make('td'), uid = make('code','admin-uid',user.uid); uid.title = user.uid; uidCell.append(uid);
  const goldCell = make('td'), goldLabel = make('label','admin-gold-cell'), toggle = document.createElement('input'); toggle.type = 'checkbox'; toggle.className = 'admin-switch'; toggle.setAttribute('role','switch'); toggle.checked = paid;
  toggle.setAttribute('aria-label', 'Đặc quyền trả phí của ' + (user.displayName || user.uid)); goldLabel.append(toggle,make('span','admin-user-tier',tierLabel(tier))); goldCell.append(goldLabel,make('small','admin-gold-detail',paid ? (tierExpiry(user) ? 'Đến ' + when(tierExpiry(user)) : 'Vĩnh viễn') : 'Chưa có gói trả phí'));
  const planCell = make('td'), planControls = make('div','admin-user-plan'), plan = document.createElement('select');
  for (const value of ['30d','1y','lifetime']) { const option = make('option','',planLabel(value)); option.value = value; plan.append(option); }
  plan.value = paid && !tierExpiry(user) ? 'lifetime' : '30d';
  const apply = actionButton('Chỉnh sửa hạng'); apply.classList.add('admin-edit-tier'); apply.title = 'Chọn hạng Thường, Gold hoặc Diamond'; planControls.append(planPicker(plan,user),apply); planCell.append(planControls);
  const accessCell = make('td'), block = actionButton(user.isBlocked ? 'Mở khóa' : 'Khóa',user.isBlocked ? 'admin-button secondary' : 'admin-button danger');
  const ownAccount = user.uid === (state.user?.id || state.user?.uid);
  if (ownAccount) { block.disabled = true; block.title = 'Tài khoản quản trị hiện tại'; }
  accessCell.append(block); if(user.isBlocked) accessCell.append(make('small','admin-gold-detail','Đã khóa truy cập'));
  const goldChange = async enabled => {
    toggle.checked = paid; setRowPending(row,true);
    try {
      await api('/api/admin/users/' + encodeURIComponent(user.uid) + '/tier', {method:'POST',body:{tier:enabled ? 'gold' : 'free',durationType:enabled ? ({'30d':'30days','1y':'1year',lifetime:'forever'})[plan.value] : 'forever',customDate:null,note:''}});
      status(enabled ? 'Đã cấp Gold ' + planLabel(plan.value).toLocaleLowerCase('vi-VN') + ' cho ' + (user.displayName || user.uid) + '.' : 'Đã chuyển thành viên về hạng Thường.');
      await Promise.all([loadUsers(),loadOverview(false)]);
    } catch(error) { status(errorMessage(error),true); setRowPending(row,false); apply.disabled = false; block.disabled = ownAccount; toggle.checked = paid; }
  };
  toggle.addEventListener('change', async () => {
    const enabled = toggle.checked; toggle.checked = paid;
    if (!enabled && tier === 'diamond' && !await confirmAction({heading:'Thu hồi hạng Diamond?',copy:'Chuyển ' + (user.displayName || user.uid) + ' về hạng Thường và thu hồi đặc quyền Diamond.',action:'Chuyển về Thường'})) return;
    await goldChange(enabled);
  });
  apply.addEventListener('click', () => openTierEditor(user,plan.value));
  block.addEventListener('click', async () => {
    const shouldBlock = !user.isBlocked;
    if (!await confirmAction({heading:shouldBlock ? 'Khóa thành viên?' : 'Mở khóa thành viên?',copy:shouldBlock ? (user.displayName || user.uid) + ' sẽ không thể truy cập ứng dụng hoặc gửi khoảnh khắc cho đến khi được mở khóa.' : 'Cho phép ' + (user.displayName || user.uid) + ' truy cập lại LocketQMST.',action:shouldBlock ? 'Khóa truy cập' : 'Mở khóa'})) return;
    setRowPending(row,true);
    try { await api('/api/admin/users/' + encodeURIComponent(user.uid),{method:'POST',body:{isBlocked:shouldBlock}}); status(shouldBlock ? 'Đã khóa truy cập của thành viên.' : 'Đã mở khóa thành viên.'); await loadUsers(); }
    catch(error) { status(errorMessage(error),true); setRowPending(row,false); apply.disabled = false; block.disabled = ownAccount; }
  });
  [identity,uidCell,goldCell,planCell,accessCell].forEach((cell,index)=>{ if(index > 0) cell.dataset.label = ['','UID Locket','Hạng thành viên','Thời hạn','Truy cập'][index]; });
  row.append(identity,uidCell,goldCell,planCell,accessCell); return row;
}

let tierEditorUser, tierEditorBusy = false, tierEditorTrigger;
function vietnamDate(value = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(part=>[part.type,part.value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}
function updateTierEditor() {
  const form = $('#admin-tier-form'), tier = form.elements.tier.value || 'free', duration = form.elements.durationType.value || '30days';
  const isFree = tier === 'free', custom = !isFree && duration === 'custom';
  form.dataset.selectedTier = tier; $('#admin-tier-duration').hidden = isFree; $('#admin-tier-duration').disabled = isFree || tierEditorBusy;
  $('#admin-tier-custom-label').hidden = !custom; $('#admin-tier-custom-date').required = custom;
  $('#admin-tier-custom-date').disabled = !custom || tierEditorBusy; $('#admin-tier-custom-date').min = vietnamDate();
  $('#admin-tier-note-count').textContent = $('#admin-tier-note').value.length + ' / 500 ký tự';
  $('#admin-tier-submit').textContent = tierEditorBusy ? 'Đang xử lý…' : 'Cấp hạng ' + tierLabel(tier);
}
function tierEditorPending(pending) {
  tierEditorBusy = pending; const form = $('#admin-tier-form'); form.setAttribute('aria-busy',String(pending));
  form.querySelectorAll('button,input,textarea,fieldset').forEach(control=>{control.disabled = pending;}); updateTierEditor();
}
function closeTierEditor() {
  if (tierEditorBusy) return; $('#admin-tier-dialog').close();
}
function openTierEditor(user,plan = '30d') {
  if (tierEditorBusy) return; tierEditorUser = user; tierEditorTrigger = document.activeElement;
  const dialog = $('#admin-tier-dialog'), form = $('#admin-tier-form'), tier = configuredTier(user), expiresAt = tierExpiry(user);
  form.reset(); form.elements.tier.value = tier;
  form.elements.durationType.value = tier !== 'free' && !expiresAt ? 'forever' : ({'30d':'30days','1y':'1year',lifetime:'forever'})[plan] || '30days';
  if (expiresAt && Number.isFinite(Date.parse(expiresAt))) $('#admin-tier-custom-date').value = vietnamDate(expiresAt);
  $('#admin-tier-error').textContent = '';
  const root = $('#admin-tier-member'); root.replaceChildren();
  const avatar = make('span','admin-avatar'), avatarUrl = safeAvatar(user.avatar); avatar.setAttribute('aria-hidden','true');
  if (avatarUrl) { const image = document.createElement('img'); image.src = avatarUrl; image.alt = ''; image.referrerPolicy = 'no-referrer'; avatar.append(image); }
  else avatar.textContent = (user.displayName || user.username || '?').trim().slice(0,1).toLocaleUpperCase('vi-VN');
  const copy = make('div','admin-member-copy'), name = make('strong','',user.displayName || 'Thành viên Locket');
  if (userTier(user) !== 'free') name.append(make('span','admin-tier-badge' + (userTier(user) === 'diamond' ? ' diamond' : ''),tierLabel(userTier(user))));
  copy.append(name,make('small','',user.username ? '@' + user.username.replace(/^@/,'') : 'Chưa có username'),make('code','admin-uid',user.uid));
  if (tier !== 'free' && userTier(user) === 'free') copy.append(make('small','admin-tier-expired','Hạng ' + tierLabel(tier) + ' đã hết hạn.'));
  root.append(avatar,copy); tierEditorPending(false); dialog.showModal();
  form.querySelector('input[name=tier]:checked')?.focus();
}
$('#admin-tier-close').addEventListener('click',closeTierEditor); $('#admin-tier-cancel').addEventListener('click',closeTierEditor);
$('#admin-tier-dialog').addEventListener('cancel',event=>{ if(tierEditorBusy) event.preventDefault(); });
$('#admin-tier-dialog').addEventListener('close',()=>{ const trigger = tierEditorTrigger; tierEditorUser = undefined; tierEditorTrigger = undefined; if(trigger?.isConnected) trigger.focus(); });
$('#admin-tier-form').addEventListener('input',updateTierEditor);
$('#admin-tier-form').addEventListener('change',updateTierEditor);
$('#admin-tier-form').addEventListener('submit',async event=>{
  event.preventDefault(); if(tierEditorBusy || !tierEditorUser) return;
  const form = event.currentTarget, error = $('#admin-tier-error'), tier = form.elements.tier.value, durationType = tier === 'free' ? 'forever' : form.elements.durationType.value;
  const customDate = tier !== 'free' && durationType === 'custom' ? form.elements.customDate.value : null, note = form.elements.note.value.trim(); error.textContent = '';
  if(!['free','gold','diamond'].includes(tier)) {error.textContent = 'Chọn hạng thành viên hợp lệ.';error.focus();return;}
  if(customDate && (!/^\d{4}-\d{2}-\d{2}$/.test(customDate) || customDate < vietnamDate() || Date.parse(customDate + 'T23:59:59.999+07:00') <= Date.now())) {error.textContent = 'Chọn ngày hết hạn ở tương lai theo giờ Việt Nam.';$('#admin-tier-custom-date').focus();return;}
  if(durationType === 'custom' && !customDate) {error.textContent = 'Chọn ngày hết hạn cho hạng thành viên.';$('#admin-tier-custom-date').focus();return;}
  if(note.length > 500) {error.textContent = 'Ghi chú tối đa 500 ký tự.';$('#admin-tier-note').focus();return;}
  const uid = tierEditorUser.uid, name = tierEditorUser.displayName || uid; tierEditorPending(true);
  try {
    await api('/api/admin/users/' + encodeURIComponent(uid) + '/tier',{method:'POST',body:{tier,durationType,customDate,note}});
    tierEditorPending(false); $('#admin-tier-dialog').close(); status('Đã cập nhật hạng ' + tierLabel(tier) + ' cho ' + name + '.');
    await Promise.all([loadUsers(),loadOverview(false)]);
    $('#admin-user-list').querySelector('tr[data-uid="' + CSS.escape(uid) + '"] .admin-edit-tier')?.focus({preventScroll:true});
  } catch(reason) { tierEditorPending(false); error.textContent = errorMessage(reason); error.focus(); }
});

async function loadUsers({quiet = false} = {}) {
  const revision = ++state.usersVersion, root = $('#admin-user-list'); state.usersPending = true;
  if (!quiet) $('#admin-users-prev').disabled = $('#admin-users-next').disabled = true; root.setAttribute('aria-busy','true');
  try {
    const result = await api('/api/admin/users?q=' + encodeURIComponent(state.query) + '&page=' + state.page);
    if (revision !== state.usersVersion) return;
    if (quiet && state.usersTotal !== null && result.total > state.usersTotal && state.page !== 1) {
      state.usersTotal = result.total; state.page = 1; return await loadUsers({quiet:true});
    }
    state.usersTotal = result.total;
    closePlanMenu(); root.replaceChildren(...(result.users.length ? result.users.map(renderUser) : [emptyRow(state.query ? 'Không tìm thấy thành viên phù hợp.' : 'Chưa có thành viên. Tài khoản sẽ xuất hiện sau khi đăng nhập.') ]));
    state.page = result.page || state.page;
    $('#admin-users-count').textContent = number(result.total) + ' thành viên' + (state.query ? ' phù hợp' : '');
    $('#admin-users-page').textContent = 'Trang ' + state.page;
    $('#admin-users-prev').disabled = state.page <= 1; $('#admin-users-next').disabled = state.page * (result.pageSize || 20) >= result.total;
    return true;
  } catch(error) {
    if (revision !== state.usersVersion) return;
    if (!quiet) { root.replaceChildren(emptyRow(errorMessage(error),loadUsers)); $('#admin-users-count').textContent = 'Chưa tải được thành viên';
      status(errorMessage(error),true); }
    return false;
  } finally { if (revision === state.usersVersion) { state.usersPending = false; root.setAttribute('aria-busy','false'); } }
}
async function refreshLiveMembers() {
  if (!state.dashboardAuthenticated || document.hidden || state.liveRefreshPending || state.usersPending
    || Date.now() - (state.liveRefreshedAt || 0) < 5 * 60_000) return;
  state.liveRefreshedAt = Date.now();
  state.liveRefreshPending = true;
  try { await Promise.allSettled([loadUsers({quiet:true}),loadOverview(false)]); }
  finally { state.liveRefreshPending = false; }
}
setInterval(refreshLiveMembers,5*60_000);
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) refreshLiveMembers(); });
async function loadOverview(updateForm = true) {
  const revision = ++state.overviewVersion;
  const result = await api('/api/admin/overview');
  if (revision !== state.overviewVersion) return result;
  for (const key of ['members','goldMembers','diamondMembers','activeGiftCodes','successfulUploads']) $('#stat-' + key).textContent = number(result.stats[key]);
  renderSystemHealth(result.health);
  if (updateForm && !state.bannerDirty) {
    $('#banner-enabled').checked = result.banner.enabled === true; $('#banner-message').value = result.banner.message || ''; state.bannerLoaded = true; bannerPreview();
  }
  $('#admin-updated').textContent = 'Cập nhật ' + new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  return result;
}

function renderSystemHealth(health) {
  const card = $('#admin-login-health'), title = $('#admin-login-health-title'), detail = $('#admin-login-health-detail'), badge = $('#admin-login-health-badge');
  const login = health?.login;
  if (!login || typeof login.state !== 'string') {
    card.dataset.health = 'warning'; title.textContent = 'Chưa có trạng thái kết nối';
    detail.textContent = 'Làm mới bảng quản trị để kiểm tra dịch vụ đăng nhập Locket.'; badge.textContent = 'Chưa rõ'; return;
  }
  const copy = {
    reachable: ['ready','Dịch vụ phản hồi','Cổng đăng nhập Locket đang phản hồi. Việc kiểm tra này không thử thông tin tài khoản thật.','Đã phản hồi'],
    blocked: ['error','Kết nối bị từ chối',login.message || 'Máy chủ Locket đang từ chối kết nối đăng nhập.','Cần xử lý'],
    unavailable: ['error','Không kiểm tra được dịch vụ',login.message || 'Chưa kết nối được tới dịch vụ đăng nhập Locket.','Cảnh báo'],
    unknown: ['warning','Chưa xác minh được kết nối',login.message || 'Phản hồi của dịch vụ chưa đủ để xác nhận trạng thái đăng nhập.','Cần kiểm tra'],
    unchecked: ['warning','Chưa cấu hình phép kiểm tra','Bộ kết nối hiện tại chưa hỗ trợ kiểm tra trạng thái dịch vụ đăng nhập.','Chưa rõ'],
  }[login.state] || ['warning','Trạng thái kết nối chưa nhận diện','Không thể diễn giải trạng thái kết nối từ máy chủ.','Cần kiểm tra'];
  [card.dataset.health,title.textContent,detail.textContent,badge.textContent] = copy;
}

async function copyCode(code, button, message = 'Đã sao chép mã kích hoạt.') {
  try { await navigator.clipboard.writeText(code); status(message); }
  catch { status('Trình duyệt chưa cho phép sao chép. Bạn có thể chọn và sao chép mã hiển thị.',true); button?.focus(); }
}
function renderCodes() {
  const root = $('#admin-gift-list'); root.replaceChildren(); $('#admin-gift-count').textContent = number(state.codes.length) + ' mã';
  if (!state.codes.length) { root.append(make('p','admin-empty','Chưa có giftcode. Tạo món quà Gold hoặc Diamond đầu tiên của bạn.')); return; }
  for (const code of state.codes) {
    const expired = code.expiresAt && new Date(code.expiresAt).getTime() <= Date.now(), exhausted = code.usedCount >= code.maxUses;
    const tier = code.tier === 'diamond' ? 'diamond' : 'gold';
    const card = make('article','admin-gift-card ' + tier), heading = make('div','admin-gift-card-heading'), badge = make('span','admin-badge' + (code.enabled && !expired && !exhausted ? ' online' : ''), !code.enabled ? 'Đã tắt' : expired ? 'Hết hạn' : exhausted ? 'Hết lượt' : 'Hoạt động');
    heading.append(make('code','admin-gift-code',code.code),badge); card.append(heading);
    const meta = make('div','admin-gift-meta'); meta.append(make('span','admin-gift-tier ' + tier,tierLabel(tier)),make('span','',planLabel(code.plan)),make('span','',number(code.usedCount) + ' / ' + number(code.maxUses) + ' lượt đã dùng'),make('span','','Hạn mã: ' + when(code.expiresAt))); card.append(meta);
    const footer = make('footer'), actions = make('div','admin-form-actions'), copy = actionButton('Sao chép'), toggle = actionButton(code.enabled ? 'Tắt mã' : 'Bật mã');
    copy.addEventListener('click',()=>copyCode(code.code,copy));
    const invite = actionButton('Sao chép link mời'); invite.addEventListener('click',()=>copyCode(giftInviteUrl(code.code, location.origin),invite,'Đã sao chép link mời nhận quà.'));
    toggle.addEventListener('click',async()=>{
      toggle.disabled = true;
      try { await api('/api/admin/gift-codes/' + encodeURIComponent(code.id),{method:'POST',body:{enabled:!code.enabled}}); status(code.enabled ? 'Đã tắt giftcode.' : 'Đã bật giftcode.'); await Promise.all([loadCodes(),loadOverview(false)]); }
      catch(error) { status(errorMessage(error),true); toggle.disabled = false; }
    });
    actions.append(copy,invite,toggle); footer.append(actions); card.append(footer); root.append(card);
  }
}
async function loadCodes() {
  const root = $('#admin-gift-list'); root.setAttribute('aria-busy','true');
  try { const result = await api('/api/admin/gift-codes'); state.codes = result.codes; renderCodes(); return true; }
  catch(error) { root.replaceChildren(make('p','admin-error',errorMessage(error))); const retry = actionButton('Thử lại'); retry.addEventListener('click',loadCodes); root.append(retry); $('#admin-gift-count').textContent = 'Chưa tải được'; status(errorMessage(error),true); return false; }
  finally { root.setAttribute('aria-busy','false'); }
}
let giftCreating = false;
function updateGiftTier() {
  const tier = $('#gift-tier').value === 'diamond' ? 'diamond' : 'gold';
  $('#admin-gift-form').dataset.tier = tier;
  $('#gift-prefix-preview').textContent = 'Mã dạng QMST-' + tier.toUpperCase() + '-XXXX được tạo sau khi lưu, hoặc nhập tên chiến dịch bên dưới.';
  $('#admin-gift-submit').textContent = giftCreating ? 'Đang tạo mã…' : 'Tạo Giftcode ' + (tier === 'diamond' ? 'Diamond' : 'Gold');
}
$('#gift-tier').addEventListener('change',updateGiftTier);
$('#admin-gift-form').addEventListener('submit',async event=>{
  event.preventDefault(); if (giftCreating) return;
  const form = event.currentTarget, error = $('#admin-gift-error'); error.textContent = '';
  const tier = form.elements.tier.value, maxUses = Number(form.elements.maxUses.value), plan = form.elements.plan.value, expiry = form.elements.expiresAt.value;
  const customCode = (form.elements.customCode?.value || '').trim().toUpperCase();
  if (customCode && !/^[A-Z0-9][A-Z0-9-]{3,63}$/.test(customCode)) { error.textContent = 'Mã gồm 4–64 chữ cái, số hoặc dấu gạch ngang.'; $('#gift-custom-code').focus(); return; }
  if (!['gold','diamond'].includes(tier)) { error.textContent = 'Chọn hạng Gold hoặc Diamond.'; $('#gift-tier').focus(); return; }
  if (!Number.isSafeInteger(maxUses) || maxUses < 1 || maxUses > 100000) { error.textContent = 'Số lượt dùng phải từ 1 đến 100.000.'; $('#gift-uses').focus(); return; }
  let expiresAt;
  if (expiry) { const date = new Date(expiry); if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) { error.textContent = 'Hạn sử dụng mã phải ở tương lai.'; $('#gift-expiry').focus(); return; } expiresAt = date.toISOString(); }
  giftCreating = true; form.setAttribute('aria-busy','true');
  const controls = [...form.querySelectorAll('input,select,button')]; controls.forEach(control=>{control.disabled = true;}); updateGiftTier();
  try {
    const result = await api('/api/admin/gift-codes',{method:'POST',body:{tier,maxUses,plan,...(customCode ? {customCode} : {}),...(expiresAt ? {expiresAt} : {})}});
    const code = result.code?.code || result.giftCode?.code || result.code;
    if (typeof code !== 'string' || (customCode ? code !== customCode || result.code?.tier !== tier || result.code?.plan !== plan : !code.startsWith('QMST-' + tier.toUpperCase() + '-'))) throw new Error('Máy chủ chưa trả về mã kích hoạt đúng hạng. Hãy làm mới danh sách trước khi tạo lại.');
    $('#admin-new-code-text').textContent = code; $('#admin-new-code').hidden = false;
    $('#admin-new-code-link').href = giftInviteUrl(code, location.origin);
    status('Đã tạo Giftcode ' + (tier === 'diamond' ? 'Diamond' : 'Gold') + '.'); await Promise.all([loadCodes(),loadOverview(false)]);
  } catch(reason) { error.textContent = errorMessage(reason); error.focus(); }
  finally { giftCreating = false; form.setAttribute('aria-busy','false'); controls.forEach(control=>{control.disabled = false;}); updateGiftTier(); }
});
updateGiftTier();
$('#admin-copy-new-code').addEventListener('click',event=>copyCode($('#admin-new-code-text').textContent,event.currentTarget));
$('#admin-copy-new-link').addEventListener('click',event=>copyCode(giftInviteUrl($('#admin-new-code-text').textContent,location.origin),event.currentTarget,'Đã sao chép link mời nhận quà.'));
function bannerPreview() {
  const message = $('#banner-message').value; $('#banner-length').textContent = message.length + ' / 280 ký tự';
  $('#banner-preview-message').textContent = message.trim() || 'Lời nhắn của bạn sẽ xuất hiện ở đây.';
  $('#banner-preview-state').textContent = $('#banner-enabled').checked ? 'Thông báo sẽ hiển thị sau khi lưu.' : 'Thông báo đang tắt.';
}
$('#admin-banner-form').addEventListener('input',()=>{ state.bannerDirty = true; bannerPreview(); });
$('#admin-banner-form').addEventListener('submit',async event=>{
  event.preventDefault(); const button = event.currentTarget.querySelector('[type=submit]'), error = $('#admin-banner-error'), enabled = $('#banner-enabled').checked, message = $('#banner-message').value.trim(); error.textContent = '';
  if (enabled && !message) { error.textContent = 'Nhập nội dung trước khi bật thông báo.'; $('#banner-message').focus(); return; }
  button.disabled = true; button.textContent = 'Đang lưu…';
  try { await api('/api/admin/banner',{method:'POST',body:{enabled,message}}); state.bannerDirty = false; status(enabled ? 'Đã cập nhật thông báo toàn hệ thống.' : 'Đã tắt thông báo toàn hệ thống.'); $('#banner-preview-state').textContent = enabled ? 'Thông báo đang hiển thị.' : 'Thông báo đang tắt.'; }
  catch(reason) { error.textContent = errorMessage(reason); }
  finally { button.disabled = false; button.textContent = 'Lưu thông báo'; }
});

const navPaths = {
  overview:'M3 10 12 3l9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Zm6 11v-8h6v8',
  users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3a4 4 0 0 1 0 8m6 10v-2a4 4 0 0 0-3-3M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z',
  gifts:'M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4Zm9 0v2m0 3v2m0 3v2',
  banner:'M3 10 17 5v14L3 14Zm2 5 2 6h3l-2-5M20 9v6',
  captions:'M4 3h16v14H9l-5 4Zm4 5h8m-8 4h6',
  frames:'M3 3h18v18H3Zm0 14 5-5 4 4 4-6 5 7M8 8h.01',
};
function activateAdminTab(button, focus = false) {
  const selected = button.dataset.adminTab; document.body.dataset.adminView = selected;
  document.querySelectorAll('[data-admin-tab]').forEach(tab=>{ tab.setAttribute('aria-selected',String(tab === button)); tab.tabIndex = tab === button ? 0 : -1; });
  document.querySelectorAll('[data-admin-panel]').forEach(panel=>{ panel.hidden = selected === 'overview' ? !['users','gifts','banner'].includes(panel.dataset.adminPanel) : panel.dataset.adminPanel !== selected; });
  if (focus) button.focus();
  if (['captions','frames'].includes(selected) && !state.contentLoaded) {
    status('Đang tải thư viện sáng tạo…');
    loadContent().then(()=>status(state.catalogErrors.length ? 'Đã tải nội dung tùy chỉnh; một số danh mục khung cần thử lại.' : 'Đã tải thư viện sáng tạo.')).catch(error=>status(errorMessage(error),true));
  }
}
document.querySelectorAll('[data-admin-tab]').forEach(button=>{
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg'), path = document.createElementNS('http://www.w3.org/2000/svg','path'); svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true'); path.setAttribute('d',navPaths[button.dataset.adminTab]); svg.append(path); button.prepend(svg);
  button.addEventListener('click',()=>activateAdminTab(button));
  button.addEventListener('keydown',event=>{
    const tabs = [...document.querySelectorAll('[data-admin-tab]')], index = tabs.indexOf(button);
    const next = ['ArrowRight','ArrowDown'].includes(event.key) ? (index + 1) % tabs.length : ['ArrowLeft','ArrowUp'].includes(event.key) ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
    if (next < 0) return; event.preventDefault(); activateAdminTab(tabs[next],true);
  });
});
let searchTimeout;
$('#admin-user-search').addEventListener('input',event=>{
  clearTimeout(searchTimeout); state.query = event.currentTarget.value.trim(); state.page = 1; state.usersVersion++;
  searchTimeout = setTimeout(loadUsers,280);
});
$('#admin-users-prev').addEventListener('click',()=>{ if (!state.usersPending && state.page > 1) { state.page--; loadUsers(); } });
$('#admin-users-next').addEventListener('click',()=>{ if (!state.usersPending) { state.page++; loadUsers(); } });
const themeMedia = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(theme) {
  document.documentElement.dataset.lumaTheme = theme;
  $('#admin-theme').textContent = theme === 'dark' ? 'Sáng Kem' : 'Tối Gold';
  $('#admin-theme').setAttribute('aria-label','Chuyển sang giao diện ' + (theme === 'dark' ? 'Sáng Kem' : 'Tối Gold'));
  document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#0e0d0b' : '#f6f3ee';
}
function savedTheme() {
  try { const preference = JSON.parse(localStorage.getItem('luma.preferences.v1')); return ['light','dark','system'].includes(preference?.theme) ? preference.theme : 'dark'; } catch { return 'dark'; }
}
function restoreTheme() { const theme = savedTheme(); applyTheme(theme === 'system' ? (themeMedia.matches ? 'dark' : 'light') : theme); }
$('#admin-theme').addEventListener('click',()=>{
  const theme = document.documentElement.dataset.lumaTheme === 'dark' ? 'light' : 'dark'; applyTheme(theme);
  try { const saved = JSON.parse(localStorage.getItem('luma.preferences.v1') || '{}'); localStorage.setItem('luma.preferences.v1',JSON.stringify({version:1,theme,accent:['gold','sage','rose'].includes(saved.accent) ? saved.accent : 'gold',motion:saved.motion === 'reduce' ? 'reduce' : 'system'})); } catch { status('Đã đổi giao diện cho lần mở này.'); }
});
themeMedia.addEventListener('change',restoreTheme); window.addEventListener('storage',event=>{ if(event.key === 'luma.preferences.v1') restoreTheme(); });
restoreTheme(); creativeControls(true); activateAdminTab($('#admin-tab-overview'));
async function loadDashboard() {
  const refresh = $('#admin-refresh'); refresh.disabled = true; $('#admin-load-error').hidden = true;
  try {
    const session = await api('/api/session');
    if (!session.authenticated || !session.isAdmin) { location.replace('/'); return; }
    state.csrfToken = session.csrfToken; state.user = session.user;
    state.dashboardAuthenticated = true;
    $('#admin-identity').textContent = session.user?.username ? '@' + session.user.username.replace(/^@/,'') : session.user?.name || 'Quản trị viên';
    const results = await Promise.allSettled([loadOverview(),loadUsers(),loadCodes(),loadContent()]);
    const failed = results.find(result=>result.status === 'rejected');
    if (failed) throw failed.reason;
    if (results.some(result=>result.status === 'fulfilled' && result.value === false)) { status('Một phần dữ liệu chưa tải được. Bạn có thể thử lại.',true); $('#admin-load-error').hidden = false; }
    else status('Dữ liệu đã được cập nhật.');
  } catch(error) { status(errorMessage(error),true); $('#admin-load-error').hidden = false; }
  finally { refresh.disabled = false; }
}
$('#admin-refresh').addEventListener('click',loadDashboard);
await loadDashboard();
