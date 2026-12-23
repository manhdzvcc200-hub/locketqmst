import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.mjs';
import { createVercelHandler } from '../api/index.mjs';
import { membershipFeatures } from '../src/membership.mjs';

const ORIGIN = 'https://locketqmst.vercel.app';
const OWNER = 'paddhELa48PH5GKzU4CWTVC79ox1';
const NOW = Date.parse('2026-12-11T16:00:00.000Z');
const CSRF = 'f'.repeat(64);
const PRIVATE = 'never-return-private-provider-token';

function fixture(options = {}) {
  const ids = { owner: '1'.repeat(64), member: '2'.repeat(64), secondAdmin: '3'.repeat(64), forged: '4'.repeat(64), missingUid: '5'.repeat(64), guest: '6'.repeat(64) };
  const records = new Map();
  for (const [name, localId] of [['owner', OWNER], ['member', 'ordinary-user'], ['secondAdmin', 'second-admin'], ['forged', 'ordinary-user'], ['missingUid', undefined]]) {
    records.set(ids[name], {
      id: ids[name], csrfToken: CSRF, createdAt: NOW, lastActive: NOW, expiresAt: NOW + 86_400_000,
      auth: { ...(localId === undefined ? {} : { localId }), idToken: PRIVATE, refreshToken: PRIVATE,
        expiresAt: NOW + 3_600_000,
        profile: { uid: name === 'forged' || name === 'missingUid' ? OWNER : localId, name: 'Tên công khai', username: name } },
    });
  }
  records.set(ids.guest, { id: ids.guest, csrfToken: CSRF, createdAt: NOW, lastActive: NOW, expiresAt: NOW + 86_400_000 });
  const sessionCalls = [];
  const sessionStore = {
    async open(id) { sessionCalls.push(['open', id]); const record = records.get(id); return record ? { record } : null; },
    async create(record) { records.set(record.id, record); return { record }; },
    async finish(handle) { sessionCalls.push(['finish', handle.record.id]); },
    async remove(handle) { records.delete(handle.record.id); },
    async rotate(handle, next) { records.delete(handle.record.id); records.set(next.id, next); },
    async list() { return [...records.values()]; },
    async revoke(uid) { let count = 0; for (const [id, record] of records) if (record.auth?.localId === uid) { records.delete(id); count++; } return count; },
  };
  let adapterCalls = 0;
  const adapter = {
    async profile(auth) { adapterCalls++; return auth.profile; },
    async friends() { adapterCalls++; return { friends: [] }; },
    async feed() { adapterCalls++; return { moments: [], hasMore: false }; },
    async refresh(auth) { adapterCalls++; return auth; },
  };
  const app = createApp({ adapter, publicOrigin: ORIGIN, now: () => NOW, sessionStore, ...options,
    ...(options.adapter ? { adapter: { ...adapter, ...options.adapter } } : {}) });
  async function request(path, { as = 'owner', method = 'GET', body, headers = {}, viaVercel = false } = {}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.url = path;
    req.method = method;
    req.headers = { host: new URL(ORIGIN).host, cookie: `luma_session=${ids[as]}`,
      ...(method === 'GET' || method === 'HEAD' ? {} : { origin: ORIGIN, 'x-csrf-token': CSRF }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers };
    req.socket = { remoteAddress: '203.0.113.5', encrypted: true };
    const res = { statusCode: 200, headers: {}, headersSent: false,
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.statusCode = status; this.headersSent = true; for (const [key, value] of Object.entries(values)) this.setHeader(key, value); },
      end(value = '') { this.body = String(value); this.headersSent = true; },
    };
    await (viaVercel ? createVercelHandler(app) : app.listeners('request')[0])(req, res);
    return { status: res.statusCode, headers: res.headers, body: res.body,
      data: res.headers['content-type']?.startsWith('application/json') ? JSON.parse(res.body) : undefined };
  }
  return { request, records, sessionCalls, adapterCalls: () => adapterCalls };
}

const PRIVATE_PAGES = ['/admin', '/admin/', '/admin.html', '/admin/users', '/admin-login.html', '/api/admin/page'];
const LOGIN_PAGES = ['/admin/login', '/api/admin/login-page'];
const PRIVATE_APIS = ['/api/admin/overview', '/api/admin/users', '/api/admin/gift-codes', '/api/admin/banner', '/api/admin/session', '/api/admin/setup', '/api/admin/login', '/api/admin/accounts', '/api/admin/content', '/api/admin/nonexistent'];

test('private admin aliases redirect guests and ordinary members to the login screen', async () => {
  const { request, sessionCalls } = fixture({ adminUids: OWNER });
  for (const path of PRIVATE_PAGES) for (const as of ['guest', 'member', 'forged', 'missingUid']) {
    const result = await request(path, { as });
    assert.equal(result.status, 302, `${as}: ${path}`);
    assert.equal(result.headers.location, '/admin/login', `${as}: ${path}`);
    assert.doesNotMatch(result.body, /admin-shell|gift-code|SUPABASE|never-return-private/);
    assert.match(result.headers['cache-control'], /(?:^|,\s*)no-store(?:,|$)/);
  }
  assert.equal(sessionCalls.filter(([kind]) => kind === 'open').length,
    sessionCalls.filter(([kind]) => kind === 'finish').length, 'redirects release shared-session leases');
});

test('external admin links open the public entry screen without replacing a Strict session', async () => {
  const { request, sessionCalls } = fixture({ adminUids: OWNER });
  const headers = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  for (const path of ['/admin', '/api/admin/page']) {
    const result = await request(path, { headers });
    assert.equal(result.status, 302);
    assert.equal(result.headers.location, '/admin/login');
  }
  for (const path of LOGIN_PAGES) {
    const result = await request(path, { headers });
    assert.equal(result.status, 200);
    assert.match(result.body, /id="admin-access-form"/);
    assert.doesNotMatch(result.body, /admin-dashboard/);
    assert.equal(result.headers['set-cookie'], undefined);
  }
  assert.equal((await request('/api/session', { headers })).status, 403);
  assert.equal((await request('/api/admin/overview', { headers })).status, 403);
  assert.equal((await request('/admin', { headers: { ...headers, 'sec-fetch-dest': 'iframe' } })).status, 403);
  assert.equal(sessionCalls.length, 0);
});

test('only login HTML is public, with no cache or authenticated dashboard data', async () => {
  const { request, sessionCalls } = fixture({ adminUids: OWNER });
  for (const path of LOGIN_PAGES) for (const as of ['guest', 'member', 'forged', 'missingUid']) {
    for (const method of ['GET', 'HEAD']) {
      const result = await request(path, { as, method });
      assert.equal(result.status, 200, method + ' ' + path);
      assert.match(result.headers['content-type'], /^text\/html/);
      assert.equal(result.headers['cache-control'], 'private, no-store');
      if (method === 'HEAD') assert.equal(result.body, '');
      else {
        assert.match(result.body, /id="admin-access-form"/);
        assert.match(result.body, /data-admin-available="true"/);
        assert.doesNotMatch(result.body, /admin-dashboard|admin-user-list|stat-members|admin-gift-form|never-return-private/);
      }
    }
  }
  assert.equal(sessionCalls.filter(([kind]) => kind === 'open').length,
    sessionCalls.filter(([kind]) => kind === 'finish').length, 'login pages release shared-session leases');
});

test('admin APIs reject unauthenticated and unauthorized callers before routing any endpoint', async () => {
  const { request } = fixture({ adminUids: OWNER });
  for (const path of PRIVATE_APIS) for (const [as, status] of [['guest', 403], ['member', 403], ['forged', 403], ['missingUid', 403]]) {
    const result = await request(path, { as });
    assert.equal(result.status, status, `${as}: ${path}`);
    assert.doesNotMatch(result.body, /never-return-private|service_role|sb_secret|credentials/);
  }
});

test('forged UID headers, query parameters, and legacy admin cookies do not confer admin access', async () => {
  const { request } = fixture({ adminUids: OWNER });
  for (const path of ['/admin', '/api/admin/overview']) {
    const result = await request(`${path}?uid=${OWNER}&userId=${OWNER}&admin=true`, {
      as: 'member', headers: { 'x-locket-uid': OWNER, 'x-admin-uid': OWNER,
        cookie: `luma_session=${'2'.repeat(64)}; luma_admin=${'a'.repeat(64)}; luma_admin_v2=${'b'.repeat(64)}` },
    });
    assert.equal(result.status, path === '/admin' ? 302 : 403);
  }
});

test('only trusted localId grants the allowlisted owner access to server-rendered admin HTML', async () => {
  const { request } = fixture({ adminUids: OWNER });
  for (const path of [...PRIVATE_PAGES, ...LOGIN_PAGES]) {
    const result = await request(path);
    assert.equal(result.status, 200, path);
    assert.match(result.headers['content-type'], /^text\/html/);
    assert.match(result.body, /<!doctype html>/i);
    assert.match(result.body, /id="admin-dashboard"/);
    assert.match(result.body, /id="stat-members"/);
    assert.doesNotMatch(result.body, /id="admin-access-form"/);
    assert.doesNotMatch(result.body, /never-return-private|sb_secret|service_role|SUPABASE_SERVICE_ROLE_KEY/);
    assert.match(result.headers['cache-control'], /(?:^|,\s*)no-store(?:,|$)/);
  }
  const head = await request('/admin', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
});

test('an omitted admin allowlist denies the owner as well as ordinary members', async () => {
  const { request } = fixture({ adminUids: undefined });
  assert.equal((await request('/admin')).status, 302);
  assert.equal((await request('/admin', { as: 'member' })).status, 302);
});

test('an empty admin allowlist disables sign-in and denies every account', async () => {
  const { request } = fixture({ adminUids: '' });
  assert.equal((await request('/admin')).status, 302);
  assert.equal((await request('/api/admin/overview')).status, 403);
  for (const path of LOGIN_PAGES) {
    const result = await request(path, { as: 'guest' });
    assert.equal(result.status, 200);
    assert.match(result.body, /data-admin-available="false"/);
    assert.match(result.body, /id="admin-unconfigured" class="admin-error">/);
    assert.doesNotMatch(result.body, /admin-dashboard|admin-user-list|stat-members/);
  }
});

test('the allowlist parses multiple exact UIDs and does not use substring matches', async () => {
  const { request } = fixture({ adminUids: ` ${OWNER}, second-admin ` });
  assert.equal((await request('/admin', { as: 'owner' })).status, 200);
  assert.equal((await request('/admin', { as: 'secondAdmin' })).status, 200);
  const partial = fixture({ adminUids: `prefix-${OWNER}-suffix, ordinary-user-extended` });
  assert.equal((await partial.request('/admin', { as: 'owner' })).status, 302);
  assert.equal((await partial.request('/admin', { as: 'member' })).status, 302);
});

test('legacy password setup and login stay disabled for an allowlisted Locket administrator', async () => {
  const { request } = fixture({ adminUids: OWNER });
  for (const path of ['/api/admin/setup', '/api/admin/login']) {
    const result = await request(path, { method: 'POST', body: { password: 'private-admin-password' } });
    assert.ok([404, 405, 410].includes(result.status), `${path} returned ${result.status}`);
    assert.doesNotMatch(result.body, /private-admin-password|never-return-private/);
  }
});

function fakeAdminStore() {
  const calls = [];
  const members = new Map([OWNER, 'ordinary-user', 'second-admin'].map(uid => [uid, {
    uid, displayName: `Tên ${uid}`, username: uid, avatar: '', isGold: false, goldExpiresAt: null,
    tier: 'free', tierExpiresAt: null, isBlocked: false, createdAt: new Date(NOW).toISOString(), successfulUploads: 0,
  }]));
  const effective = row => {
    if (!row) return null;
    const active = !row.isBlocked && (row.tierExpiresAt === null || Date.parse(row.tierExpiresAt) > NOW);
    return { ...row, tier: active ? row.tier : 'free', tierExpiresAt: row.tierExpiresAt,
      isGold: row.isGold === true && !row.isBlocked && (row.goldExpiresAt === null || Date.parse(row.goldExpiresAt) > NOW) };
  };
  const codes = [];
  let banner = { enabled: false, message: '' };
  const store = {
    async upsertMember(value) { calls.push(['upsertMember', structuredClone(value)]); const old = members.get(value.uid) || {}; const row = { ...old, ...value }; members.set(value.uid, row); return row; },
    async getMember(uid) { calls.push(['getMember', uid]); return effective(members.get(uid)); },
    async overview() { return { stats: { members: members.size, goldMembers: [...members.values()].filter(p => effective(p).isGold).length, activeGiftCodes: codes.length, successfulUploads: 7 }, banner }; },
    async listMembers(options) { calls.push(['listMembers', options]); return { users: [...members.values()].map(effective), total: members.size, page: options.page, pageSize: options.pageSize }; },
    async setGold(uid, value) { calls.push(['setGold', uid, value]); const row = members.get(uid); row.isGold = value.enabled; row.goldExpiresAt = value.enabled && value.plan !== 'lifetime' ? new Date(NOW + (value.plan === '1y' ? 365 : 30) * 86_400_000).toISOString() : null; return row; },
    async setTier(uid, value) {
      calls.push(['setTier', uid, structuredClone(value)]);
      const row = members.get(uid);
      row.tier = value.tier;
      row.tierExpiresAt = value.tier === 'free' || value.durationType === 'forever' ? null
        : value.durationType === 'custom' ? new Date(Date.parse(value.customDate + 'T23:59:59.999+07:00')).toISOString()
        : new Date(NOW + (value.durationType === '1year' ? 365 : 30) * 86_400_000).toISOString();
      row.isGold = value.tier !== 'free'; row.goldExpiresAt = row.tierExpiresAt;
      return effective(row);
    },
    async setBlocked(uid, blocked) { calls.push(['setBlocked', uid, blocked]); const row = members.get(uid); row.isBlocked = blocked; return row; },
    async listGiftCodes() { return codes; },
    async createGiftCode(value) { calls.push(['createGiftCode', structuredClone(value)]); const code = { id: `gift-${codes.length + 1}`, ...value, enabled: true, usedCount: 0, createdAt: new Date(NOW).toISOString() }; codes.push(code); return code; },
    async setGiftCodeEnabled(id, enabled) { const code = codes.find(value => value.id === id); code.enabled = enabled; return code; },
    async getBanner() { return banner; },
    async setBanner(value) { calls.push(['setBanner', value]); banner = value; return value; },
    async redeem(uid, code) { calls.push(['redeem', uid, code]); const row = members.get(uid); row.isGold = true; row.goldExpiresAt = null; return row; },
    async recordUpload(uid, eventId) { calls.push(['recordUpload', uid, eventId]); return true; },
    async listBadgeProfiles(ids) { calls.push(['listBadgeProfiles', ids]); return ids.map(user_id => ({ user_id, show_gold_badge: effective(members.get(user_id))?.isGold || false, is_gold: effective(members.get(user_id))?.isGold || false, gold_expires_at: members.get(user_id)?.goldExpiresAt || null, tier: effective(members.get(user_id))?.tier || 'free', tier_expires_at: members.get(user_id)?.tierExpiresAt || null })); },
  };
  return { store, calls, members, codes };
}

test('authenticated admin reads use the server store and search strips @ without accepting unbounded pages', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store, adapter: { checkAuthConfiguration: async () => ({ state: 'blocked', code: 'AUTH_SERVICE_DENIED', loginVerified: false, message: 'Kết nối đăng nhập bị từ chối.' }) } });
  const overview = await request('/api/admin/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.stats.members, 3);
  assert.equal(overview.data.stats.successfulUploads, 7);
  assert.equal(overview.data.health.login.state, 'blocked');
  assert.equal(overview.data.health.login.loginVerified, false);
  assert.equal((await request('/api/admin/gift-codes')).status, 200);
  const users = await request('/api/admin/users?q=%40qmau&page=2');
  assert.equal(users.status, 200);
  assert.deepEqual(calls.find(([method]) => method === 'listMembers')[1], { query: 'qmau', page: 2, pageSize: 20 });
  for (const page of ['0', '-1', '1.5', 'Infinity', '1000000']) {
    assert.equal((await request(`/api/admin/users?page=${page}`)).status, 400, page);
  }
  assert.equal((await request(`/api/admin/users?q=${'x'.repeat(121)}`)).status, 400);
  assert.doesNotMatch(overview.body + users.body, /never-return-private|service_role|SUPABASE_SERVICE_ROLE_KEY/);
});

test('Gold guide and stylesheet work at the original public URLs', async () => {
  const { request } = fixture();
  const page = await request('/diamond.html');
  const style = await request('/diamond-guide.css');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.body, /<title>[^<]*Gold/);
  assert.match(page.body, /đăng nhập/i);
  assert.equal(style.status, 200);
  assert.match(style.headers['content-type'], /text\/css/);
});

test('every admin mutation requires exact Origin and a session-bound CSRF token before writing', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const writes = [
    ['/api/admin/users/ordinary-user', { isGold: true, plan: '30d' }],
    ['/api/admin/users/ordinary-user', { isBlocked: true }],
    ['/api/admin/gift-codes', { maxUses: 10, plan: '1y' }],
    ['/api/admin/banner', { enabled: true, message: 'Thông báo thử' }],
  ];
  const attacks = [{ origin: undefined }, { origin: 'https://evil.example' }, { origin: 'http://locketqmst.vercel.app' },
    { 'x-csrf-token': undefined }, { 'x-csrf-token': 'a'.repeat(64) }, { 'x-csrf-token': 'short' }];
  for (const [path, body] of writes) for (const headers of attacks) {
    const result = await request(path, { method: 'POST', body, headers });
    assert.equal(result.status, 403, `${path}: ${JSON.stringify(headers)}`);
    assert.match(result.data.error.code, /^(ORIGIN|CSRF)_REJECTED$/);
  }
  assert.equal(calls.filter(([name]) => ['setGold', 'setBlocked', 'createGiftCode', 'setBanner'].includes(name)).length, 0);
});

test('Gold grants are validated, server-bound, and support the three plan durations', async () => {
  const { store, calls, members } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  for (const plan of ['30d', '1y', 'lifetime']) {
    const result = await request('/api/admin/users/ordinary-user', { method: 'POST', body: { isGold: true, plan } });
    assert.equal(result.status, 200, plan);
    assert.equal(members.get('ordinary-user').isGold, true);
    const grant = calls.filter(([name]) => name === 'setGold').at(-1);
    assert.deepEqual(grant, ['setGold', 'ordinary-user', { enabled: true, plan }]);
  }
  const before = calls.filter(([name]) => name === 'setGold').length;
  for (const body of [{ isGold: true }, { isGold: 'true', plan: '30d' }, { isGold: true, plan: '999d' },
    { isGold: true, plan: '30d', uid: OWNER }, { isGold: true, plan: '30d', isBlocked: true }]) {
    assert.equal((await request('/api/admin/users/ordinary-user', { method: 'POST', body })).status, 400);
  }
  assert.equal(calls.filter(([name]) => name === 'setGold').length, before);
  assert.equal((await request('/api/admin/users/ordinary-user', { method: 'POST', body: { isGold: false } })).status, 200);
  assert.equal(members.get('ordinary-user').isGold, false);
});

test('Gold gift codes use the server generated Gold prefix and reject unsupported tiers', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const result = await request('/api/admin/gift-codes', { method: 'POST', body: { tier: 'gold', maxUses: 3, plan: '30d', expiresAt: null } });
  assert.equal(result.status, 201); assert.equal(result.data.code.tier, 'gold');
  assert.match(result.data.code.code, /^QMST-GOLD-[A-F0-9]{20}$/);
  assert.equal(calls.find(call => call[0] === 'createGiftCode')[1].tier, 'gold');
  for (const tier of ['admin', 'free', 'DIAMOND', 'diamond', null]) {
    assert.equal((await request('/api/admin/gift-codes', { method: 'POST', body: { tier, maxUses: 1, plan: '30d' } })).status, 400);
  }
});

test('missing membership schema leaves existing feed and session usable but the admin APIs unavailable', async () => {
  const missing = () => { throw Object.assign(new Error('schema missing'), { status: 503, code: 'ADMIN_SCHEMA_MISSING' }); };
  const adminStore = { getMember: missing, upsertMember: missing, overview: missing };
  const { request } = fixture({ adminUids: OWNER, adminStore });
  assert.equal((await request('/api/feed', { as: 'member' })).status, 200);
  assert.equal((await request('/api/session', { as: 'member' })).status, 200);
  const result = await request('/api/admin/overview');
  assert.equal(result.status, 503); assert.equal(result.data.error.code, 'ADMIN_SCHEMA_MISSING');
});

test('gift codes are generated on the server, unique, and validated before database writes', async () => {
  const { store, codes, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  for (let i = 0; i < 6; i++) {
    const result = await request('/api/admin/gift-codes', { method: 'POST', body: { maxUses: 12, plan: '1y', expiresAt: '2027-01-01T00:00:00.000Z' } });
    assert.equal(result.status, 201);
  }
  assert.equal(new Set(codes.map(value => value.code)).size, 6);
  for (const value of codes) {
    assert.match(value.code, /^QMST-GOLD-[A-Z0-9]{16,32}$/);
    assert.equal(value.maxUses, 12);
    assert.equal(value.plan, '1y');
    assert.equal(value.expiresAt, '2027-01-01T00:00:00.000Z');
  }
  for (const body of [{ maxUses: 0, plan: '30d' }, { maxUses: 1.5, plan: '30d' }, { maxUses: 100001, plan: '30d' },
    { maxUses: 1, plan: 'invalid' }, { maxUses: 1, plan: '30d', expiresAt: '2020-01-01' },
    { maxUses: 1, plan: '30d', expiresAt: 'invalid' }, { maxUses: 1, plan: '30d', code: 'QMST-GOLD-ATTACKER' }]) {
    assert.equal((await request('/api/admin/gift-codes', { method: 'POST', body })).status, 400);
  }
  assert.equal(calls.filter(([name]) => name === 'createGiftCode').length, 6);
});

test('redeeming a gift code binds entitlement to the authenticated localId and rejects injected identities', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const result = await request('/api/gold/redeem', { as: 'member', method: 'POST', body: { code: 'QMST-GOLD-0123456789ABCDEF' } });
  assert.equal(result.status, 200);
  assert.deepEqual(calls.filter(([name]) => name === 'redeem'), [['redeem', 'ordinary-user', 'QMST-GOLD-0123456789ABCDEF']]);
  for (const extra of [{ uid: OWNER }, { userId: OWNER }, { isGold: true }, { plan: 'lifetime' }]) {
    const rejected = await request('/api/gold/redeem', { as: 'member', method: 'POST', body: { code: 'QMST-GOLD-0123456789ABCDEF', ...extra } });
    assert.equal(rejected.status, 400);
  }
  assert.equal((await request('/api/gold/redeem', { as: 'guest', method: 'POST', body: { code: 'QMST-GOLD-0123456789ABCDEF' } })).status, 401);
  assert.equal(calls.filter(([name]) => name === 'redeem').length, 1);
  assert.equal((await request('/api/gold', { as: 'member' })).status, 200);
  assert.equal((await request('/api/gold', { as: 'guest' })).status, 401);
});

test('banner mutations validate one line and the public endpoint discloses only banner content', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const published = await request('/api/admin/banner', { method: 'POST', body: { enabled: true, message: '  Chào mừng thành viên mới!  ' } });
  assert.equal(published.status, 200);
  const banner = await request('/api/system-banner', { as: 'guest' });
  assert.equal(banner.status, 200);
  assert.equal(banner.data.message, 'Chào mừng thành viên mới!');
  assert.equal(banner.data.enabled, true);
  assert.deepEqual(Object.keys(banner.data).sort(), ['enabled', 'message']);
  for (const body of [{ enabled: true, message: '' }, { enabled: true, message: 'a\nb' },
    { enabled: true, message: 'a'.repeat(281) }, { enabled: 'true', message: 'x' }, { enabled: true, message: 'x', role: 'admin' }]) {
    assert.equal((await request('/api/admin/banner', { method: 'POST', body })).status, 400);
  }
  assert.equal(calls.filter(([name]) => name === 'setBanner').length, 1);
  assert.equal((await request('/api/admin/banner', { method: 'POST', body: { enabled: false, message: '' } })).status, 200);
  assert.equal((await request('/api/system-banner', { as: 'guest' })).data.enabled, false);
});

test('blocking takes effect in existing sessions and protects every allowlisted administrator from a ban', async () => {
  const { store, calls } = fakeAdminStore();
  const { request, adapterCalls } = fixture({ adminUids: `${OWNER},second-admin`, adminStore: store });
  assert.equal((await request('/api/feed', { as: 'member' })).status, 200);
  const before = adapterCalls();
  const blocked = await request('/api/admin/users/ordinary-user', { method: 'POST', body: { isBlocked: true } });
  assert.equal(blocked.status, 200);
  for (const path of ['/api/feed', '/api/friends', '/api/profile', '/api/gold', '/api/profile-preferences', '/api/user-profiles?ids=ordinary-user', '/api/session']) {
    assert.equal((await request(path, { as: 'member' })).status, 403, path);
  }
  const session = await request('/api/session', { as: 'member' });
  assert.equal(session.data.csrfToken, CSRF, 'the blocked session can sign out');
  assert.equal(session.data.user, undefined);
  assert.equal(adapterCalls(), before, 'blocked requests never reach the Locket adapter');
  for (const uid of [OWNER, 'second-admin']) {
    const result = await request(`/api/admin/users/${uid}`, { method: 'POST', body: { isBlocked: true } });
    assert.equal(result.status, 409);
  }
  assert.deepEqual(calls.filter(([name]) => name === 'setBlocked'), [['setBlocked', 'ordinary-user', true]]);
  const logout = await request('/api/logout', { as: 'member', method: 'POST', body: {} });
  assert.equal(logout.status, 200);
  assert.equal(logout.data.authenticated, false);
});

test('ordinary profile preferences cannot mint Gold or restore a revoked or expired badge', async () => {
  const { store, members } = fakeAdminStore();
  const writes = [];
  const profileStore = {
    async list(ids) { return ids.map(user_id => ({ user_id, show_gold_badge: true })); },
    async upsert(value) { writes.push(value); return { user_id: value.user_id, show_gold_badge: value.show_gold_badge }; },
  };
  const { request } = fixture({ adminUids: OWNER, adminStore: store, profileStore });
  const member = members.get('ordinary-user');
  for (const body of [{ show_gold_badge: true, is_gold: true }, { show_gold_badge: true, role: 'admin' },
    { show_gold_badge: true, gold_expires_at: null }, { show_gold_badge: true, user_id: OWNER }]) {
    assert.equal((await request('/api/profile-preferences', { as: 'member', method: 'POST', body })).status, 400);
  }
  assert.equal((await request('/api/profile-preferences', { as: 'member', method: 'POST', body: { show_gold_badge: true } })).status, 403);
  assert.equal(writes.length, 0);
  assert.equal((await request('/api/profile-preferences', { as: 'member' })).data.show_gold_badge, false);
  member.isGold = true; member.goldExpiresAt = '2020-01-01T00:00:00.000Z';
  assert.equal((await request('/api/profile-preferences', { as: 'member', method: 'POST', body: { show_gold_badge: true } })).status, 403);
  member.goldExpiresAt = null;
  assert.equal((await request('/api/profile-preferences', { as: 'member', method: 'POST', body: { show_gold_badge: true } })).status, 200);
  assert.equal(writes.length, 1);
  member.isGold = false;
  const publicBadges = await request('/api/user-profiles?ids=ordinary-user', { as: 'owner' });
  assert.equal(publicBadges.status, 200);
  assert.equal(publicBadges.data.profiles[0].show_gold_badge, false);
  assert.equal((await request('/api/profile-preferences', { as: 'member', method: 'POST', body: { show_gold_badge: false } })).status, 200);
});

test('missing or unavailable admin storage fails closed and never exposes database/provider details', async () => {
  const missing = fixture({ adminUids: OWNER, adminStore: undefined });
  for (const [path, options] of [
    ['/api/admin/overview', {}],
    ['/api/admin/users/ordinary-user', { method: 'POST', body: { isGold: true, plan: 'lifetime' } }],
    ['/api/admin/gift-codes', { method: 'POST', body: { maxUses: 1, plan: '30d' } }],
    ['/api/gold/redeem', { as: 'member', method: 'POST', body: { code: 'QMST-GOLD-0123456789ABCDEF' } }],
  ]) {
    const result = await missing.request(path, options);
    assert.equal(result.status, 503, path);
    assert.equal(result.data.error.code, 'ADMIN_STORE_UNAVAILABLE');
  }
  const { store } = fakeAdminStore();
  store.getMember = async () => { throw Object.assign(new Error(`postgres://private-role:private-database-password@db.invalid ${PRIVATE}`), { code: 'ADMIN_STORE_UNAVAILABLE', status: 503 }); };
  const failing = fixture({ adminUids: OWNER, adminStore: store });
  for (const path of ['/api/admin/overview', '/api/gold', '/api/feed']) {
    const result = await failing.request(path);
    assert.equal(result.status, 503, path);
    assert.doesNotMatch(result.body, /postgres|private-role|private-database-password|never-return-private|db\.invalid/);
    assert.equal(failing.adapterCalls(), 0);
  }
});


test('only confirmed successful photo publishes increment server statistics, with no client-controlled UID', async () => {
  const { store, calls } = fakeAdminStore();
  let publishes = 0;
  let failUpload = false;
  let failStatistics = false;
  const originalRecordUpload = store.recordUpload;
  store.recordUpload = async (...args) => {
    if (failStatistics) throw Object.assign(new Error('private-database-failure'), { code: 'ADMIN_STORE_UNAVAILABLE', status: 503 });
    return originalRecordUpload(...args);
  };
  const { request } = fixture({ adminUids: OWNER, adminStore: store, adapter: {
    async friends() { return { friends: [{ uid: 'friend1', name: 'Bạn' }] }; },
    async publishImage() {
      publishes++;
      if (failUpload) throw Object.assign(new Error('Lost upload response'), { code: 'PUBLISH_UNCONFIRMED', status: 502 });
      return { id: `confirmed-photo-${publishes}` };
    },
  } });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const payload = { image, caption: '', recipients: ['friend1'], uid: OWNER };
  assert.equal((await request('/api/publish', { as: 'member', method: 'POST', body: { ...payload, recipients: ['stranger'] } })).status, 400);
  assert.equal(publishes, 0);
  const success = await request('/api/publish', { as: 'member', method: 'POST', body: payload });
  assert.equal(success.status, 200);
  assert.equal(success.data.published, true);
  assert.deepEqual(calls.filter(([method]) => method === 'recordUpload'), [['recordUpload', 'ordinary-user', 'confirmed-photo-1']]);
  failUpload = true;
  const failed = await request('/api/publish', { as: 'member', method: 'POST', body: payload });
  assert.equal(failed.status, 502);
  assert.equal(publishes, 2, 'an uncertain provider write is never retried');
  assert.equal(calls.filter(([method]) => method === 'recordUpload').length, 1);
  failUpload = false; failStatistics = true;
  const countedLater = await request('/api/publish', { as: 'member', method: 'POST', body: payload });
  assert.equal(countedLater.status, 200, 'statistics failure must not prompt a duplicate photo upload');
  assert.equal(countedLater.data.published, true);
  assert.equal(typeof countedLater.data.statisticsWarning, 'string');
  assert.equal(publishes, 3);
  assert.doesNotMatch(countedLater.body, /private-database|never-return-private/);
});


test('Vercel Function rewrites retain the same page and API authorization gates', async () => {
  const { store } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  for (const as of ['guest', 'member', 'forged']) {
    const page = await request('/api/index?__luma_path=admin/page', { as, viaVercel: true });
    assert.equal(page.status, 302);
    assert.equal(page.headers.location, '/admin/login');
    assert.match(page.headers['cache-control'], /no-store/);
    const login = await request('/api/index?__luma_path=admin/login-page', { as, viaVercel: true });
    assert.equal(login.status, 200);
    assert.equal(login.headers['cache-control'], 'private, no-store');
    assert.match(login.body, /id="admin-access-form"/);
    assert.doesNotMatch(login.body, /admin-dashboard|admin-gift-form|admin-user-list/);
    const api = await request(`/api/index?__luma_path=admin/users&uid=${OWNER}`, { as, viaVercel: true });
    assert.equal(api.status, 403);
  }
  const owner = await request('/api/index?__luma_path=admin/page', { viaVercel: true });
  assert.equal(owner.status, 200);
  assert.match(owner.headers['content-type'], /^text\/html/);
  assert.equal((await request('/api/index?__luma_path=admin/overview', { viaVercel: true })).status, 200);
});


test('tier changes require a trusted admin session, exact Origin and CSRF before any entitlement write', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const path = '/api/admin/users/ordinary-user/tier';
  const body = { tier: 'gold', durationType: '30days', customDate: null, note: 'Đã xác nhận đăng ký' };
  for (const [as, status] of [['guest', 403], ['member', 403], ['forged', 403], ['missingUid', 403]]) {
    assert.equal((await request(path, { as, method: 'POST', body })).status, status, as);
  }
  for (const headers of [{ origin: undefined }, { origin: 'https://evil.example' }, { 'x-csrf-token': undefined }, { 'x-csrf-token': '0'.repeat(64) }]) {
    assert.equal((await request(path, { method: 'POST', body, headers })).status, 403);
  }
  assert.equal(calls.filter(([method]) => method === 'setTier').length, 0);
});

test('tier grants preserve duration and note while deriving their actor UID from the server session', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const tier = 'gold';
  for (const durationType of ['30days', '1year', 'forever', 'custom']) {
    const customDate = durationType === 'custom' ? '2027-03-31' : null;
    const body = { tier, durationType, customDate, note: 'Đã xác nhận qua QM STORE' };
    const result = await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body });
    assert.equal(result.status, 200, `${tier} ${durationType}`);
    assert.equal(result.data.profile.tier, tier);
    const stored = calls.filter(([method]) => method === 'setTier').at(-1);
    assert.deepEqual(stored, ['setTier', 'ordinary-user', { ...body, actorUid: OWNER }]);
  }
  const gold = await request('/api/gold', { as: 'member' });
  assert.equal(gold.status, 200);
  assert.equal(gold.data.tier, 'gold');
  assert.equal(gold.data.tierExpiresAt, '2027-03-31T16:59:59.999Z');
});

test('custom tier dates use the end of the selected Vietnam day and reject elapsed or impossible dates', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const path = '/api/admin/users/ordinary-user/tier';
  const valid = { tier: 'gold', durationType: 'custom', customDate: '2026-12-11', note: '' };
  const today = await request(path, { method: 'POST', body: valid });
  assert.equal(today.status, 200, '23:00 Vietnam still allows an entitlement through the end of today');
  assert.equal(today.data.profile.tierExpiresAt, '2026-12-11T16:59:59.999Z');
  for (const customDate of [null, '', '2026-12-10', '2027-02-29', '2027-04-31', '2027-13-01', '2027-00-01', '2027-01-00',
    '2027-01-01T12:00:00Z', '2027-1-01', 'not-a-date']) {
    const result = await request(path, { method: 'POST', body: { ...valid, customDate } });
    assert.equal(result.status, 400, String(customDate));
  }
  assert.equal(calls.filter(([method]) => method === 'setTier').length, 1);
});

test('tier grants reject unsupported values, oversize notes and client-controlled actor or entitlement fields', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const valid = { tier: 'gold', durationType: '30days', customDate: null, note: '' };
  const attacks = [
    { ...valid, tier: 'admin' }, { ...valid, tier: 'diamond' }, { ...valid, tier: 'GOLD' }, { ...valid, durationType: '999days' },
    { ...valid, durationType: null }, { ...valid, tier: null }, { ...valid, note: 'x'.repeat(501) }, { ...valid, note: { reason: 'x' } },
    { ...valid, uid: OWNER }, { ...valid, userId: OWNER }, { ...valid, actorUid: 'second-admin' },
    { ...valid, tierExpiresAt: null }, { ...valid, isGold: true }, { ...valid, role: 'admin' },
  ];
  for (const body of attacks) {
    assert.equal((await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body })).status, 400, JSON.stringify(body));
  }
  assert.equal(calls.filter(([method]) => method === 'setTier').length, 0);
  const maximum = await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body: { ...valid, note: 'x'.repeat(500) } });
  assert.equal(maximum.status, 200);
});

test('downgrading to free ignores hidden duration fields but still rejects unknown keys', async () => {
  const { store, calls } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body: { tier: 'gold', durationType: 'forever', customDate: null, note: '' } });
  for (const duration of [{ durationType: 'custom', customDate: '2020-01-01' }, { durationType: 'invalid-hidden-duration', customDate: null }]) {
    const result = await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body: { tier: 'free', ...duration, note: 'Thu hồi hạng' } });
    assert.equal(result.status, 200);
    assert.equal(result.data.profile.tier, 'free');
    assert.equal(result.data.profile.tierExpiresAt, null);
    assert.equal(result.data.profile.isGold, false);
  }
  const before = calls.filter(([method]) => method === 'setTier').length;
  assert.equal((await request('/api/admin/users/ordinary-user/tier', { method: 'POST', body: { tier: 'free', durationType: 'forever', customDate: null, note: '', actorUid: OWNER } })).status, 400);
  assert.equal(calls.filter(([method]) => method === 'setTier').length, before);
  const gold = await request('/api/gold', { as: 'member' });
  assert.equal(gold.data.tier, 'free');
  assert.equal(gold.data.tierExpiresAt, null);
});

const FREE_FEATURES = { momentViewers: false, photoboothFrames: false, fancyCaptions: false };
const PAID_FEATURES = { momentViewers: true, photoboothFrames: true, fancyCaptions: true };

test('paid features fail closed for missing, unknown, blocked and expired memberships', () => {
  for (const member of [null, undefined, {}, { isGold: true, tier: 'owner' }, { isGold: true, tier: 'free' },
    { isGold: true, tier: 'gold', isBlocked: true }, { isGold: true, tier: 'gold', tierExpiresAt: 'invalid' },
    { isGold: true, tier: 'gold', tierExpiresAt: new Date(NOW).toISOString() },
    { isGold: true, tier: 'diamond', tierExpiresAt: new Date(NOW - 1).toISOString() }]) {
    assert.deepEqual(membershipFeatures(member, NOW), FREE_FEATURES);
  }
  for (const tier of ['gold', 'diamond']) {
    assert.deepEqual(membershipFeatures({ tier, isGold: true, tierExpiresAt: null }, NOW), PAID_FEATURES);
    assert.deepEqual(membershipFeatures({ tier, isGold: true, tierExpiresAt: new Date(NOW + 1).toISOString() }, NOW), PAID_FEATURES);
  }
});

test('bootstrap restores an old session with lifetime Gold once, without changing admin access', async () => {
  const { store, calls, members } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const grants = () => calls.filter(([action]) => action === 'setTier');
  const guest = await request('/api/bootstrap', { as: 'guest' });
  assert.equal(guest.data.authenticated, false);
  assert.equal(guest.data.tier, 'free');
  assert.equal(grants().length, 0);

  const member = members.get('ordinary-user');
  assert.equal(member.tier, 'free');
  const restore = await request('/api/bootstrap', { as: 'member' });
  assert.equal(restore.status, 200);
  assert.equal(restore.data.isAdmin, false);
  assert.equal(restore.data.verifiedMembershipTier, 'gold');
  assert.equal(restore.data.membership.verifiedTier, 'gold');
  assert.equal(restore.data.membership.tierExpiresAt, null);
  assert.deepEqual(restore.data.features, PAID_FEATURES);
  assert.equal(member.tier, 'gold');
  assert.equal(member.tierExpiresAt, null);
  assert.equal(grants().length, 1);
  assert.equal(grants()[0][1], 'ordinary-user');
  assert.equal(grants()[0][2].durationType, 'forever');
  assert.equal((await request('/api/admin/overview', { as: 'member' })).status, 403);
  assert.equal((await request('/api/bootstrap', { as: 'member' })).data.tier, 'gold');
  assert.equal(grants().length, 1);
});

test('bootstrap denies blocked accounts before any automatic grant', async () => {
  const { store, calls, members } = fakeAdminStore();
  members.get('ordinary-user').isBlocked = true;
  const { request } = fixture({ adminStore: store });
  const result = await request('/api/bootstrap', { as: 'member' });
  assert.equal(result.status, 403);
  assert.equal(result.data.error.code, 'ACCOUNT_BLOCKED');
  assert.equal(calls.some(([action]) => action === 'setTier'), false);
});

test('session and Gold features reflect admin changes immediately in an existing member session', async () => {
  const { store, members } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const member = members.get('ordinary-user');
  assert.equal((await request('/api/bootstrap', { as: 'member' })).data.tier, 'gold');
  for (const tier of ['free', 'gold', 'free']) {
    const changed = await request('/api/admin/users/ordinary-user/tier', {
      method: 'POST', body: { tier, durationType: 'forever', customDate: null, note: '' },
    });
    assert.equal(changed.status, 200);
    const expected = tier === 'free' ? FREE_FEATURES : PAID_FEATURES;
    assert.deepEqual((await request('/api/session', { as: 'member' })).data.features, expected);
    assert.deepEqual((await request('/api/bootstrap', { as: 'member' })).data.features, expected);
    assert.deepEqual((await request('/api/gold', { as: 'member' })).data.features, expected);
  }
  member.tier = 'gold'; member.isGold = true;
  member.tierExpiresAt = member.goldExpiresAt = new Date(NOW - 1).toISOString();
  assert.deepEqual((await request('/api/session', { as: 'member' })).data.features, FREE_FEATURES);
  assert.deepEqual((await fixture({ adminStore: undefined }).request('/api/session', { as: 'member' })).data.features, FREE_FEATURES);
});

test('Gold and legacy paid accounts can read recent profile visitors, Free only receives the count', async () => {
  const { store, members } = fakeAdminStore();
  const { request } = fixture({ adminStore: store, autoGoldOnLogin: false, adapter: {
    friends: async auth => ({ friends: [{ uid: auth.localId === OWNER ? 'ordinary-user' : OWNER }] }),
  } });
  const visit = await request('/api/profile-views', { method: 'POST', body: { userId: 'ordinary-user' } });
  assert.equal(visit.status, 200);
  const member = members.get('ordinary-user');
  for (const tier of ['free', 'gold', 'diamond', 'free']) {
    Object.assign(member, { tier, isGold: tier !== 'free' });
    const result = await request('/api/profile-views', { as: 'member' });
    assert.equal(result.status, 200);
    assert.equal(result.data.count, 1);
    assert.deepEqual(result.data.viewers, tier === 'free' ? [] : [{ id: OWNER, viewedAt: new Date(NOW).toISOString() }]);
    const session = (await request('/api/session', { as: 'member' })).data;
    assert.equal(session.verifiedMembershipTier, tier === 'free' ? 'free' : 'gold');
  }
});

test('temporary Gold access enables all authenticated unblocked accounts without changing admin membership records', async () => {
  const { store, members } = fakeAdminStore();
  const viewers = [{ uid: 'viewer', name: 'Viewer' }];
  const { request } = fixture({ adminStore: store, autoGoldOnLogin: false, grantGoldToAll: true,
    adapter: { momentActivity: async () => ({ count: 1, viewers, reactions: [] }) } });
  const session = await request('/api/session', { as: 'member' });
  assert.equal(session.data.membershipTier, 'gold');
  assert.deepEqual(session.data.features, PAID_FEATURES);
  const entitlement = await request('/api/gold', { as: 'member' });
  assert.equal(entitlement.data.isGold, true);
  assert.equal(entitlement.data.tier, 'gold');
  assert.equal(entitlement.data.tierExpiresAt, null);
  assert.deepEqual(entitlement.data.features, PAID_FEATURES);
  const activity = await request('/api/moment-activity?momentId=m', { as: 'member' });
  assert.deepEqual(activity.data.viewers, viewers);
  assert.equal(members.get('ordinary-user').tier, 'free');
  assert.equal(members.get('ordinary-user').isGold, false);
  const guest = await request('/api/session', { as: 'guest' });
  assert.equal(guest.data.membershipTier, 'free');
  assert.deepEqual(guest.data.features, FREE_FEATURES);
  const standalone = await fixture({ grantGoldToAll: true }).request('/api/gold', { as: 'member' });
  assert.equal(standalone.status, 200);
  assert.equal(standalone.data.isGold, true);
  members.get('ordinary-user').isBlocked = true;
  const blocked = await request('/api/session', { as: 'member' });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.error.code, 'ACCOUNT_BLOCKED');
});

test('Free moment activity strips viewer identities and provider aliases while preserving real reactions', async () => {
  const { store, members } = fakeAdminStore();
  const privateViewers = [{ uid: 'private-viewer', name: 'Private viewer', avatar: 'https://images.example/private.jpg' }];
  const reactions = [{ id: 'r', userId: 'reactor', reaction: '💛', createdAt: '2026-12-11T00:00:00Z' }];
  const activity = { momentId: 'm', count: 5, viewCount: 5, viewers: privateViewers, views: privateViewers,
    moment_views: privateViewers, data: { moment_views: privateViewers }, metadata: { viewers: privateViewers }, reactions };
  const { request } = fixture({ adminStore: store, adapter: { momentActivity: async () => activity } });
  for (const tier of ['free', 'gold', 'diamond', 'free']) {
    const member = members.get('ordinary-user'); member.tier = tier; member.isGold = tier !== 'free';
    const result = await request('/api/moment-activity?momentId=m', { as: 'member' });
    assert.equal(result.status, 200);
    assert.equal(result.data.viewersLocked, tier === 'free');
    assert.deepEqual(result.data.reactions, reactions);
    assert.equal(result.data.viewCount, 5);
    if (tier === 'free') {
      assert.deepEqual(result.data.viewers, []); assert.deepEqual(result.data.views, []);
      assert.doesNotMatch(result.body, /private-viewer|Private viewer|private\.jpg|moment_views|metadata/);
    } else assert.deepEqual(result.data.viewers, privateViewers);
    assert.match(result.headers['cache-control'], /no-store/);
  }
  const unavailable = fixture({ adminStore: undefined, adapter: { momentActivity: async () => activity } });
  assert.doesNotMatch((await unavailable.request('/api/moment-activity?momentId=m', { as: 'member' })).body, /private-viewer/);
});

test('Free rejects fancy captions through every publish alias before any upstream upload', async () => {
  const { store, members } = fakeAdminStore();
  let writes = 0, refreshes = 0;
  const { request } = fixture({ adminStore: store, adapter: {
    publishImage: async () => { writes++; return { id: 'posted' }; },
    publishVideo: async () => { writes++; return { id: 'posted' }; },
    refresh: async auth => { refreshes++; return auth; },
    friends: async () => ({ friends: [{ uid: 'friend' }] }),
  } });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const style = { text: 'Hello', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' };
  for (const path of ['/api/publish', '/api/locket/post-moment', '/api/publish-video', '/api/locket/post-video']) {
    const result = await request(path, { as: 'member', method: 'POST', body: {
      image, caption: '💖 Hello', captionStyle: style, recipients: ['friend'], isGold: true, features: PAID_FEATURES,
    } });
    assert.equal(result.status, 403, path); assert.equal(result.data.error.code, 'GOLD_REQUIRED');
  }
  assert.equal(writes, 0); assert.equal(refreshes, 0);
  const plain = await request('/api/publish', { as: 'member', method: 'POST', body: { image, caption: 'Hello', recipients: ['friend'] } });
  assert.equal(plain.status, 200); assert.equal(writes, 1);
  for (const tier of ['gold', 'diamond']) {
    const member = members.get('ordinary-user'); member.tier = tier; member.isGold = true;
    assert.equal((await request('/api/locket/post-moment', { as: 'member', method: 'POST', body: {
      image, caption: '💖 Hello', captionStyle: style, recipients: ['friend'],
    } })).status, 200);
  }
  assert.equal(writes, 3);
});

test('Photobooth catalogs and assets require Gold while regular frames remain available', async () => {
  const { store, members } = fakeAdminStore();
  const { request } = fixture({ adminUids: OWNER, adminStore: store });
  const asset = '/assets/optimized/booth-qmst-two-photo.png';
  const paths = ['/api/photobooth-library', '/photobooth-library.json', asset,
    '/api/photobooth-library/image/optimized/booth-qmst-two-photo.png',
    '/assets/optimized/vote-419787d6.webp', '/assets/thumbnails/vote-419787d6.webp'];
  for (const path of paths) {
    assert.equal((await request(path, { as: 'guest' })).status, 401, path);
    const free = await request(path, { as: 'member' });
    assert.equal(free.status, 403, path); assert.equal(free.data.error.code, 'GOLD_REQUIRED');
    assert.equal((await request(path, { as: 'member', method: 'HEAD' })).status, 403, path);
  }
  assert.equal((await request('/api/frame-library', { as: 'member' })).status, 200);
  assert.equal((await request('/photobooth-library.json')).status, 200, 'trusted admins may inspect their catalog');
  for (const tier of ['gold', 'diamond']) {
    const member = members.get('ordinary-user'); member.tier = tier; member.isGold = true;
    const library = await request('/api/photobooth-library', { as: 'member', viaVercel: true });
    assert.equal(library.status, 200); assert.ok(library.data.frames.length > 0);
    assert.match(library.data.frames[0].imageUrl, /^\/api\/photobooth-library\/image\/optimized\//);
    assert.match(library.data.frames[0].thumbnailUrl, /^\/api\/photobooth-library\/image\/thumbnails\//);
    assert.equal((await request(library.data.frames[0].imageUrl, { as: 'member', method: 'HEAD' })).status, 200);
    const image = await request(asset, { as: 'member', method: 'HEAD' });
    assert.equal(image.status, 200); assert.equal(image.body, '');
    assert.equal(image.headers['content-type'], 'image/png');
    assert.match(image.headers['cache-control'], /private, no-store/);
    assert.equal((await request('/api/photobooth-library/image/optimized/booth-missing.png', { as: 'member' })).status, 404);
  }
  members.get('ordinary-user').isGold = false;
  assert.equal((await request(asset, { as: 'member', method: 'HEAD' })).status, 403, 'downgrade immediately revokes asset access');
});

test('creative content returns no paid captions or frames to Free and updates after a tier change', async t => {
  const { store, members } = fakeAdminStore();
  const adminDataDir = await mkdtemp(join(tmpdir(), 'luma-tier-content-'));
  t.after(() => rm(adminDataDir, { recursive: true, force: true }));
  const { request } = fixture({ adminUids: OWNER, adminStore: store, adminDataDir });
  const saved = await request('/api/admin/content', { method: 'PUT', body: {
    captions: [{ id: 'gold-caption', name: 'Nắng mới', text: 'Một ngày thật xinh', style: 'sun', category: 'trend', enabled: true }],
    frames: [{ id: 'gold-frame', name: 'Khung xinh', background: '#ffffff', border: '#ff0000', textColor: '#111111', layout: 'strip', decoration: 'none', enabled: true }],
  } });
  assert.equal(saved.status, 200);
  for (const as of ['guest', 'member']) assert.deepEqual((await request('/api/creative-content', { as })).data, { captions: [], frames: [] });
  const member = members.get('ordinary-user'); member.tier = 'gold'; member.isGold = true;
  const paid = await request('/api/creative-content', { as: 'member' });
  assert.equal(paid.data.captions[0].id, 'gold-caption');
  assert.equal(paid.data.frames[0].id, 'gold-frame');
  member.isGold = false;
  assert.deepEqual((await request('/api/creative-content', { as: 'member' })).data, { captions: [], frames: [] });
});
