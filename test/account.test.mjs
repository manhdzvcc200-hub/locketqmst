import test from 'node:test';
import assert from 'node:assert/strict';
import { mountAccount, collectOwnMoments, aggregateAccountActivity, normalizeMomentActivity } from '../public/account.js';

class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.className = ''; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.textContent = ''; this.open = false; this.hidden = false; this.disabled = false; this.parent = null; this.classList = { add() {}, remove() {} }; }
  append(...items) { for (const child of items) { child.parent = this; this.children.push(child); } }
  prepend(...items) { for (const child of items.reverse()) { child.parent = this; this.children.unshift(child); } }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(event, callback) { (this.listeners[event] ||= []).push(callback); }
  click() { if (!this.disabled) for (const callback of this.listeners.click || []) callback({}); }
  focus() {}
  pause() {}
  showModal() { this.open = true; }
  close() { if (!this.open) return; this.open = false; for (const callback of this.listeners.close || []) callback({}); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  querySelector(selector) { return walk(this).find(node => selector === 'video' ? node.tagName === 'video' : node.className?.split(' ').includes(selector.slice(1))); }
}
const walk = root => root.children.flatMap(child => [child, ...walk(child)]);
const copy = node => node.textContent + node.children.map(copy).join('');
const buttons = root => walk(root).filter(node => node.tagName === 'button');
const tick = async () => { for (let index = 0; index < 10; index++) await Promise.resolve(); };
const posts = (id, count = 18, from = 0) => Array.from({ length: count }, (_, index) => ({ id: `${id}-${from + index}`, userId: id,
  createdAt: new Date(Date.UTC(2026, 11, 8, 0, 0, 0) - (index + from) * 1000).toISOString(), imageUrl: `https://example.com/${id}-${from + index}.jpg` }));
function harness(handler, { profileHandler, onMomentMenu } = {}) {
  const profile = new Element('div'), friendProfile = new Element('div'), friendDirectory = new Element('div'), notifications = new Element('div'), body = new Element('body');
  friendProfile.hidden = true;
  globalThis.document = { body, createElement: tag => tag === 'canvas' ? { getContext: () => ({ fillRect() {}, drawImage() {} }), toDataURL: () => 'data:image/jpeg;base64,/9j/2Q==' } : new Element(tag), createElementNS: (_, tag) => new Element(tag), createTextNode: value => Object.assign(new Element('#text'), { textContent: value }) };
  const windowListeners = {};
  globalThis.window = { location: { hash: '#profile' }, addEventListener: (type, callback) => { (windowListeners[type] ||= []).push(callback); }, dispatchEvent: event => { events.push(event); for (const callback of windowListeners[event.type] || []) callback(event); } }; globalThis.CustomEvent = class { constructor(name, data) { this.type = name; this.detail = data?.detail; } };
  const session = { authenticated: true, csrfToken: 'first', features: { momentViewers: true }, user: { id: 'me', name: 'Tôi' } };
  const calls = [], navigation = [], events = [];
  let app;
  app = mountAccount({ profileMount: profile, friendProfileMount: friendProfile, friendDirectoryMount: friendDirectory, notificationsMount: notifications, getSession: () => session,
    getFriends: () => [{ id: 'friend', name: 'Bạn thân' }], api: async (path, body) => { calls.push(path); if (path === '/api/status') return { capabilities: { profileEdit: true } }; if (path === '/api/profile') return profileHandler ? profileHandler(session) : { user: session.user }; return handler(path, body); },
    navigate: page => { navigation.push(page); app.refresh(page); }, openLogin() {}, notify() {}, onMomentMenu });
  return { app, profile, friendProfile, friendDirectory, notifications, body, calls, navigation, session, events };
}

test('history requests only one author-filtered page of 18 and preserves a usable cursor', async () => {
  const calls = [];
  const first = await collectOwnMoments({ api: async (path, body) => { calls.push(path); return { moments: posts('friend'), cursor: 'next', hasMore: true }; }, userId: 'friend' });
  assert.equal(calls.length, 1); assert.equal(new URL(calls[0], 'http://local').searchParams.get('limit'), '18');
  assert.equal(first.posts.length, 18);
  const next = await collectOwnMoments({ ...first, userId: 'friend', target: 36, api: async (path, body) => { calls.push(path); return { moments: posts('friend', 18, 18), hasMore: false }; } });
  assert.equal(new URL(calls[1], 'http://local').searchParams.get('cursor'), 'next');
  assert.equal(next.posts.length, 36); assert.equal(next.hasMore, false);
});

test('a partial or empty upstream page does not drain older history automatically', async () => {
  let count = 0;
  const page = await collectOwnMoments({ api: async () => { count++; return { moments: [], cursor: 'older', hasMore: true }; }, userId: 'friend' });
  assert.equal(count, 1); assert.equal(page.hasMore, true);
  await assert.rejects(collectOwnMoments({ api: async () => ({ moments: [], cursor: 'older', hasMore: true }), userId: 'friend', cursor: 'older' }), /mốc lịch sử/);
});

test('friend profile uses 18-post grid, loads 18 more on demand, and hides owner actions', async () => {
  const h = harness(path => { const url = new URL(path, 'http://local'); return { moments: posts(url.searchParams.get('userId'), 18, url.searchParams.has('cursor') ? 18 : 0), cursor: url.searchParams.has('cursor') ? null : 'second', hasMore: !url.searchParams.has('cursor') }; });
  h.app.openProfile({ id: 'friend', name: 'Bạn thân', username: 'friendname' }); await tick();
  assert.ok(copy(h.profile).includes('Bạn thân'));
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 18);
  assert.equal(buttons(h.profile).some(node => node.dataset.accountEdit !== undefined), false);
  assert.equal(walk(h.profile).some(node => node.className.includes('account-profile-settings')), false);
  assert.equal(copy(h.profile).includes('Đã lưu'), false);
  assert.equal(h.calls.filter(path => path.startsWith('/api/history')).length, 1);
  buttons(h.profile).find(node => copy(node) === 'Xem tiếp 18 ảnh').click(); await tick();
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 36);
  assert.equal(h.calls.filter(path => path.startsWith('/api/history')).length, 2);
  h.app.showOwnProfile(); await h.app.refresh('profile');
  assert.ok(buttons(h.profile).some(node => node.dataset.accountEdit !== undefined));
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 18);
});

test('profile observer appends 18 once per page and keeps existing thumbnails and manual retry', async t => {
  const observers = [];
  const previous = globalThis.IntersectionObserver;
  globalThis.IntersectionObserver = class {
    constructor(callback) { this.fire = () => callback([{ isIntersecting: true }]); observers.push(this); }
    observe(node) { this.node = node; }
    disconnect() { this.stopped = true; }
  };
  t.after(() => { if (previous) globalThis.IntersectionObserver = previous; else delete globalThis.IntersectionObserver; });
  let requests = 0;
  const h = harness(path => {
    if (path === '/api/profile-views') return { count: 0, viewers: [] };
    requests++;
    return { moments: posts('me', 18, requests === 1 ? 0 : 18), cursor: 'next-' + requests, hasMore: true };
  });
  const cards = () => walk(h.profile).filter(node => node.className === 'account-post');
  await h.app.refresh('profile');
  const first = cards()[0], observer = observers.at(-1);
  assert.equal(cards().length, 18);
  assert.equal(observer.node.className, 'account-button account-load-more');
  document.body.dataset.page = 'feed'; observer.fire(); await tick();
  assert.equal(requests, 1);
  document.body.dataset.page = 'profile'; observer.fire(); observer.fire(); await tick();
  assert.equal(requests, 2);
  assert.equal(cards().length, 36);
  assert.equal(cards()[0], first);
  assert.equal(observer.stopped, true);
  observers.at(-1).fire(); await tick();
  assert.equal(cards().length, 36);
  assert.equal(requests, 3);
  assert.ok(observers.every(item => item.stopped), 'duplicate-only responses pause automatic pagination');
  const more = buttons(h.profile).find(node => copy(node) === 'Xem tiếp 18 ảnh');
  assert.ok(more);
  h.session.csrfToken = 'new';
  more.click(); await tick();
  assert.equal(requests, 3, 'previous-account pagination events cannot request more history');
});

test('opening a friend from the friends area shows their profile inside that area and returns to the directory', async () => {
  const h = harness(path => ({ moments: posts(new URL(path, 'http://local').searchParams.get('userId')), hasMore: false }));
  h.app.openProfile({ id: 'friend', name: 'Bạn thân', username: 'friendname' }, { inline: true }); await tick();
  assert.equal(h.friendDirectory.hidden, true);
  assert.equal(h.friendProfile.hidden, false);
  assert.equal(copy(h.friendProfile).includes('Bạn thân'), true);
  assert.equal(walk(h.friendProfile).filter(node => node.className === 'account-post').length, 18);
  assert.equal(copy(h.profile).includes('Bạn thân'), false);
  assert.equal(h.navigation.at(-1), 'friends');
  buttons(h.friendProfile).find(node => copy(node) === 'Về bạn bè').click();
  assert.equal(h.friendDirectory.hidden, false);
  assert.equal(h.friendProfile.hidden, true);
  assert.equal(h.app.isViewingFriendInline(), false);
  assert.equal(h.navigation.at(-1), 'friends');
});

test('late friend history cannot leak into another profile or a changed session', async () => {
  let resolveFriend;
  const h = harness(path => { const id = new URL(path, 'http://local').searchParams.get('userId'); return id === 'friend' ? new Promise(resolve => { resolveFriend = resolve; }) : { moments: posts(id), hasMore: false }; });
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  h.app.openProfile({ id: 'other', name: 'Người khác' }); await tick();
  resolveFriend({ moments: posts('friend'), cursor: 'bad', hasMore: true }); await tick();
  assert.ok(copy(h.profile).includes('Người khác'));
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src.includes('friend-')), false);
  h.session.authenticated = false; await h.app.refresh('profile');
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 0);
});

test('opening a post loads actual activity and keeps partial reaction failure explicit', async () => {
  const h = harness(path => path.startsWith('/api/moment-activity') ? { viewCount: 2, viewers: [{ userId: 'friend', viewedAt: '2026-12-08T00:00:00Z' }], reactions: [], warnings: [{ message: 'Chưa tải được cảm xúc.' }] } : { moments: posts('me'), hasMore: false });
  await h.app.refresh('profile');
  assert.equal(h.calls.some(path => path.startsWith('/api/moment-activity')), false);
  buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  assert.equal(copy(h.body).includes('2 người đã xem'), true);
  const photo = h.body.children.find(node => node.className === 'account-post-dialog');
  const strip = buttons(photo).find(node => node.className === 'account-viewers-trigger'); strip.click();
  const viewers = walk(photo).find(node => node.className === 'account-viewers-dialog');
  assert.equal(photo.open, true); assert.equal(viewers.open, true);
  assert.ok(copy(viewers).includes('Bạn thân'));
  assert.equal(walk(viewers).find(node => node.tagName === 'time').dateTime, '2026-12-08T00:00:00Z');
  buttons(viewers).find(node => node.attrs['aria-label'] === 'Đóng danh sách người xem').click();
  assert.equal(viewers.open, false); assert.equal(photo.open, true);
  assert.ok(copy(h.body).includes('Cảm xúc chưa đầy đủ')); assert.ok(copy(h.body).includes('Chưa tải được cảm xúc.'));
});

test('own photo viewer strip uses actual count and only three real avatar previews', async () => {
  const seen = Array.from({ length: 4 }, (_, i) => ({ userId: `viewer-${i}`, name: `Người xem ${i}`, username: `viewer${i}`, avatar: `https://example.com/viewer-${i}.jpg`, viewedAt: `2026-12-08T0${i}:00:00Z` }));
  const h = harness(path => path.startsWith('/api/moment-activity') ? { viewCount: 6, viewers: seen, reactions: [] } : { moments: [{ ...posts('me', 1)[0], caption: 'Một khoảnh khắc' }], hasMore: false });
  await h.app.refresh('profile'); buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  const photo = h.body.children[0], strip = buttons(photo).find(node => node.className === 'account-viewers-trigger');
  assert.equal(copy(strip), '6 người đã xem');
  assert.equal(walk(strip).filter(node => node.tagName === 'img').length, 3);
  assert.equal(walk(photo).filter(node => node.className === 'account-viewer-caption').length, 1);
  assert.equal(copy(photo).split('Một khoảnh khắc').length - 1, 1, 'caption appears once over the photo');
  assert.equal(walk(photo).find(node => node.className === 'account-viewer-copy').children.every(node => node.tagName === 'time'), true);
  strip.click(); const list = walk(photo).find(node => node.className === 'account-viewers-dialog');
  assert.equal(walk(list).filter(node => node.attrs.role === 'listitem').length, 4);
  assert.ok(copy(list).includes('Danh sách người xem Locket trả về chưa đầy đủ.'));
  assert.equal(walk(list).filter(node => node.tagName === 'time').length, 4);
  photo.close(); assert.equal(list.open, false); assert.equal(h.body.children.length, 0);
});

test('missing activity never invents zero viewers and retry can recover actual data', async () => {
  let broken = true;
  const h = harness(path => path.startsWith('/api/moment-activity') ? broken ? { viewers: [], reactions: [] } : { viewCount: 0, viewers: [], reactions: [] } : { moments: posts('me'), hasMore: false });
  await h.app.refresh('profile'); buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  assert.equal(buttons(h.body).some(node => node.className === 'account-viewers-trigger'), false);
  assert.ok(copy(h.body).includes('chưa đúng định dạng'));
  broken = false; buttons(h.body).find(node => copy(node) === 'Thử tải lại hoạt động').click(); await tick();
  assert.ok(copy(h.body).includes('0 người đã xem'));
});

test('viewer list keeps real full names and leaves unavailable viewing times explicit', async () => {
  const h = harness(path => path.startsWith('/api/moment-activity') ? { viewCount: 2, viewers: [
    { userId: 'named', full_name: 'Nguyễn Minh Anh', viewedAt: 'invalid' }, { userId: 'unnamed' },
  ], reactions: [] } : { moments: posts('me'), hasMore: false });
  await h.app.refresh('profile'); buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  buttons(h.body).find(node => node.className === 'account-viewers-trigger').click();
  const list = walk(h.body).find(node => node.className === 'account-viewers-dialog');
  assert.ok(copy(list).includes('Nguyễn Minh Anh')); assert.ok(copy(list).includes('Chưa tải được tên'));
  assert.equal(walk(list).filter(node => node.tagName === 'time').length, 0);
  assert.equal(copy(list).split('Locket chưa trả thời gian xem').length - 1, 2);
});

test('friend photo activity does not expose owner viewer UI and late session activity stays private', async () => {
  let finish;
  const h = harness(path => path.startsWith('/api/moment-activity') ? new Promise(resolve => { finish = resolve; }) : { moments: posts(new URL(path, 'http://local').searchParams.get('userId')), hasMore: false });
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  finish({ viewCount: 2, viewers: [{ userId: 'other', name: 'Người khác' }], reactions: [] }); await tick();
  assert.equal(buttons(h.body).some(node => node.className === 'account-viewers-trigger'), false);
  h.app.showOwnProfile(); await h.app.refresh('profile');
  buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  h.session.authenticated = false; h.app.reset();
  finish({ viewCount: 9, viewers: [{ userId: 'private-person', name: 'Private viewer' }], reactions: [] }); await tick();
  assert.equal(copy(h.body).includes('Private viewer'), false); assert.equal(copy(h.body).includes('9 người đã xem'), false);
});

test('notifications show supported activity even when one source fails; refresh remains available', async () => {
  const h = harness(path => path === '/api/friend-requests' ? { incoming: [{ id: 'friend', name: 'Bạn thân' }] } : Promise.reject(new Error('Không có quyền đọc hội thoại')));
  await h.app.refresh('notifications');
  assert.ok(copy(h.notifications).includes('Bạn thân gửi lời mời kết bạn'));
  assert.ok(copy(h.notifications).includes('Không có quyền đọc hội thoại'));
  assert.equal(h.calls.includes('/api/notifications'), false);
  buttons(h.notifications).find(node => node.className === 'account-notification-open').click();
  assert.equal(h.navigation.at(-1), 'friends');
});

test('notification accept sends one confirmed friend action and removes only that invitation', async () => {
  let finish, writes = 0;
  const h = harness((path, body) => {
    if (path === '/api/friend-requests') return { incoming: [{ id: 'friend', name: 'Bạn thân' }] };
    if (path === '/api/conversations') return { conversations: [] };
    if (path === '/api/friend-action') {
      writes++; assert.deepEqual(body, { userId: 'friend', action: 'accept' });
      return new Promise(resolve => { finish = resolve; });
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  await h.app.refresh('notifications');
  const accept = buttons(h.notifications).find(node => copy(node) === 'Chấp nhận');
  accept.click(); accept.click(); await tick();
  assert.equal(writes, 1); assert.ok(copy(h.notifications).includes('Đang xử lý…'));
  assert.equal(h.events.filter(event => event.type === 'luma:notifications-count').at(-1).detail.count, 1);
  finish({ success: true }); await tick();
  assert.equal(copy(h.notifications).includes('Bạn thân gửi lời mời kết bạn'), false);
  assert.equal(h.events.filter(event => event.type === 'luma:notifications-count').at(-1).detail.count, 0);
});

test('activity aggregation excludes own sent/latest messages and malformed activity never becomes zero', () => {
  const items = aggregateAccountActivity({ selfId: 'me', requests: { incoming: [{ id: 'friend', name: 'Bạn' }] }, conversations: { conversations: [
    { id: 'own', unreadCount: 2, latestMessage: { senderId: 'me' } }, { id: 'read', isRead: true, unreadCount: 0 }, { id: 'new', unreadCount: 2, latestMessage: { senderId: 'friend', text: 'Hi' } },
  ] } });
  assert.deepEqual(items.map(item => item.id).sort(), ['chat:new', 'friend:friend']);
  assert.throws(() => normalizeMomentActivity({ viewers: [], reactions: [] }), /chưa đúng/);
  assert.equal(normalizeMomentActivity({ viewCount: 0, viewers: [], reactions: [] }).viewCount, 0);
});

test('Free and missing membership never render photo viewer identities while reactions remain available', async () => {
  const h = harness(path => path.startsWith('/api/moment-activity')
    ? { viewCount: 1, viewers: [{ userId: 'hidden', name: 'Private viewer', avatar: 'https://example.com/secret.jpg' }],
      reactions: [{ userId: 'reaction', name: 'Visible reaction', reaction: '❤️' }] }
    : { moments: posts('me'), hasMore: false });
  delete h.session.features;
  await h.app.refresh('profile'); buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  assert.equal(copy(h.body).includes('Private viewer'), false);
  assert.equal(copy(h.body).includes('Visible reaction'), true);
  assert.equal(copy(h.body).includes('Đăng nhập để xem ai đã xem ảnh'), true);
  assert.equal(walk(h.body).some(node => node.tagName === 'img' && node.src === 'https://example.com/secret.jpg'), false);
  assert.equal(buttons(h.body).some(node => node.className === 'account-viewers-trigger'), false);
});

test('downgrade clears an open viewer list and ignores an earlier paid activity response', async () => {
  let finish, hold = false;
  const data = { viewCount: 1, viewers: [{ userId: 'secret', name: 'Private viewer' }], reactions: [] };
  const h = harness(path => path.startsWith('/api/moment-activity') ? hold ? new Promise(resolve => { finish = resolve; }) : data : { moments: posts('me'), hasMore: false });
  await h.app.refresh('profile'); buttons(h.profile).find(node => node.className === 'account-post-media').click(); await tick();
  buttons(h.body).find(node => node.className === 'account-viewers-trigger').click();
  assert.equal(copy(h.body).includes('Private viewer'), true);
  hold = true; h.session.features.momentViewers = false; h.app.refreshMembership();
  assert.equal(copy(h.body).includes('Private viewer'), false);
  finish(data); await tick();
  assert.equal(copy(h.body).includes('Private viewer'), false);
  assert.equal(buttons(h.body).some(node => node.className === 'account-viewers-trigger'), false);
});


test('profile and notifications reuse their DOM and requests for sixty seconds, then revalidate without clearing content', async t => {
  let now = 1_000_000, finishProfile;
  t.mock.method(Date, 'now', () => now);
  const h = harness(path => path === '/api/friend-requests' ? { incoming: [{ id: 'friend', name: 'Bạn thân' }] }
    : path === '/api/conversations' ? { conversations: [] } : { moments: posts('me'), hasMore: false },
  { profileHandler: session => finishProfile ? new Promise(resolve => { finishProfile = resolve; }) : { user: session.user } });
  await Promise.all([h.app.refresh('profile'), h.app.refresh('profile')]);
  await Promise.all([h.app.refresh('notifications'), h.app.refresh('notifications')]);
  const profileCard = h.profile.children[0], notificationToolbar = h.notifications.children[0];
  now += 59_999;
  await h.app.refresh('profile'); await h.app.refresh('notifications');
  assert.equal(h.profile.children[0], profileCard);
  assert.equal(h.notifications.children[0], notificationToolbar);
  assert.equal(h.calls.filter(path => path === '/api/profile').length, 1);
  assert.equal(h.calls.filter(path => path === '/api/friend-requests').length, 1);
  assert.equal(h.calls.filter(path => path.startsWith('/api/history')).length, 1);
  finishProfile = true; now++;
  const revalidation = h.app.refresh('profile'); await tick();
  assert.equal(h.profile.children[0], profileCard);
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 18);
  assert.equal(copy(h.profile).includes('Đang tải khoảnh khắc'), false);
  finishProfile({ user: h.session.user }); await revalidation;
  await h.app.refresh('notifications');
  assert.equal(h.calls.filter(path => path === '/api/profile').length, 2);
  assert.equal(h.calls.filter(path => path === '/api/friend-requests').length, 2);
});

test('own history survives visiting a friend and every grid image decodes asynchronously', async () => {
  const h = harness(path => ({ moments: posts(new URL(path, 'http://local').searchParams.get('userId')), hasMore: false }));
  await h.app.refresh('profile');
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  h.app.showOwnProfile(); await h.app.refresh('profile');
  assert.equal(h.calls.filter(path => path.startsWith('/api/history')).length, 2);
  for (const image of walk(h.profile).filter(node => node.tagName === 'img')) {
    assert.equal(image.loading, 'lazy'); assert.equal(image.decoding, 'async');
  }
});

test('a published local moment appears during an in-flight history load and survives its stale response', async () => {
  let finishHistory;
  const h = harness(() => new Promise(resolve => { finishHistory = resolve; }));
  const loading = h.app.refresh('profile'); await tick();
  const published = { id: 'just-published', userId: 'me', createdAt: '2026-12-12T12:00:00Z', caption: 'Vừa đăng', imageUrl: 'data:image/jpeg;base64,/9j/2Q==' };
  h.app.addOwnMoment(published);
  assert.equal(copy(h.profile).includes('Vừa đăng'), true);
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src === published.imageUrl), true);
  finishHistory({ moments: posts('me'), hasMore: false }); await loading;
  const cards = walk(h.profile).filter(node => node.className === 'account-post');
  assert.equal(cards.length, 18); assert.equal(copy(cards[0]).includes('Vừa đăng'), true);
  h.app.addOwnMoment(published);
  assert.equal(walk(h.profile).filter(node => node.tagName === 'img' && node.src === published.imageUrl).length, 1);
});

test('confirmed deletion clears own grid and viewer and survives stale history and profile cache restore', async () => {
  let finishHistory;
  const menuCards = [];
  const h = harness(path => path.startsWith('/api/moment-activity')
    ? { viewCount: 0, viewers: [], reactions: [] }
    : new Promise(resolve => { finishHistory = resolve; }), { onMomentMenu: (card, post) => menuCards.push([card, post]) });
  const loading = h.app.refresh('profile'); await tick();
  const post = posts('me', 1)[0];
  h.app.addOwnMoment(post);
  const ownCard = walk(h.profile).find(node => node.className === 'account-post');
  assert.ok(menuCards.some(([node, moment]) => node === ownCard && moment.id === post.id));
  buttons(ownCard)[0].click(); await tick();
  const viewer = h.body.children.find(node => node.className === 'account-post-dialog');
  assert.equal(viewer.open, true);
  assert.ok(menuCards.some(([node]) => node === viewer));
  h.app.removeOwnMoment(post.id);
  assert.equal(viewer.open, false);
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src === post.imageUrl), false);
  finishHistory({ moments: [post, ...posts('me', 1, 1)], hasMore: false }); await loading;
  h.app.addOwnMoment(post); // A late publication/history echo must not restore it.
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src === post.imageUrl), false);
  const cachedOwn = menuCards.length;
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  finishHistory({ moments: posts('friend', 1), hasMore: false }); await tick();
  assert.equal(menuCards.length, cachedOwn, 'friend posts never get the owner menu hook');
  h.app.showOwnProfile();
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 1);
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src === post.imageUrl), false);
  h.session.csrfToken = 'new-session';
  h.app.addOwnMoment(post);
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src === post.imageUrl), true, 'deletion memory resets with account session');
});

test('opening an own Feed photo uses the full viewer with its owner menu and accessible label', async () => {
  const menuCards = [];
  const h = harness(() => ({ viewCount: 0, viewers: [], reactions: [] }), {
    onMomentMenu: (card, post) => menuCards.push({ card, post }),
  });
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  const post = { ...posts('me', 1)[0], caption: 'Ảnh của tôi' };
  h.app.openMoment(post); await tick();
  const viewer = h.body.querySelector('.account-post-dialog');
  assert.equal(viewer.open, true); assert.equal(viewer.dataset.momentId, post.id);
  assert.equal(viewer.attrs['aria-label'], 'Khoảnh khắc của Tôi');
  assert.ok(walk(viewer).some(node => node.tagName === 'img' && node.src === post.imageUrl));
  assert.equal(menuCards.at(-1).card, viewer); assert.equal(menuCards.at(-1).post, post);
  h.app.openMoment(posts('friend', 1)[0]); await tick();
  assert.equal(viewer.open, false);
  assert.equal(menuCards.length, 1, 'friend photos never get the owner menu');
});

test('a view failure after confirmed deletion retains the deletion through a later history refresh', async () => {
  const h = harness(() => ({ moments: posts('me', 2), hasMore: false }));
  await h.app.refresh('profile');
  const replace = h.profile.replaceChildren;
  h.profile.replaceChildren = () => { throw new Error('view unavailable'); };
  assert.doesNotThrow(() => h.app.removeOwnMoment('me-0'));
  h.profile.replaceChildren = replace;
  await h.app.refresh('profile', { force: true });
  assert.equal(walk(h.profile).filter(node => node.className === 'account-post').length, 1);
  assert.equal(walk(h.profile).some(node => node.tagName === 'img' && node.src.endsWith('/me-0.jpg')), false);
});

test('late profile and notification responses cannot repopulate a changed session', async () => {
  let finishProfile, finishRequests, finishChats;
  const h = harness(path => new Promise(resolve => { if (path === '/api/friend-requests') finishRequests = resolve; else finishChats = resolve; }),
    { profileHandler: () => new Promise(resolve => { finishProfile = resolve; }) });
  const profileLoad = h.app.refresh('profile'), notificationsLoad = h.app.refresh('notifications'); await tick();
  h.session.authenticated = false; h.app.reset();
  finishProfile({ user: { id: 'me', name: 'Private name' } });
  finishRequests({ incoming: [{ id: 'friend', name: 'Private friend' }] }); finishChats({ conversations: [] });
  await Promise.all([profileLoad, notificationsLoad]);
  assert.equal(copy(h.profile).includes('Private name'), false);
  assert.equal(copy(h.notifications).includes('Private friend'), false);
});


test('a profile render failure after a confirmed upload retains its cached moment without throwing', async () => {
  const h = harness(() => ({ moments: posts('me'), hasMore: false }));
  await h.app.refresh('profile');
  const replace = h.profile.replaceChildren;
  h.profile.replaceChildren = () => { throw new Error('View unavailable'); };
  const published = { id: 'new-post', userId: 'me', caption: 'Đã đăng', imageUrl: 'https://example.com/new.jpg' };
  assert.doesNotThrow(() => h.app.addOwnMoment(published));
  h.profile.replaceChildren = replace;
  h.app.addOwnMoment(published);
  assert.equal(copy(h.profile).includes('Đã đăng'), true);
  assert.equal(h.calls.filter(path => path.startsWith('/api/history')).length, 1);
});


test('notification refresh preserves a failed source while applying the source that succeeded', async t => {
  let now = 1_000_000, refresh = false;
  t.mock.method(Date, 'now', () => now);
  const h = harness(path => {
    if (path === '/api/friend-requests') return refresh ? Promise.reject(new Error('Lời mời tạm thời lỗi')) : { incoming: [{ id: 'friend', name: 'Bạn thân' }] };
    if (path === '/api/conversations') return refresh ? { conversations: [{ id: 'chat', unreadCount: 1, latestMessage: { senderId: 'friend', text: 'Mới' } }] } : { conversations: [] };
    return { moments: posts('me'), hasMore: false };
  });
  await h.app.refresh('notifications'); now += 60_001; refresh = true;
  await h.app.refresh('notifications');
  assert.ok(copy(h.notifications).includes('Bạn thân gửi lời mời kết bạn'));
  assert.ok(copy(h.notifications).includes('1 tin nhắn chưa đọc'));
  assert.ok(copy(h.notifications).includes('Lời mời tạm thời lỗi'));
});

test('notification invalidation during a request schedules a fresh read after the stale request settles', async () => {
  let first = true, finishRequests, finishChats;
  const h = harness(path => {
    if (path === '/api/friend-requests') return first ? new Promise(resolve => { finishRequests = resolve; }) : { incoming: [{ id: 'friend', name: 'Bạn mới' }] };
    if (path === '/api/conversations') return first ? new Promise(resolve => { finishChats = resolve; }) : { conversations: [] };
    return { moments: posts('me'), hasMore: false };
  });
  const pending = h.app.refresh('notifications'); await tick();
  globalThis.window.dispatchEvent(new CustomEvent('luma:friends-changed'));
  finishRequests({ incoming: [] }); finishChats({ conversations: [] }); first = false;
  await pending; await tick();
  assert.equal(h.calls.filter(path => path === '/api/friend-requests').length, 2);
  assert.ok(copy(h.notifications).includes('Bạn mới gửi lời mời kết bạn'));
});


test('failed and malformed notification refreshes retain all cached activity and expose their errors', async () => {
  let phase = 'initial';
  const h = harness(path => {
    if (phase === 'offline') return Promise.reject(new Error('Mạng lỗi'));
    if (phase === 'malformed') return null;
    return path === '/api/friend-requests' ? { incoming: [{ id: 'friend', name: 'Bạn thân' }] }
      : { conversations: [{ id: 'chat', unreadCount: 2, latestMessage: { senderId: 'friend', text: 'Nội dung' } }] };
  });
  await h.app.refresh('notifications');
  for (phase of ['offline', 'malformed']) {
    await h.app.refresh('notifications', { force: true });
    assert.ok(copy(h.notifications).includes('Bạn thân gửi lời mời kết bạn'));
    assert.ok(copy(h.notifications).includes('2 tin nhắn chưa đọc'));
    assert.ok(copy(h.notifications).includes(phase === 'offline' ? 'Mạng lỗi' : 'dữ liệu chưa đúng định dạng'));
  }
});

test('a successful invitation mutation stays removed if the next requests refresh fails', async () => {
  let accepted = false;
  const h = harness(path => {
    if (path === '/api/friend-action') { accepted = true; return { success: true }; }
    if (path === '/api/friend-requests') return accepted ? Promise.reject(new Error('Tạm thời lỗi')) : { incoming: [{ id: 'friend', name: 'Bạn thân' }] };
    return { conversations: [] };
  });
  await h.app.refresh('notifications');
  buttons(h.notifications).find(node => copy(node) === 'Chấp nhận').click(); await tick();
  await h.app.refresh('notifications');
  assert.equal(copy(h.notifications).includes('Bạn thân gửi lời mời kết bạn'), false);
  assert.ok(copy(h.notifications).includes('Tạm thời lỗi'));
});

function chooseAvatar(h) {
  const control = h.profile.querySelector('.account-avatar-change'); control.click();
  const input = walk(h.profile).find(node => node.tagName === 'input' && node.type === 'file');
  input.files = [{ type: 'image/png' }];
  for (const callback of input.listeners.change || []) callback({});
  return control;
}

test('own avatar is a clean accessible upload control and successful writes synchronize the confirmed URL', async () => {
  globalThis.createImageBitmap = async () => ({ width: 1200, height: 800, close() {} });
  let finish, payload;
  const h = harness((path, body) => path === '/api/locket/update-avatar' ? (payload = body, new Promise(resolve => { finish = resolve; })) : { moments: posts('me'), hasMore: false });
  await h.app.refresh('profile');
  const control = chooseAvatar(h); await tick();
  assert.equal(control.attrs['aria-label'], 'Đổi ảnh đại diện');
  assert.equal(walk(control).some(node => node.tagName === 'svg'), false);
  assert.deepEqual(payload, { image: 'data:image/jpeg;base64,/9j/2Q==' });
  assert.equal(h.profile.querySelector('.account-avatar-change').attrs['aria-busy'], 'true');
  finish({ updated: true, user: { id: 'me', avatar: 'https://example.com/new-avatar.jpg' } }); await tick();
  assert.equal(h.session.user.avatar, 'https://example.com/new-avatar.jpg');
  assert.equal(h.profile.querySelector('.account-avatar-change').attrs['aria-busy'], 'false');
  assert.equal(h.events.filter(event => event.type === 'luma:profileupdated').at(-1).detail.avatarChanged, true);
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  assert.equal(h.profile.querySelector('.account-avatar-change'), undefined);
});

test('avatar errors preserve the previous image and late writes cannot update another session', async () => {
  globalThis.createImageBitmap = async () => ({ width: 800, height: 800, close() {} });
  let finish, fail = true;
  const h = harness(path => path === '/api/locket/update-avatar' ? fail ? Promise.reject(new Error('Locket từ chối ảnh')) : new Promise(resolve => { finish = resolve; }) : { moments: posts('me'), hasMore: false });
  h.session.user.avatar = 'https://example.com/old-avatar.jpg';
  await h.app.refresh('profile'); chooseAvatar(h); await tick();
  assert.equal(h.session.user.avatar, 'https://example.com/old-avatar.jpg');
  assert.ok(copy(h.profile).includes('Locket từ chối ảnh'));
  assert.equal(h.profile.querySelector('.account-avatar-change').disabled, false);
  fail = false; chooseAvatar(h); await tick();
  h.session.user = { id: 'other', avatar: 'https://example.com/other.jpg' }; h.session.csrfToken = 'new'; h.app.reset();
  finish({ updated: true, user: { id: 'me', avatar: 'https://example.com/late.jpg' } }); await tick();
  assert.equal(h.session.user.avatar, 'https://example.com/other.jpg');
  assert.equal(h.events.some(event => event.detail?.avatarChanged === true), false);
});

test('profile pins stay account-specific and the verified tier caps visible pins', async () => {
  const h = harness(path => path === '/api/profile-views' ? { count: 0, viewers: [] } : { moments: posts('me', 5), hasMore: false });
  h.session.verifiedMembershipTier = 'gold';
  await h.app.refresh('profile');
  const pins = () => buttons(h.profile).filter(node => node.className === 'account-pin');
  for (let index = 0; index < 5; index++) pins().find(node => node.attrs['aria-pressed'] === 'false').click();
  assert.equal(pins().filter(node => node.attrs['aria-pressed'] === 'true').length, 4);
  buttons(h.profile).find(node => node.dataset.accountTab === 'pinned').click();
  assert.equal(pins().length, 4);
  h.session.verifiedMembershipTier = 'free'; h.app.refreshMembership();
  assert.equal(pins().length, 0);
  h.app.openProfile({ id: 'friend', name: 'Bạn thân' }); await tick();
  assert.equal(h.profile.dataset.own, 'false');
  assert.equal(h.calls.filter(path => path === '/api/profile-views').length, 2);
});

test('profile viewer details are available for Gold and removed on downgrade, with count retained', async () => {
  const h = harness(path => path === '/api/profile-views' ? { count: 1, viewers: [{ id: 'friend', viewedAt: new Date().toISOString() }] } : { moments: [], hasMore: false });
  h.session.verifiedMembershipTier = 'gold'; h.app.refreshMembership();
  await h.app.refresh('profile');
  h.profile.querySelector('.account-profile-visits').click();
  assert.match(copy(h.body), /Bạn thân/);
  h.session.verifiedMembershipTier = 'free'; h.app.refreshMembership();
  await h.app.refresh('profile'); await tick();
  h.profile.querySelector('.account-profile-visits').click();
  assert.doesNotMatch(copy(h.body), /Bạn thân/);
  assert.match(copy(h.body), /1 bạn đã xem/);
});

test('coop invitation filters and actions retain the actual invitation ID', async () => {
  const h = harness(() => ({ incoming: [], conversations: [], count: 0, viewers: [] }));
  await h.app.refresh('notifications');
  window.dispatchEvent(new CustomEvent('luma:coop-invites', { detail: { invites: [{ id: 'invite-id', authorId: 'friend', createdAt: new Date().toISOString() }] } }));
  buttons(h.notifications).find(node => node.dataset.filter === 'invite').click();
  assert.match(copy(h.notifications), /Hôm nay/);
  buttons(h.notifications).find(node => copy(node) === 'Từ chối').click();
  assert.deepEqual(h.events.find(event => event.type === 'luma:coop-action').detail, { id: 'invite-id', action: 'decline' });
});
