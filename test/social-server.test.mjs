import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.mjs';
import { readFile } from 'node:fs/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const credentials = { email: 'owner@example.test', password: 'private-password' };
function socialAdapter(overrides = {}) {
  return {
    socialCapabilities: { fullHistory: true },
    checkAuthConfiguration: async () => ({ state: 'reachable', loginVerified: false }),
    login: async () => ({ localId: 'self', idToken: 'private-id-token', refreshToken: 'private-refresh-token', expiresAt: Date.now() + 3_600_000 }),
    profile: async () => ({ uid: 'self', name: 'Owner', password: 'private-password', refreshToken: 'private-refresh-token' }),
    refresh: async auth => ({ ...auth, idToken: 'private-new-token', expiresAt: Date.now() + 3_600_000 }),
    friends: async () => ({ friends: [{ uid: 'friend', name: 'Friend' }] }),
    history: async () => ({ moments: [], cursor: null, hasMore: false }),
    searchFriend: async () => ({ user: { uid: 'friend', name: 'Friend' } }),
    friendRequests: async () => ({ incoming: [], outgoing: [] }),
    friendAction: async () => ({ success: true }),
    conversations: async () => ({ conversations: [] }),
    messages: async () => ({ messages: [], cursor: null, hasMore: false }),
    sendMessage: async () => ({ sent: true, id: 'message' }),
    momentActivity: async () => ({ viewCount: 0, views: [], reactions: [] }),
    reactToMoment: async () => ({ reacted: true }),
    rollcall: async () => ({ posts: [] }),
    ...overrides,
  };
}

async function browser(t, adapter = socialAdapter(), options = {}) {
  const adminDataDir = await mkdtemp(join(tmpdir(), 'luma-social-server-'));
  t.after(() => rm(adminDataDir, { recursive: true, force: true }));
  const server = createApp({ adapter, adminDataDir, ...options });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let cookie = '', csrf = '';
  async function request(path, body, headers = {}) {
    const response = await fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: cookie, ...(body === undefined ? {} : {
        Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf,
      }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const nextCookie = response.headers.get('set-cookie');
    if (nextCookie) cookie = nextCookie.split(';')[0];
    const data = await response.json();
    if (data.csrfToken) csrf = data.csrfToken;
    return { status: response.status, data, headers: response.headers };
  }
  await request('/api/session');
  return { request, login: () => request('/api/login', credentials), asset: path => fetch(origin + path) };
}

test('every social read rejects unauthenticated sessions before invoking an upstream adapter', async t => {
  let calls = 0;
  const read = async () => { calls++; throw new Error('must not read account data'); };
  const { request } = await browser(t, socialAdapter({ history: read, searchFriend: read, friendRequests: read,
    conversations: read, messages: read, momentActivity: read, rollcall: read }));
  for (const path of ['/api/history', '/api/friend-search?username=an', '/api/friend-requests',
    '/api/conversations', '/api/messages?conversationId=c', '/api/moment-activity?momentId=m', '/api/rollcall?year=2026&week=50']) {
    const result = await request(path);
    assert.equal(result.status, 401, path);
    assert.equal(result.data.error.code, 'AUTH_REQUIRED');
  }
  assert.equal(calls, 0);
});

test('social writes require both an authenticated session and valid same-origin CSRF', async t => {
  let writes = 0;
  const write = async () => { writes++; return { success: true }; };
  const { request, login } = await browser(t, socialAdapter({ friendAction: write, sendMessage: write, reactToMoment: write }));
  const cases = [
    ['/api/friend-action', { userId: 'friend', action: 'request' }],
    ['/api/message', { receiverId: 'friend', text: 'Hello' }],
    ['/api/reaction', { momentId: 'm', reaction: '❤️' }],
  ];
  for (const [path, body] of cases) assert.equal((await request(path, body)).status, 401);
  await login();
  for (const [path, body] of cases) {
    assert.equal((await request(path, body, { 'X-CSRF-Token': 'wrong' })).status, 403);
    assert.equal((await request(path, body, { Origin: 'https://evil.example' })).status, 403);
  }
  assert.equal(writes, 0);
});

test('history route passes true page cursor/author and strips unrelated upstream fields', async t => {
  let actual;
  const { request, login } = await browser(t, socialAdapter({ history: async (session, options) => {
    assert.equal(session.localId, 'self');
    assert.equal(session.idToken, 'private-id-token');
    actual = options;
    return { moments: [{ id: 'm', userId: 'friend', userName: 'Friend', caption: 'Hi',
      imageUrl: 'https://media.example/m.jpg', videoUrl: 'javascript:alert(1)', idToken: session.idToken }],
    cursor: 'next/page', hasMore: true, refreshToken: session.refreshToken };
  } }));
  const signedIn = await login();
  const result = await request('/api/history?cursor=opaque%2Fprevious%2Bvalue&userId=friend&limit=10');
  assert.deepEqual(actual, { limit: 10, cursor: 'opaque/previous+value', userId: 'friend' });
  assert.equal(result.status, 200);
  assert.equal(result.data.moments[0].imageUrl, 'https://media.example/m.jpg');
  assert.equal(result.data.moments[0].videoUrl, '');
  assert.equal(result.data.cursor, 'next/page');
  assert.equal(result.data.hasMore, true);
  for (const limit of ['999', '0', '-1', '1.5', 'foo']) assert.equal((await request(`/api/history?limit=${limit}`)).status, 400);
  const session = await request('/api/session');
  for (const value of [signedIn.data, result.data, session.data]) {
    assert.doesNotMatch(JSON.stringify(value), /private-id-token|private-refresh-token|private-password/);
  }
});

test('social route query arguments and response pagination are preserved', async t => {
  const observed = {};
  const { request, login } = await browser(t, socialAdapter({
    messages: async (_auth, options) => { observed.messages = options; return { messages: [{ id: 'old-message', senderId: 'friend', text: 'Hello', createdAt: '2026-12-07T00:00:00Z' }], cursor: 'older-page', hasMore: true }; },
    searchFriend: async (_auth, options) => { observed.search = options; return { user: { uid: 'friend', name: 'An' } }; },
    momentActivity: async (_auth, options) => { observed.activity = options; return { viewCount: 1, views: [{ uid: 'friend' }], reactions: [] }; },
    rollcall: async (_auth, options) => { observed.rollcall = options; return { year: options.year, week: options.week, posts: [] }; },
  }));
  await login();
  const messages = await request('/api/messages?conversationId=c&cursor=opaque%2Fcursor');
  assert.equal(messages.status, 200);
  assert.equal(messages.data.cursor, 'older-page');
  assert.equal(messages.data.hasMore, true);
  assert.deepEqual(observed.messages, { conversationId: 'c', cursor: 'opaque/cursor', limit: 30 });
  await request('/api/friend-search?username=%40an');
  assert.deepEqual(observed.search, { username: '@an' });
  await request('/api/moment-activity?momentId=m');
  assert.deepEqual(observed.activity, { momentId: 'm' });
  await request('/api/rollcall?year=2026&week=50');
  assert.deepEqual(observed.rollcall, { year: 2026, week: 50 });
});

test('each message checks current friendship without loading display profiles', async t => {
  let friendReads = 0, writes = 0;
  const { request, login } = await browser(t, socialAdapter({
    friends: async (_auth, options) => {
      assert.deepEqual(options, { includeProfiles: false });
      friendReads++;
      return { friends: friendReads <= 2 ? [{ uid: 'friend' }] : [] };
    },
    sendMessage: async (_session, body) => { writes++; assert.equal(body.receiverId, 'friend'); return { sent: true }; },
  }));
  await login();
  assert.equal((await request('/api/message', { receiverId: 'stranger', text: 'Hi' })).status, 400);
  assert.equal(writes, 0);
  assert.equal((await request('/api/message', { receiverId: 'friend', text: 'Hi' })).status, 200);
  assert.equal(writes, 1);
  assert.equal(friendReads, 2);
  assert.equal((await request('/api/message', { receiverId: 'friend', text: 'Membership changed elsewhere' })).status, 400);
  assert.equal(writes, 1);
  assert.equal((await request('/api/friend-action', { userId: 'friend', action: 'remove' })).status, 200);
  assert.equal((await request('/api/message', { receiverId: 'friend', text: 'No longer friends' })).status, 400);
  assert.equal(friendReads, 4);
  assert.equal(writes, 1);
});

test('401 or uncertain social writes are never refreshed and replayed', async t => {
  for (const failure of [
    Object.assign(new Error('Bearer private-id-token'), { code: 'AUTH_EXPIRED', status: 401 }),
    Object.assign(new Error('private-refresh-token'), { code: 'SOCIAL_ACTION_UNCONFIRMED', status: 502 }),
  ]) {
    let writes = 0, refreshes = 0;
    const write = async () => { writes++; throw failure; };
    const { request, login } = await browser(t, socialAdapter({
      refresh: async () => { refreshes++; throw new Error('must not refresh failed write'); },
      friendAction: write, sendMessage: write, reactToMoment: write,
    }));
    await login();
    for (const [path, body] of [
      ['/api/friend-action', { userId: 'friend', action: 'request' }],
      ['/api/message', { receiverId: 'friend', text: 'Hi' }],
      ['/api/reaction', { momentId: 'm', reaction: '❤️' }],
    ]) {
      const result = await request(path, body);
      assert.equal(result.status, failure.status);
      assert.equal(result.data.error.code, failure.code);
      assert.doesNotMatch(JSON.stringify(result.data), /private-id-token|private-refresh-token/);
    }
    assert.equal(writes, 3);
    assert.equal(refreshes, 0);
  }
});

test('an upstream read denial remains an error and does not turn into an empty account', async t => {
  const denied = async () => { throw Object.assign(new Error('private-id-token upstream detail'), { code: 'ACCESS_DENIED', status: 403 }); };
  const { request, login } = await browser(t, socialAdapter({ history: denied, conversations: denied, friendRequests: denied }));
  await login();
  for (const path of ['/api/history', '/api/conversations', '/api/friend-requests']) {
    const result = await request(path);
    assert.equal(result.status, 403);
    assert.equal(result.data.error.code, 'ACCESS_DENIED');
    assert.equal(result.data.moments, undefined);
    assert.equal(result.data.conversations, undefined);
    assert.equal(result.data.incoming, undefined);
    assert.doesNotMatch(JSON.stringify(result.data), /private-id-token|upstream detail/);
  }
});

test('simultaneous social writes are serialized by rejecting a second action', async t => {
  let release, announce;
  const started = new Promise(resolve => { announce = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  let writes = 0;
  const { request, login } = await browser(t, socialAdapter({ friendAction: async () => {
    writes++; announce(); await pending; return { success: true };
  } }));
  await login();
  const first = request('/api/friend-action', { userId: 'friend', action: 'request' });
  await started;
  try {
    const second = await request('/api/reaction', { momentId: 'm', reaction: '❤️' });
    assert.equal(second.status, 409);
    assert.equal(second.data.error.code, 'ACTION_IN_PROGRESS');
  } finally { release(); }
  assert.equal((await first).status, 200);
  assert.equal(writes, 1);
});

test('delete route requires auth, CSRF and a single moment ID while stripping adapter metadata', async t => {
  let calls = 0;
  const { request, login } = await browser(t, socialAdapter({ deleteMoment: async (session, body) => {
    calls++;
    assert.equal(session.localId, 'self');
    assert.deepEqual(body, { momentId: 'own-photo' });
    return { deleted: true, momentId: body.momentId, idToken: session.idToken, ownerId: 'self' };
  } }));
  const path = '/api/locket/delete-moment', body = { momentId: 'own-photo' };
  assert.equal((await request(path, body)).status, 401);
  await login();
  assert.equal((await request(path, body, { 'X-CSRF-Token': 'wrong' })).status, 403);
  assert.equal((await request(path, body, { Origin: 'https://evil.example' })).status, 403);
  for (const value of [{}, { momentId: '../other' }, { momentId: '' }, { momentId: 3 },
    { ...body, ownerId: 'self' }, { ...body, deleteGlobally: false }]) {
    assert.equal((await request(path, value)).status, 400);
  }
  assert.equal(calls, 0);
  const result = await request(path, body);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { deleted: true, momentId: 'own-photo' });
  assert.equal(calls, 1);
  assert.equal((await request('/api/status')).data.capabilities.deleteMoment, true);
});

test('delete route never refreshes and replays denied or uncertain writes and rejects false confirmations', async t => {
  for (const failure of [
    Object.assign(new Error('private-id-token'), { code: 'AUTH_EXPIRED', status: 401 }),
    Object.assign(new Error('private-id-token'), { code: 'SOCIAL_ACTION_UNCONFIRMED', status: 502 }),
    Object.assign(new Error('private-id-token'), { code: 'MOMENT_OWNERSHIP_UNVERIFIED', status: 409 }),
    { deleted: true, momentId: 'different-photo' }, { deleted: false, momentId: 'own-photo' },
  ]) {
    let calls = 0, refreshes = 0;
    const { request, login } = await browser(t, socialAdapter({
      deleteMoment: async () => { calls++; if (failure instanceof Error) throw failure; return failure; },
      refresh: async () => { refreshes++; throw new Error('must not replay deletion'); },
    }));
    await login();
    const result = await request('/api/locket/delete-moment', { momentId: 'own-photo' });
    assert.equal(result.status, failure.status || 502);
    assert.equal(result.data.deleted, undefined);
    assert.doesNotMatch(JSON.stringify(result.data), /private-id-token/);
    assert.equal(calls, 1); assert.equal(refreshes, 0);
  }
});

test('a pending delete rejects a second social write', async t => {
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const announced = new Promise(resolve => { started = resolve; });
  let calls = 0;
  const { request, login } = await browser(t, socialAdapter({ deleteMoment: async () => {
    calls++; started(); await pending; return { deleted: true, momentId: 'own-photo' };
  } }));
  await login();
  const first = request('/api/locket/delete-moment', { momentId: 'own-photo' });
  await announced;
  try {
    assert.equal((await request('/api/locket/delete-moment', { momentId: 'own-photo' })).status, 409);
    assert.equal((await request('/api/reaction', { momentId: 'm', reaction: '❤️' })).status, 409);
  } finally { release(); }
  assert.equal((await first).status, 200); assert.equal(calls, 1);
});

test('confirmed Locket deletion stays successful if saving the browser session fails afterward', async t => {
  const records = new Map();
  let failFinish = false, writes = 0;
  const sessionStore = {
    async open(id) { return records.has(id) ? { record: records.get(id) } : null; },
    async create(record) { records.set(record.id, record); return { record }; },
    async rotate(handle, record) { records.delete(handle.record.id); records.set(record.id, record); },
    async finish() { if (failFinish) throw Object.assign(new Error('private storage diagnostic'), { code: 'SESSION_STORE_UNAVAILABLE' }); },
  };
  const { request, login } = await browser(t, socialAdapter({ deleteMoment: async () => {
    writes++; failFinish = true; return { deleted: true, momentId: 'own-photo' };
  } }), { sessionStore });
  await login();
  const result = await request('/api/locket/delete-moment', { momentId: 'own-photo' });
  assert.equal(result.status, 200);
  assert.equal(result.data.deleted, true); assert.equal(result.data.momentId, 'own-photo');
  assert.match(result.data.sessionWarning, /Đã xóa ảnh trên Locket/);
  assert.doesNotMatch(JSON.stringify(result.data), /private storage diagnostic/);
  assert.equal(writes, 1);
});

const mp4 = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex');
async function videoBody(overrides = {}) {
  const jpeg = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
  return { video: `data:video/mp4;base64,${mp4.toString('base64')}`,
    thumbnail: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    duration: 3, caption: 'A little video', recipients: ['friend'], ...overrides };
}

test('video publishing requires auth and CSRF before invoking the adapter', async t => {
  let writes = 0;
  const { request, login } = await browser(t, socialAdapter({ publishVideo: async () => { writes++; return { id: 'v' }; } }));
  const body = await videoBody();
  assert.equal((await request('/api/publish-video', body)).status, 401);
  await login();
  assert.equal((await request('/api/publish-video', body, { 'X-CSRF-Token': 'wrong' })).status, 403);
  assert.equal((await request('/api/publish-video', body, { Origin: 'https://evil.example' })).status, 403);
  assert.equal(writes, 0);
});

test('video route rejects invalid duration, encoding, thumbnail and strangers before adapter writes', async t => {
  let writes = 0;
  const { request, login } = await browser(t, socialAdapter({ publishVideo: async () => { writes++; return { id: 'v' }; } }));
  await login();
  for (const patch of [
    { duration: 0 }, { duration: 11 }, { duration: '3' },
    { video: 'data:video/mp4;base64,%%%not-base64' },
    { video: 'data:video/webm;base64,' + mp4.toString('base64') },
    { thumbnail: 'data:image/png;base64,aGVsbG8=' },
    { recipients: [] }, { recipients: ['stranger'] },
  ]) {
    const result = await request('/api/publish-video', await videoBody(patch));
    assert.equal(result.status, 400, JSON.stringify(patch));
  }
  assert.equal(writes, 0);
});

test('explicit video recipients, actual thumbnail bytes and metadata reach the adapter exactly once', async t => {
  let writes = 0;
  const expectedJpeg = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
  const { request, login } = await browser(t, socialAdapter({ publishVideo: async (session, payload) => {
    writes++;
    assert.equal(session.localId, 'self');
    assert.deepEqual(payload.bytes, mp4);
    assert.deepEqual(payload.thumbnail, expectedJpeg);
    assert.deepEqual(payload.recipients, ['friend']);
    assert.equal(payload.contentType, 'video/mp4');
    assert.equal(payload.duration, 3);
    assert.equal(payload.caption, 'A little video');
    assert.equal(payload.sent_to_all, undefined);
    return { moment: { id: 'published-video', privateToken: session.idToken } };
  } }));
  await login();
  const result = await request('/api/publish-video', await videoBody({ recipients: ['friend', 'friend'] }));
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { published: true, id: 'published-video' });
  assert.equal(writes, 1);
});

test('video refreshes once before writing and never replays after 401 or an uncertain publish response', async t => {
  for (const failure of [
    Object.assign(new Error('private-id-token'), { code: 'AUTH_EXPIRED', status: 401 }),
    Object.assign(new Error('private-id-token'), { code: 'PUBLISH_UNCONFIRMED', status: 502 }),
  ]) {
    let writes = 0, refreshes = 0;
    const { request, login } = await browser(t, socialAdapter({
      publishVideo: async () => { writes++; throw failure; },
      refresh: async auth => { refreshes++; return { ...auth, idToken: 'private-refreshed-token', expiresAt: Date.now() + 3_600_000 }; },
    }));
    await login();
    const result = await request('/api/publish-video', await videoBody());
    assert.equal(result.status, failure.status);
    assert.equal(result.data.error.code, failure.code);
    assert.doesNotMatch(JSON.stringify(result.data), /private-id-token/);
    assert.equal(writes, 1);
    assert.equal(refreshes, 1);
  }
});

test('public capabilities reflect adapter methods and keep live verification honest', async t => {
  const { request } = await browser(t, socialAdapter({ publishVideo: async () => ({ id: 'video' }) }));
  const result = await request('/api/status');
  assert.equal(result.status, 200);
  assert.equal(result.data.capabilities.video, true);
  for (const name of ['history', 'chat', 'reactions', 'momentActivity', 'friendRequests', 'friendSearch', 'rollcall']) {
    assert.equal(result.data.capabilities[name], true, name);
  }
  assert.equal(result.data.capabilities.widgets, false);
  assert.equal(result.data.capabilities.phoneLogin, false);
  assert.equal(result.data.connection.loginVerified, false);
  assert.equal(result.data.liveVerified, false);
  assert.doesNotMatch(JSON.stringify(result.data), /private-id-token|private-refresh-token|private-password/);
  const withoutVideo = await browser(t, socialAdapter());
  assert.equal((await withoutVideo.request('/api/status')).data.capabilities.video, false);
});

test('manifest, service worker and feature modules are served as local assets with correct MIME types', async t => {
  const { asset } = await browser(t);
  for (const [path, mime] of [
    ['/manifest.webmanifest', 'application/manifest+json'], ['/sw.js', 'text/javascript'],
    ['/membership-access.js', 'text/javascript'], ['/camera-preview.js', 'text/javascript'],
    ['/booth-workspace.js', 'text/javascript'], ['/photobooth-workspace.css', 'text/css'],
    ['/capture-welcome.css', 'text/css'],
    ['/photobooth.js', 'text/javascript'], ['/photobooth.css', 'text/css'],
    ['/direct-video.js', 'text/javascript'], ['/locket-image.js', 'text/javascript'],
    ['/admin-login.js', 'text/javascript'], ['/admin.js', 'text/javascript'], ['/admin.css', 'text/css'],
    ['/clip-encoder.js', 'text/javascript'], ['/recap-photos.js', 'text/javascript'],
    ...['studio', 'social', 'settings', 'video-studio', 'clip-studio', 'duo-streak'].flatMap(name => [
      [`/${name}.js`, 'text/javascript'], [`/${name}.css`, 'text/css'],
    ]),
  ]) {
    const response = await asset(path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type').split(';')[0], mime, path);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const content = await response.text();
    assert.ok(content.length > 0, path);
    assert.doesNotMatch(content, /private-id-token|private-refresh-token|private-password/);
    if (path === '/manifest.webmanifest') {
      const manifest = JSON.parse(content);
      assert.equal(manifest.display, 'standalone');
      assert.ok(manifest.name);
    }
  }
});
