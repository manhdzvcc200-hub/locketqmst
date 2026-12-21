import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { meaningfulName, resolveSocialIdentity } from '../public/social.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const initialState = source.slice(source.indexOf('const state = {'), source.indexOf('const canvas ='));
const recipients = source.split('// RECIPIENTS_BEGIN')[1]?.split('// RECIPIENTS_END')[0];
const friendsLoader = source.slice(source.indexOf('async function loadFriends('), source.indexOf('function dateLabel('));
const mergeFriends = source.slice(source.indexOf('function mergeFriendDetails('), source.indexOf('function friendNode('));
const updateMomentAuthor = source.slice(source.indexOf('function updateMomentAuthor('), source.indexOf('function renderWelcomeHome('));
const publishing = source.slice(source.indexOf('async function publish() {'), source.indexOf("document.addEventListener('click'"));
const controls = source.slice(source.indexOf("$('#select-all-friends').addEventListener"), source.indexOf("$('#refresh-feed').addEventListener"));
assert.ok(recipients && publishing && controls);

class Element {
  constructor(tag = 'div', className = '', text = '') { this.tag = tag; this.className = className; this.textContent = text; this.children = []; this.listeners = {}; this.firstChild = { textContent: 'Đăng ngay' }; this.open = false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  setAttribute(name, value) { (this.attributes ||= {})[name] = value; }
  removeAttribute(name) { delete (this.attributes ||= {})[name]; }
  close() { this.open = false; }
  showModal() { this.open = true; }
}
function harness({ api = async () => ({ friends: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] }) } = {}) {
  const nodes = new Map();
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, new Element()); return nodes.get(selector); };
  const notices = [], preparedImages = [], loadings = [], clock = { now: 100_000 };
  const context = vm.createContext({ dailyFeatures: { composeCaption: value => String(value || '').trim(), refresh() {} }, Set, Date: { now: () => clock.now }, state: undefined, recordingBusy: false, api, streak: { sync() {}, refresh() {} }, badges: { load() {}, decorateName: node => node },
    $: node, element: (tag, className, text) => new Element(tag, className, text),
    document: { createElement: tag => new Element(tag) },
    meaningfulName, resolveSocialIdentity, friendDisplayName: friend => friend.name, avatar: () => new Element('span'),
    openLogin() {}, renderFriends() {}, social: { render() {} }, updateFeedPeople() {}, renderFeed() {}, loadingState: (...args) => loadings.push(args),
    message: error => error.message, setProcessing() {}, studioMessage: (...args) => notices.push(args), notify: (...args) => notices.push(args),
    flushBoothPreview() {}, studio: { getNativeCaption: () => null, getBlob: async options => { preparedImages.push('photo'); assert.equal(options.type, 'image/jpeg'); assert.equal(options.maxBytes, 300_000); return 'photo'; } }, blobDataUrl: async value => value,
    verifySessionAfterUnauthorized: async () => context.recipientApi.state.session,
    apiWithUploadProgress: api, setPublishProgress() {}, resetCameraAfterPublish() {}, insertPublishedMoment() {}, loadFeed: async () => {}, publishProgressTimer: undefined,
    setTimeout: () => 0,
    window: { confirm() { throw new Error('Đăng ngay must not introduce another confirmation.'); } },
  });
  vm.runInContext(`${initialState}\nlet friendsRequestId = 0, friendsPromise;\n${mergeFriends}\n${recipients}\n${friendsLoader}\n${publishing}\n${controls}\nthis.recipientApi = { state, loadFriends, renderRecipientList, updateRecipients, publish };`, context);
  const app = context.recipientApi;
  app.state.session = { authenticated: true, csrfToken: 'account' }; app.state.status.capabilities.publishImage = true;
  return { ...app, nodes, notices, preparedImages, loadings, clock, node };
}

test('a new account defaults to all friends and first load selects every real friend', async () => {
  const h = harness();
  assert.equal(h.state.recipientMode, 'all');
  await h.loadFriends(); h.renderRecipientList();
  assert.deepEqual([...h.state.selectedRecipients], ['one', 'two']);
  assert.equal(h.node('#recipient-summary').textContent, 'Tất cả bạn bè');
  assert.ok(h.node('#recipient-list').children.every(row => row.children.at(-1).checked));
  assert.equal(h.node('#recipient-count').textContent, 'Đã chọn 2/2 bạn bè');
  h.node('#select-all-friends').listeners.click();
  assert.equal(h.node('#recipient-count').textContent, 'Đã chọn 0/2 bạn bè');
});

test('manual exclusions survive refresh without silently adding new friends', async () => {
  let friends = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }];
  const h = harness({ api: async () => ({ friends }) });
  await h.loadFriends(); h.renderRecipientList();
  const input = h.node('#recipient-list').children[0].children.at(-1);
  input.checked = false; input.listeners.change();
  assert.equal(h.state.recipientMode, 'custom');
  friends = [{ id: 'two', name: 'Two' }, { id: 'three', name: 'Three' }];
  await h.loadFriends(true);
  assert.deepEqual([...h.state.selectedRecipients], ['two']);
  assert.equal(h.node('#recipient-summary').textContent, '1 người bạn');
});

test('select all toggles empty custom mode, while all mode includes newly loaded friends', async () => {
  let friends = [{ id: 'one', name: 'One' }];
  const h = harness({ api: async () => ({ friends }) });
  await h.loadFriends();
  h.node('#select-all-friends').listeners.click();
  assert.equal(h.state.recipientMode, 'custom'); assert.equal(h.state.selectedRecipients.size, 0);
  friends = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }];
  await h.loadFriends(true); assert.equal(h.state.selectedRecipients.size, 0);
  h.node('#select-all-friends').listeners.click();
  assert.equal(h.state.recipientMode, 'all'); assert.deepEqual([...h.state.selectedRecipients], ['one', 'two']);
  friends.push({ id: 'three', name: 'Three' }); await h.loadFriends(true);
  assert.deepEqual([...h.state.selectedRecipients], ['one', 'two', 'three']);
});

test('modal Đăng ngay loads default recipients once and duplicate clicks issue one post', async () => {
  const requests = []; let releaseFriends;
  const h = harness({ api: async (path, body) => {
    requests.push({ path, body });
    if (path === '/api/friends') return new Promise(resolve => { releaseFriends = resolve; });
    return { id: 'confirmed-post', published: true };
  } });
  h.state.original = {}; h.node('#caption').value = 'shared caption'; h.node('#recipients-dialog').open = true;
  const loading = h.loadFriends();
  const pending = h.node('#publish-selected').listeners.click();
  await h.node('#publish-selected').listeners.click();
  assert.equal(requests.length, 1);
  releaseFriends({ friends: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] });
  await Promise.all([pending, loading]);
  const posts = requests.filter(request => request.path === '/api/locket/post-moment');
  assert.equal(posts.length, 1);
  assert.ok(h.notices.some(([text]) => text.includes('Đã đăng lên Locket thật') && text.includes('confirmed-post')));
  assert.deepEqual(h.preparedImages, ['photo']);
  assert.equal(posts[0].body.image, h.preparedImages[0]);
  assert.deepEqual([...posts[0].body.recipients], ['one', 'two']);
  assert.equal(posts[0].body.caption, 'shared caption');
  assert.equal(h.node('#recipients-dialog').open, false);
  assert.equal(h.state.processing, false);
});

test('default all-friends selection posts more than 100 friends together without truncating or splitting', async () => {
  const friends = Array.from({ length: 150 }, (_, index) => ({ id: `friend-${index}`, name: `Friend ${index}` }));
  const posts = [];
  const h = harness({ api: async (path, body) => {
    if (path === '/api/friends') return { friends };
    posts.push({ path, body });
    return { id: 'all-friends-post', published: true };
  } });
  h.state.original = {};
  h.node('#caption').value = '';
  await h.publish();
  assert.equal(h.node('#recipient-summary').textContent, 'Tất cả bạn bè');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/api/locket/post-moment');
  assert.deepEqual([...posts[0].body.recipients], friends.map(friend => friend.id));
  assert.deepEqual(h.preparedImages, ['photo']);
  assert.ok(h.notices.some(([text]) => text.includes('all-friends-post')));
});

test('failed recipient load cannot publish and custom empty selection opens chooser', async () => {
  const requests = [];
  const h = harness({ api: async path => { requests.push(path); throw new Error('friends unavailable'); } });
  h.state.original = {}; h.node('#caption').value = '';
  await h.publish(); assert.deepEqual(requests, ['/api/friends']); assert.equal(h.state.processing, false);
  h.state.recipientMode = 'custom'; h.state.friendsLoaded = true; h.state.friendsError = '';
  await h.publish(); assert.deepEqual(requests, ['/api/friends']); assert.equal(h.node('#recipients-dialog').open, true);
  assert.deepEqual(h.preparedImages, [], 'recipient failures never prepare or upload an image');
});


test('friend refresh preserves known names and avatars when Locket omits profile fields', async () => {
  const h = harness({ api: async () => ({ friends: [
    { id: 'one', name: 'Bạn Locket', avatar: '' },
    { id: 'two', name: '', username: null, avatar: null },
  ] }) });
  h.state.friends = [
    { id: 'one', name: 'linhtinh °', username: 'swthoanglinh', avatar: 'https://cdn.example/one.jpg' },
    { id: 'two', name: 'choè', username: 'pwhihn', avatar: 'https://cdn.example/two.jpg' },
    { id: 'gone', name: 'Người đã xoá' },
  ];
  h.state.friendsLoaded = true;
  await h.loadFriends(true);
  assert.deepEqual(Array.from(h.state.friends, friend => [friend.id, friend.name, friend.username, friend.avatar]), [
    ['one', 'linhtinh °', 'swthoanglinh', 'https://cdn.example/one.jpg'],
    ['two', 'choè', 'pwhihn', 'https://cdn.example/two.jpg'],
  ]);
});

test('a new real friend profile replaces stale cached details', async () => {
  const h = harness({ api: async () => ({ friends: [{ id: 'one', name: 'Emily', username: 'emily', avatar: 'https://cdn.example/new.jpg' }] }) });
  h.state.friends = [{ id: 'one', name: 'Bạn Locket', username: 'old', avatar: 'https://cdn.example/old.jpg' }];
  await h.loadFriends(true);
  assert.deepEqual([h.state.friends[0].name, h.state.friends[0].username, h.state.friends[0].avatar], ['Emily', 'emily', 'https://cdn.example/new.jpg']);
});

test('partial list uses only matching moment names and never adds a former friend to recipients', async () => {
  const h = harness({ api: async () => ({ friends: [
    { id: 'one', name: 'Bạn bè Locket' }, { id: 'two', name: 'Tài khoản Locket', username: 'hai' },
  ] }) });
  h.state.moments = [
    { userId: 'one', userName: 'Bạn bè Locket' },
    { userId: 'one', userName: 'Hoàng Mai', avatar: 'https://example.org/mai.jpg' },
    { userId: 'gone', userName: 'Old friend' },
  ];
  await h.loadFriends();
  assert.deepEqual(Array.from(h.state.friends, f => f.name), ['Hoàng Mai', 'hai']);
  assert.equal(h.state.friends[0].avatar, 'https://example.org/mai.jpg');
  assert.deepEqual([...h.state.selectedRecipients], ['one', 'two']);
});

test('a friend response arriving after sign out cannot repopulate the old account', async () => {
  let finish;
  const h = harness({ api: () => new Promise(done => { finish = done; }) });
  const pending = h.loadFriends();
  h.state.session = { authenticated:false, csrfToken:'guest' };
  finish({ friends: Array.from({length:68}, (_, i) => ({ id:String(i), name:'Friend ' + i })) });
  await pending;
  assert.equal(h.state.friends.length, 0);
  assert.equal(h.state.selectedRecipients.size, 0);
});


test('moment cards use the moment author when a refreshed friend profile is generic', () => {
  const friend = { id: 'one', name: 'Bạn Locket', avatar: '' };
  const strong = { textContent: '' }, avatarNode = { replaceWith() {} };
  const meta = { dataset: {}, querySelector(selector) { return selector === 'strong' ? strong : avatarNode; } };
  let renderedAvatar;
  const card = {};
  const context = vm.createContext({
    resolveSocialIdentity, badges: { decorateName: node => node },
    state: { friends: [friend], session: { user: { id: 'self' } } },
    $: (selector, parent) => parent === card ? meta : selector === 'strong' ? strong : avatarNode,
    avatar: person => { renderedAvatar = person; return { replacement: true }; },
  });
  vm.runInContext(`${updateMomentAuthor}\nthis.updateMomentAuthor = updateMomentAuthor;`, context);
  context.updateMomentAuthor(card, { id: 'moment', userId: 'one', userName: 'Emily', avatar: 'https://cdn.example/moment.jpg' });
  assert.equal(strong.textContent, 'Emily');
  assert.equal(renderedAvatar.name, 'Emily');
  assert.equal(renderedAvatar.avatar, 'https://cdn.example/moment.jpg');
});


test('ordinary friend reads share a pending request and use the 60 second cache', async () => {
  let finish; const calls = [];
  const h = harness({ api: path => { calls.push(path); return new Promise(resolve => { finish = resolve; }); } });
  const first = h.loadFriends(), second = h.loadFriends();
  assert.deepEqual(calls, ['/api/friends']);
  finish({ friends: [{ id: 'one', name: 'One' }] }); await Promise.all([first, second]);
  h.clock.now += 59_999; await h.loadFriends();
  assert.equal(calls.length, 1);
  h.clock.now += 1; const refresh = h.loadFriends();
  assert.equal(calls.length, 2);
  finish({ friends: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] }); await refresh;
  assert.deepEqual([...h.state.selectedRecipients], ['one', 'two']);
});

test('a forced friend invalidation supersedes an older read and ignores its late snapshot', async () => {
  const requests = [];
  const h = harness({ api: path => new Promise(resolve => requests.push({ path, resolve })) });
  const stale = h.loadFriends(), fresh = h.loadFriends(true);
  assert.equal(requests.length, 2);
  requests[1].resolve({ friends: [{ id: 'one', name: 'One' }, { id: 'new-friend', name: 'Bạn vừa kết nối' }] }); await fresh;
  requests[0].resolve({ friends: [{ id: 'one', name: 'Old name' }] }); await stale;
  assert.deepEqual(Array.from(h.state.friends, friend => friend.id), ['one', 'new-friend']);
  assert.equal(h.state.friends[0].name, 'One');
  assert.deepEqual([...h.state.selectedRecipients], ['one', 'new-friend']);
  assert.equal(h.state.friendsLoading, false);
});

test('expired friend cache remains visible through a slow or failed refresh', async () => {
  let reject;
  const h = harness({ api: () => new Promise((_, fail) => { reject = fail; }) });
  h.state.page = 'friends'; h.state.friends = [{ id: 'cached', name: 'Bạn đã tải' }];
  h.state.friendsLoaded = true; h.state.friendsLastLoadedAt = h.clock.now - 60_000;
  const read = h.loadFriends();
  assert.equal(h.loadings.length, 0, 'Background refresh must keep the loaded friend list in place.');
  assert.equal(h.state.friends[0].id, 'cached');
  reject(new Error('Mạng tạm thời gián đoạn')); await read;
  assert.equal(h.state.friends[0].id, 'cached');
  assert.equal(h.state.friendsLoaded, true);
  assert.equal(h.state.friendsError, '');
  assert.ok(h.notices.some(([text]) => text === 'Mạng tạm thời gián đoạn'));
});

test('indexed feed authors preserve profile names and fallback avatars', () => {
  const friend = { uid: 'one', name: 'Minh Anh' };
  const indexed = new Map([['one', friend]]);
  for (const id of ['one', 'missing']) {
    const author = { id, name: 'Lan', avatar: 'https://example.org/a.jpg' };
    assert.deepEqual(resolveSocialIdentity(author, indexed), resolveSocialIdentity(author, [friend]));
  }
});
