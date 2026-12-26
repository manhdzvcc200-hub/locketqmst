import { calculateStreak, calculateFriendStreaks, dayKey } from '../utils/streakCalculator.js';

// DOM component for the current dependency-free client; no new UI runtime required.
const text = value => typeof value === 'string' ? value : '';
const el = (tag, className = '', copy = undefined) => {
  const node = document.createElement(tag); node.className = className;
  if (copy !== undefined) node.textContent = copy;
  return node;
};
const button = (copy, className = '', action = undefined) => {
  const node = el('button', className, copy); node.type = 'button';
  if (action) node.addEventListener('click', action);
  return node;
};
const icon = name => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  node.setAttribute('class', 'streak-icon'); node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('aria-hidden', 'true'); node.setAttribute('focusable', 'false');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', { flame: 'M12 2c1 5-3 6-3 10 0 2 1 3 3 3-1-3 2-4 3-6 4 4 5 7 3 10-3 5-12 4-14-2C2 11 7 8 8 5c0 3 1 4 2 4 2-2 2-4 2-7Z', check: 'm5 12 4 4L19 6', left: 'm15 6-6 6 6 6', right: 'm9 6 6 6-6 6', close: 'm6 6 12 12M6 18 18 6', image: 'M3 3h18v18H3Zm0 14 6-6 4 4 3-3 5 5M7 7h1', shield: 'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Zm-4 9 3 3 5-6' }[name] || 'M12 4v16M4 12h16');
  node.append(path); return node;
};
const https = value => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; }
  catch { return ''; }
};
const photo = (url, alt, className) => {
  const node = el('img', className); node.src = https(url); node.alt = alt;
  node.loading = 'lazy'; node.decoding = 'async'; node.referrerPolicy = 'no-referrer';
  node.addEventListener('error', () => node.remove(), { once: true }); return node;
};
const momentKey = value => text(value.id) || [value.userId, value.createdAt, value.imageUrl, value.videoUrl].join('|');
const mergeMoments = (...groups) => [...new Map(groups.flat().filter(value => value && typeof value === 'object').map(value => [momentKey(value), value])).values()];
const dayFormatter = new Intl.DateTimeFormat('vi-VN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' });
const dateLabel = key => dayFormatter.format(new Date(`${key}T12:00:00+07:00`));
const clock = milliseconds => {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
};

/** Website streaks from accessible Locket history and server-confirmed shields. */
export function mountStreakView({ container = undefined, api = undefined, getSession = undefined, getFriends = () => [], getMoments = () => [], getProtectedDays = () => [], openLogin = undefined,
  badges = undefined, getShield = () => null, restoreShield = undefined, navigate = undefined, onChoosePhoto = undefined, onChange = (_snapshot) => {} } = {}) {
  if (!container || typeof api !== 'function' || typeof getSession !== 'function') throw new TypeError('Cần vùng hiển thị, API và phiên Locket cho mục Chuỗi.');
  container.classList.add('streak-view');
  let epoch = 0, accountKey = '', posts = [], historyLoaded = false, feedLoaded = false, busy = false;
  let cursor = null, hasMore = true, historyComplete = false, error = '', warning = '', month = '', snapshot = null, dialog = null;
  let shieldBusy = false, shieldFeedback = '', rankingExpanded = false, dayProgress = null;
  let seenCursors = new Set(), countdownNode = null, rescueCountdownNode = null, lastDay = '';
  const authenticated = () => getSession()?.authenticated === true;
  const sessionKey = () => authenticated() ? `${text(getSession()?.user?.id || getSession()?.user?.uid)}|${text(getSession()?.csrfToken)}` : '';
  const selfId = () => text(getSession()?.user?.id || getSession()?.user?.uid);
  const isCurrent = (revision, key) => epoch === revision && key === sessionKey() && authenticated();
  // A feed or history request started before a confirmed deletion may arrive late.
  const deleted = new Set();
  const retained = moment => !deleted.has(moment.id) || moment.userId !== selfId();
  const collected = () => mergeMoments(getMoments(), posts).filter(retained);
  function removeOwnMoment(id) {
    ensureAccount();
    if (!authenticated() || !id) return;
    deleted.add(id);
    posts = posts.filter(retained);
    closeDialog();
    render();
  }
  function closeDialog() { if (dialog) { dialog.close(); dialog.remove(); dialog = null; } }
  function reset() {
    epoch++; accountKey = sessionKey(); posts = []; historyLoaded = false; feedLoaded = false; busy = false;
    cursor = null; hasMore = true; historyComplete = false; error = ''; warning = ''; month = '';
    shieldBusy = false; shieldFeedback = ''; rankingExpanded = false;
    deleted.clear(); seenCursors = new Set(); closeDialog(); snapshot = null; render();
  }
  function ensureAccount() { if (accountKey !== sessionKey()) reset(); }
  function showDialog(title, body, trigger) {
    closeDialog(); const panel = el('dialog', 'streak-dialog'); dialog = panel;
    const header = el('div', 'streak-dialog-heading'); const heading = el('h2', '', title);
    heading.id = 'streak-dialog-heading'; panel.setAttribute('aria-labelledby', heading.id);
    const close = button('', 'streak-round-button', () => panel.close()); close.setAttribute('aria-label', 'Đóng'); close.append(icon('close'));
    header.append(heading, close); panel.append(header, body);
    panel.addEventListener('close', () => { panel.remove(); if (dialog === panel) dialog = null; if (trigger?.isConnected) trigger.focus(); });
    panel.addEventListener('click', event => { if (event.target === panel) { const box = panel.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) panel.close(); } });
    document.body.append(panel); panel.showModal(); return panel;
  }
  function chooseRescue(trigger) {
    const current = calculateStreak(collected(), { userId: selfId(), historyComplete, protectedDays: getProtectedDays() });
    if (!current.canRescue) return sync();
    const body = el('div', 'streak-dialog-body');
    body.append(el('p', '', `Bạn đã lỡ ngày ${dateLabel(current.rescueDay)}. Cửa sổ cứu chuỗi còn ${clock(current.rescueUntil - Date.now())}.`),
      el('p', 'streak-notice', 'Locket hiện chưa cung cấp API khôi phục chuỗi cho website. Ảnh chọn ở đây sẽ được mở trong Camera để bạn chuẩn bị đăng hôm nay; ảnh không được ghi lùi ngày và chuỗi hôm qua chưa được khôi phục.'));
    const choose = button('Chọn ảnh từ thư viện', 'streak-button streak-button-primary', () => {
      if (!calculateStreak(collected(), { userId: selfId(), historyComplete, protectedDays: getProtectedDays() }).canRescue) { closeDialog(); sync(); return; }
      const rescueDay = current.rescueDay; closeDialog();
      if (typeof onChoosePhoto === 'function') onChoosePhoto({ rescueDay }); else navigate?.('camera');
    });
    body.append(choose); showDialog('Cứu chuỗi hôm qua', body, trigger);
  }
  function showDay(day, trigger) {
    const body = el('div', 'streak-dialog-body'); const grid = el('div', 'streak-memory-gallery');
    for (const moment of day.moments) {
      const figure = el('figure', 'streak-memory'); const url = https(moment.imageUrl);
      if (url) figure.append(photo(url, text(moment.caption) || `Khoảnh khắc ngày ${dateLabel(day.date)}`, 'streak-memory-photo'));
      else figure.append(el('p', 'streak-notice', moment.videoUrl ? 'Khoảnh khắc video' : 'Ảnh chưa có bản xem trước.'));
      if (text(moment.caption)) figure.append(el('figcaption', '', moment.caption));
      grid.append(figure);
    }
    body.append(grid); showDialog(dateLabel(day.date), body, trigger);
  }
  async function restoreYesterday() {
    if (shieldBusy || !restoreShield || !(getShield()?.remaining > 0)) return;
    const key = sessionKey();
    shieldBusy = true; shieldFeedback = ''; render();
    try {
      const result = await restoreShield();
      if (key === sessionKey()) shieldFeedback = text(result);
    } catch (failure) {
      if (key === sessionKey()) shieldFeedback = text(failure?.message) || 'Chưa dùng được khiên. Hãy thử lại.';
    } finally {
      if (key === sessionKey()) { shieldBusy = false; render(); container.querySelector('.streak-restore')?.focus(); }
    }
  }
  function renderHero(root) {
    const hero = el('section', 'streak-card streak-overview');
    const heading = el('h2', 'streak-title', 'Tổng quan chuỗi ngày'); heading.id = 'streak-hero-heading';
    hero.setAttribute('aria-labelledby', heading.id);
    const ring = el('div', 'streak-ring');
    const total = el('strong', '', String(snapshot.currentCount) + (snapshot.isPartial && snapshot.currentCount ? '+' : ''));
    const row = el('div', 'streak-ring-value'); row.append(icon('flame'), total);
    const nextGoal = Math.max(1, snapshot.longestCount);
    ring.style?.setProperty('--progress', `${snapshot.currentCount / nextGoal * 100}%`);
    ring.title = `Chuỗi hiện tại · ${snapshot.currentCount} ngày trên web. Kỷ lục · ${snapshot.longestCount} ngày.`;
    ring.append(row, el('span', '', 'ngày liên tục'));
    const status = el('p', 'streak-daily-status');
    countdownNode = el('time', 'streak-countdown', clock(snapshot.dayEnd - Date.now()));
    countdownNode.setAttribute('aria-live', 'off');
    if (snapshot.status === 'active_today') status.append(icon('check'), el('span', '', 'Đã giữ chuỗi hôm nay · Còn'), countdownNode);
    else status.append(el('span', '', 'Còn'), countdownNode, el('span', '', snapshot.currentCount ? 'để duy trì chuỗi hôm nay' : 'để đăng ảnh hôm nay'));
    dayProgress = el('progress', 'streak-progress');
    dayProgress.setAttribute('aria-label', 'Thời gian còn lại trong ngày');
    dayProgress.max = 86_400_000; dayProgress.value = snapshot.countdownMs;
    hero.append(heading, ring, status, dayProgress);
    const shield = getShield();
    const box = el('div', 'streak-shield-card');
    const count = el('strong', '', shield ? `${shield.remaining} Khiên bảo vệ chuỗi` : 'Khiên bảo vệ chuỗi');
    count.prepend(icon('shield'));
    box.append(count, el('p', '', shield?.allowance
      ? `Cứu một ngày bỏ lỡ trên LocketQMST. Nhận lại ${shield.allowance} khiên vào ngày 1 mỗi tháng.`
      : 'Mỗi tháng bạn có 2 khiên Gold để bảo vệ chuỗi trên LocketQMST.'));
    const rescued = snapshot.protectedDays.includes(snapshot.yesterday);
    const posted = snapshot.days.some(day => day.date === snapshot.yesterday);
    const restore = button(shieldBusy ? 'Đang kiểm tra…' : rescued ? 'Đã bảo vệ hôm qua' : posted ? 'Đã đăng ảnh hôm qua' : 'Sử dụng khiên cứu chuỗi hôm qua', 'streak-button streak-button-primary streak-restore', restoreYesterday);
    restore.prepend(icon('shield'));
    restore.disabled = shieldBusy || !restoreShield || !(shield?.remaining > 0) || posted || rescued;
    hero.append(box, restore);
    const feedback = el('p', 'streak-feedback', shieldFeedback); feedback.setAttribute('role', 'status'); hero.append(feedback);
    const actions = el('div', 'streak-hero-actions');
    const camera = button(snapshot.status === 'active_today' ? 'Thêm khoảnh khắc' : 'Đăng ảnh giữ chuỗi', 'streak-button streak-button-secondary', () => navigate?.('camera'));
    camera.prepend(icon('image')); actions.append(camera);
    if (snapshot.canRescue) {
      const rescue = button('Chọn ảnh cứu chuỗi hôm qua', 'streak-button streak-button-secondary');
      rescue.addEventListener('click', () => chooseRescue(rescue));
      const grace = el('p', 'streak-rescue-note', 'Còn '); rescueCountdownNode = el('time', 'streak-countdown', clock(snapshot.rescueUntil - Date.now()));
      rescueCountdownNode.setAttribute('aria-live', 'off');
      grace.append(rescueCountdownNode, document.createTextNode(` để nối lại ${snapshot.recoverableCount} ngày trên web bằng khiên.`)); actions.append(rescue, grace);
    }
    if (!shield?.allowance) actions.append(button('Xem quyền lợi Gold', 'streak-button streak-button-secondary', () => navigate?.('settings')));
    hero.append(actions, el('p', 'streak-record', `Kỷ lục · ${snapshot.longestCount}${snapshot.isPartial && snapshot.longestCount ? '+' : ''} ngày trên web`));
    root.append(hero);
  }
  function renderCalendar(root) {
    const card = el('section', 'streak-card streak-calendar'); card.setAttribute('aria-labelledby', 'streak-calendar-heading');
    const header = el('div', 'streak-section-heading'); const copy = el('div'); const heading = el('h2', 'streak-title', 'Lịch chuỗi ngày'); heading.id = 'streak-calendar-heading';
    copy.append(heading); header.append(copy); card.append(header);
    const controls = el('div', 'streak-month-controls');
    const moveMonth = delta => { const date = new Date(`${month}-01T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() + delta); month = date.toISOString().slice(0, 7); render(); container.querySelectorAll('.streak-month-controls button')[delta < 0 ? 0 : 1]?.focus(); };
    const previous = button('', 'streak-round-button', () => moveMonth(-1)); previous.setAttribute('aria-label', 'Tháng trước'); previous.append(icon('left'));
    const next = button('', 'streak-round-button', () => moveMonth(1)); next.setAttribute('aria-label', 'Tháng sau'); next.disabled = month >= snapshot.today.slice(0, 7); next.append(icon('right'));
    const label = el('h3', '', new Intl.DateTimeFormat('vi-VN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-01T12:00:00Z`)));
    label.setAttribute('aria-live', 'polite'); controls.append(previous, label, next); card.append(controls);
    const grid = el('div', 'streak-calendar-grid'); grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', label.textContent);
    for (const day of ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']) grid.append(el('span', 'streak-weekday', day));
    const first = new Date(`${month}-01T12:00:00Z`); const offset = (first.getUTCDay() + 6) % 7;
    for (let index = 0; index < offset; index++) { const blank = el('span', 'streak-calendar-blank'); blank.setAttribute('aria-hidden', 'true'); grid.append(blank); }
    const dayMap = new Map();
    for (const day of snapshot.days) dayMap.set(day.date, day);
    const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    for (let number = 1; number <= count; number++) {
      const key = `${month}-${String(number).padStart(2, '0')}`; const day = dayMap.get(key); const protectedDay = snapshot.protectedDays.includes(key); const rescue = snapshot.canRescue && key === snapshot.rescueDay;
      const cell = day || rescue ? button('', 'streak-day') : el('div', 'streak-day');
      if (key === snapshot.today) { cell.classList.add('streak-day-today'); cell.setAttribute('aria-current', 'date'); }
      if (key > snapshot.today) cell.classList.add('streak-day-future');
      if (day) {
        cell.classList.add('streak-day-posted'); cell.append(icon('flame'));
        cell.setAttribute('aria-label', `${dateLabel(key)}: ${day.moments.length} khoảnh khắc`);
        cell.addEventListener('click', () => showDay(day, cell));
      } else if (protectedDay) {
        cell.classList.add('streak-day-protected'); cell.setAttribute('aria-label', `${dateLabel(key)}: Khiên bảo vệ chuỗi trên website, không có ảnh`);
        cell.append(icon('shield'));
      } else if (rescue) {
        cell.classList.add('streak-day-rescue'); cell.setAttribute('aria-label', `Chọn ảnh cứu chuỗi ngày ${dateLabel(key)}`);
        cell.append(icon('flame')); cell.addEventListener('click', () => chooseRescue(cell));
      } else cell.setAttribute('aria-label', `${dateLabel(key)}: ${key > snapshot.today ? 'chưa đến' : 'chưa có ảnh trong lịch sử đã tải'}`);
      cell.prepend(el('span', 'streak-day-number', String(number)));
      grid.append(cell);
    }
    const legend = el('div', 'streak-legend');
    for (const [glyph, label] of [['flame','Ngày giữ chuỗi'], ['shield','Được bảo vệ']]) {
      const item = el('span', '', label); item.prepend(icon(glyph)); legend.append(item);
    }
    card.append(grid, legend, el('p', 'streak-calendar-note', 'Chạm ngày có ảnh để xem lại. Giờ Việt Nam (UTC+7).'));
    root.append(card);
  }
  function renderFriends(root) {
    const card = el('section', 'streak-card streak-ranking');
    const heading = el('h2', 'streak-title', 'Bảng xếp hạng chuỗi bạn bè'); heading.id = 'streak-friends-heading';
    card.setAttribute('aria-labelledby', heading.id); card.append(heading);
    const { friends } = snapshot;
    if (!friends.length) card.append(el('p', 'streak-empty-copy', 'Kết nối thêm bạn để cùng giữ chuỗi.'));
    else {
      const list = el('ol', 'streak-friend-list');
      for (const [index, friend] of friends.slice(0, rankingExpanded ? friends.length : 5).entries()) {
        const row = el('li', 'streak-friend');
        const medal = el('span', 'streak-medal', String(index + 1)); medal.setAttribute('aria-label', `Hạng ${index + 1}`);
        const name = text(friend.name || friend.username) || 'Bạn bè Locket';
        const avatar = el('span', 'streak-avatar', name.slice(0, 1).toUpperCase());
        if (https(friend.avatar)) avatar.replaceChildren(photo(friend.avatar, '', ''));
        const detail = el('div', 'streak-friend-copy');
        const title = el('strong', '', name); badges?.decorateName?.(title, friend);
        const total = el('small', 'streak-rank-score', `${friend.currentCount} ngày`); total.prepend(icon('flame'));
        const remaining = friend.shield?.remaining ?? friend.shields;
        if (Number.isInteger(remaining) && remaining >= 0) total.append(icon('shield'), el('span', '', `${remaining} khiên`));
        detail.append(title, total);
        row.append(medal, avatar, detail); list.append(row);
      }
      card.append(list);
      if (friends.length > 5) {
        const toggle = button(rankingExpanded ? 'Thu gọn' : 'Xem tất cả bảng xếp hạng', 'streak-button streak-ranking-toggle', () => {
          rankingExpanded = !rankingExpanded;
          render();
          container.querySelector('.streak-ranking-toggle')?.focus({ preventScroll: true });
        });
        toggle.setAttribute('aria-expanded', String(rankingExpanded)); toggle.append(icon('right')); card.append(toggle);
      }
    }
    card.append(el('p', 'streak-calendar-note', 'Xếp theo số ngày liên tiếp hai bạn cùng đăng trong lịch sử đã tải.'));
    root.append(card);
  }
  function render() {
    dayProgress = null; countdownNode = null; rescueCountdownNode = null;
    // Badges and notifications read the snapshot on every page. Navigation
    // calls refresh() after showing this page, even during a pending read.
    const moments = authenticated() ? collected() : null;
    if (moments) {
      const options = { userId: selfId(), historyComplete, now: Date.now() };
      snapshot = calculateStreak(moments, { ...options, protectedDays: getProtectedDays() });
      snapshot.canLoadOlder = hasMore && !busy && !error;
      snapshot.friends = calculateFriendStreaks(moments, getFriends(), options);
      lastDay = snapshot.today; if (!month) month = snapshot.today.slice(0, 7);
    } else snapshot = null;
    if (container.closest('.page')?.hidden) {
      if (container.children.length) container.replaceChildren();
      onChange(snapshot);
      return;
    }
    const root = el('div', 'streak-content');
    if (!snapshot) {
      const empty = el('section', 'streak-card streak-welcome'); empty.append(icon('flame'), el('h2', '', 'Giữ một chút mỗi ngày.'), el('p', '', 'Kết nối tài khoản Locket để xem chuỗi và lịch khoảnh khắc của bạn.'), button('Kết nối Locket', 'streak-button streak-button-primary', () => openLogin?.())); root.append(empty); container.replaceChildren(root); onChange(null); return;
    }
    const refreshButton = button(busy ? 'Đang tải…' : 'Làm mới', 'streak-button streak-button-secondary', () => refresh({ force: true }));
    refreshButton.disabled = busy;
    if (busy) { const loading = el('p', 'streak-data-note', 'Đang đồng bộ khoảnh khắc từ Locket…'); loading.setAttribute('role', 'status'); root.append(loading); }
    if (error) { const notice = el('div', 'streak-notice streak-error'); notice.setAttribute('role', 'alert'); notice.append(el('p', '', error), button('Thử lại', 'streak-button streak-button-secondary', () => refresh({ force: true }))); root.append(notice); }
    if (warning) root.append(el('p', 'streak-notice', warning));
    renderHero(root); renderCalendar(root); renderFriends(root);
    const footer = el('div', 'streak-data-footer');
    footer.append(el('p', 'streak-data-note', `Tính từ ${moments.length} khoảnh khắc đã tải${historyComplete ? ' · Đã tải hết lịch sử Locket cho phép truy cập.' : ' · Chuỗi và kỷ lục có thể tăng khi tải thêm lịch sử.'}`));
    if (hasMore) { const more = button(busy ? 'Đang tải…' : 'Tải thêm kỷ niệm', 'streak-button streak-button-secondary', () => loadOlder()); more.disabled = busy; footer.append(more); }
    footer.append(refreshButton); root.append(footer); container.replaceChildren(root); onChange(snapshot);
  }
  async function readHistory(revision, key, { first = false } = {}) {
    const previousCursor = first ? null : cursor;
    const requestKey = previousCursor || '<first>';
    if (!first && seenCursors.has(requestKey)) throw new Error('Locket trả lại mốc lịch sử đã tải. Hãy làm mới để tiếp tục.');
    const query = new URLSearchParams({ limit: '30' }); if (previousCursor) query.set('cursor', previousCursor);
    const result = await api(`/api/history?${query}`);
    if (!isCurrent(revision, key)) return;
    if (!Array.isArray(result.moments)) throw new Error('Lịch sử Locket chưa đúng định dạng. Hãy thử lại.');
    posts = mergeMoments(posts, result.moments);
    if (text(result.warning)) warning = result.warning;
    const next = text(result.cursor) || null;
    if (result.hasMore === true && (!next || next === previousCursor || (!first && seenCursors.has(next)))) {
      historyComplete = false; hasMore = true;
      throw new Error('Locket chưa trả mốc lịch sử tiếp theo hợp lệ. Ảnh đã tải vẫn được giữ lại.');
    }
    if (first) seenCursors = new Set();
    seenCursors.add(requestKey); cursor = next; hasMore = result.hasMore === true; historyComplete = !hasMore;
    historyLoaded = true;
  }
  async function refresh({ force = false } = {}) {
    ensureAccount(); if (!authenticated()) return render();
    if ((!force && busy) || (!force && historyLoaded && feedLoaded)) return render();
    const revision = ++epoch, key = sessionKey(); busy = true; error = ''; warning = ''; render();
    const work = [api('/api/feed?limit=18').then(result => {
      if (!isCurrent(revision, key)) return;
      if (!Array.isArray(result.moments)) throw new Error('Dòng thời gian Locket chưa đúng định dạng.');
      posts = mergeMoments(posts, result.moments); feedLoaded = true;
      if (text(result.warning)) warning = result.warning;
    }), readHistory(revision, key, { first: true })];
    const results = await Promise.allSettled(work);
    if (!isCurrent(revision, key)) return;
    error = results.filter(result => result.status === 'rejected').map(result => text(result.reason?.message) || 'Chưa tải được lịch sử Locket.').join(' ');
    if (results[1].status === 'rejected') historyComplete = false;
    busy = false; render();
  }
  async function loadOlder() {
    ensureAccount(); if (!authenticated() || busy || !hasMore) return;
    const revision = ++epoch, key = sessionKey(); busy = true; error = ''; render();
    try { await readHistory(revision, key); }
    catch (failure) { if (isCurrent(revision, key)) { historyComplete = false; error = text(failure?.message) || 'Chưa tải được ảnh cũ. Hãy thử lại.'; } }
    finally { if (isCurrent(revision, key)) { busy = false; render(); } }
  }
  function sync() { ensureAccount(); render(); }
  const timer = setInterval(() => {
    if (!authenticated() || document.visibilityState === 'hidden') return;
    ensureAccount(); const today = dayKey(Date.now()); if (today !== lastDay) { render(); return; }
    if (container.closest('.page')?.hidden) return;
    if (dayProgress && snapshot) dayProgress.value = Math.max(0, snapshot.dayEnd - Date.now());
    if (countdownNode && snapshot) countdownNode.textContent = clock(snapshot.dayEnd - Date.now());
    if (rescueCountdownNode && snapshot) rescueCountdownNode.textContent = clock(snapshot.rescueUntil - Date.now());
  }, 1000);
  const onVisible = () => { if (document.visibilityState !== 'hidden') sync(); };
  document.addEventListener('visibilitychange', onVisible);
  accountKey = sessionKey(); render();
  return { refresh, sync, reset, removeOwnMoment, getSnapshot: () => snapshot, destroy() { epoch++; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); closeDialog(); container.replaceChildren(); } };
}
