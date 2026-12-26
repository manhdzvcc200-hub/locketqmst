import test from 'node:test';
import assert from 'node:assert/strict';
import { mountStreakView } from '../public/components/StreakView.js';

// A small DOM stub, following the project's account/social view tests.
class Element {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.className = ''; this.dataset = {}; this.attrs = {}; this.listeners = {};
    this.textContent = ''; this.value = ''; this.disabled = false; this.open = false; this.hidden = false; this.parent = null;
    const change = (name, on) => { const names = new Set(this.className.split(' ').filter(Boolean)); on ? names.add(name) : names.delete(name); this.className = [...names].join(' '); };
    this.classList = { add: name => change(name, true), remove: name => change(name, false), contains: name => this.className.split(' ').includes(name), toggle: (name, force) => change(name, force ?? !this.classList.contains(name)) };
  }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  prepend(...children) { for (const child of [...children].reverse()) { child.parent = this; this.children.unshift(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  getAttribute(name) { return this.attrs[name]; }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  removeEventListener(name, callback) { this.listeners[name] = (this.listeners[name] || []).filter(item => item !== callback); }
  emit(name) { for (const callback of this.listeners[name] || []) callback({ target: this, preventDefault() {} }); }
  click() { if (!this.disabled) this.emit('click'); }
  querySelectorAll(selector) { return walk(this).filter(node => selector.startsWith('.') ? node.classList.contains(selector.slice(1)) : node.tagName === selector); }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
  showModal() { this.open = true; }
  close() { if (this.open) { this.open = false; queueMicrotask(() => this.emit('close')); } }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  focus() {}
}
const walk = root => root.children.flatMap(child => [child, ...walk(child)]);
const copy = node => node.textContent + node.children.map(copy).join('');
const buttons = root => walk(root).filter(node => node.tagName === 'button');
const tick = async () => { for (let index = 0; index < 20; index++) await Promise.resolve(); };
const post = (day, userId = 'me') => ({ id: `${userId}-${day}`, userId, createdAt: `${day}T03:00:00Z`, imageUrl: `https://media.example/${userId}-${day}.jpg` });

function harness(t, handler, initial = [], protectedDays = () => [], { hidden = false, ...options } = {}) {
  const body = new Element('body'), container = new Element('div'), page = new Element('section');
  page.hidden = hidden;
  page.append(container); body.append(page); container.closest = () => page;
  globalThis.document = { body, visibilityState: 'visible', createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    createTextNode: value => Object.assign(new Element('#text'), { textContent: value }), addEventListener() {}, removeEventListener() {} };
  const session = { authenticated: true, csrfToken: 'first', user: { id: 'me' } }, calls = [], changes = [], chosen = [];
  const app = mountStreakView({ container, getSession: () => session, getFriends: () => [], getMoments: () => initial, getProtectedDays: protectedDays,
    api: async (path, payload) => { calls.push({ path, payload }); return handler(path, payload); }, onChoosePhoto: options => chosen.push(options),
    onChange: snapshot => changes.push(snapshot), ...options });
  t.after(() => app.destroy());
  return { app, container, page, session, body, calls, changes, chosen };
}
const clickMore = h => buttons(h.container).find(node => copy(node) === 'Tải thêm kỷ niệm').click();
const historyCalls = h => h.calls.filter(call => call.path.startsWith('/api/history'));

test('hidden streaks keep counts and notifications current without building a calendar or ranking', async t => {
  const now = Date.now; Date.now = () => Date.parse('2026-12-11T05:00:00Z');
  t.after(() => { Date.now = now; });
  const moments = [post('2026-12-11'), post('2026-12-11', 'friend')];
  let renderedNames = 0;
  const h = harness(t, () => ({ moments: [], hasMore: false }), moments, () => [], {
    hidden: true, getFriends: () => [{ id: 'friend', name: 'Minh Anh' }],
    badges: { decorateName() { renderedNames++; } },
  });
  await h.app.refresh();
  moments.push(post('2026-12-10'));
  h.app.sync();
  assert.equal(h.container.children.length, 0);
  assert.equal(renderedNames, 0);
  assert.equal(h.changes.at(-1).currentCount, 2);
  assert.equal(h.changes.at(-1).friends[0].currentCount, 1);
  assert.equal(h.app.getSnapshot().isPartial, false);
  h.page.hidden = false;
  await h.app.refresh();
  assert.equal(h.container.querySelectorAll('.streak-day-posted').length, 2);
  assert.equal(renderedNames, 1);
  assert.equal(h.calls.length, 2);
  h.page.hidden = true;
  h.session.user = { id: 'next' };
  h.app.sync();
  assert.equal(h.container.children.length, 0);
  assert.equal(h.changes.at(-1).days.length, 0);
  h.session.authenticated = false;
  h.app.reset();
  assert.equal(h.changes.at(-1), null);
  assert.equal(h.container.children.length, 0);
});

test('opening streaks during a background refresh shows progress and reuses pending requests', async t => {
  const pending = [];
  const h = harness(t, () => new Promise(resolve => pending.push(resolve)), [], () => [], { hidden: true });
  const request = h.app.refresh();
  assert.equal(h.container.children.length, 0);
  h.page.hidden = false;
  await h.app.refresh();
  assert.ok(h.container.querySelector('.streak-calendar'));
  assert.match(copy(h.container), /Đang đồng bộ/);
  assert.equal(h.calls.length, 2);
  for (const finish of pending) finish({ moments: [], hasMore: false });
  await request;
  assert.doesNotMatch(copy(h.container), /Đang đồng bộ/);
});

test('streak view loads one history page per explicit request and stops at completion', async t => {
  let pages = 0;
  const h = harness(t, path => path.startsWith('/api/feed') ? { moments: [] } : ++pages === 1
    ? { moments: [post('2026-12-09')], cursor: 'page-two', hasMore: true }
    : { moments: [post('2026-12-08')], hasMore: false });
  await h.app.refresh();
  assert.equal(historyCalls(h).length, 1);
  assert.equal(new URL(historyCalls(h)[0].path, 'http://local').searchParams.get('limit'), '30');
  assert.equal(h.app.getSnapshot().days.length, 1);
  assert.equal(h.app.getSnapshot().isPartial, true);
  assert.equal(h.app.getSnapshot().canLoadOlder, true);
  await h.app.refresh();
  assert.equal(historyCalls(h).length, 1, 'opening the loaded view does not drain history');
  clickMore(h); await tick();
  assert.equal(historyCalls(h).length, 2);
  assert.equal(new URL(historyCalls(h)[1].path, 'http://local').searchParams.get('cursor'), 'page-two');
  assert.equal(h.app.getSnapshot().days.length, 2);
  assert.equal(h.app.getSnapshot().isPartial, false);
  assert.equal(buttons(h.container).some(node => copy(node) === 'Tải thêm kỷ niệm'), false);
});

test('repeated history cursors keep loaded memories, show error, and never auto-loop', async t => {
  let pages = 0;
  const h = harness(t, path => path.startsWith('/api/feed') ? { moments: [] } : {
    moments: [post(++pages === 1 ? '2026-12-09' : '2026-12-08')], cursor: 'same', hasMore: true,
  });
  await h.app.refresh(); clickMore(h); await tick();
  assert.equal(historyCalls(h).length, 2);
  assert.equal(h.app.getSnapshot().days.length, 2);
  assert.equal(h.app.getSnapshot().isPartial, true);
  assert.ok(copy(h.container).includes('mốc lịch sử tiếp theo hợp lệ'));
  assert.equal(walk(h.container).some(node => node.attrs.role === 'alert'), true);
  await tick(); assert.equal(historyCalls(h).length, 2);
});

test('failed history reads retain partial status and already loaded images', async t => {
  let fail = false;
  const h = harness(t, path => {
    if (path.startsWith('/api/feed')) return { moments: [post('2026-12-11')] };
    if (fail) throw new Error('Không có quyền đọc lịch sử');
    return { moments: [post('2026-12-10')], hasMore: false };
  });
  await h.app.refresh(); assert.equal(h.app.getSnapshot().isPartial, false);
  fail = true; await h.app.refresh({ force: true });
  assert.equal(h.app.getSnapshot().isPartial, true);
  assert.equal(h.app.getSnapshot().canLoadOlder, false);
  assert.equal(h.app.getSnapshot().days.length, 2);
  assert.ok(copy(h.container).includes('Không có quyền đọc lịch sử'));
  assert.equal(walk(h.container).some(node => node.attrs.role === 'alert'), true);
  fail = false; await h.app.refresh({ force: true });
  assert.equal(h.app.getSnapshot().isPartial, false, 'a successful complete retry restores completeness');
});

test('confirmed deletion removes a shared day even if a late history read still includes the post', async t => {
  const original = Date.now;
  Date.now = () => Date.parse('2026-12-11T05:00:00Z');
  t.after(() => { Date.now = original; });
  const own = post('2026-12-11'), friend = post('2026-12-11', 'friend');
  const data = { moments: [own, friend], hasMore: false };
  let pending;
  const h = harness(t, () => pending || data, [own], () => [], { getFriends: () => [{ id: 'friend' }] });
  await h.app.refresh();
  assert.equal(h.app.getSnapshot().friends[0].currentCount, 1);
  let finish;
  pending = new Promise(resolve => { finish = resolve; });
  const refresh = h.app.refresh({ force: true });
  h.app.removeOwnMoment(own.id);
  assert.equal(h.app.getSnapshot().currentCount, 0);
  assert.equal(h.app.getSnapshot().friends[0].currentCount, 0);
  finish(data);
  await refresh;
  assert.deepEqual(h.app.getSnapshot().friends[0].sharedDays, []);
  assert.equal(h.app.getSnapshot().days.length, 0);
  assert.equal(h.calls.length, 4);
  h.app.reset();
  await h.app.refresh();
  assert.equal(h.app.getSnapshot().friends[0].currentCount, 1, 'streak reset drops deletion markers');
});

test('late history from a reset account cannot populate the new session', async t => {
  const pending = [];
  let hold = true;
  const h = harness(t, path => hold ? new Promise(resolve => pending.push({ path, resolve })) : { moments: [] , hasMore: false });
  const request = h.app.refresh(); await tick(); assert.equal(pending.length, 2);
  h.session.user = { id: 'other' }; h.session.csrfToken = 'second'; h.app.reset();
  hold = false; await h.app.refresh();
  for (const item of pending) item.resolve({ moments: [post('2026-12-11')], cursor: 'private', hasMore: true });
  await request; await tick();
  assert.equal(h.app.getSnapshot().days.length, 0);
  assert.equal(walk(h.container).some(node => node.tagName === 'img' && node.src.includes('me-')), false);
  h.session.authenticated = false; h.app.reset();
  assert.equal(h.app.getSnapshot(), null);
  assert.ok(copy(h.container).includes('Kết nối tài khoản Locket'));
});

test('force refresh supersedes pending responses from the same session', async t => {
  const pending = []; let hold = true;
  const h = harness(t, path => hold ? new Promise(resolve => pending.push(resolve)) : { moments: [], hasMore: false });
  const old = h.app.refresh(); await tick(); hold = false;
  await h.app.refresh({ force: true });
  for (const resolve of pending) resolve({ moments: [post('2026-12-11')], hasMore: false });
  await old; await tick();
  assert.equal(h.app.getSnapshot().days.length, 0);
});

test('rescue action opens photo preparation without backdating or claiming recovery', async t => {
  const originalNow = Date.now;
  Date.now = () => Date.parse('2026-12-11T05:00:00Z');
  t.after(() => { Date.now = originalNow; });
  const h = harness(t, path => ({ moments: path.startsWith('/api/history') ? [post('2026-12-09')] : [], hasMore: false }));
  await h.app.refresh();
  assert.equal(h.app.getSnapshot().status, 'broken_yesterday');
  const before = h.app.getSnapshot();
  buttons(h.container).find(node => copy(node) === 'Chọn ảnh cứu chuỗi hôm qua').click();
  assert.ok(copy(h.body).includes('chuỗi hôm qua chưa được khôi phục'));
  buttons(h.body).find(node => copy(node) === 'Chọn ảnh từ thư viện').click(); await tick();
  assert.deepEqual(h.chosen, [{ rescueDay: '2026-12-10' }]);
  assert.equal(h.calls.length, 2, 'rescue picker does not issue an invented write endpoint');
  assert.equal(h.app.getSnapshot().currentCount, before.currentCount);
  assert.equal(h.app.getSnapshot().days.some(day => day.date === '2026-12-10'), false);
});


test('a saved shield updates the live count and calendar without creating a memory thumbnail',async t=>{
  const originalNow=Date.now;Date.now=()=>Date.parse('2026-12-11T05:00:00Z');
  t.after(()=>{Date.now=originalNow;});
  let days=[];
  const h=harness(t,path=>({moments:path.startsWith('/api/history')?[post('2026-12-11'),post('2026-12-09')]:[],hasMore:false}),[],()=>days);
  await h.app.refresh();assert.equal(h.app.getSnapshot().currentCount,1);
  days=['2026-12-10'];h.app.sync();
  assert.equal(h.app.getSnapshot().currentCount,3);assert.equal(h.app.getSnapshot().days.length,2);
  const protectedCell=walk(h.container).find(node=>node.classList.contains('streak-day-protected'));
  assert.ok(protectedCell);assert.match(protectedCell.attrs['aria-label'],/Khiên bảo vệ chuỗi trên website/);
  assert.equal(walk(protectedCell).some(node=>node.tagName==='img'),false);
  assert.ok(copy(h.container).includes('ngày trên web'));
});

test('overview delegates one pending shield request and renders only confirmed protected days', async t => {
  const now = Date.now; Date.now = () => Date.parse('2026-12-11T05:00:00Z');
  t.after(() => { Date.now = now; });
  let resolve, restores = 0;
  const shield = { remaining: 1, allowance: 1, protectedDays: [] };
  const h = harness(t, () => ({ moments: [] }), [post('2026-12-09')], () => shield.protectedDays, {
    getShield: () => shield,
    restoreShield: () => { restores++; return new Promise(done => { resolve = done; }); },
  });
  const restore = h.container.querySelector('.streak-restore');
  assert.equal(restore.disabled, false);
  restore.click(); restore.click();
  assert.equal(restores, 1);
  assert.equal(h.container.querySelector('.streak-restore').disabled, true);
  assert.deepEqual(h.app.getSnapshot().protectedDays, []);
  shield.protectedDays.push('2026-12-10'); shield.remaining = 0;
  resolve('Đã bảo vệ hôm qua.'); await tick();
  assert.equal(h.container.querySelector('.streak-restore').disabled, true);
  assert.equal(h.app.getSnapshot().currentCount, 2);
  assert.equal(h.container.querySelectorAll('.streak-day-protected').length, 1);
});

test('ranking shares actual consecutive counts and shows only supplied shield balances', async t => {
  const now = Date.now; Date.now = () => Date.parse('2026-12-11T05:00:00Z');
  t.after(() => { Date.now = now; });
  const friends = Array.from({length: 7}, (_, index) => ({ id: 'p' + index, name: 'Bạn ' + index }));
  friends[6].shield = { remaining: 2 };
  const h = harness(t, () => ({ moments: [] }), [post('2026-12-11'), post('2026-12-11', 'p6')], () => [], { getFriends: () => friends });
  assert.equal(h.app.getSnapshot().friends[0].id, 'p6');
  assert.equal(h.app.getSnapshot().friends[0].currentCount, 1);
  assert.equal(h.container.querySelectorAll('.streak-friend').length, 5);
  const scores = h.container.querySelectorAll('.streak-rank-score');
  assert.match(copy(scores[0]), /2 khiên/);
  assert.doesNotMatch(copy(scores[1]), /khiên/);
  h.container.querySelector('.streak-ranking-toggle').click();
  assert.equal(h.container.querySelectorAll('.streak-friend').length, 7);
  assert.equal(h.calls.length, 0);
});
