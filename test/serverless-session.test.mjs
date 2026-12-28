import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.mjs';

const origin = 'https://locketqmst.vercel.app';
const clone = value => structuredClone(value);
const unavailable = () => Object.assign(new Error('test storage unavailable'), { code: 'SESSION_STORE_UNAVAILABLE', status: 503 });
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

// This models a remote database: handles never share the stored object or
// another request's object, and deleted rows cannot be recreated by finish.
function sharedStore(now) {
  const rows = new Map();
  let owner = 0;
  const snapshot = record => Object.fromEntries(['id', 'csrfToken', 'createdAt', 'lastActive', 'expiresAt', 'auth']
    .filter(key => record[key] !== undefined).map(key => [key, clone(record[key])]));
  const store = {
    rows,
    async before(method) {
      if (store.fail === method) throw unavailable();
      if (store.gate?.method === method) {
        store.gate.entered.resolve();
        await store.gate.release.promise;
      }
    },
    held(handle) {
      const row = rows.get(handle.record.id);
      if (!row || row.owner !== handle.owner || row.record.expiresAt <= now()) throw unavailable();
      return row;
    },
    async open(id) {
      await store.before('open');
      const row = rows.get(id);
      if (!row) return null;
      if (row.record.expiresAt <= now()) { rows.delete(id); return null; }
      if (row.owner) throw unavailable();
      row.owner = ++owner;
      return { record: clone(row.record), owner: row.owner };
    },
    async create(record) {
      await store.before('create');
      if (rows.has(record.id)) throw unavailable();
      const lease = ++owner;
      rows.set(record.id, { record: snapshot(record), owner: lease });
      return { record: clone(record), owner: lease };
    },
    async finish(handle) {
      await store.before('finish');
      const row = store.held(handle);
      row.record = snapshot(handle.record);
      row.owner = null;
    },
    async rotate(handle, next) {
      await store.before('rotate');
      store.held(handle);
      assert.equal(rows.has(next.id), false);
      rows.delete(handle.record.id);
      rows.set(next.id, { record: snapshot(next), owner: null });
    },
    async remove(handle) {
      await store.before('remove');
      store.held(handle);
      rows.delete(handle.record.id);
    },
    async list() { return [...rows.values()].map(row => clone(row.record)); },
    async revoke(accountId) {
      let count = 0;
      for (const [id, row] of rows) {
        if (row.record.auth?.localId === accountId || row.record.auth?.profile?.uid === accountId) {
          rows.delete(id); count++;
        }
      }
      return count;
    },
  };
  return store;
}

async function harness(t, overrides = {}) {
  let time = 1_800_000_000_000;
  const now = () => time;
  const store = sharedStore(now);
  const dataDir = await mkdtemp(join(tmpdir(), 'luma-shared-session-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const calls = { login: 0, refresh: 0, profiles: [] };
  const adapter = {
    async login() {
      calls.login++;
      return { localId: 'owner', idToken: 'private-original-token', refreshToken: 'private-refresh-token', expiresAt: time + 3_600_000 };
    },
    async profile(auth) {
      calls.profiles.push(auth.idToken);
      return { uid: 'owner', name: 'Test owner' };
    },
    async refresh(auth) {
      calls.refresh++;
      return { ...auth, idToken: 'private-refreshed-token', expiresAt: time + 3_600_000 };
    },
    ...overrides,
  };
  const app = (options = {}) => createApp({ adapter, now, sessionStore: store, publicOrigin: origin, adminDataDir: dataDir, ...options });
  return { app, store, calls, advance: ms => { time += ms; } };
}

test('cold hosted apps enforce the shared login limit before sending credentials and fail closed on outage', async t => {
  const h = await harness(t);
  let attempts = 0, unavailable = false;
  h.store.checkLoginAttempt = async address => {
    assert.equal(address, '203.0.113.4');
    if (unavailable) throw Object.assign(new Error('private rate-store detail'), { code: 'SESSION_STORE_UNAVAILABLE' });
    return ++attempts <= 8;
  };
  for (let count = 0; count < 9; count++) {
    const app = h.app();
    const session = await request(app, '/api/session');
    const login = await request(app, '/api/login', { cookie: session.cookie, csrf: session.csrf,
      body: { email: 'owner@example.com', password: 'synthetic-password' } });
    assert.equal(login.status, count < 8 ? 200 : 429);
    if (count === 8) assert.equal(login.data.error.code, 'LOGIN_RATE_LIMIT');
  }
  assert.equal(h.calls.login, 8);
  unavailable = true;
  const app = h.app(), session = await request(app, '/api/session');
  const failed = await request(app, '/api/login', { cookie: session.cookie, csrf: session.csrf,
    body: { email: 'owner@example.com', password: 'synthetic-password' } });
  assert.equal(failed.status, 503);
  assert.equal(h.calls.login, 8);
  assert.doesNotMatch(JSON.stringify(failed.data), /private rate-store|synthetic-password/);
});

async function request(app, path, { cookie = '', csrf = '', body, onEnd, deferGuest = false } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.url = path;
  req.method = body === undefined ? 'GET' : 'POST';
  req.headers = { host: 'locketqmst.vercel.app', cookie,
    ...(deferGuest ? { 'x-qmst-guest': 'defer' } : {}),
    ...(body === undefined ? {} : { origin, 'content-type': 'application/json', 'x-csrf-token': csrf }) };
  req.socket = { remoteAddress: '203.0.113.4', encrypted: false };
  const res = {
    statusCode: 200, headers: {}, headersSent: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, headers = {}) {
      this.statusCode = status; this.headersSent = true;
      for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
    },
    end(value = '') { this.body = String(value); this.headersSent = true; onEnd?.(); },
  };
  await app.listeners('request')[0](req, res);
  const data = JSON.parse(res.body);
  return { status: res.statusCode, headers: res.headers, data,
    cookie: res.headers['set-cookie']?.split(';')[0] || cookie, csrf: data.csrfToken || csrf };
}
const loginBody = { email: 'owner@example.com', password: 'mock-password' };

test('a confirmed avatar saves rotated credentials for cold instances and preserves success after session-store failure', async t => {
  const bytes = Buffer.from([255,216,255,192,0,8,8,2,0,2,0,1,255,217]);
  const body = { image: `data:image/jpeg;base64,${bytes.toString('base64')}` };
  const avatar = 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/users%2Fowner%2Fpublic%2Fprofile_pic.webp?alt=media&token=synthetic';
  let writes = 0;
  const h = await harness(t, { async updateAvatar(auth) {
    writes++; auth.idToken = 'private-avatar-rotated-token'; auth.refreshToken = 'private-avatar-rotated-refresh';
    return { updated: true, user: { uid: 'owner', name: 'Owner', avatarUrl: avatar } };
  } });
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  assert.equal((await request(h.app(), '/api/locket/update-avatar', { ...signedIn, body })).status, 200);
  const session = await request(h.app(), '/api/session', signedIn);
  assert.equal(session.data.user.avatar, avatar);
  const row = [...h.store.rows.values()].find(item => item.record.auth?.localId === 'owner').record;
  assert.equal(row.auth.idToken, 'private-avatar-rotated-token');
  assert.equal(row.auth.refreshToken, 'private-avatar-rotated-refresh');
  h.store.fail = 'finish';
  const confirmed = await request(h.app(), '/api/locket/update-avatar', { ...signedIn, body });
  assert.equal(confirmed.status, 200); assert.equal(confirmed.data.updated, true);
  assert.match(confirmed.data.sessionWarning, /không cần tải ảnh lên lại/);
  assert.doesNotMatch(JSON.stringify(confirmed.data), /private-avatar-rotated-token|private-avatar-rotated-refresh/);
  assert.equal(writes, 2);
});

test('an uncertain avatar result remains explicit when saving the session also fails', async t => {
  const bytes = Buffer.from([255,216,255,192,0,8,8,2,0,2,0,1,255,217]);
  let writes = 0;
  const h = await harness(t, { async updateAvatar() {
    writes++;
    throw Object.assign(new Error('private uncertain avatar outcome'), { code: 'SOCIAL_ACTION_UNCONFIRMED', status: 502 });
  } });
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  h.store.fail = 'finish';
  const result = await request(h.app(), '/api/locket/update-avatar', { ...signedIn,
    body: { image: `data:image/jpeg;base64,${bytes.toString('base64')}` } });
  assert.equal(result.status, 502);
  assert.equal(result.data.error.code, 'SOCIAL_ACTION_UNCONFIRMED');
  assert.match(result.data.error.message, /kiểm tra Locket trước khi gửi lại/);
  assert.equal(writes, 1);
  assert.doesNotMatch(JSON.stringify(result.data), /private uncertain|storage unavailable/);
});

async function login(app, session) {
  return request(app, '/api/login', { cookie: session.cookie, csrf: session.csrf, body: loginBody });
}

test('community feed checks fresh membership without looking up friend profiles a second time', async t => {
  const calls = [], memberships = [];
  const h = await harness(t, { async friends(_auth, options) {
    calls.push(options);
    return { friends: options.includeProfiles === false ? [{ uid: 'current' }] : [{ uid: 'removed', name: 'An' }] };
  } });
  const app = h.app({ mediaStorage: {}, engagementStore: {
    async feed(_owner, { friendIds }) { memberships.push(friendIds); return { moments: [] }; },
  } });
  const signedIn = await login(app, await request(app, '/api/session'));
  assert.equal((await request(app, '/api/friends', signedIn)).status, 200);
  assert.equal((await request(app, '/api/community/feed', signedIn)).status, 200);
  assert.deepEqual(calls, [{ knownProfiles: [] }, { includeProfiles: false }]);
  assert.deepEqual(memberships, [['current']]);
});

test('hosted display metadata survives incomplete reads only for current friends and expires after ten minutes idle', async t => {
  const known = [];
  const h = await harness(t, { async friends(_auth, { knownProfiles }) {
    known.push(knownProfiles);
    if (known.length === 1) return { friends: [
      { uid: 'a', name: 'An', username: 'an', avatarUrl: 'https://example.test/an', email: 'omit@example.test' },
      { uid: 'old', name: 'Former friend' },
    ] };
    return { friends: [{ uid: 'a', name: 'Bạn Locket' }, { uid: 'new' }], warnings: [{ code: 'UPSTREAM_TIMEOUT' }] };
  } });
  const app = h.app(), signedIn = await login(app, await request(app, '/api/session'));
  const read = async () => (await request(app, '/api/friends', signedIn)).data;
  await read();
  assert.equal((await h.store.list())[0].friends, undefined);
  const next = await read();
  assert.deepEqual(known[1][0], { id: 'a', name: 'An', username: 'an', avatar: 'https://example.test/an' });
  assert.deepEqual(next.friends.map(f => [f.id, f.name, f.avatar]), [
    ['a', 'An', 'https://example.test/an'], ['new', 'Bạn Locket', ''],
  ]);
  assert.equal(next.retryProfiles, true);
  await read();
  assert.deepEqual(known[2].map(friend => friend.id), ['a']);
  h.advance(10 * 60_000);
  const expired = await read();
  assert.deepEqual(known[3], []);
  assert.equal(expired.friends[0].avatar, '');
  assert.equal(expired.friends[0].name, 'Bạn Locket');
});

test('hosted profile cache is owner-scoped and upstream rate limits suppress automatic retries', async t => {
  const known = [];
  const h = await harness(t, { async friends(_auth, { knownProfiles }) {
    known.push(knownProfiles);
    return known.length === 1 ? { friends: [{ uid: 'a', name: 'An' }] }
      : { friends: [{ uid: 'a' }], warnings: [{ code: 'RATE_LIMITED' }, { code: 'FRIEND_PROFILES_INCOMPLETE' }] };
  } });
  const app = h.app(), signedIn = await login(app, await request(app, '/api/session'));
  await request(app, '/api/friends', signedIn);
  // Simulate a different owner in the mock store under the same cache key.
  const { record } = [...h.store.rows.values()][0];
  record.auth.localId = record.auth.profile.uid = 'second-owner';
  const result = await request(app, '/api/friends', signedIn);
  assert.equal(result.status, 200);
  assert.deepEqual(known[1], []);
  assert.equal(result.data.friends[0].name, 'Bạn Locket');
  assert.ok(result.data.warning);
  assert.equal(Object.hasOwn(result.data, 'retryProfiles'), false);
});

test('a browser can initialize, log in, read after a cold start and log out across different instances', async t => {
  const h = await harness(t);
  const first = await request(h.app(), '/api/session');
  const signedIn = await login(h.app(), first);
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data.authenticated, true);
  assert.notEqual(signedIn.cookie, first.cookie);
  assert.notEqual(signedIn.csrf, first.csrf);
  assert.doesNotMatch(JSON.stringify(signedIn.data), /private-|mock-password|idToken|refreshToken/);

  const cold = h.app();
  const restored = await request(cold, '/api/session', signedIn);
  assert.equal(restored.data.authenticated, true);
  assert.equal(restored.csrf, signedIn.csrf);
  assert.match(restored.headers['set-cookie'], /Max-Age=2592000; Secure/);
  assert.equal((await request(cold, '/api/profile', signedIn)).data.user.id, 'owner');
  assert.equal((await request(h.app(), '/api/profile', first)).status, 401, 'login revoked the guest session');

  const loggedOut = await request(h.app(), '/api/logout', { ...signedIn, body: {} });
  assert.equal(loggedOut.status, 200);
  assert.match(loggedOut.headers['set-cookie'], /Max-Age=0; Secure/);
  assert.equal((await request(cold, '/api/profile', signedIn)).status, 401, 'another instance cannot retain a logged-out session');
});

test('logout can retire a session through the existing lease when deletion is unavailable', async t => {
  const h = await harness(t);
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  h.store.fail = 'remove';
  const result = await request(h.app(), '/api/logout', { ...signedIn, body: {} });
  assert.equal(result.status, 200);
  assert.match(result.headers['set-cookie'], /Max-Age=0; Secure/);
  const [retired] = await h.store.list();
  assert.equal(retired.auth, undefined);
  assert.equal(retired.expiresAt, 0);
  assert.notEqual(retired.csrfToken, signedIn.csrf);
  assert.equal((await request(h.app(), '/api/session', signedIn)).data.authenticated, false);
});

test('logout never extends an existing session or reports success when both writes fail', async t => {
  const h = await harness(t);
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  const [before] = await h.store.list();
  h.advance(60_000);
  h.store.remove = async () => { throw unavailable(); };
  h.store.fail = 'finish';
  const result = await request(h.app(), '/api/logout', { ...signedIn, body: {} });
  assert.equal(result.status, 503);
  assert.equal(result.data.error.code, 'SESSION_STORE_UNAVAILABLE');
  assert.equal(result.headers['set-cookie'], undefined);
  assert.deepEqual(await h.store.list(), [before]);
});

test('small JSON endpoints retain their supported Unicode limits without accepting media-sized requests', async t => {
  let messages = 0;
  const h = await harness(t, {
    async friends() { return { friends: [{ uid: 'friend' }] }; },
    async sendMessage(_auth, body) { messages++; return { sent: true, length: [...body.text].length }; },
  });
  const first = await request(h.app(), '/api/session');
  const rejected = await request(h.app(), '/api/login', { ...first, body: { ...loginBody, extra: 'x'.repeat(32768) } });
  assert.equal(rejected.status, 413);
  assert.equal(h.calls.login, 0);
  const signedIn = await request(h.app(), '/api/login', { ...first, body: { ...loginBody, password: 'ắ'.repeat(4096) } });
  assert.equal(signedIn.status, 200);
  const chat = text => request(h.app(), '/api/message', { ...signedIn, body: { receiverId: 'friend', text } });
  assert.deepEqual((await chat('🌷'.repeat(4000))).data, { sent: true, length: 4000 });
  assert.equal((await chat('x'.repeat(65536))).status, 413);
  assert.equal(messages, 1);
});

test('shared storage preserves CSRF enforcement before calling the login provider', async t => {
  const h = await harness(t);
  const first = await request(h.app(), '/api/session');
  const invalid = await request(h.app(), '/api/login', { ...first, csrf: '0'.repeat(64), body: loginBody });
  assert.equal(invalid.status, 403);
  assert.equal(invalid.data.error.code, 'CSRF_REJECTED');
  assert.equal(h.calls.login, 0);
  assert.equal((await login(h.app(), first)).status, 200, 'a rejected request releases its lease');
  assert.equal(h.calls.login, 1);
});

test('100 web visits without a session allocate no guest records, while login and restoring a member still work', async t => {
  const h = await harness(t);
  const app = h.app();
  const ops = [];
  const before = h.store.before;
  h.store.before = async op => { ops.push(op); return before(op); };
  for (let i = 0; i < 100; i++) {
    const res = await request(app, '/api/bootstrap', { deferGuest: true });
    assert.equal(res.status, 200);
    assert.equal(res.headers['set-cookie'], undefined);
    assert.equal(res.data.authenticated, false);
    assert.equal(res.data.deferredGuest, true);
    assert.equal(res.data.csrfToken, undefined);
    assert.equal(res.data.history, undefined);
  }
  assert.deepEqual(ops, []);
  assert.equal(h.store.rows.size, 0);
  const guest = await request(app, '/api/session', { deferGuest: true });
  assert.ok(guest.csrf);
  assert.equal(h.store.rows.size, 1);
  const signedIn = await login(app, guest);
  const restored = await request(h.app(), '/api/bootstrap', { ...signedIn, deferGuest: true });
  assert.equal(restored.data.authenticated, true);
  assert.equal(restored.data.user.id, 'owner');
  assert.equal(restored.data.deferredGuest, undefined);
  assert.equal(restored.csrf, signedIn.csrf);
  assert.equal(h.store.rows.size, 1);
});

test('inactive guest rows expire in one day and login still gets the full 30 days', async t => {
  const h = await harness(t);
  const day = 86_400_000;
  const guest = await request(h.app(), '/api/bootstrap');
  const row = () => [...h.store.rows.values()][0].record;
  assert.match(guest.headers['set-cookie'], /Max-Age=86400; Secure/);
  assert.equal(row().expiresAt - row().lastActive, day);
  h.advance(day - 1);
  const renewed = await request(h.app(), '/api/session', guest);
  assert.equal(renewed.cookie, guest.cookie);
  assert.equal(row().expiresAt - row().createdAt, 2 * day - 1);
  h.advance(day + 1);
  const replacement = await request(h.app(), '/api/session', guest);
  assert.notEqual(replacement.cookie, guest.cookie);
  assert.equal(h.store.rows.size, 1);
  const signedIn = await login(h.app(), replacement);
  assert.equal(signedIn.status, 200);
  assert.match(signedIn.headers['set-cookie'], /Max-Age=2592000; Secure/);
  assert.equal(row().expiresAt - row().lastActive, 30 * day);
  assert.equal(h.store.rows.size, 1);
});

test('a mobile bootstrap uses the session owner and one history read without persisting album data', async t => {
  let reads = [];
  const h = await harness(t, {
    history: async (auth, options) => {
      reads.push(options);
      return { moments: [{ id: 'photo1', userId: 'owner', imageUrl: 'https://media.locketcamera.com/sample.jpg' }],
        hasMore: true, cursor: 'own-page-2' };
    },
  });
  const guest = await request(h.app(), '/api/bootstrap?history=mine');
  assert.equal(guest.data.history, undefined);
  assert.deepEqual(reads, []);
  const signedIn = await login(h.app(), guest);
  const calls = [];
  const before = h.store.before;
  h.store.before = async name => { calls.push(name); return before(name); };
  const result = await request(h.app(), '/api/bootstrap?history=mine&userId=someone-else', signedIn);
  assert.equal(result.status, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(reads, [{ limit: 30, userId: 'owner' }]);
  assert.deepEqual(calls, ['open', 'finish']);
  assert.equal(result.data.history.ownerId, 'owner');
  assert.equal(result.data.history.cursor, 'own-page-2');
  assert.equal(result.data.history.moments[0].userId, 'owner');
  assert.equal(h.store.rows.size, 1);
  assert.doesNotMatch(JSON.stringify(await h.store.list()), /photo1|sample\.jpg|own-page-2/);
  const original = await request(h.app(), '/api/bootstrap', signedIn);
  assert.equal(original.data.history.ownerId, undefined);
  assert.deepEqual(reads[1], { limit: 30 });
});

test('mixed or unavailable history is never labeled as the mobile owner album', async t => {
  for (const result of [{ moments: [{ id: 'other', userId: 'friend' }] }, null]) {
    const h = await harness(t, { history: async () => result });
    const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
    const res = await request(h.app(), '/api/bootstrap?history=mine', signedIn);
    assert.equal(res.status, 200);
    assert.equal(res.data.authenticated, true);
    assert.equal(res.data.history, null);
  }
});

test('expired shared sessions become anonymous on a fresh instance', async t => {
  const h = await harness(t);
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  h.advance(29 * 24 * 60 * 60 * 1000);
  const active = await request(h.app(), '/api/session', signedIn);
  assert.equal(active.data.authenticated, true);
  assert.match(active.headers['set-cookie'], /Max-Age=2592000; Secure/);
  h.advance(30 * 24 * 60 * 60 * 1000 + 1);
  const expired = await request(h.app(), '/api/session', signedIn);
  assert.equal(expired.status, 200);
  assert.equal(expired.data.authenticated, false);
  assert.notEqual(expired.csrf, signedIn.csrf);
  assert.equal((await request(h.app(), '/api/profile', signedIn)).status, 401);
});

test('storage failures return 503 rather than accepting a new in-memory session or login', async t => {
  const h = await harness(t);
  const first = await request(h.app(), '/api/session');
  for (const method of ['create', 'open', 'finish']) {
    h.store.fail = method;
    const result = await request(h.app(), '/api/session', method === 'create' ? {} : first);
    assert.equal(result.status, 503, method);
    assert.equal(result.data.error.code, 'SESSION_STORE_UNAVAILABLE');
    assert.equal(result.data.csrfToken, undefined);
    if (method === 'open') assert.equal(result.headers['set-cookie'], undefined, 'a storage outage must not rotate the cookie');
    h.store.fail = undefined;
    // A failed remote write may leave its lease until expiry; discard this
    // disposable guest and use a new one for the remaining fault injection.
    for (const row of h.store.rows.values()) row.owner = null;
  }
  h.store.fail = 'rotate';
  const denied = await login(h.app(), first);
  assert.equal(denied.status, 503);
  assert.equal(denied.data.authenticated, undefined);
  h.store.fail = undefined;
  assert.equal((await request(h.app(), '/api/session', first)).data.authenticated, false);
});

test('login does not return success before its rotated session has been saved', async t => {
  const h = await harness(t);
  const first = await request(h.app(), '/api/session');
  const gate = { method: 'rotate', entered: deferred(), release: deferred() };
  h.store.gate = gate;
  let ended = false;
  const pending = request(h.app(), '/api/login', { ...first, body: loginBody, onEnd: () => { ended = true; } });
  await gate.entered.promise;
  assert.equal(ended, false);
  assert.equal([...h.store.rows.values()].some(row => row.record.auth), false);
  gate.release.resolve();
  const result = await pending;
  assert.equal(result.status, 200);
  assert.equal((await request(h.app(), '/api/session', result)).data.authenticated, true);
});

test('refreshed credentials are saved before a read succeeds and survive the next cold start', async t => {
  const h = await harness(t);
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  h.advance(3_600_000);
  const gate = { method: 'finish', entered: deferred(), release: deferred() };
  h.store.gate = gate;
  let ended = false;
  const pending = request(h.app(), '/api/profile', { ...signedIn, onEnd: () => { ended = true; } });
  await gate.entered.promise;
  assert.equal(h.calls.refresh, 1);
  assert.equal(ended, false);
  assert.equal([...h.store.rows.values()][0].record.auth.idToken, 'private-original-token');
  gate.release.resolve();
  const refreshed = await pending;
  assert.equal(refreshed.status, 200);
  h.store.gate = undefined;
  assert.equal((await request(h.app(), '/api/profile', signedIn)).status, 200);
  assert.equal(h.calls.refresh, 1, 'the next instance uses the persisted refresh result');
  assert.equal(h.calls.profiles.at(-1), 'private-refreshed-token');
});

test('an in-flight refresh cannot recreate an account session revoked by another instance', async t => {
  const started = deferred(), resume = deferred();
  let h;
  h = await harness(t, { async refresh(auth) {
    started.resolve();
    await resume.promise;
    return { ...auth, idToken: 'private-late-token', expiresAt: 2_000_000_000_000 };
  } });
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  h.advance(3_600_000);
  const pending = request(h.app(), '/api/profile', signedIn);
  await started.promise;
  assert.equal(await h.store.revoke('owner'), 1);
  resume.resolve();
  const stale = await pending;
  assert.equal(stale.status, 503, 'a lost lease must not produce an authenticated success');
  assert.equal(stale.data.error.code, 'SESSION_STORE_UNAVAILABLE');
  assert.equal(h.store.rows.size, 0);
  assert.equal((await request(h.app(), '/api/profile', signedIn)).status, 401);
});

test('a confirmed Locket post stays successful when saving its refreshed session fails', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  let h, writes = 0, finishes = 0;
  h = await harness(t, {
    async friends() { return { friends: [{ uid: 'friend1', name: 'Friend' }] }; },
    async publishImage() {
      writes++;
      h.store.fail = 'finish';
      return { id: 'confirmed-moment' };
    },
  });
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  const finish = h.store.finish;
  h.store.finish = async handle => { finishes++; return finish(handle); };
  const result = await request(h.app(), '/api/publish', { ...signedIn, body: { image, caption: '', recipients: ['friend1'] } });
  assert.equal(result.status, 200);
  assert.equal(result.data.published, true);
  assert.equal(result.data.id, 'confirmed-moment');
  assert.match(result.data.sessionWarning, /Đã đăng ảnh lên Locket/);
  assert.match(result.data.sessionWarning, /không cần đăng lại/);
  assert.equal(result.data.error, undefined);
  assert.equal(writes, 1);
  assert.equal(finishes, 1, 'the failed session write is not replayed');
  assert.doesNotMatch(JSON.stringify(result.data), /private-|idToken|refreshToken/);
});

test('a session cleanup outage cannot hide the failed Locket upload stage', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  let h, writes = 0;
  h = await harness(t, {
    async friends() { return { friends: [{ uid: 'friend1', name: 'Friend' }] }; },
    async publishImage() {
      writes++;
      h.store.fail = 'finish';
      throw Object.assign(new Error('private remote detail'), { code: 'ACCESS_DENIED', status: 403, operation: 'uploadStart' });
    },
  });
  const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
  const result = await request(h.app(), '/api/publish', { ...signedIn, body: { image, caption: '', recipients: ['friend1'] } });
  assert.equal(result.status, 403);
  assert.equal(result.data.error.code, 'ACCESS_DENIED');
  assert.equal(result.data.error.stage, 'uploadStart');
  assert.match(result.data.error.message, /Dữ liệu ảnh chưa được gửi/);
  assert.equal(writes, 1);
  assert.doesNotMatch(JSON.stringify(result.data), /private|SESSION_STORE_UNAVAILABLE/);
});

test('Storage transport and application-auth failures identify their stage without leaking remote details', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  for (const [code, status, operation, expected] of [
    ['NETWORK_ERROR', 502, 'uploadStart', /Dữ liệu ảnh chưa được gửi/],
    ['UPSTREAM_TIMEOUT', 504, 'uploadImage', /Chưa hoàn tất tải dữ liệu ảnh/],
    ['UPSTREAM_PROTOCOL', 502, 'uploadMetadata', /chưa xác nhận được tệp ảnh/],
    ['APP_CHECK_REQUIRED', 403, 'uploadStart', /xác thực ứng dụng từ đơn vị vận hành/],
  ]) {
    let writes = 0;
    const h = await harness(t, {
      async friends() { return { friends: [{ uid: 'friend1', name: 'Friend' }] }; },
      async publishImage() {
        writes++;
        throw Object.assign(new Error('private credential https://private.example'), { code, status, operation });
      },
    });
    const signedIn = await login(h.app(), await request(h.app(), '/api/session'));
    const result = await request(h.app(), '/api/publish', { ...signedIn, body: { image, caption: '', recipients: ['friend1'] } });
    assert.equal(result.data.error.code, code);
    assert.equal(result.data.error.stage, operation);
    assert.match(result.data.error.message, expected);
    assert.equal(writes, 1);
    assert.doesNotMatch(JSON.stringify(result.data), /private|https:|credential/);
  }
});


test('confirmed Locket publication remains successful when saving the rotated session fails', async t => {
  let h, writes = 0;
  h = await harness(t, {
    friends: async () => ({ friends: [{ uid: 'friend1', name: 'Friend' }] }),
    publishImage: async () => { writes++; h.store.fail = 'finish'; return { moment: { id: 'committed-moment' } }; },
  });
  const app = h.app(), session = await request(app, '/api/session');
  const signedIn = await request(app, '/api/login', { cookie: session.cookie, csrf: session.csrf,
    body: { email: 'owner@example.com', password: 'test-password' } });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const result = await request(app, '/api/locket/post-moment', { cookie: signedIn.cookie, csrf: signedIn.csrf,
    body: { image, caption: '', recipients: ['friend1'] } });
  assert.equal(result.status, 200);
  assert.equal(result.data.published, true);
  assert.equal(result.data.id, 'committed-moment');
  assert.match(result.data.sessionWarning, /không cần đăng lại/);
  assert.equal(writes, 1);
  assert.equal(h.calls.refresh, 1);
});

test('session cleanup failure preserves a known Locket denial and its upstream status', async t => {
  let h;
  h = await harness(t, {
    friends: async () => ({ friends: [{ uid: 'friend1', name: 'Friend' }] }),
    publishImage: async () => {
      h.store.fail = 'finish';
      throw Object.assign(new Error('private-upstream-reason'), { code: 'ACCESS_DENIED', status: 403, upstreamStatus: 403, operation: 'postMomentV2' });
    },
  });
  const app = h.app(), session = await request(app, '/api/session');
  const signedIn = await request(app, '/api/login', { cookie: session.cookie, csrf: session.csrf,
    body: { email: 'owner@example.com', password: 'test-password' } });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const result = await request(app, '/api/locket/post-moment', { cookie: signedIn.cookie, csrf: signedIn.csrf,
    body: { image, caption: '', recipients: ['friend1'] } });
  assert.equal(result.status, 403);
  assert.equal(result.data.error.code, 'ACCESS_DENIED');
  assert.equal(result.data.error.stage, 'postMomentV2');
  assert.equal(result.data.error.upstreamStatus, 403);
  assert.doesNotMatch(JSON.stringify(result.data), /private-upstream/);
});
