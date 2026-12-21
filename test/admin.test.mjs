import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAdminService, validateCreativeContent } from '../src/admin.mjs';
import { createSupabaseAdminStateStore } from '../src/admin-state-store.mjs';

const PASSWORD = 'admin-password-2026';
const content = () => ({
  captions: [
    { id: 'trend-1', name: 'Nắng hôm nay', text: 'Hôm nay trời đẹp ☀️', style: 'sun', category: 'trend', featured: true, enabled: true },
    { id: 'private', name: 'Bản nháp', text: 'Chưa công bố', style: 'note', category: 'draft', featured: false, enabled: false },
  ],
  frames: [{ id: 'ptb-pink', name: 'PTB hồng', background: '#ffddff', border: '#331144', textColor: '#221133', label: 'Our little moments', layout: 'strip', enabled: true }],
});

async function browser(t, { dataDir, now, context = {}, allowLocalSetup = true, stateStore, adminCookie = '', adminCsrf = '', base = 'http://127.0.0.1:4173', remoteAddress = '127.0.0.1', socket, getClientAddress } = {}) {
  const directory = dataDir || await mkdtemp(join(tmpdir(), 'luma-admin-'));
  if (!dataDir) t.after(() => rm(directory, { recursive: true, force: true }));
  const admin = await createAdminService({ dataDir: directory, allowLocalSetup, ...(stateStore ? { stateStore } : {}), ...(getClientAddress ? { getClientAddress } : {}), ...(now ? { now } : {}) });
  const host = new URL(base).host;
  let cookie = adminCookie, csrfToken = adminCsrf;
  async function request(path, payload, { method = payload === undefined ? 'GET' : 'POST', headers = {} } = {}) {
    const requestHeaders = { host, cookie, ...(payload === undefined ? {} : { origin: base, 'content-type': 'application/json', 'content-length': Buffer.byteLength(JSON.stringify(payload)), 'x-csrf-token': csrfToken }), ...headers };
    const req = {
      method, headers: requestHeaders, socket: socket === undefined ? { remoteAddress, encrypted: base.startsWith('https:') } : socket,
      async *[Symbol.asyncIterator]() { if (payload !== undefined) yield Buffer.from(JSON.stringify(payload)); },
    };
    const responseHeaders = {};
    let status = 0, raw = '';
    const res = { setHeader(name, value) { responseHeaders[name.toLowerCase()] = value; }, writeHead(code, values = {}) { status = code; for (const [key, value] of Object.entries(values)) responseHeaders[key.toLowerCase()] = value; }, end(value = '') { raw = value; } };
    const handled = await admin.handle(req, res, new URL(path, base), { expectedOrigin: base, ...context });
    assert.equal(handled, true);
    const next = responseHeaders['set-cookie'];
    if (next) cookie = next.split(';')[0];
    const data = JSON.parse(raw);
    if (data.csrfToken) csrfToken = data.csrfToken;
    return { res: { status, headers: { get: name => responseHeaders[name.toLowerCase()] || null } }, data, cookie, csrfToken };
  }
  return { admin, request, directory, base, adminSession: () => ({ adminCookie: cookie, adminCsrf: csrfToken }) };
}

function sharedAdminStateStore() {
  let state = { version: 1, credentials: null, content: { captions: [], frames: [] }, accounts: [], sessions: [], attempts: [] }, lease = 0;
  return {
    async open() { return { state: structuredClone(state), owner: String(++lease) }; },
    async finish(_handle, nextState) { state = structuredClone(nextState); },
  };
}

test('admin setup is protected, hashes its password and rotates the separate HttpOnly session', async t => {
  const b = await browser(t);
  assert.equal((await b.request('/api/admin/accounts')).res.status, 401);
  assert.equal((await b.request('/api/admin/setup', { password: PASSWORD })).res.status, 403);
  const guest = await b.request('/api/admin/session');
  assert.equal(guest.data.configured, false);
  assert.equal(guest.data.authenticated, false);
  assert.match(guest.res.headers.get('set-cookie'), /Path=\/; HttpOnly; SameSite=Strict/);
  assert.equal((await b.request('/api/admin/setup', { password: 'short' })).res.status, 400);
  assert.equal((await b.request('/api/admin/setup', { password: PASSWORD }, { headers: { origin: 'https://elsewhere.example' } })).res.status, 403);
  const setup = await b.request('/api/admin/setup', { password: PASSWORD });
  assert.equal(setup.res.status, 200);
  assert.equal(setup.data.authenticated, true);
  assert.notEqual(setup.cookie, guest.cookie);
  assert.notEqual(setup.csrfToken, guest.csrfToken);
  const saved = await readFile(join(b.directory, 'admin.json'), 'utf8');
  assert.doesNotMatch(saved, /admin-password-2026|csrfToken|luma_admin/);
  const credentials = JSON.parse(saved).credentials;
  assert.match(credentials.salt, /^[a-f0-9]{64}$/);
  assert.match(credentials.hash, /^[a-f0-9]{128}$/);
  assert.equal((await stat(join(b.directory, 'admin.json'))).mode & 0o777, 0o600);
  assert.equal((await b.request('/api/admin/setup', { password: PASSWORD })).res.status, 409);
});

test('setup permission is limited to local deployments and socketless hosted sessions remain safe', async t => {
  const local = await browser(t);
  const localSession = await local.request('/api/admin/session');
  assert.equal(localSession.data.setupAllowed, true);
  assert.equal((await local.request('/api/admin/setup', { password: PASSWORD })).res.status, 200);

  const remote = await browser(t, { remoteAddress: '203.0.113.8' });
  assert.equal((await remote.request('/api/admin/session')).data.setupAllowed, false);
  assert.equal((await remote.request('/api/admin/setup', { password: PASSWORD })).res.status, 403);

  const hosted = await browser(t, { allowLocalSetup: false, base: 'https://locketqmst.vercel.app', socket: null });
  const hostedSession = await hosted.request('/api/admin/session');
  assert.equal(hostedSession.data.setupAllowed, false);
  assert.match(hostedSession.res.headers.get('set-cookie'), /; Secure(?:;|$)/);
  assert.equal((await hosted.request('/api/admin/login', { password: 'unused-test-password' })).res.status, 409);
  assert.equal((await hosted.request('/api/admin/setup', { password: PASSWORD })).res.status, 403);
});

test('shared admin credentials, content, account records and sessions survive a cold service instance', async t => {
  const stateStore = sharedAdminStateStore();
  const first = await browser(t, { stateStore });
  await first.request('/api/admin/session');
  assert.equal((await first.request('/api/admin/setup', { password: PASSWORD })).res.status, 200);
  const session = first.adminSession();
  const cold = await browser(t, { stateStore, ...session });
  assert.equal((await cold.request('/api/admin/content')).res.status, 200);
  const contentSaved = await cold.request('/api/admin/content', content(), { method: 'PUT' });
  assert.equal(contentSaved.res.status, 200);
  await cold.admin.recordLogin({ id: 'shared-owner', name: 'Shared owner' });
  const nextCold = await browser(t, { stateStore, ...session });
  const saved = await nextCold.request('/api/admin/content');
  assert.equal(saved.data.captions[0].id, 'trend-1');
  assert.equal((await nextCold.request('/api/admin/accounts')).data.accounts[0].id, 'shared-owner');
  assert.equal((await nextCold.request('/api/admin/logout', {})).res.status, 200);
  const afterLogout = await browser(t, { stateStore, ...session });
  assert.equal((await afterLogout.request('/api/admin/content')).res.status, 401);
});

test('anonymous admin bootstraps stay bounded across cold instances and preserve authenticated sessions', async t => {
  let clock = 1_800_000_000_000;
  const admin = { id: 'f'.repeat(64), csrfToken: 'e'.repeat(64), authenticated: true, expiresAt: clock + 30 * 24 * 60 * 60 * 1000 };
  const oldGuest = index => ({ id: index.toString(16).padStart(64, '0'), csrfToken: 'a'.repeat(64), authenticated: false, expiresAt: clock + 30 * 24 * 60 * 60 * 1000 });
  let saved = { version: 1, credentials: null, content: { captions: [], frames: [] }, accounts: [], attempts: [],
    sessions: [admin, { ...oldGuest(9001), expiresAt: clock - 1 }, ...Array.from({ length: 9000 }, (_, index) => oldGuest(index))] };
  assert.ok(Buffer.byteLength(JSON.stringify(saved)) < 2 * 1024 * 1024);
  const stateStore = createSupabaseAdminStateStore({ url: 'https://admin-test.supabase.co', serviceRoleKey: 'sb_secret_test_only',
    now: () => clock,
    fetchImpl: async (url, options) => {
      if (url.endsWith('/luma_admin_open')) return new Response(JSON.stringify({ state: 'ok', data: saved }));
      saved = JSON.parse(options.body).p_state;
      return new Response('true');
    },
  });
  const first = await browser(t, { stateStore, now: () => clock, base: 'https://locketqmst.vercel.app', allowLocalSetup: false });
  let latest;
  for (let index = 0; index < 150; index++) {
    const cold = index === 0 ? first : await browser(t, { dataDir: first.directory, stateStore, now: () => clock,
      base: first.base, allowLocalSetup: false });
    latest = await cold.request('/api/admin/session');
    assert.equal(latest.res.status, 200);
    assert.match(latest.res.headers.get('set-cookie'), /Max-Age=300; Secure$/);
    const guests = saved.sessions.filter(session => !session.authenticated);
    assert.ok(guests.length <= 100);
    assert.deepEqual(saved.sessions.find(session => session.id === admin.id), admin);
    assert.ok(Buffer.byteLength(JSON.stringify(saved)) < 2 * 1024 * 1024);
  }
  assert.equal(saved.sessions.length, 101);
  assert.equal(saved.sessions.find(session => session.id === latest.cookie.split('=')[1]).expiresAt, clock + 300_000);
  const expiredCookie = latest.cookie;
  clock += 300_001;
  const cold = await browser(t, { dataDir: first.directory, stateStore, now: () => clock, base: first.base,
    adminCookie: expiredCookie, allowLocalSetup: false });
  assert.equal((await cold.request('/api/admin/accounts')).res.status, 401);
  const next = await cold.request('/api/admin/session');
  assert.equal(next.res.status, 200);
  assert.notEqual(next.cookie, expiredCookie);
  assert.equal(saved.sessions.length, 2);
  assert.deepEqual(saved.sessions.find(session => session.id === admin.id), admin);
});

test('local guest sessions expire after five minutes and a fresh bootstrap still succeeds', async t => {
  let clock = 1_800_000_000_000;
  const b = await browser(t, { now: () => clock });
  const guest = await b.request('/api/admin/session');
  assert.match(guest.res.headers.get('set-cookie'), /Max-Age=300$/);
  clock += 300_001;
  assert.equal((await b.request('/api/admin/setup', { password: PASSWORD })).res.status, 403);
  const next = await b.request('/api/admin/session');
  assert.equal(next.res.status, 200);
  assert.notEqual(next.cookie, guest.cookie);
  assert.equal((await b.request('/api/admin/setup', { password: PASSWORD })).res.status, 200);
});

test('shared admin login attempts remain rate limited across cold instances and separate trusted client addresses', async t => {
  const stateStore = sharedAdminStateStore(), getClientAddress = () => '198.51.100.1';
  const first = await browser(t, { stateStore, getClientAddress });
  await first.request('/api/admin/session');
  await first.request('/api/admin/setup', { password: PASSWORD });
  await first.request('/api/admin/logout', {});
  await first.request('/api/admin/session');
  const guest = first.adminSession();
  for (let i = 0; i < 5; i++) {
    const cold = await browser(t, { stateStore, getClientAddress, ...guest });
    assert.equal((await cold.request('/api/admin/login', { password: 'wrong-password' })).res.status, 401);
  }
  const blocked = await browser(t, { stateStore, getClientAddress, ...guest });
  assert.equal((await blocked.request('/api/admin/login', { password: PASSWORD })).res.status, 429);
  const other = await browser(t, { stateStore, getClientAddress: () => '198.51.100.2', ...guest });
  assert.equal((await other.request('/api/admin/login', { password: PASSWORD })).res.status, 200);
});

test('shared storage failure never returns a success response or newly issued admin cookie', async t => {
  const underlying = sharedAdminStateStore();
  const failing = await browser(t, { stateStore: { open: underlying.open, async finish() { throw new Error('private database detail'); } } });
  const result = await failing.request('/api/admin/session');
  assert.equal(result.res.status, 503);
  assert.equal(result.data.error.code, 'ADMIN_STATE_STORE_UNAVAILABLE');
  assert.equal(result.res.headers.get('set-cookie'), null);
  assert.doesNotMatch(JSON.stringify(result.data), /private database|csrfToken/);
});

test('admin content requires authentication and CSRF; enabled public content survives a restart', async t => {
  const b = await browser(t);
  assert.deepEqual((await b.request('/api/creative-content')).data, { captions: [], frames: [] });
  await b.request('/api/admin/session');
  await b.request('/api/admin/setup', { password: PASSWORD });
  assert.equal((await b.request('/api/admin/content', content(), { method: 'PUT', headers: { 'x-csrf-token': '0'.repeat(64) } })).res.status, 403);
  assert.equal((await b.request('/api/admin/content', content(), { method: 'PUT', headers: { origin: '' } })).res.status, 403);
  const saved = await b.request('/api/admin/content', content(), { method: 'PUT' });
  assert.equal(saved.res.status, 200);
  assert.equal(saved.data.captions.length, 2);
  const visible = await b.request('/api/creative-content');
  assert.equal(visible.data.captions.length, 1);
  assert.equal(visible.data.frames[0].layout, 'strip');
  assert.equal((await b.request('/api/admin/logout', {})).res.status, 200);
  assert.equal((await b.request('/api/admin/content')).res.status, 401);
  const restarted = await browser(t, { dataDir: b.directory });
  const guest = await restarted.request('/api/admin/session');
  assert.equal(guest.data.configured, true);
  assert.equal(guest.data.authenticated, false);
  assert.equal((await restarted.request('/api/creative-content')).data.captions[0].text, 'Hôm nay trời đẹp ☀️');
  assert.equal((await restarted.request('/api/admin/login', { password: 'incorrect-password' })).res.status, 401);
  assert.equal((await restarted.request('/api/admin/login', { password: PASSWORD })).data.authenticated, true);
});

test('accounts persist only whitelisted public fields and expose active session counts', async t => {
  let clock = 100_000;
  const b = await browser(t, { now: () => clock });
  await b.admin.recordLogin({ id: 'owner', name: 'A', email: 'owner@example.com', idToken: 'private-id-token', refreshToken: 'private-refresh-token', password: 'locket-password' });
  clock += 1000;
  await b.admin.recordLogin({ id: 'owner', name: 'Updated' });
  const accounts = b.admin.listAccounts([{ id: 'owner', createdAt: clock, expiresAt: clock + 5000 }, { id: 'owner', createdAt: 1, expiresAt: 50 }]);
  assert.equal(accounts.length, 1);
  assert.equal(accounts[0].loginCount, 2);
  assert.equal(accounts[0].activeSessions, 1);
  assert.equal(accounts[0].firstLogin, 100_000);
  assert.equal(accounts[0].lastLogin, 101_000);
  assert.doesNotMatch(await readFile(join(b.directory, 'admin.json'), 'utf8'), /private-id-token|private-refresh-token|locket-password|idToken|refreshToken|password/);
  const reloaded = await createAdminService({ dataDir: b.directory, now: () => clock });
  assert.equal(reloaded.listAccounts()[0].loginCount, 2);
  await b.request('/api/admin/session'); await b.request('/api/admin/setup', { password: PASSWORD });
  assert.equal((await b.request('/api/admin/accounts')).data.accounts[0].name, 'Updated');
});

test('caption/frame validation rejects executable markup, assets, invalid styles and duplicate ids', () => {
  const invalid = change => { const candidate = content(); change(candidate); assert.throws(() => validateCreativeContent(candidate), error => error.code === 'INVALID_CONTENT'); };
  invalid(value => { value.captions[0].text = '<img src=x onerror=alert(1)>'; });
  invalid(value => { value.frames[0].background = 'url(javascript:alert(1))'; });
  invalid(value => { value.frames[0].border = '#fff'; });
  invalid(value => { value.frames[0].layout = 'script'; });
  invalid(value => { value.frames[0].decoration = 'script'; });
  invalid(value => { value.captions[0].style = 'custom-html'; });
  invalid(value => { value.captions[0].enabled = 'false'; });
  invalid(value => { value.captions[0].text = 'x'.repeat(141); });
  invalid(value => { value.frames[0].asset = 'https://elsewhere.example/script.svg'; });
  invalid(value => { value.captions[1].id = value.captions[0].id; });
  invalid(value => { value.frames = Array(101).fill(value.frames[0]); });
  assert.equal(validateCreativeContent(content()).captions[0].text, 'Hôm nay trời đẹp ☀️');
});

test('frame decorations use a bounded enum and preserve legacy records', () => {
  assert.equal(validateCreativeContent(content()).frames[0].decoration, 'none');
  for (const decoration of ['none', 'sparkle', 'hearts', 'daisy', 'checker', 'film']) {
    const candidate = content(); candidate.frames[0].decoration = decoration;
    assert.equal(validateCreativeContent(candidate).frames[0].decoration, decoration);
  }
});

test('admin login rate limit and TTL are independent from Locket sessions', async t => {
  let clock = 1_000_000;
  const b = await browser(t, { now: () => clock });
  await b.request('/api/admin/session'); await b.request('/api/admin/setup', { password: PASSWORD }); await b.request('/api/admin/logout', {});
  await b.request('/api/admin/session');
  for (let attempt = 0; attempt < 5; attempt++) assert.equal((await b.request('/api/admin/login', { password: 'wrong-password' })).res.status, 401);
  assert.equal((await b.request('/api/admin/login', { password: PASSWORD })).res.status, 429);
  clock += 60_001;
  assert.equal((await b.request('/api/admin/login', { password: PASSWORD })).res.status, 200);
  clock += 29 * 24 * 60 * 60 * 1000;
  const active = await b.request('/api/admin/session');
  assert.equal(active.data.authenticated, true);
  assert.match(active.res.headers.get('set-cookie'), /Max-Age=2592000/);
  clock += 30 * 24 * 60 * 60 * 1000 + 1;
  assert.equal((await b.request('/api/admin/accounts')).res.status, 401);
});

test('account callbacks are sanitized and revocation receives the requested account uid', async t => {
  const calls = [];
  const b = await browser(t, { context: {
    getAccounts: () => [{ id: 'friend-1', name: 'Friend', activeSessions: 2, refreshToken: 'never-expose' }],
    revokeSession: id => { calls.push(id); return 2; },
  } });
  await b.request('/api/admin/session'); await b.request('/api/admin/setup', { password: PASSWORD });
  const accounts = await b.request('/api/admin/accounts');
  assert.equal(accounts.data.accounts[0].activeSessions, 2);
  assert.doesNotMatch(JSON.stringify(accounts.data), /never-expose|refreshToken/);
  assert.equal((await b.request('/api/admin/accounts/friend-1/revoke', {})).data.revoked, 2);
  assert.deepEqual(calls, ['friend-1']);
});

test('the Admin pill caption saves its emoji and gradient and survives a service restart', async t => {
  const b = await browser(t);
  await b.request('/api/admin/session');
  await b.request('/api/admin/setup', { password: PASSWORD });
  const payload = { captions: [{ id: 'self-love', name: 'Yêu bản thân', text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', style: 'pill', enabled: true }], frames: [] };
  const saved = await b.request('/api/admin/content', payload, { method: 'PUT' });
  assert.equal(saved.res.status, 200);
  const expected = { id: 'self-love', name: 'Yêu bản thân', text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', style: 'pill',
    backgroundStart: '#ff758c', backgroundEnd: '#ff7eb3', textColor: '#ffffff', category: 'custom', featured: false, enabled: true };
  assert.deepEqual(saved.data.captions, [expected]);
  assert.deepEqual((await b.request('/api/creative-content')).data.captions, [expected]);
  const cold = await browser(t, { dataDir: b.directory });
  assert.deepEqual((await cold.request('/api/creative-content')).data.captions, [expected]);
});
