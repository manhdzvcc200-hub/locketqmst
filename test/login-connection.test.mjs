import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const connection = source.split('// LOGIN_CONNECTION_BEGIN')[1]?.split('// LOGIN_CONNECTION_END')[0];
const init = source.slice(source.indexOf('async function init() {'), source.indexOf('function blobDataUrl('));
const logout = source.slice(source.indexOf('async function logout() {'), source.indexOf("$('#logout').addEventListener"));
assert.ok(connection && init);
const reachable = { connection: { state: 'reachable' }, capabilities: {} };
const guest = { authenticated: false, csrfToken: 'guest-session' };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { resolve, promise }; };

function harness(api) {
  const state = { session: { authenticated: false, csrfToken: '' }, status: { capabilities: {} },
    loginBusy: false, loginBlock: null, loginRetryBusy: false, loginSessionError: '', page: 'feed' };
  const elements = new Map(), events = [];
  const $ = selector => {
    if (!elements.has(selector)) elements.set(selector, { hidden: false, disabled: false, textContent: '', value: '', open: false,
      classList: { add() {}, remove() {}, toggle() {} },
      handlers: {}, addEventListener(type, handler) { this.handlers[type] = handler; },
      close() { this.open = false; }, showModal() { this.open = true; } });
    return elements.get(selector);
  };
  const context = vm.createContext({ state, $, api, settings: {syncFriendsEnabled: () => true}, message: error => error.message,
    streak: { refresh() {} }, renderAccount() { events.push('account'); }, renderFriends() {}, renderFeed() {}, studioMessage() {},
    clearPrivateAccountData() {}, updateRecipients() {}, notify() {}, element() {},
    updatePublish() {}, updateVideoPublish() {}, renderFeedProgress() {}, syncMobileAuthGate() {}, navigate(page) { state.page = page; events.push('navigate:' + page); },
    mountSystemBanner() {}, location: { hash: '#feed' }, studio: { setCreativeContent() {}, setPublicFrames() {} },
    loadFriends() { events.push('friends'); }, loadFeed() { events.push('feed'); },
    social: { render() {}, refresh() { events.push('social'); }, reset() { events.push('social-reset'); } },
    account: { refresh() { events.push('profile'); }, reset() { events.push('account-reset'); } },
  });
  for (const id of ['rail-friends-list']) $("#" + id).replaceChildren = () => {};
  vm.runInContext(`${connection}\n${init}\n${logout}\nthis.app = { init, retryLoginConnection, restoreLoginSession, loadLoginStatus, logout };`, context);
  return { app: context.app, state, $, events, context };
}
const loginHandler = source.slice(source.indexOf("$('#login-form').addEventListener('submit'"), source.indexOf("$('#sidebar-logout').addEventListener"));

test('signed-in startup shares bootstrap GET data with initial views and fetches subsequent refreshes normally', async () => {
  const { app, state, context } = harness();
  const calls = [], reads = [];
  const response = {
    authenticated: true, csrfToken: 'csrf', user: { id: 'owner' },
    system: { capabilities: { feed: true }, banner: { enabled: true, message: 'Hello' } },
    membership: { tier: 'gold' }, streak: { currentCount: 2, shield: { remaining: 1 } },
    feed: { moments: [{ id: 'today' }] }, history: { moments: [{ id: 'yesterday' }] },
  };
  context.fetch = async (path, options) => {
    calls.push([path, options.method || 'GET']);
    return { ok: true, json: async () => path === '/api/bootstrap' ? response : { fresh: true } };
  };
  vm.runInContext(source.slice(source.indexOf('async function api('), source.indexOf('function apiWithUploadProgress(')), context);
  context.renderAccount = () => reads.push(context.api('/api/gold'), context.api('/api/streak-shield'), context.api('/api/profile'));
  context.loadFeed = () => reads.push(context.api('/api/feed?limit=18'));
  context.streak.refresh = () => reads.push(context.api('/api/feed?limit=18'), context.api('/api/history?limit=30'));
  let banner;
  context.mountSystemBanner = ({ initial }) => { banner = initial; };
  await app.init();
  assert.equal(state.loginSessionError, '');
  assert.equal(state.session.user, response.user);
  assert.equal(state.initialReads, undefined);
  assert.equal(banner, response.system.banner);
  const [gold, shield, profile, feed, streakFeed, history] = await Promise.all(reads);
  assert.equal(gold, response.membership);
  assert.equal(shield, response.streak.shield);
  assert.equal(profile.user, response.user);
  assert.equal(feed, response.feed);
  assert.equal(streakFeed, response.feed);
  assert.equal(history, response.history);
  assert.deepEqual(calls, [['/api/bootstrap', 'GET']]);
  assert.equal((await context.api('/api/feed?limit=18')).fresh, true);
  assert.deepEqual(calls.at(-1), ['/api/feed?limit=18', 'GET']);
});

test('a successful login navigates directly to Camera before account refreshes', async () => {
  const signedIn = { authenticated: true, csrfToken: 'signed-in', user: { id: 'owner' }, features: { photoboothFrames: true } };
  const h = harness(async path => path === '/api/session' ? guest : path === '/api/login' ? signedIn : {});
  h.$('#login-email').value = 'owner@example.com'; h.$('#login-password').value = 'correct-password';
  vm.runInContext(loginHandler, h.context);
  await h.$('#login-form').handlers.submit({ preventDefault() {} });
  assert.equal(h.state.page, 'camera');
  assert.ok(h.events.includes('navigate:camera'));
  assert.ok(h.events.includes('friends'));
  assert.ok(!h.events.includes('feed'));
  assert.equal(h.$('#login-password').value, '');
});

test('a failed login keeps the current page open and does not navigate to Camera', async () => {
  const h = harness(async path => { if (path === '/api/session') return guest; throw new Error('Sai mật khẩu.'); });
  h.$('#login-email').value = 'owner@example.com'; h.$('#login-password').value = 'wrong-password';
  vm.runInContext(loginHandler, h.context);
  await h.$('#login-form').handlers.submit({ preventDefault() {} });
  assert.equal(h.state.page, 'feed');
  assert.ok(!h.events.some(event => event === 'navigate:camera'));
  assert.equal(h.$('#login-error').textContent, 'Sai mật khẩu.');
  assert.equal(h.$('#login-password').value, '');
});

const libraries = ['/api/creative-content', '/api/frame-library', '/api/photobooth-library'];
function cameraHarness(hash = '#feed', fetchLibrary = async path => ({ path })) {
  const calls = [], shown = {}, notices = [];
  const owner = { authenticated: true, user: { id: 'owner' }, csrfToken: 'first', membershipTier: 'gold',
    features: { fancyCaptions: true, photoboothFrames: true } };
  const h = harness(path => {
    if (path === '/api/bootstrap') return owner;
    calls.push(path);
    return fetchLibrary(path, h.state.session.user.id);
  });
  const { context, state } = h;
  state.friends = []; state.boothTheme = 'original'; state.mode = 'photo';
  Object.assign(context, {
    location: { hash }, document: { body: { dataset: {}, classList: { add() {} } } }, window: {}, matchMedia: () => ({ matches: false }),
    $$: () => [], gallery: { close(restoreFocus) { assert.equal(restoreFocus, false); } }, clips: { reset() {} }, resetRecordedVideo() {}, stopCamera() {}, video: {}, syncDecorationPreview() {},
    sharing: null, badges: { load() {} }, renderBoothThemes() {}, selectedBoothAsset: null,
    currentMembershipTier: () => state.session.membershipTier || 'free',
    studio: { openTab(tab) { context.presentDecorationTab(tab); }, setFeatures() {}, setCreativeContent(value) { shown.creative = value; }, setPublicFrames(value) { shown.frames = value; } },
    boothPicker: { setAccess() {}, setFrames(value) { shown.booth = value; }, setLibraryNotice(message) { notices.push(message); } },
    creativeAccessKey: '', creativeAccessRevision: 0,
  });
  Object.assign(h.$('#more-navigation'), { classList: { toggle() {} }, removeAttribute() {} });
  const navigate = source.slice(source.indexOf('function navigate('), source.indexOf("window.addEventListener('luma:camera-recipient'"));
  const access = source.slice(source.indexOf('function syncCreativeAccess('), source.indexOf('function renderMembership('));
  const editor = source.slice(source.indexOf('function presentDecorationTab('), source.indexOf("$('#decoration-dialog').addEventListener('close'"));
  vm.runInContext(navigate + access + editor, context);
  context.renderAccount = context.syncCreativeAccess;
  return { ...h, calls, shown, notices, navigate: page => context.navigate(page, false),
    open(tab, mode = 'photo') { state.mode = mode; context.openDecoration(tab); }, close: context.closeDecoration };
}

test('Camera loads only the catalog needed by an open editor tab, once per session', async () => {
  for (const hash of ['#feed', '#camera']) {
    const h = cameraHarness(hash);
    await h.app.init();
    assert.equal(h.state.loginSessionError, '');
    assert.deepEqual(h.calls, []);
    h.navigate('camera');
    for (const tab of ['color', 'crop', 'stickers']) h.open(tab);
    assert.deepEqual(h.calls, []);
    h.open('decorate');
    assert.deepEqual(h.calls, [libraries[0]]);
    h.open('frames');
    assert.deepEqual(h.calls, libraries.slice(0, 2));
    h.close();
    h.open('frames', 'booth');
    h.open('frames', 'booth');
    h.context.syncCreativeAccess();
    h.navigate('feed');
    h.navigate('camera');
    await Promise.resolve();
    assert.deepEqual(h.calls, libraries);
    assert.deepEqual([h.shown.creative.path, h.shown.frames.path, h.shown.booth.path], libraries);
  }
});

test('opening Photobooth first never loads the regular frame or caption libraries', async () => {
  const h = cameraHarness('#camera');
  await h.app.init();
  h.open('frames', 'booth');
  assert.deepEqual(h.calls, [libraries[2]]);
  assert.match(h.notices[0], /Đang tải/);
  await Promise.resolve();
  assert.equal(h.shown.booth.path, libraries[2]);
});

test('access arriving after the editor opens loads only its current tab, if still open', async () => {
  for (const closed of [false, true]) {
    const h = cameraHarness('#camera');
    const initialized = h.app.init();
    h.open('frames');
    if (closed) h.close();
    assert.deepEqual(h.calls, []);
    await initialized;
    assert.deepEqual(h.calls, closed ? [] : libraries.slice(0, 2));
  }
});

test('the unqualified root URL opens Camera while an explicit Feed hash remains a deep link', async () => {
  const root = cameraHarness('');
  root.context.location = { hash: '', pathname: '/' };
  await root.app.init();
  assert.equal(root.state.page, 'camera');
  const feed = cameraHarness('#feed');
  await feed.app.init();
  assert.equal(feed.state.page, 'feed');
});

test('camera libraries follow current permissions and discard old account responses while on Feed', async () => {
  const old = deferred();
  const h = cameraHarness('#camera', (path, id) => id === 'owner' ? old.promise : Promise.resolve({ path, id }));
  await h.app.init();
  h.open('frames');
  h.open('frames', 'booth');
  h.navigate('feed');
  h.state.session = { ...h.state.session, user: { id: 'other' }, csrfToken: 'next', membershipTier: 'free' };
  h.context.syncCreativeAccess();
  old.resolve({ id: 'owner' });
  await Promise.resolve();
  assert.ok(Object.values(h.shown).every(value => !value.id));
  h.navigate('camera');
  h.open('decorate');
  assert.deepEqual(h.calls, libraries);
  h.state.session.membershipTier = 'diamond';
  h.state.session.features = { fancyCaptions: true };
  h.context.syncCreativeAccess();
  assert.deepEqual(h.calls.slice(3), ['/api/creative-content']);
  h.state.session.features.photoboothFrames = true;
  h.context.syncCreativeAccess();
  h.open('frames');
  h.open('frames', 'booth');
  await Promise.resolve();
  assert.deepEqual(h.calls.slice(4), libraries);
  assert.ok(Object.values(h.shown).every(value => value.id === 'other'));
});

test('reopening the affected tab retries a failed library without refetching the others', async () => {
  let failed = false;
  const h = cameraHarness('#camera', async path => {
    if (path === '/api/photobooth-library' && !failed) { failed = true; throw new Error('offline'); }
    return { path };
  });
  await h.app.init();
  h.open('frames');
  h.open('frames', 'booth');
  await new Promise(resolve => setImmediate(resolve));
  assert.match(h.notices.at(-1), /Chưa tải/);
  h.navigate('feed');
  h.navigate('camera');
  h.open('frames');
  assert.deepEqual(h.calls, libraries);
  h.open('frames', 'booth');
  await Promise.resolve();
  assert.deepEqual(h.calls, [...libraries, '/api/photobooth-library']);
  assert.equal(h.shown.booth.path, '/api/photobooth-library');
});

test('failed initial session exposes retry and reconnecting enables the actual login controls', async () => {
  let sessions = 0;
  const h = harness(async path => {
    if (path === '/api/status') return reachable;
    if (['/api/bootstrap', '/api/session'].includes(path)) { if (++sessions === 1) throw new Error('Mất kết nối máy chủ.'); return guest; }
    return {};
  });
  await h.app.init();
  assert.equal(h.$('#login-email').disabled, true);
  assert.equal(h.$('#retry-login-connection').hidden, false);
  assert.equal(h.$('#login-availability').textContent, 'Mất kết nối máy chủ.');
  await h.app.retryLoginConnection();
  assert.equal(sessions, 2);
  assert.equal(h.state.session.csrfToken, guest.csrfToken);
  for (const id of ['login-email', 'login-password', 'toggle-password', 'submit-login']) assert.equal(h.$(`#${id}`).disabled, false);
  assert.equal(h.$('#retry-login-connection').hidden, true);
});

test('reconnecting clears a stale service block and restores an existing signed-in session', async () => {
  const session = { authenticated: true, csrfToken: 'restored', user: { id: 'owner' } };
  const h = harness(async path => path === '/api/status' ? reachable : session);
  h.state.status.connection = { state: 'blocked' };
  h.state.loginBlock = { state: 'blocked', message: 'Máy chủ chưa sẵn sàng.' };
  await h.app.retryLoginConnection();
  assert.equal(h.state.loginBlock, null);
  assert.equal(h.state.session.authenticated, true);
  assert.deepEqual(h.events, ['account', 'friends', 'feed', 'social']);
  assert.equal(h.$('#submit-login').disabled, false);
});

test('duplicate retry clicks share work and another network failure leaves a usable retry action', async () => {
  let requests = 0;
  const gate = deferred();
  const h = harness(async path => {
    requests++;
    if (path === '/api/status') return reachable;
    await gate.promise; throw new Error('Máy chủ chưa phản hồi.');
  });
  const first = h.app.retryLoginConnection(), second = h.app.retryLoginConnection();
  assert.equal(requests, 2);
  assert.equal(h.$('#retry-login-connection').disabled, true);
  gate.resolve(); await Promise.all([first, second]);
  assert.equal(h.$('#retry-login-connection').hidden, false);
  assert.equal(h.$('#retry-login-connection').disabled, false);
  assert.equal(h.$('#login-availability').textContent, 'Máy chủ chưa phản hồi.');
  assert.equal(h.$('#submit-login').disabled, true);
});

test('older session and status replies cannot replace a newer login or re-block a successful retry', async () => {
  const oldStatus = deferred(), oldSession = deferred();
  let statuses = 0;
  const h = harness(path => path === '/api/status' ? ++statuses === 1 ? oldStatus.promise : reachable : oldSession.promise);
  const status = h.app.loadLoginStatus(), session = h.app.restoreLoginSession();
  await h.app.loadLoginStatus();
  h.state.session = { authenticated: true, csrfToken: 'new-login' };
  oldStatus.resolve({ connection: { state: 'blocked' } }); oldSession.resolve(guest);
  await Promise.all([status, session]);
  assert.equal(h.state.status.connection.state, 'reachable');
  assert.equal(h.state.session.csrfToken, 'new-login');
});

test('a light guest bootstrap allows login only after fetching a real session at submit time', async () => {
  const h = harness();
  const calls = [];
  const outcomes = {
    '/api/bootstrap': { authenticated: false, deferredGuest: true, system: { capabilities: {} } },
    '/api/status': reachable, '/api/session': guest,
    '/api/login': { authenticated: true, user: { id: 'owner' }, csrfToken: 'signed-in' },
  };
  h.context.fetch = async (path, options) => {
    calls.push({ path, headers: options.headers });
    return { ok: true, json: async () => outcomes[path] };
  };
  vm.runInContext(source.slice(source.indexOf('async function api('), source.indexOf('function apiWithUploadProgress(')), h.context);
  await h.app.init();
  assert.equal(calls[0].headers['X-QMST-Guest'], 'defer');
  assert.equal(calls.some(call => call.path === '/api/session'), false);
  assert.equal(h.$('#submit-login').disabled, false);
  vm.runInContext(loginHandler, h.context);
  await h.$('#login-form').handlers.submit({ preventDefault() {} });
  assert.deepEqual(calls.slice(-2).map(call => call.path), ['/api/session', '/api/login']);
  assert.equal(calls.at(-1).headers['X-CSRF-Token'], guest.csrfToken);
  assert.ok(calls.slice(1).every(call => !call.headers['X-QMST-Guest']));
  assert.equal(h.state.session.authenticated, true);
});

test('logout leaves the login form usable without immediately creating another guest session', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(path);
    if (path === '/api/logout') return { authenticated: false };
    throw new Error('Không kết nối được.');
  });
  h.state.session = { authenticated: true, csrfToken: 'signed-in' };
  await h.app.logout();
  assert.equal(h.state.session.authenticated, false);
  assert.deepEqual(calls, ['/api/logout']);
  assert.equal(h.state.session.csrfToken, undefined);
  assert.equal(h.$('#submit-login').disabled, false);
  assert.equal(h.$('#retry-login-connection').hidden, true);
});
