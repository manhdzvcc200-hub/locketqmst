import { prepareImageForUpload } from './locket-image.js';
import { effectiveMembershipTier, sessionMembershipTier } from './membership.js';

const el = (tag, className = '', content) => { const node = document.createElement(tag); node.className = className; if (content !== undefined) node.textContent = content; return node; };
const text = value => typeof value === 'string' ? value : '';
const dataUrl = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Chưa đọc được ảnh.')); reader.readAsDataURL(blob); });
const field = (label, input) => { const node = el('label', 'daily-field'); node.append(el('span', '', label), input); return node; };
const button = (label, handler, primary = false) => { const node = el('button', `daily-button${primary ? ' daily-primary' : ''}`, label); node.type = 'button'; if (handler) node.addEventListener('click', handler); return node; };
const input = (type, value = '') => { const node = el('input'); node.type = type; node.value = value; return node; };
const option = (value, label) => { const node = el('option', '', label); node.value = value; return node; };
function statusNode() { const node = el('p', 'daily-status'); node.setAttribute('role', 'status'); return node; }
function panel(title, description) { const node = el('section', 'daily-panel'); node.append(el('h3', '', title)); if (description) node.append(el('p', 'daily-note', description)); return node; }
function disclosure(title) {
  const node = el('details', 'daily-tools');
  node.setAttribute('name', 'camera-extras');
  const body = el('div', 'daily-tools-body');
  node.append(el('summary', '', title), body);
  return { node, body };
}
function requireLogin(getSession) { if (!getSession()?.authenticated) throw new Error('Đăng nhập Locket trước khi dùng tính năng này.'); }
export function normalizeMusicLink(value) {
  if (!String(value || '').trim()) return '';
  let url; try { url = new URL(String(value).trim()); } catch { throw new Error('Dán link bài hát Spotify hoặc YouTube hợp lệ.'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Link nhạc cần bắt đầu bằng https://.');
  if (url.hostname === 'open.spotify.com' && /^\/(?:intl-[a-z]{2}\/)?track\/[a-zA-Z0-9]{1,64}\/?$/.test(url.pathname)) return `${url.origin}${url.pathname}`;
  if (['www.youtube.com', 'youtube.com', 'music.youtube.com'].includes(url.hostname) && url.pathname === '/watch' && /^[a-zA-Z0-9_-]{6,20}$/.test(url.searchParams.get('v') || '')) return `https://www.youtube.com/watch?v=${url.searchParams.get('v')}`;
  if (url.hostname === 'youtu.be' && /^\/[a-zA-Z0-9_-]{6,20}$/.test(url.pathname)) return `https://youtu.be${url.pathname}`;
  throw new Error('Chọn link bài hát Spotify hoặc video YouTube.');
}
export function composeLiveCaption(base, suffix, maxLength = 200) {
  const extra = String(suffix || '').trim();
  const caption = String(base || '').trim();
  if (!extra) return caption.slice(0, maxLength);
  if (extra.length >= maxLength) return extra.slice(0, maxLength);
  const available = maxLength - extra.length - (caption ? 1 : 0);
  return [caption.slice(0, Math.max(0, available)).trim(), extra].filter(Boolean).join('\n');
}
export function streakReminder(snapshot, now = Date.now()) {
  if (!snapshot?.currentCount) return 'Một khoảnh khắc hôm nay, một ngày gần nhau.';
  if (snapshot.status === 'active_today') return `Đã giữ chuỗi hôm nay · 🔥 ${snapshot.currentCount}`;
  const minutes = Math.max(0, Math.ceil((Number(snapshot.dayEnd) - now) / 60000));
  if (!Number.isFinite(minutes) || minutes <= 0) return `Đăng ảnh hôm nay để giữ chuỗi · 🔥 ${snapshot.currentCount}`;
  return `Còn ${Math.floor(minutes / 60)}h ${minutes % 60}p để giữ chuỗi · 🔥 ${snapshot.currentCount}`;
}
export function enhanceMusicWidget(card, moment) {
  if (!card || card.querySelector('.daily-playing')) return;
  const caption = text(moment?.caption), found = /Đang phát 🎵([^\n]*)/u.exec(caption);
  if (!found) return;
  const match = /(https:\/\/\S+)/u.exec(found[1]);
  if (!match) { card.append(el('span', 'daily-playing', `Đang phát 🎵 ${found[1].trim().slice(0, 80)}`)); return; }
  let url; try { url = normalizeMusicLink(match[1]); } catch { return; }
  const link = el('a', 'daily-playing', 'Đang phát 🎵 · Mở bài hát'); link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer'; card.append(link);
}
/** Extra web tools keep their own state; native camera and Locket publishing stay owned by app.js. */
export function mountDailyFeatures({ api, getSession, getTier = () => sessionMembershipTier(getSession()), getFriends = () => [], notify = () => {}, navigate = () => {}, getCaption = () => '', onShieldChanged = () => {} } = {}) {
  const hasGold = () => effectiveMembershipTier({ tier: getTier() }) === 'gold';
  let activeOperations = 0, revision = 0, sessionKey = '', loadedAt = 0, pending;
  let snapshot = null, shield = null, jobs = [], selectedFiles = [], reminderEnabled;
  let timeCaption = '', weatherCaption = '', musicCaption = '', batchRequestId = crypto.randomUUID();
  const payloadIds = new Map();
  async function requestFor(kind, payload) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
    const signature = `${kind}:${[...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
    if (!payloadIds.has(signature)) {
      if (payloadIds.size >= 40) payloadIds.delete(payloadIds.keys().next().value);
      payloadIds.set(signature, crypto.randomUUID());
    }
    return payloadIds.get(signature);
  }
  const key = () => getSession()?.authenticated ? `${getSession().user?.id}|${getSession().csrfToken}` : '';
  const current = value => value === key();
  const notice = (node, message, error = false) => { node.textContent = message; node.classList.toggle('error', error); };
  const act = async (control, messageNode, work) => {
    if (control.disabled) return; control.disabled = true; activeOperations++; control.setAttribute('aria-busy', 'true'); const selected = key();
    try { requireLogin(getSession); await work(selected); }
    catch (error) { if (current(selected)) { notice(messageNode, error.message || 'Chưa hoàn tất. Hãy thử lại.', true); notify(error.message || 'Chưa hoàn tất.', true); } }
    finally { activeOperations--; control.disabled = false; control.removeAttribute('aria-busy'); }
  };
  const tools = el('div', 'daily-camera-tools');
  const creative = disclosure('Thêm vào ảnh');
  const schedule = disclosure('Hẹn giờ đăng ảnh');
  tools.append(creative.node, schedule.node);
  document.querySelector('#page-camera .camera-studio')?.querySelector('.publish-row')?.before(tools);

  const widgetPreview = el('p', 'daily-widget-preview');
  widgetPreview.setAttribute('aria-live', 'polite');
  const weatherPane = el('div', 'daily-widget-pane'), musicPane = el('div', 'daily-widget-pane');
  weatherPane.id = 'daily-weather'; musicPane.id = 'daily-music';
  const weatherStatus = statusNode(), musicStatus = statusNode();
  const timeButton = button('Giờ chụp', () => {
    showPane(null);
    timeCaption = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' }).format(new Date());
    updateWidgetPreview();
  });
  const weatherToggle = button('Thời tiết', () => showPane(weatherPane.hidden ? weatherPane : null));
  const musicToggle = button('Nhạc', () => showPane(musicPane.hidden ? musicPane : null));
  weatherToggle.setAttribute('aria-controls', weatherPane.id);
  musicToggle.setAttribute('aria-controls', musicPane.id);
  function showPane(active) {
    for (const [control, pane] of [[weatherToggle, weatherPane], [musicToggle, musicPane]]) {
      pane.hidden = pane !== active;
      control.setAttribute('aria-expanded', String(!pane.hidden));
    }
  }
  const city = input('text'); city.maxLength = 50; city.placeholder = 'Hà Nội';
  let weatherRevision = 0;
  const weatherButton = button('Lấy thời tiết tại đây', () => act(weatherButton, weatherStatus, async selected => {
    if (!hasGold()) throw new Error('Lấy thời tiết tự động cần hạng Gold.');
    const request = ++weatherRevision;
    if (!navigator.geolocation) throw new Error('Trình duyệt chưa hỗ trợ vị trí.');
    notice(weatherStatus, 'Cho phép vị trí để lấy thời tiết hiện tại…');
    const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, () => reject(new Error('Chưa lấy được vị trí. Kiểm tra quyền vị trí rồi thử lại.')), { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }));
    if (!current(selected) || request !== weatherRevision) return;
    const query = new URLSearchParams({ latitude: position.coords.latitude.toFixed(2), longitude: position.coords.longitude.toFixed(2) });
    const result = await api(`/api/live-weather?${query}`);
    if (!current(selected) || request !== weatherRevision) return;
    if (!Number.isFinite(result.temperature)) throw new Error('Chưa có nhiệt độ tại vị trí này.');
    weatherCaption = `${city.value.trim() || 'Ở đây'} • ${Math.round(result.temperature)}°C ${text(result.description)}`.trim();
    notice(weatherStatus, ''); updateWidgetPreview();
  }), true);
  weatherPane.append(field('Địa điểm (tuỳ chọn)', city), weatherButton, weatherStatus);

  const music = input('url'); music.placeholder = 'Dán liên kết bài hát'; music.maxLength = 300;
  const mood = el('select');
  for (const label of ['', 'Bình yên', 'Vui vẻ', 'Nhớ bạn', 'Đêm muộn']) mood.append(option(label, label || 'Chọn tâm trạng'));
  let musicRevision = 0;
  const applyMusic = button('Gắn nhạc', () => act(applyMusic, musicStatus, async selected => {
      const request = ++musicRevision;
      const url = normalizeMusicLink(music.value);
      let title = mood.value;
      if (url && !title && hasGold()) {
        notice(musicStatus, 'Đang lấy tên bài hát…');
        const result = await api('/api/live-music?track=' + encodeURIComponent(url)).catch(() => null);
        if (request !== musicRevision || !current(selected)) return;
        title = text(result?.title).slice(0, 60);
      }
      musicCaption = url ? `Đang phát 🎵 ${title || 'Bài hát của tôi'} ${url}` : title ? `Đang phát 🎵 ${title}` : '';
      notice(musicStatus, ''); updateWidgetPreview();
  }), true);
  musicPane.append(field('Spotify / YouTube', music), field('Tâm trạng', mood), applyMusic, musicStatus);

  function clearCaptionExtras() {
    weatherRevision++; musicRevision++;
    timeCaption = ''; weatherCaption = ''; musicCaption = '';
    music.value = ''; mood.value = ''; city.value = '';
    notice(weatherStatus, ''); notice(musicStatus, '');
    showPane(null);
    updateWidgetPreview();
  }
  const clearWidgets = button('Bỏ tất cả', () => {
    clearCaptionExtras();
    timeButton.focus();
  });
  clearWidgets.setAttribute('aria-label', 'Bỏ tất cả nội dung đã thêm vào ảnh');
  clearWidgets.classList.add('daily-clear');
  function updateWidgetPreview() {
    const suffix = getCaptionSuffix();
    widgetPreview.textContent = suffix;
    widgetPreview.hidden = clearWidgets.hidden = !suffix;
  }
  const widgetActions = el('div', 'daily-actions');
  widgetActions.append(timeButton, weatherToggle, musicToggle);
  creative.body.append(widgetActions, weatherPane, musicPane, widgetPreview, clearWidgets);

  const batch = schedule.body;
  let schedulerReady = false, jobsPending, jobsLoadedAt = null, jobsRevision = 0;
  const batchNote = el('p', 'daily-note');
  const batchLimit = 5;
  const week = 7 * 86400_000;
  const recipient = el('select');
  recipient.multiple = true;
  recipient.size = 3;
  recipient.addEventListener('change', () => { batchRequestId = crypto.randomUUID(); });
  document.querySelector('#caption')?.addEventListener('input', () => { batchRequestId = crypto.randomUUID(); });
  const files = input('file'); files.accept = 'image/*'; files.multiple = true; const filesLabel = el('p', 'daily-note', 'Chưa chọn ảnh.');
  files.addEventListener('change', () => { selectedFiles = [...files.files]; filesLabel.textContent = selectedFiles.length ? `${selectedFiles.length} ảnh: ${selectedFiles.map(file => file.name).join(', ')}` : 'Chưa chọn ảnh.'; batchRequestId = crypto.randomUUID(); });
  const interval = el('select'); interval.append(option('5', 'Mỗi 5 phút'), option('10', 'Mỗi 10 phút'));
  const startAt = input('datetime-local');
  const startField = field('Giờ bắt đầu trong 7 ngày tới (để trống nếu muốn đăng sớm nhất)', startAt);
  const fileField = field('Chọn ảnh', files);
  const batchStatus = statusNode(), jobsRoot = el('div', 'daily-jobs');
  for (const control of [interval, startAt]) control.addEventListener('change', () => { batchRequestId = crypto.randomUUID(); });
  function updateStartRange() {
    const localMinute = date => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const now = Date.now();
    startAt.min = localMinute(new Date(now + 60_000));
    startAt.max = localMinute(new Date(now + week));
  }
  startAt.addEventListener('focus', updateStartRange);
  schedule.node.addEventListener('toggle', () => {
    syncSchedule();
    return refreshSchedule();
  });
  const batchSubmit = button('Xếp hàng đăng ảnh', () => act(batchSubmit, batchStatus, async selected => {
    const queuedFiles = [...selectedFiles], queuedInterval = Number(interval.value), batchRequest = batchRequestId;
    if (!hasGold()) throw new Error('Hẹn giờ đăng ảnh dành cho thành viên Gold.');
    if (!queuedFiles.length || queuedFiles.length > batchLimit) throw new Error(`Chọn từ 1 đến ${batchLimit} ảnh trong một lượt.`);
    const start = startAt.value ? new Date(startAt.value) : null;
    if (start && (!Number.isFinite(start.getTime()) || start.getTime() <= Date.now() || start.getTime() > Date.now() + week)) throw new Error('Chọn giờ bắt đầu trong vòng 7 ngày tới.');
    const recipients = [...recipient.selectedOptions].map(item => item.value); if (!recipients.length) throw new Error('Chọn ít nhất một bạn nhận ảnh trong lịch đăng.');
    const images = [], caption = composeCaption(getCaption()); for (let index = 0; index < queuedFiles.length; index++) { notice(batchStatus, `Đang nén ảnh ${index + 1}/${queuedFiles.length}…`); images.push({ image: await dataUrl(await prepareImageForUpload(queuedFiles[index], { maxBytes: 299999 })), caption }); }
    if (!current(selected)) return;
    const payload = { images, recipients, intervalMinutes: queuedInterval, ...(start ? { startAt: start.toISOString() } : {}) };
    const queuedRequestId = await requestFor(`batch:${batchRequest}`, payload); if (!current(selected)) return;
    const result = await api('/api/scheduled-posts', { ...payload, requestId: queuedRequestId });
    if (!current(selected)) return;
    invalidateJobsRead();
    jobs = result.jobs || []; batchRequestId = crypto.randomUUID(); selectedFiles = []; files.value = ''; filesLabel.textContent = 'Chưa chọn ảnh.'; renderJobs(); notice(batchStatus, 'Đã xếp lịch. Bạn có thể đóng tab; xem trạng thái từng ảnh bên dưới.');
  }).finally(syncSchedule), true);
  const refreshJobs = button('Làm mới lịch đăng', () => act(refreshJobs, batchStatus, async selected => {
    const result = await refreshSchedule({ force: true });
    if (current(selected) && result && result.available !== false) notice(batchStatus, 'Đã cập nhật lịch đăng.');
  }));
  batch.append(batchNote, fileField, filesLabel, field('Bạn nhận ảnh', recipient), field('Giãn cách', interval), startField, batchSubmit, refreshJobs, batchStatus, jobsRoot);
  function syncSchedule() {
    const gold = hasGold();
    const disabled = !getSession()?.authenticated || !schedulerReady || !gold;
    files.disabled = recipient.disabled = interval.disabled = disabled;
    batchSubmit.disabled = disabled || !!batchSubmit.hasAttribute?.('aria-busy');
    startField.hidden = !gold;
    startAt.disabled = disabled || startField.hidden;
    if (startField.hidden) startAt.value = '';
    else updateStartRange();
    fileField.querySelector('span').textContent = gold ? `Chọn 1–${batchLimit} ảnh` : 'Chọn ảnh';
    batchNote.hidden = gold;
    batchNote.textContent = 'Hẹn giờ đăng ảnh dành cho thành viên Gold. Bạn vẫn có thể đăng từng ảnh ngay.';
    weatherButton.title = gold ? '' : 'Tự động cập nhật thời tiết với Gold';
    reminderLabel.querySelector('span').textContent = `Nhắc trong trang khi còn dưới ${gold ? 6 : 3} giờ`;
    reminder.checked = reminderEnabled ?? gold;
  }
  function applyJobs(result) {
    jobs = result.jobs || []; renderJobs();
    schedulerReady = result.available !== false;
    syncSchedule();
    if (result.available === false) notice(batchStatus, 'Hẹn giờ đăng chưa được bật trên máy chủ. Bạn vẫn có thể đăng từng ảnh ngay.', true);
  }
  // Listing only updates this panel. Scheduled posts run on the server.
  function invalidateJobsRead() {
    jobsRevision++; jobsPending = undefined; jobsLoadedAt = null;
  }
  async function refreshSchedule({ force = false } = {}) {
    if (!key() || sessionKey !== key() || !schedule.node.open || document.visibilityState === 'hidden'
      || schedule.node.closest?.('[hidden]')) return;
    if (jobsPending) return jobsPending;
    if (!force && jobsLoadedAt !== null && Date.now() - jobsLoadedAt < 60_000) return;
    const selected = sessionKey, epoch = jobsRevision;
    const active = () => current(selected) && epoch === jobsRevision;
    if (jobsLoadedAt === null && !schedulerReady) notice(batchStatus, 'Đang tải lịch đăng…');
    const work = api('/api/scheduled-posts').then(result => {
      if (!active()) return;
      if (!schedulerReady) notice(batchStatus, '');
      applyJobs(result); jobsLoadedAt = Date.now();
      return result;
    }).catch(error => {
      if (active()) notice(batchStatus, error.message || 'Chưa tải được lịch đăng. Hãy thử lại.', true);
    });
    jobsPending = work;
    try { return await work; } finally { if (jobsPending === work) jobsPending = undefined; }
  }
  function renderJobs() {
    jobsRoot.replaceChildren(); const labels = { pending: 'Đang chờ', publishing: 'Đang gửi', published: 'Đã đăng', failed: 'Không đăng được', uncertain: 'Cần kiểm tra trên Locket', cancelled: 'Đã hủy' };
    for (const job of jobs) {
      const row = el('div', 'daily-job'); const time = new Date(job.scheduledAt);
      row.append(el('strong', '', `Ảnh ${Number(job.position) + 1} · ${labels[job.status] || job.status}`), el('small', '', Number.isFinite(time.getTime()) ? time.toLocaleString('vi-VN') : ''));
      if (job.error) row.append(el('p', 'daily-note', text(job.error)));
      if (job.status === 'pending') {
        const cancel = button('Hủy ảnh này', () => act(cancel, batchStatus, async selected => {
          await api(`/api/scheduled-posts/${encodeURIComponent(job.id)}/cancel`, {});
          if (!current(selected)) return;
          invalidateJobsRead();
          const cancelled = jobs.find(item => item.id === job.id);
          if (cancelled) cancelled.status = 'cancelled';
          renderJobs();
        }));
        row.append(cancel);
      }
      jobsRoot.append(row);
    }
  }

  const shieldCard = panel('Chuỗi ngày & Thách thức'); shieldCard.classList.add('daily-shield'); const countdown = el('p', 'daily-countdown'); countdown.setAttribute('aria-live', 'off'); const shieldCount = el('p', 'daily-note'), shieldStatus = statusNode();
  const reminder = input('checkbox'), reminderLabel = field('', reminder);
  reminderLabel.classList.add('daily-checkbox');
  reminder.addEventListener('change', () => {
    reminderEnabled = reminder.checked;
    try { localStorage.setItem('luma-daily-reminder', reminderEnabled ? 'yes' : 'no'); } catch {}
  });
  try {
    const saved = localStorage.getItem('luma-daily-reminder');
    if (saved === 'yes' || saved === 'no') reminderEnabled = saved === 'yes';
  } catch {}
  const restore = button('Dùng khiên cho hôm qua', restoreYesterday);
  function restoreYesterday() { return act(restore, shieldStatus, async selected => { notice(shieldStatus, 'Đang kiểm tra chuỗi của bạn…'); const result = await api('/api/streak-shield/restore', {}); if (!current(selected)) return; shield = result.shield || result; renderShield(); onShieldChanged(); notice(shieldStatus, 'Đã bảo vệ ngày hôm qua trong chuỗi LocketQMST.'); }).finally(renderShield); }
  const goStreak = button('Xem chuỗi', () => navigate('streak'));
  const dial = el('progress','rail-progress'); dial.max = 30;
  const days = el('strong','rail-days');
  const shieldOptions = disclosure('Quản lý khiên');
  shieldOptions.body.append(restore,reminderLabel);
  shieldCard.append(days,dial,countdown,shieldCount,shieldOptions.node,goStreak,shieldStatus);
  document.querySelector('#account-card')?.after(shieldCard);
  const mobileShield = button('Khiên bảo vệ chuỗi · xem tại Cài đặt', () => { navigate('settings'); shieldMobileCopy.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }); mobileShield.classList.add('daily-mobile-shield'); document.querySelector('#page-streak')?.prepend(mobileShield);
  const shieldMobileCopy = panel('Khiên bảo vệ chuỗi'); const mobileShieldText = el('p', 'daily-note'), mobileRestore = button('Dùng khiên cho hôm qua', () => restore.click()); shieldMobileCopy.append(mobileShieldText, mobileRestore, el('p', 'daily-note', 'Khiên áp dụng cho chuỗi trên LocketQMST.'));
  document.querySelector('#settings-root')?.after(shieldMobileCopy);
  function renderShield() {
    const count = snapshot?.currentCount || 0;
    days.textContent = `🔥 ${count} ngày`; dial.max = Math.max(7, Math.ceil(count / 7) * 7); dial.value = count;
    dial.setAttribute('aria-label',`Chuỗi ${count} ngày, mốc ${dial.max} ngày`);
    const signedIn = !!getSession()?.authenticated; shieldCard.hidden = !signedIn; shieldMobileCopy.hidden = !signedIn; mobileShield.hidden = !signedIn; countdown.textContent = streakReminder(snapshot); shieldCount.textContent = shield ? `${shield.remaining ?? 0}/${shield.allowance ?? 0} khiên còn lại tháng ${shield.month || ''}${shield.protectedDays?.length ? ` · Đã giữ: ${shield.protectedDays.join(', ')}` : ''}` : 'Đang kiểm tra khiên…'; mobileShieldText.textContent = `${streakReminder(snapshot)} · ${shieldCount.textContent}`; restore.disabled = !shield || !(shield.remaining > 0); mobileRestore.disabled = restore.disabled; }
  let reminderDay = '';
  const countdownTimer = setInterval(() => {
    renderShield();
    const gold = hasGold();
    if (!(reminderEnabled ?? gold) || !getSession()?.authenticated || !snapshot?.currentCount || snapshot.status === 'active_today') return;
    const left = Number(snapshot.dayEnd) - Date.now(), day = text(snapshot.today);
    if (left > 0 && left <= (gold ? 6 : 3) * 3600000 && day !== reminderDay) {
      reminderDay = day;
      notify(streakReminder(snapshot));
    }
  }, 60000);
  countdownTimer?.unref?.();

  function getCaptionSuffix() {
    const reserved = musicCaption.length + (musicCaption ? 3 : 0);
    const context = [timeCaption, weatherCaption].filter(Boolean).join(' · ').slice(0, Math.max(0, 200 - reserved));
    return [context, musicCaption].filter(Boolean).join(' · ');
  }
  function composeCaption(base = getCaption()) { return composeLiveCaption(base, getCaptionSuffix()); }
  function syncFriends() { const selected = new Set([...recipient.selectedOptions].map(item => item.value)); const list = getFriends(); const prior = recipient.dataset.people; const signature = list.map(person => `${person.id}:${person.name}`).join('|'); if (prior === signature) return; recipient.dataset.people = signature; recipient.replaceChildren(...list.map(person => { const node = option(person.id, person.name || person.username || 'Bạn Locket'); node.selected = selected.has(person.id); return node; })); }
  function reset() {
    revision++; loadedAt = 0; sessionKey = key(); pending = undefined;
    invalidateJobsRead();
    jobs = []; shield = null; snapshot = null; selectedFiles = [];
    files.value = ''; filesLabel.textContent = 'Chưa chọn ảnh.';
    recipient.replaceChildren(); delete recipient.dataset.people;
    schedulerReady = false; startAt.value = ''; batchRequestId = crypto.randomUUID(); payloadIds.clear();
    syncSchedule();
    creative.node.open = schedule.node.open = false;
    clearCaptionExtras();
    notice(shieldStatus, ''); notice(batchStatus, '');
    renderJobs(); renderShield();
    tools.hidden = !getSession()?.authenticated; onShieldChanged();
  }
  async function refresh({ force = false } = {}) {
    if (sessionKey !== key()) reset();
    if (key()) syncFriends();
    syncSchedule();
    renderShield(); tools.hidden = !getSession()?.authenticated;
    if (!key()) return;
    await Promise.all([refreshShield(force), refreshSchedule({ force })]);
  }
  async function refreshShield(force) {
    if (pending || !force && loadedAt && Date.now() - loadedAt < 60000) return pending;
    const selected = key(), epoch = revision;
    const active = () => current(selected) && epoch === revision;
    const work = api('/api/streak-shield').then(result => {
      if (active()) { shield = result; renderShield(); onShieldChanged(); }
    }).catch(error => { if (active()) notice(shieldStatus, error.message, true); });
    pending = work;
    try { await work; } finally {
      if (active()) loadedAt = Date.now();
      if (pending === work) pending = undefined;
    }
  }
  const refreshTimer = setInterval(() => {
    if (jobs.some(job => job.status === 'publishing' || (job.status === 'pending' && !(Date.parse(job.scheduledAt) > Date.now())))) {
      void refreshSchedule();
    }
  }, 60_000);
  refreshTimer?.unref?.();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') void refresh(); });
  window.addEventListener('luma:streak', event => { snapshot = event.detail; renderShield(); });
  reset();
  return { refresh, reset, syncSchedule, getShield: () => shield, restoreShield: async () => {
    if (!restore.disabled) await restoreYesterday();
    return shieldStatus.textContent;
  }, getCaptionSuffix, composeCaption, getProtectedDays: () => shield?.protectedDays ? [...shield.protectedDays] : [], enhanceMoment: enhanceMusicWidget, syncStreak(value) { snapshot = value; renderShield(); }, hasWork: () => activeOperations > 0, destroy() { clearInterval(countdownTimer); clearInterval(refreshTimer); } };
}
