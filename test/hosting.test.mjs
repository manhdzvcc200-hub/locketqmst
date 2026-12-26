import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile, access } from 'node:fs/promises';
import { createApp } from '../src/server.mjs';
import { createHostedApp, createVercelHandler, hostedAdminUids, vercelClientAddress } from '../api/index.mjs';

const origin = 'https://locketqmst.vercel.app';
const adapter = {};
const ownerUid = 'verified-owner';
const csrfToken = 'f'.repeat(64);

function sharedSessions(records = new Map(), now = Date.now) {
  return {
    records,
    store: {
      async open(id) {
        const record = records.get(id);
        if (!record || record.expiresAt <= now()) { records.delete(id); return null; }
        return { record };
      },
      async create(record) { records.set(record.id, record); return { record }; },
      async finish() {},
      async remove(handle) { records.delete(handle.record.id); },
      async rotate(handle, next) { records.delete(handle.record.id); records.set(next.id, next); },
      async list() { return [...records.values()]; },
    },
  };
}

function memberSession(id, localId = ownerUid, now = Date.now()) {
  return { id, csrfToken, createdAt: now, lastActive: now, expiresAt: now + 86_400_000,
    auth: { localId, idToken: 'private-provider-token', refreshToken: 'private-refresh-token',
      expiresAt: now + 3_600_000, profile: { uid: localId, name: 'Public owner', username: 'owner' } } };
}

test('the live site pins its sole Locket owner and ignores stale team settings', () => {
  for (const ADMIN_LOCKET_UIDS of [undefined, '', 'someone-else,old-user']) {
    const env = { VERCEL: '1', VERCEL_ENV: 'production', ADMIN_LOCKET_UIDS };
    assert.equal(hostedAdminUids(env), 'paddhELa48PH5GKzU4CWTVC79ox1');
    assert.equal(hostedAdminUids({ ...env, PUBLIC_ORIGIN: origin }), 'paddhELa48PH5GKzU4CWTVC79ox1');
    assert.equal(hostedAdminUids({ ...env, VERCEL_ENV: 'preview' }), ADMIN_LOCKET_UIDS);
    assert.equal(hostedAdminUids({ ...env, PUBLIC_ORIGIN: 'https://other.example' }), ADMIN_LOCKET_UIDS);
  }
  assert.equal(hostedAdminUids({}), undefined);
});

test('production grants direct dashboard entry to the owner UID alone, even after a username change', async () => {
  const adminUids = hostedAdminUids({ VERCEL: '1', VERCEL_ENV: 'production', ADMIN_LOCKET_UIDS: 'old-user' });
  const owner = memberSession('a'.repeat(64), adminUids);
  owner.auth.profile.username = 'renamed';
  const other = memberSession('b'.repeat(64), 'old-user');
  other.auth.profile = { uid: adminUids, name: 'qm ne', username: 'qmau' };
  const { store: sessionStore } = sharedSessions(new Map([[owner.id, owner], [other.id, other]]));
  const app = createApp({ adapter, publicOrigin: origin, sessionStore, adminUids, allowLocalAdminSetup: false });
  for (const record of [owner, other]) {
    const headers = { cookie: 'luma_session=' + record.id };
    const allowed = record === owner;
    assert.equal((await request(app, '/api/bootstrap', { headers })).data.isAdmin, allowed);
    assert.equal((await request(app, '/api/session', { headers })).data.isAdmin, allowed);
    assert.equal((await request(app, '/admin', { headers })).status, allowed ? 200 : 302);
    assert.equal((await request(app, '/api/admin/session', { headers })).status, allowed ? 200 : 403);
  }
});

test('Vercel refuses to start without a complete server-only shared session configuration', () => {
  assert.throws(() => createHostedApp({ env: { VERCEL: '1' }, adapter }), /shared Supabase session/);
  assert.throws(() => createHostedApp({ env: { VERCEL: '1', SUPABASE_URL: 'https://dedicated.supabase.co' }, adapter }), /SUPABASE_URL/);
  assert.throws(() => createHostedApp({ env: { VERCEL: '1', SUPABASE_SECRET_KEY: 'secret' }, adapter }), /SUPABASE_URL/);
  const app = createHostedApp({ env: { VERCEL: '1', SUPABASE_URL: 'https://dedicated.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_server_only' }, adapter });
  assert.equal(typeof app.listeners('request')[0], 'function');
});

test('hosted UID admin requests use shared content storage, keep password setup disabled and secure the Locket cookie', async () => {
  let saved = { version: 1, credentials: null, content: { captions: [], frames: [] }, accounts: [], sessions: [], attempts: [] };
  let owner = 0;
  const calls = [];
  const adminStateStore = {
    async open() { calls.push('open'); return { state: structuredClone(saved), owner: String(++owner) }; },
    async finish(_handle, state) { calls.push('finish'); saved = structuredClone(state); },
  };
  const id = 'a'.repeat(64);
  const { store: sessionStore } = sharedSessions(new Map([[id, memberSession(id)]]));
  const app = createApp({ adapter, publicOrigin: origin, adminStateStore, sessionStore, adminUids: ownerUid, allowLocalAdminSetup: false });
  const handler = createVercelHandler(app);
  const headers = { cookie: `luma_session=${id}` };
  const result = await request(app, '/api/index?__luma_path=admin/session', { handler, headers });
  assert.equal(result.status, 200);
  assert.equal(result.data.authenticated, true);
  assert.equal(result.data.isAdmin, true);
  assert.equal(result.data.user.id, ownerUid);
  assert.match(result.headers['set-cookie'], /; Secure(?:;|$)/);
  assert.doesNotMatch(result.body, /private-provider|private-refresh|idToken|refreshToken/);
  assert.equal((await request(app, '/api/admin/setup', { method: 'POST', body: { password: 'synthetic-password' },
    headers: { ...headers, origin, 'x-csrf-token': csrfToken } })).status, 404);
  const content = await request(app, '/api/admin/content', { headers });
  assert.equal(content.status, 200);
  assert.deepEqual(content.data, { captions: [], frames: [] });
  assert.deepEqual(calls, ['open', 'finish']);
  assert.equal(saved.sessions.length, 0, 'UID authorization creates no legacy password sessions');
});
async function request(app, path, { host = 'locketqmst.vercel.app', method = 'GET', headers = {}, body, handler, socket = { remoteAddress: '203.0.113.5', encrypted: false } } = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  req.url = path; req.method = method;
  req.headers = { host, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers };
  req.socket = socket;
  const response = { statusCode: 200, headers: {}, headersSent: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    writeHead(status, values = {}) { this.statusCode = status; this.headersSent = true; for (const [key, value] of Object.entries(values)) this.setHeader(key, value); },
    end(value = '') { this.body = String(value); this.headersSent = true; },
  };
  await (handler || app.listeners('request')[0])(req, response);
  return { status: response.statusCode, headers: response.headers,
    body: response.body,
    data: response.headers['content-type']?.startsWith('application/json') ? JSON.parse(response.body) : undefined };
}

test('admin HTML is server protected across direct paths, cold instances, expiry and logout', async () => {
  const now = Date.now(), id = 'a'.repeat(64), ordinaryId = 'b'.repeat(64), expiredId = 'c'.repeat(64);
  const expired = memberSession(expiredId, ownerUid, now);
  expired.expiresAt = now - 1;
  const { store: sessionStore } = sharedSessions(new Map([
    [id, memberSession(id, ownerUid, now)], [ordinaryId, memberSession(ordinaryId, 'ordinary-user', now)], [expiredId, expired],
  ]));
  let saved = { version: 1, credentials: null,
    content: { captions: [], frames: [] }, accounts: [], sessions: [], attempts: [] };
  const adminStateStore = {
    async open() { return { state: structuredClone(saved), owner: 'test-lease' }; },
    async finish(_handle, state) { saved = structuredClone(state); },
  };
  const cold = () => createApp({ adapter, publicOrigin: origin, adminStateStore, sessionStore, adminUids: ownerUid, allowLocalAdminSetup: false });
  const app = cold();
  for (const path of ['/admin', '/admin/', '/admin.html', '/admin/users', '/admin-login.html', '/api/admin/page']) {
    for (const method of ['GET', 'HEAD']) {
      const denied = await request(app, path, { method });
      assert.equal(denied.status, 302, path);
      assert.equal(denied.headers.location, '/admin/login');
      assert.equal(denied.headers['set-cookie'], undefined);
      assert.match(denied.headers['cache-control'], /no-store/);
      assert.doesNotMatch(denied.body, /admin-dashboard/);
    }
  }
  for (const method of ['GET', 'HEAD']) {
    const loginPage = await request(app, '/api/index?__luma_path=admin/login-page', { method, handler: createVercelHandler(cold()) });
    assert.equal(loginPage.status, 200);
    assert.equal(loginPage.headers['set-cookie'], undefined);
    assert.equal(loginPage.headers['cache-control'], 'private, no-store');
    assert.match(loginPage.headers['content-type'], /^text\/html/);
    if (method === 'HEAD') assert.equal(loginPage.body, '');
    else assert.match(loginPage.body, /id="admin-access-form"/);
    assert.doesNotMatch(loginPage.body, /admin-dashboard|caption-form|admin-account-list/);
  }
  const guest = await request(app, '/api/admin/session');
  assert.equal(guest.status, 403);
  const cookie = `luma_session=${id}`;
  const session = await request(app, '/api/admin/session', { headers: { cookie } });
  assert.equal(session.status, 200);
  assert.equal(session.data.isAdmin, true);
  assert.match(session.headers['set-cookie'], /^luma_session=[a-f0-9]{64}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000; Secure$/);
  const handler = createVercelHandler(cold());
  const page = await request(app, '/api/index?__luma_path=admin/page', { handler, headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(page.body, /admin-dashboard/);
  assert.equal(page.headers['cache-control'], 'private, no-store');
  const head = await request(cold(), '/admin', { method: 'HEAD', headers: { cookie } });
  assert.equal(head.status, 200); assert.equal(head.body, '');
  const ordinaryUser = await request(app, '/admin', { headers: { cookie: `luma_session=${ordinaryId}` } });
  assert.equal(ordinaryUser.status, 302);
  assert.equal(ordinaryUser.headers.location, '/admin/login');
  for (const legacyName of ['luma_admin', 'luma_admin_v2']) {
    const legacyCookie = await request(app, '/admin', { headers: { cookie: `${legacyName}=${id}` } });
    assert.equal(legacyCookie.status, 302);
  }
  const logout = await request(app, '/api/logout', { handler: createVercelHandler(cold()), method: 'POST', body: {},
    headers: { cookie, origin, 'x-csrf-token': csrfToken } });
  assert.equal(logout.status, 200);
  assert.match(logout.headers['set-cookie'], /Max-Age=0; Secure/);
  assert.equal((await request(cold(), '/admin.html', { headers: { cookie } })).status, 302);
  assert.equal((await request(cold(), '/api/admin/accounts', { headers: { cookie } })).status, 403);
  assert.equal((await request(cold(), '/admin', { headers: { cookie: `luma_session=${expiredId}` } })).status, 302);
  assert.equal((await request(cold(), '/api/admin/accounts', { headers: { cookie: `luma_session=${expiredId}` } })).status, 403);
});

test('a restored session keeps subsequent admin changes across cold instances', async () => {
  const id = '9'.repeat(64), headers = { cookie: 'luma_session=' + id };
  let record = memberSession(id, 'ordinary-user');
  let member = { uid: 'ordinary-user', isGold: false, tier: 'free', tierExpiresAt: null };
  let grants = 0;
  const adminStore = {
    async getMember(uid) { assert.equal(uid, member.uid); return member; },
    async setTier(uid, value) {
      assert.equal(uid, member.uid);
      assert.equal(value.tier, 'gold');
      assert.equal(value.durationType, 'forever');
      grants++;
      member = { ...member, tier: 'gold', isGold: true };
      return member;
    },
  };
  const cold = () => {
    const { store } = sharedSessions(new Map([[id, structuredClone(record)]]));
    store.finish = async handle => { record = structuredClone(handle.record); };
    return createApp({ adapter, publicOrigin: origin, adminStore, sessionStore: store, adminUids: ownerUid });
  };
  const session = await request(cold(), '/api/session', { headers });
  assert.equal(session.status, 200);
  assert.equal(session.data.verifiedMembershipTier, 'gold');
  assert.equal(session.data.isAdmin, false);
  assert.equal(grants, 1);
  member = { ...member, tier: 'free', isGold: false };
  const bootstrap = await request(cold(), '/api/bootstrap', { headers });
  assert.equal(bootstrap.status, 200);
  assert.equal(bootstrap.data.verifiedMembershipTier, 'free');
  assert.equal(grants, 1);
});

test('Vercel function asset patterns fit the 256-character deployment limit', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  for (const [path, settings] of Object.entries(config.functions)) {
    for (const key of ['includeFiles', 'excludeFiles']) {
      if (settings[key] === undefined) continue;
      assert.equal(typeof settings[key], 'string');
      assert.ok(settings[key].length <= 256, `${path}.${key} exceeds the Vercel limit`);
    }
  }
});

test('Vercel admin routes invoke the authenticated function and no dashboard is a public build artifact', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(config.redirects.find(route => route.source === '/admin-login.html'), {
    source: '/admin-login.html', destination: '/admin', statusCode: 302,
  }, 'Vercel redirects run before serving the legacy public login asset');
  assert.equal(config.rewrites.some(route => route.source === '/admin-login.html'), false);
  const loginRule = config.rewrites.findIndex(route => route.source === '/admin/login');
  assert.ok(loginRule >= 0 && loginRule < config.rewrites.findIndex(route => route.source === '/admin/:path*'));
  assert.equal(config.rewrites[loginRule].destination, '/api/index?__luma_path=admin/login-page');
  for (const path of ['/admin', '/admin/', '/admin.html', '/admin/:path*']) {
    assert.equal(config.rewrites.find(route => route.source === path)?.destination, '/api/index?__luma_path=admin/page');
  }
  assert.match(config.functions['api/index.mjs'].includeFiles, /src\/admin\.html/);
  assert.match(config.functions['api/index.mjs'].includeFiles, /public\/admin-login\.html/);
  await assert.rejects(access(new URL('../public/admin.html', import.meta.url)), { code: 'ENOENT' });
  assert.match(await readFile(new URL('../src/admin.html', import.meta.url), 'utf8'), /admin-dashboard/);
});

test('an admin database outage keeps the dashboard closed without exposing diagnostics', async () => {
  const id = 'e'.repeat(64), headers = { cookie: `luma_session=${id}` };
  const { store: sessionStore } = sharedSessions(new Map([[id, memberSession(id)]]));
  const outage = code => { throw Object.assign(new Error('private database credentials'), { code }); };
  for (const [path, code, stores] of [
    ['/admin', 'SESSION_STORE_UNAVAILABLE', { sessionStore: { async open() { outage('SESSION_STORE_UNAVAILABLE'); } } }],
    ['/admin', 'ADMIN_STORE_UNAVAILABLE', { sessionStore, adminStore: { async getMember() { outage('ADMIN_STORE_UNAVAILABLE'); } } }],
    ['/api/admin/content', 'ADMIN_STATE_STORE_UNAVAILABLE', { sessionStore, adminStateStore: { async open() { outage('ADMIN_STATE_STORE_UNAVAILABLE'); } } }],
  ]) {
    const app = createApp({ adapter, publicOrigin: origin, adminUids: ownerUid, ...stores });
    const result = await request(app, path, { headers });
    assert.equal(result.status, 503, code);
    assert.equal(result.data.error.code, code);
    assert.doesNotMatch(result.body, /admin-dashboard|private database|credentials/);
  }
});

test('hosted requests trust exactly PUBLIC_ORIGIN and ignore arbitrary forwarded host/protocol', async () => {
  const app = createApp({ adapter, publicOrigin: origin });
  assert.equal((await request(app, '/api/status')).status, 200);
  for (const host of ['evil.example', 'locketqmst.vercel.app:444', 'locketqmst.vercel.app.evil.example', 'localhost:4173']) {
    const result = await request(app, '/api/status', { host, headers: { 'x-forwarded-host': 'locketqmst.vercel.app', 'x-forwarded-proto': 'https' } });
    assert.equal(result.status, 403, host);
    assert.equal(result.data.error.code, 'HOST_REJECTED');
  }
});

test('HTTPS sessions receive Secure cookies and mutations require the configured HTTPS origin', async () => {
  const app = createApp({ adapter, publicOrigin: origin });
  const session = await request(app, '/api/session');
  assert.match(session.headers['set-cookie'], /; Secure(?:;|$)/);
  const headers = { cookie: session.headers['set-cookie'].split(';')[0], 'x-csrf-token': session.data.csrfToken };
  for (const source of ['http://locketqmst.vercel.app', 'https://evil.example']) {
    const denied = await request(app, '/api/logout', { method: 'POST', body: {}, headers: { ...headers, origin: source } });
    assert.equal(denied.status, 403);
    assert.equal(denied.data.error.code, 'ORIGIN_REJECTED');
  }
  const loggedOut = await request(app, '/api/logout', { method: 'POST', body: {}, headers: { ...headers, origin } });
  assert.equal(loggedOut.status, 200);
  assert.equal(loggedOut.data.authenticated, false);
  assert.match(loggedOut.headers['set-cookie'], /Max-Age=0; Secure/);
});

test('local hosting retains its port-bound host validation and HTTP cookies', async () => {
  const app = createApp({ adapter, publicOrigin: '' });
  app.address = () => ({ port: 4173 });
  const local = await request(app, '/api/session', { host: '127.0.0.1:4173' });
  assert.equal(local.status, 200);
  assert.doesNotMatch(local.headers['set-cookie'], /; Secure/);
  assert.equal((await request(app, '/api/session', { host: '127.0.0.1:4174' })).status, 403);
  assert.equal((await request(app, '/api/session')).status, 403);
});

test('PUBLIC_ORIGIN rejects unsafe or path-bearing configuration', () => {
  for (const publicOrigin of ['http://locketqmst.vercel.app', 'https://owner:secret@locketqmst.vercel.app', `${origin}/extra`, `${origin}?extra=1`, `${origin}#extra`]) {
    assert.throws(() => createApp({ adapter, publicOrigin }), /PUBLIC_ORIGIN/);
  }
});

test('the Vercel handler retains one app and routes API paths including the frame gallery', async () => {
  const app = createApp({ adapter, publicOrigin: origin });
  const handler = createVercelHandler(app);
  const first = await request(app, '/api/index?__luma_path=session', { handler });
  const second = await request(app, '/api/index?__luma_path=session', { handler, headers: { cookie: first.headers['set-cookie'].split(';')[0] } });
  assert.equal(second.data.csrfToken, first.data.csrfToken);
  assert.match(second.headers['set-cookie'], /Max-Age=86400; Secure/, 'guest sessions renew for one day');
  const gallery = await request(app, '/api/index?__luma_path=frame-library', { handler });
  assert.equal(gallery.status, 200);
  assert.match(gallery.headers['cache-control'], /s-maxage=3600/);
  assert.ok(gallery.data.frames.length > 0);
  const imageUrl = gallery.data.frames[0].imageUrl;
  assert.match(imageUrl, /^\/assets\/optimized\//);
  const legacy = await request(app, '/api/index?__luma_path=frame-library%2Fimage%2Fc05e108f62fe11fb8beb4a3436832d710838db47.png', { handler, method: 'HEAD' });
  assert.equal(legacy.status, 302);
  assert.equal(legacy.headers.location, '/assets/optimized/regular-c05e108f62fe11fb8beb4a3436832d710838db47.webp');
  assert.match(legacy.headers['cache-control'], /s-maxage=86400/);
});

test('Vercel login without a socket reaches the auth provider and returns the safe credentials error', async () => {
  let attempts = 0;
  const app = createApp({ publicOrigin: origin, adapter: {
    async login() { attempts++; throw Object.assign(new Error('private-provider-detail'), { code: 'AUTH_INVALID', status: 401 }); },
  } });
  const handler = createVercelHandler(app);
  const session = await request(app, '/api/index?__luma_path=session', { handler, socket: null });
  const result = await request(app, '/api/index?__luma_path=login', { handler, socket: null, method: 'POST',
    headers: { cookie: session.headers['set-cookie'].split(';')[0], origin, 'x-csrf-token': session.data.csrfToken },
    body: { identifier: 'synthetic@example.invalid', password: 'synthetic-test-password' } });
  assert.equal(attempts, 1);
  assert.equal(result.status, 401);
  assert.equal(result.data.error.code, 'AUTH_INVALID');
  assert.doesNotMatch(JSON.stringify(result.data), /private-provider|synthetic/);
});

test('trusted Vercel addresses separate login limits; malformed forwarding falls back safely', async () => {
  const app = createApp({ publicOrigin: origin, getClientAddress: vercelClientAddress, adapter: {
    async login() { throw Object.assign(new Error(), { code: 'AUTH_INVALID', status: 401 }); },
  } });
  const session = await request(app, '/api/session', { socket: null });
  const headers = { cookie: session.headers['set-cookie'].split(';')[0], origin, 'x-csrf-token': session.data.csrfToken };
  const attempt = address => request(app, '/api/login', { socket: null, method: 'POST', headers: { ...headers, 'x-vercel-forwarded-for': address },
    body: { identifier: 'synthetic@example.invalid', password: 'synthetic-test-password' } });
  for (let count = 0; count < 8; count++) assert.equal((await attempt('203.0.113.10')).status, 401);
  assert.equal((await attempt('203.0.113.10')).status, 429);
  assert.equal((await attempt('203.0.113.11')).status, 401);
  assert.equal(vercelClientAddress({ headers: { 'x-vercel-forwarded-for': '198.51.100.5, 198.51.100.6' } }), 'unknown');
  assert.equal(vercelClientAddress({ headers: { 'x-vercel-forwarded-for': 'invalid' }, socket: { remoteAddress: '127.0.0.1' } }), '127.0.0.1');
});

test('local login limits ignore spoofed forwarding headers', async () => {
  const app = createApp({ publicOrigin: origin, adapter: {
    async login() { throw Object.assign(new Error(), { code: 'AUTH_INVALID', status: 401 }); },
  } });
  const session = await request(app, '/api/session');
  const headers = { cookie: session.headers['set-cookie'].split(';')[0], origin, 'x-csrf-token': session.data.csrfToken };
  for (let count = 0; count < 9; count++) {
    const result = await request(app, '/api/login', { method: 'POST',
      headers: { ...headers, 'x-vercel-forwarded-for': `203.0.113.${count}`, 'x-forwarded-for': `198.51.100.${count}` },
      body: { identifier: 'synthetic@example.invalid', password: 'synthetic-test-password' } });
    assert.equal(result.status, count < 8 ? 401 : 429);
  }
});
