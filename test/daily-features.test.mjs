import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMusicLink, streakReminder, composeLiveCaption, mountDailyFeatures } from '../public/daily-features.js';
import { readFile } from 'node:fs/promises';

test('music links accept songs, canonicalize trackers, and reject unsafe or unrelated URLs', () => {
  assert.equal(normalizeMusicLink('https://open.spotify.com/track/12abc?si=tracker'), 'https://open.spotify.com/track/12abc');
  assert.equal(normalizeMusicLink('https://music.youtube.com/watch?v=abcDEF12345&list=other'), 'https://www.youtube.com/watch?v=abcDEF12345');
  assert.equal(normalizeMusicLink('https://youtu.be/abcDEF12345?t=5'), 'https://youtu.be/abcDEF12345');
  for (const value of ['javascript:alert(1)', 'https://youtube.com.attacker.test/watch?v=abcDEF12345', 'https://user:pass@youtube.com/watch?v=abcDEF12345', 'http://youtu.be/abcDEF12345', 'https://open.spotify.com/playlist/123']) assert.throws(() => normalizeMusicLink(value));
  assert.equal(normalizeMusicLink(''), '');
});

test('streak reminder shows remaining hours and never a negative or NaN countdown', () => {
  const now = Date.parse('2026-12-13T14:45:00Z');
  assert.match(streakReminder({ currentCount: 14, status: 'pending_today', dayEnd: now + 135 * 60000 }, now), /2h 15p.*14/);
  assert.match(streakReminder({ currentCount: 14, status: 'active_today' }, now), /Đã giữ chuỗi hôm nay/);
  assert.doesNotMatch(streakReminder({ currentCount: 14, dayEnd: now - 1000 }, now), /-1|NaN/);
  assert.doesNotMatch(streakReminder({ currentCount: 14, dayEnd: 'bad' }, now), /NaN/);
});

class FakeElement {
  constructor(tag) { this.tagName = tag; this.children = []; this.className = ''; this.dataset = {}; this.value = ''; this.listeners = new Map(); this.hidden = false; this.attributes = {}; this.classList = { add: name => { this.className += ` ${name}`; }, contains: name => this.className.split(' ').includes(name), toggle: (name, on) => { const names = new Set(this.className.split(' ').filter(Boolean)); if (on) names.add(name); else names.delete(name); this.className = [...names].join(' '); } }; }
  append(...children) { children.forEach(child => { child.parentElement = this; this.children.push(child); }); }
  prepend(child) { child.parentElement = this; this.children.unshift(child); }
  before(child) { if (!this.parentElement) return; const index = this.parentElement.children.indexOf(this); child.parentElement = this.parentElement; this.parentElement.children.splice(index, 0, child); }
  after(child) { if (!this.parentElement) return; const index = this.parentElement.children.indexOf(this); child.parentElement = this.parentElement; this.parentElement.children.splice(index + 1, 0, child); }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  get selectedOptions() { return this.children.filter(child => child.selected); }
  setAttribute(name, value) { this.attributes[name] = value; }
  focus() { document.activeElement = this; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, listener) { this.listeners.set(name, [...this.listeners.get(name) || [], listener]); }
  async fire(name) { for (const listener of this.listeners.get(name) || []) await listener({ target: this }); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  querySelectorAll(selector) { const nodes = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]); return selector === '*' ? nodes : nodes.filter(child => selector.startsWith('.') ? child.classList.contains(selector.slice(1)) : child.tagName === selector); }
}

test('live captions preserve the complete music URL while fitting the caption budget', () => {
  const suffix = '8:35 · Đang phát 🎵 Bình yên https://open.spotify.com/track/123456789';
  const result = composeLiveCaption('Caption '.repeat(60), suffix);
  assert.equal(result.length, 200); assert.ok(result.endsWith(suffix));
  assert.equal(composeLiveCaption('  chào bạn  ', ''), 'chào bạn');
});

function mountTools(t, state = { tier: 'gold', available: true }) {
  const previous = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  const body = new FakeElement('body'), camera = new FakeElement('div'), publish = new FakeElement('div'), feed = new FakeElement('section'), content = new FakeElement('div'), filters = new FakeElement('details'), account = new FakeElement('section'), streak = new FakeElement('section'), settings = new FakeElement('div');
  publish.className = 'publish-row'; camera.append(publish); feed.append(filters, content); body.append(camera, feed, account, streak, settings);
  const selectors = { '#page-camera .camera-studio': camera, '#feed-content': content, '#account-card': account, '#page-streak': streak, '#settings-root': settings, '#page-feed .feed-options': filters };
  globalThis.document = { body, createElement: tag => new FakeElement(tag), querySelector: selector => selectors[selector], addEventListener() {}, visibilityState: 'visible' };
  globalThis.window = { addEventListener() {} }; globalThis.localStorage = { getItem() { return null; }, setItem() {} };
  let session = { authenticated: true, user: { id: 'me' }, csrfToken: 'one' };
  const requests = [];
  const api = async path => {
    requests.push(path);
    if (path === '/api/streak-shield') return { month: '2026-12', allowance: 1, used: 1, remaining: 0, protectedDays: ['2026-12-12'] };
    if (path === '/api/scheduled-posts') return state.list ? state.list() : { jobs: state.jobs || [], available: state.available };
    if (path.endsWith('/cancel')) return { cancelled: true };
    if (path.startsWith('/api/live-music?')) return { title: 'Bài hát thử' };
    if (path.startsWith('/api/live-weather?')) return { temperature: 23.9, description: 'Nắng' };
    throw new Error(path);
  };
  const tools = mountDailyFeatures({ api, getTier: () => state.tier, getSession: () => session, getFriends: () => [{ id: 'friend', name: 'Bạn thân' }] });
  t.after(() => { tools.destroy(); Object.assign(globalThis, previous); });
  const button = label => body.querySelectorAll('button').find(node => node.textContent === label);
  return { tools, requests, body, camera, feed, filters, content, button, logout() { session = { authenticated: false, csrfToken: '' }; tools.reset(); } };
}

test('normal feed keeps its filters and content, with no album, secret or co-op entry points or requests', async t => {
  const { tools, requests, body, feed, filters, content, button, logout } = mountTools(t);
  await tools.refresh();
  assert.deepEqual(requests, ['/api/streak-shield']);
  assert.deepEqual(feed.children, [filters, content]);
  assert.doesNotMatch(body.querySelectorAll('*').map(node => node.textContent).join(' '), /Tải album|ảnh bí mật|ảnh đôi|Feed LocketQMST|khung bạn thân|Hưởng ứng/i);
  const source = await readFile(new URL('../public/daily-features.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /memory-zip|\/api\/(?:community|memories|memory-image)/);
  assert.deepEqual(tools.getProtectedDays(), ['2026-12-12']);
  assert.equal(button('Dùng khiên cho hôm qua').disabled, true);
  logout();
  assert.deepEqual(tools.getProtectedDays(), []);
  assert.equal(body.querySelector('.daily-camera-tools').hidden, true);
  await tools.refresh({ force: true });
  assert.equal(requests.length, 1);
});

test('scheduled posts keep an independent multi-recipient picker and the 1–5 photo workflow', async t => {
  const { tools, camera, requests, button, logout } = mountTools(t);
  await tools.refresh();
  const [extras, schedule] = camera.querySelectorAll('details');
  schedule.open = true; await schedule.fire('toggle');
  assert.equal(extras.querySelector('summary').textContent, 'Thêm vào ảnh');
  assert.equal(schedule.querySelector('summary').textContent, 'Hẹn giờ đăng ảnh');
  const recipients = schedule.querySelectorAll('select').find(node => node.multiple);
  assert.equal(recipients.children[0].value, 'friend');
  assert.equal(recipients.children[0].textContent, 'Bạn thân');
  recipients.children[0].selected = true;
  await recipients.fire('change');
  await tools.refresh();
  assert.equal(recipients.selectedOptions.length, 1);
  const files = schedule.querySelectorAll('input').find(node => node.type === 'file');
  assert.equal(files.multiple, true);
  files.files = Array.from({ length: 6 }, (_, i) => ({ name: `${i}.jpg` }));
  await files.fire('change');
  await button('Xếp hàng đăng ảnh').fire('click');
  assert.match(schedule.querySelector('.daily-status').textContent, /1 đến 5/);
  assert.equal(requests.length, 2);
  logout();
  assert.equal(recipients.children.length, 0);
  assert.equal(tools.hasWork(), false);
});

test('schedule controls honor tier changes, server availability and the seven-day window', async t => {
  const state = { tier: 'free', available: true };
  const { tools, camera, button } = mountTools(t, state);
  const submit = button('Xếp hàng đăng ảnh');
  const schedule = camera.querySelectorAll('details')[1];
  schedule.open = true; await schedule.fire('toggle');
  const [files, start] = schedule.querySelectorAll('input');
  const count = files.parentElement.querySelector('span');
  await tools.refresh();
  assert.equal(submit.disabled, true); assert.equal(start.parentElement.hidden, true);
  state.tier = 'gold'; await tools.refresh();
  assert.equal(submit.disabled, false); assert.equal(start.disabled, false);
  assert.equal(count.textContent, 'Chọn 1–5 ảnh'); assert.equal(start.parentElement.hidden, false);
  assert.ok(new Date(start.min) > Date.now() - 1000);
  assert.ok(Math.abs(new Date(start.max).getTime() - Date.now() - 7 * 86400_000) <= 61000);
  const scheduled = start.max;
  start.value = scheduled;
  state.tier = 'diamond'; tools.syncSchedule();
  assert.equal(start.value, scheduled); assert.equal(start.disabled, false);
  assert.equal(count.textContent, 'Chọn 1–5 ảnh');
  state.tier = 'free'; tools.syncSchedule();
  assert.equal(start.value, ''); assert.equal(start.disabled, true);
  state.tier = 'gold'; state.available = false; await tools.refresh({ force: true });
  assert.equal(submit.disabled, true); assert.equal(start.disabled, true);
  state.available = true; await tools.refresh({ force: true });
  assert.equal(submit.disabled, false);
  state.tier = 'free'; await tools.refresh();
  assert.equal(submit.disabled, true); assert.equal(files.disabled, true);
});

test('schedule reads are lazy, deduplicated and restricted to visible, due jobs without polling the shield', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.parse('2026-12-12T00:00:00Z') });
  const state = { tier: 'gold', available: true, jobs: [{ id: 'one', position: 0, status: 'pending', scheduledAt: '2026-12-12T00:03:00Z' }] };
  const { tools, requests, button, camera } = mountTools(t, state);
  const schedule = camera.querySelectorAll('details')[1];
  const tick = async () => { t.mock.timers.tick(60_000); await new Promise(resolve => setImmediate(resolve)); };
  await tools.refresh();
  assert.deepEqual(requests, ['/api/streak-shield']);
  schedule.open = true;
  await Promise.all([schedule.fire('toggle'), schedule.fire('toggle'), tools.refresh()]);
  assert.deepEqual(requests.splice(0), ['/api/streak-shield', '/api/scheduled-posts']);
  schedule.open = false; await schedule.fire('toggle');
  schedule.open = true; await schedule.fire('toggle');
  await tick(); await tick();
  assert.deepEqual(requests, []);
  await tick();
  assert.deepEqual(requests.splice(0), ['/api/scheduled-posts']);
  schedule.open = false; await tick();
  schedule.open = true; document.visibilityState = 'hidden'; await tick();
  document.visibilityState = 'visible'; schedule.closest = () => camera; await tick();
  assert.deepEqual(requests, []);
  schedule.closest = () => null;
  state.jobs = []; await tick(); await tick();
  assert.deepEqual(requests.splice(0), ['/api/scheduled-posts']);
  await button('Làm mới lịch đăng').fire('click');
  await button('Làm mới lịch đăng').fire('click');
  assert.deepEqual(requests, ['/api/scheduled-posts', '/api/scheduled-posts']);
});

test('an old schedule read cannot undo a cancellation or repopulate a signed-out panel', async t => {
  const job = { id: 'one', position: 0, status: 'pending', scheduledAt: '2026-12-12T00:03:00Z' };
  const state = { tier: 'gold', available: true, jobs: [{ ...job }] };
  const { camera, button, logout } = mountTools(t, state);
  const schedule = camera.querySelectorAll('details')[1];
  schedule.open = true; await schedule.fire('toggle');
  let finish;
  state.list = () => new Promise(resolve => { finish = () => resolve({ available: true, jobs: [{ ...job }] }); });
  const first = button('Làm mới lịch đăng').fire('click');
  await button('Hủy ảnh này').fire('click');
  finish(); await first;
  assert.equal(button('Hủy ảnh này'), undefined);
  assert.match(schedule.querySelector('strong').textContent, /Đã hủy/);
  const second = button('Làm mới lịch đăng').fire('click');
  logout(); finish(); await second;
  assert.equal(schedule.querySelector('.daily-jobs').children.length, 0);
  assert.equal(button('Xếp hàng đăng ảnh').disabled, true);
});

test('caption tools request location only on demand and keep one compact pane open at a time', async t => {
  const { tools, camera, requests, button, logout } = mountTools(t);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let locations = 0;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: {
    getCurrentPosition(resolve) { locations++; resolve({ coords: { latitude: 21.027, longitude: 105.834 } }); },
  } } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'navigator', original); else delete globalThis.navigator; });
  const [extras] = camera.querySelectorAll('details');
  const actions = extras.querySelector('.daily-actions');
  assert.deepEqual(actions.children.map(node => node.textContent), ['Giờ chụp', 'Thời tiết', 'Nhạc']);
  const [weather, music] = extras.querySelectorAll('.daily-widget-pane');
  const preview = extras.querySelector('.daily-widget-preview');
  assert.equal(weather.hidden, true); assert.equal(music.hidden, true);
  assert.equal(button('Bỏ tất cả').hidden, true); assert.equal(preview.hidden, true);
  await button('Giờ chụp').fire('click');
  assert.match(tools.getCaptionSuffix(), /\d{2}:\d{2}/);
  assert.equal(preview.hidden, false);
  await button('Thời tiết').fire('click');
  assert.equal(button('Thời tiết').attributes['aria-expanded'], 'true');
  assert.equal(button('Thời tiết').attributes['aria-controls'], weather.id);
  assert.equal(locations, 0);
  await button('Nhạc').fire('click');
  assert.equal(weather.hidden, true); assert.equal(music.hidden, false);
  assert.equal(button('Thời tiết').attributes['aria-expanded'], 'false');
  assert.equal(button('Nhạc').attributes['aria-expanded'], 'true');
  assert.equal(button('Nhạc').attributes['aria-controls'], music.id);
  music.querySelector('input').value = 'https://youtu.be/abcDEF12345';
  await button('Giờ chụp').fire('click');
  assert.equal(music.hidden, true);
  assert.equal(weather.hidden, true);
  assert.equal(button('Nhạc').attributes['aria-expanded'], 'false');
  await button('Nhạc').fire('click');
  assert.equal(music.querySelector('input').value, 'https://youtu.be/abcDEF12345');
  await button('Gắn nhạc').fire('click');
  assert.match(requests.pop(), /^\/api\/live-music\?track=/);
  assert.match(tools.composeCaption('Kỷ niệm'), /Đang phát 🎵 Bài hát thử .*youtu\.be\/abcDEF12345/);
  await button('Nhạc').fire('click');
  assert.equal(music.hidden, true);
  await button('Thời tiết').fire('click');
  assert.equal(locations, 0); assert.equal(requests.length, 0);
  weather.querySelector('input').value = 'Hà Nội';
  await button('Lấy thời tiết tại đây').fire('click');
  assert.equal(locations, 1);
  assert.deepEqual(requests, ['/api/live-weather?latitude=21.03&longitude=105.83']);
  assert.match(preview.textContent, /Hà Nội • 24°C Nắng/);
  assert.match(preview.textContent, /youtu\.be/);
  await button('Bỏ tất cả').fire('click');
  assert.equal(weather.hidden, true);
  assert.equal(button('Thời tiết').attributes['aria-expanded'], 'false');
  assert.equal(document.activeElement, button('Giờ chụp'));
  assert.equal(music.querySelector('input').value, '');
  assert.equal(weather.querySelector('input').value, '');
  assert.equal(preview.hidden, true); assert.equal(button('Bỏ tất cả').hidden, true);
  assert.equal(tools.composeCaption('Kỷ niệm'), 'Kỷ niệm');
  logout();
  assert.equal(weather.hidden, true);
  assert.equal(music.hidden, true);
});

test('Free keeps manual music captions without requesting location or automatic metadata', async t => {
  const { camera, requests, button, tools } = mountTools(t, { tier: 'free', available: true });
  const [weather, music] = camera.querySelectorAll('.daily-widget-pane');
  await button('Lấy thời tiết tại đây').fire('click');
  assert.match(weather.querySelector('.daily-status').textContent, /Gold/);
  music.querySelector('input').value = 'https://youtu.be/abcDEF12345';
  await button('Gắn nhạc').fire('click');
  assert.match(tools.getCaptionSuffix(), /Bài hát của tôi .*youtu.be/);
  assert.deepEqual(requests, []);
});

test('Gold enables the six-hour reminder by default and honors an explicit opt-out', async t => {
  const state = { tier: 'free', available: true };
  const { body, tools } = mountTools(t, state);
  const reminder = body.querySelector('.daily-shield').querySelector('.daily-checkbox');
  const checkbox = reminder.querySelector('input');
  assert.equal(checkbox.checked, false);
  assert.match(reminder.querySelector('span').textContent, /3 giờ/);
  state.tier = 'gold'; tools.syncSchedule();
  assert.equal(checkbox.checked, true);
  assert.match(reminder.querySelector('span').textContent, /6 giờ/);
  checkbox.checked = false; await checkbox.fire('change');
  await tools.refresh();
  assert.equal(checkbox.checked, false);
});
