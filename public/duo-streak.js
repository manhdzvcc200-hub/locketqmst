import { shiftDay } from './utils/streakCalculator.js';

const milestones = [3, 7, 14, 30, 100, 365];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function dayStrip(friend, today) {
  const shared = new Set(friend.sharedDays);
  const strip = el('ol', 'duo-week');
  strip.setAttribute('aria-label', 'Bảy ngày gần nhất theo giờ Việt Nam');
  for (let offset = -6; offset <= 0; offset++) {
    const date = shiftDay(today, offset);
    const together = shared.has(date);
    const item = el('li', together ? 'duo-together' : '');
    const label = date.slice(8) + '/' + date.slice(5, 7);
    item.setAttribute('aria-label', label + (together ? ' · Đã cùng đăng' : ' · Chưa thấy bài của cả hai'));
    if (offset === 0) item.setAttribute('aria-current', 'date');
    item.append(el('span', '', date.slice(8)), together ? icon('heart') : el('span', '', '–'));
    strip.append(item);
  }
  return strip;
}

function achievements(record) {
  const group = el('div', 'duo-achievements');
  group.append(el('strong', '', 'Kỷ lục ' + record + ' ngày'));
  const badges = el('ul', 'duo-badges');
  badges.setAttribute('aria-label', 'Huy hiệu theo kỷ lục chuỗi đôi');
  for (const days of milestones) {
    const earned = record >= days;
    const badge = el('li', earned ? 'duo-earned' : '');
    const text = days + ' ngày';
    badge.setAttribute('aria-label', text + (earned ? ' · Đã đạt' : ' · Chưa đạt'));
    badge.append(icon(earned ? 'sparkle' : 'lock'), el('span', '', String(days)));
    badges.append(badge);
  }
  group.append(badges);
  return group;
}

// StreakView already joins accessible posting days per friend, excludes shield
// dates and handles history pagination. Never fetch another feed for this card.
export function mountDuoStreak({ container, getSession }) {
  let owner = '', selected = '', friends = [], today = '', canLoadOlder = false;
  const card = el('section', 'duo-card');
  const heading = el('h2', '', 'Streak đôi');
  heading.id = 'duo-streak-heading';
  card.setAttribute('aria-labelledby', heading.id);
  const header = el('div', 'duo-header');
  const intro = el('div', 'duo-intro');
  const mark = el('span', 'duo-mark');
  mark.append(icon('heart'), icon('heart'));
  const copy = el('div');
  copy.append(heading, el('p', '', 'Mỗi ngày cả hai cùng đăng được tính một lần theo giờ Việt Nam.'));
  intro.append(mark, copy);
  const picker = el('select', 'duo-picker');
  picker.id = 'duo-streak-friend';
  picker.setAttribute('aria-label', 'Chọn bạn để xem Streak đôi');
  header.append(intro, picker);
  const details = el('div', 'duo-details');
  details.setAttribute('aria-live', 'polite');
  card.append(header, details);

  function accountId() {
    const session = getSession();
    return session?.authenticated ? session.user?.id || session.user?.uid || '' : '';
  }

  function renderPair() {
    const friend = friends.find(item => item.id === selected);
    details.replaceChildren();
    details.hidden = !friend;
    if (!friend) return;
    const summary = el('div', 'duo-summary');
    const score = el('strong', 'duo-score', friend.currentCount + ' ngày liên tiếp');
    const status = friend.status === 'active_today' ? 'Cả hai đã đăng hôm nay.'
      : friend.status === 'pending_today' ? 'Cùng đăng hôm nay để nối chuỗi.'
        : 'Cùng đăng hôm nay để bắt đầu.';
    summary.append(score, el('p', '', status));
    details.append(summary, dayStrip(friend, today), achievements(friend.longestCount));
    if (friend.isPartial) details.append(el('p', 'duo-note', canLoadOlder
      ? 'Chỉ tính bài đã tải. Chọn “Tải thêm kỷ niệm” ở cuối trang để xem chuỗi dài hơn nếu có.'
      : 'Lịch sử chưa đầy đủ. Chuỗi và huy hiệu chỉ tính theo các bài đã tải.'));
  }

  function sync(snapshot) {
    const id = accountId();
    if (owner !== id || !snapshot) selected = '';
    owner = id;
    if (!id || !snapshot || container.closest('.page')?.hidden) {
      container.hidden = true;
      friends = [];
      picker.replaceChildren();
      details.replaceChildren();
      return;
    }
    today = snapshot.today;
    canLoadOlder = snapshot.canLoadOlder;
    friends = snapshot.friends;
    if (!friends.some(friend => friend.id === selected)) selected = '';
    const empty = el('option', '', friends.length ? 'Chọn một người bạn' : 'Chưa có bạn để chọn');
    empty.value = '';
    picker.disabled = !friends.length;
    const counts = new Map();
    const labels = friends.map(({ name, username }) => {
      const handle = username ? '@' + username.replace(/^@/, '') : '';
      const label = [name, handle].filter(Boolean).join(' · ') || 'Bạn Locket';
      counts.set(label, (counts.get(label) || 0) + 1);
      return label;
    });
    picker.replaceChildren(empty, ...friends.map(({ id }, index) => {
      // Use the same ranking shown below to distinguish contacts without handles.
      const label = labels[index];
      const option = el('option', '', counts.get(label) > 1 ? label + ' · Hạng ' + (index + 1) : label);
      option.value = id;
      return option;
    }));
    picker.value = selected;
    if (!container.contains(card)) container.replaceChildren(card);
    container.hidden = false;
    renderPair();
  }

  picker.addEventListener('change', () => {
    if (owner !== accountId()) return sync(null);
    selected = picker.value;
    renderPair();
  });
  return { sync };
}
