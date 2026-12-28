import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, decodeImage } from '../src/server.mjs';
import { MAX_VIDEO_BYTES } from '../src/video.mjs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function adapter(overrides = {}) {
  return {
    login: async () => ({ localId: 'self', idToken: 'private-id-token', refreshToken: 'private-refresh-token', expiresAt: Date.now() + 3_600_000 }),
    profile: async () => ({ uid: 'self', name: 'Test owner', username: 'test' }),
    friends: async () => ({ friends: [{ uid: 'friend1', name: 'Friend' }] }),
    feed: async () => ({ moments: [{ id: 'moment1', userId: 'friend1', imageUrl: 'https://cdn.locketcamera.com/test.jpg', caption: '<script>text</script>' }], hasMore: false }),
    refresh: async auth => ({ ...auth, idToken: 'new-private-id-token', expiresAt: Date.now() + 3_600_000 }),
    publishImage: async () => ({ id: 'new-moment' }),
    ...overrides,
  };
}

async function browser(t, customAdapter, options = {}) {
  const adminDataDir = await mkdtemp(join(tmpdir(), 'luma-server-'));
  t.after(() => rm(adminDataDir, { recursive: true, force: true }));
  const server = createApp({ adapter: customAdapter || adapter(), adminDataDir, ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  let csrf = '';
  async function request(path, body, extra = {}) {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, ...(body === undefined ? {} : { origin: base, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }), ...extra },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const nextCookie = res.headers.get('set-cookie');
    if (nextCookie) cookie = nextCookie.split(';')[0];
    const data = await res.json();
    if (data.csrfToken) csrf = data.csrfToken;
    return { res, data, cookie, csrf };
  }
  async function adminRequest(path, body, { method = body === undefined ? 'GET' : 'POST', headers = {} } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: { cookie, ...(body === undefined ? {} : {
        origin: base, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf,
      }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const nextCookie = response.headers.get('set-cookie');
    if (nextCookie) cookie = nextCookie.split(';')[0];
    const data = await response.json();
    if (data.csrfToken) csrf = data.csrfToken;
    return { res: response, data, cookie, csrf };
  }
  await request('/api/session');
  return { request, adminRequest, base };
}

test('guest bootstrap returns the banner and capabilities without reading any account data', async t => {
  const calls = [];
  const privateRead = async () => { calls.push('account'); };
  const banner = { enabled: true, message: 'Welcome' };
  const { request } = await browser(t, adapter({
    feed: privateRead, history: privateRead, profile: privateRead, friends: privateRead,
  }), {
    adminStore: { getMember: privateRead, getBanner: async () => { calls.push('banner'); return banner; } },
    engagementStore: { shield: privateRead },
  });
  const { res, data } = await request('/api/bootstrap');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(data.authenticated, false);
  assert.equal(data.tier, 'free');
  assert.equal(data.streak, null);
  assert.equal(data.user, undefined);
  assert.equal(data.feed, undefined);
  assert.equal(data.history, undefined);
  assert.equal(data.system.capabilities.publishImage, true);
  assert.deepEqual(data.system.banner, banner);
  assert.deepEqual(calls, ['banner']);
});

test('bootstrap uses one signed-in read per source and shares the first pages with the Vietnam streak', async t => {
  const at = Date.parse('2026-12-12T18:00:00Z');
  const member = { uid: 'self', tier: 'diamond', isGold: true, tierExpiresAt: null };
  const shield = { remaining: 1, protectedDays: ['2026-12-12'] };
  const calls = [];
  const page = (name, createdAt) => async (auth, { limit }) => {
    calls.push([name, auth.localId, limit]);
    return { moments: Array.from({ length: limit }, (_, i) =>
      ({ id: name + i, userId: auth.localId, createdAt, privateField: 'private-field' })),
      hasMore: true, cursor: name + '-cursor' };
  };
  const { request } = await browser(t, adapter({
    login: async () => ({ localId: 'self', idToken: 'private-id-token', expiresAt: at + 3_600_000 }),
    profile: async () => { calls.push(['profile']); return { uid: 'self', name: 'Sample' }; },
    feed: page('feed', at), history: page('history', at - 2 * 86_400_000),
  }), {
    now: () => at,
    adminStore: {
      upsertMember: async () => member,
      getMember: async uid => { calls.push(['member', uid]); return member; },
      getBanner: async () => { calls.push(['banner']); return { enabled: false, message: '' }; },
    },
    engagementStore: { shield: async (...args) => { calls.push(['shield', ...args]); return shield; } },
  });
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const { res, data } = await request('/api/bootstrap');
  assert.equal(res.status, 200);
  assert.equal(data.authenticated, true);
  assert.equal(data.user.name, 'Sample');
  assert.equal(data.tier, 'gold');
  assert.equal(data.membership.verifiedTier, 'gold');
  assert.deepEqual(data.streak, { today: '2026-12-13', currentCount: 3, isPartial: true, shield });
  assert.equal(data.feed.moments.length, 18);
  assert.equal(data.history.moments.length, 30);
  assert.equal(data.feed.cursor, 'feed-cursor');
  assert.equal(data.history.cursor, 'history-cursor');
  assert.doesNotMatch(JSON.stringify(data), /private-field|private-id-token/);
  assert.deepEqual(calls.sort(), [
    ['banner'], ['feed', 'self', 18], ['history', 'self', 30], ['member', 'self'], ['profile'], ['shield', 'self', '2026-12', 2],
  ]);
});

test('bootstrap preserves the session and feed when history, shield and banner are temporarily unavailable', async t => {
  const unavailable = async () => { throw new Error('private-service-detail'); };
  const member = { uid: 'self', tier: 'free' };
  const { request } = await browser(t, adapter({ history: unavailable }), {
    adminStore: { upsertMember: async () => member, getMember: async () => member, getBanner: unavailable },
    engagementStore: { shield: unavailable },
  });
  const login = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const { res, data } = await request('/api/bootstrap');
  assert.equal(res.status, 200);
  assert.equal(data.authenticated, true);
  assert.equal(data.csrfToken, login.csrf);
  assert.equal(data.feed.moments[0].id, 'moment1');
  assert.equal(data.history, null);
  assert.equal(data.streak.isPartial, true);
  assert.equal(data.streak.shield, null);
  assert.equal(data.system.banner.enabled, false);
  assert.doesNotMatch(JSON.stringify(data), /private-service-detail/);
});

test('cleanup retries expired owners and partial Storage failures before finalizing all community paths', async t => {
  const at = Date.now();
  const row = {
    id: 'expired', owner_uid: 'owner', owner_session_id: 'old-owner', partner_uid: 'partner', partner_session_id: 'old-partner',
    storage_path: 'original', encrypted_download_url: 'A', preview_path: 'preview', preview_encrypted_download_url: 'B',
    joined_path: 'joined', joined_encrypted_download_url: 'C',
  };
  const session = (id, uid, expiresAt) => ({ id, expiresAt, auth: { localId: uid, expiresAt: at + 3_600_000 } });
  const records = new Map([
    ['old-owner', session('old-owner', 'owner', at - 1)],
    ['new-partner', session('new-partner', 'partner', at + 12_000)],
  ]);
  const removed = [], finalized = [], finished = [];
  let failPreview = true, sweeps = 0;
  const { request } = await browser(t, adapter(), {
    schedulerSecret: 'test-cron', now: () => at,
    sessionStore: {
      create: async record => ({ record }),
      cleanupExpired: async () => ++sweeps === 1 ? 2 : 0,
      mediaOwnerSession: async uid => records.has('new-' + uid) ? 'new-' + uid : null,
      open: async id => records.has(id) ? { record: records.get(id) } : null,
      finish: async ({ record }) => { if (record.auth) finished.push(record.id); },
    },
    engagementStore: {
      cleanupCandidates: async () => finalized.length ? [] : [row],
      cleanupFinalize: async (id, paths) => { finalized.push([id, paths]); return true; },
    },
    mediaStorage: {
      decryptDownloadUrl: value => 'decrypted-' + value,
      deleteImage: async ({ auth, uid, storagePath, downloadUrl }) => {
        removed.push([auth.localId, uid, storagePath, downloadUrl]);
        return !(storagePath === 'preview' && failPreview);
      },
    },
  });
  const path = '/api/cron/cleanup', headers = { Authorization: 'Bearer test-cron' };
  const cleanup = async () => (await request(path, undefined, headers)).data;
  assert.equal((await request(path)).res.status, 403);
  assert.equal((await request(path, undefined, { Authorization: 'Bearer incorrect' })).res.status, 403);
  assert.equal((await request(path, {}, headers)).res.status, 403);
  assert.equal(sweeps, 0);
  assert.deepEqual(await cleanup(), { expired: 2, candidates: 1, deleted: 0, deferred: 1 });
  assert.deepEqual(removed, []);
  assert.deepEqual(finalized, []);
  records.set('new-owner', session('new-owner', 'owner', at + 5_000));
  assert.deepEqual(await cleanup(), { expired: 0, candidates: 1, deleted: 0, deferred: 1 });
  assert.deepEqual(finalized, []);
  failPreview = false;
  assert.deepEqual(await cleanup(), { expired: 0, candidates: 1, deleted: 1, deferred: 0 });
  assert.deepEqual(await cleanup(), { expired: 0, candidates: 0, deleted: 0, deferred: 0 });
  const original = ['owner', 'owner', 'original', 'decrypted-A'], preview = ['owner', 'owner', 'preview', 'decrypted-B'];
  assert.deepEqual(removed, [original, preview, original, preview, ['partner', 'partner', 'joined', 'decrypted-C']]);
  assert.deepEqual(finalized, [['expired', ['original', 'preview', 'joined']]]);
  assert.deepEqual(finished, ['old-owner', 'new-owner', 'new-owner', 'new-partner']);
  assert.equal(records.get('new-owner').expiresAt, at + 5_000);
  assert.equal(records.get('new-partner').expiresAt, at + 12_000);
});

test('admin API shares account sessions, records only public login data, and serves saved creative content', async t => {
  const goldMember = { uid: 'self', tier: 'gold', isGold: true, tierExpiresAt: null, isBlocked: false };
  const adminStore = { getMember: async () => goldMember, upsertMember: async () => goldMember };
  const { request, adminRequest } = await browser(t, undefined, { adminUids: 'self', adminStore });
  const policy = await request('/api/status');
  assert.match(policy.res.headers.get('permissions-policy'), /camera=\(self\), microphone=\(\)/);
  assert.equal((await adminRequest('/api/admin/session')).res.status, 403);
  const login = await request('/api/login', { email: 'owner@example.com', password: 'private-locket-password' });
  assert.equal(login.res.status, 200);
  assert.doesNotMatch(JSON.stringify(login.data), /private-locket-password|idToken|refreshToken/);

  const adminSession = await adminRequest('/api/admin/session');
  assert.equal(adminSession.data.authenticated, true);
  assert.equal(adminSession.data.isAdmin, true);
  assert.equal(adminSession.data.user.id, 'self');
  const setup = await adminRequest('/api/admin/setup', { password: 'admin-password-2026' });
  assert.equal(setup.res.status, 404, 'legacy password setup cannot bypass UID authorization');
  const listed = await adminRequest('/api/admin/accounts');
  assert.equal(listed.res.status, 200);
  assert.equal(listed.data.accounts[0].id, 'self');
  assert.equal(listed.data.accounts[0].activeSessions, 1);
  assert.doesNotMatch(JSON.stringify(listed.data), /private-locket-password|private-id-token|private-refresh-token/);

  const content = { captions: [{ id: 'local-trend', name: 'Nắng mới', text: 'Một ngày thật xinh', style: 'sun', category: 'trend', enabled: true }], frames: [] };
  const denied = await adminRequest('/api/admin/content', content, { method: 'PUT', headers: { 'X-CSRF-Token': 'wrong' } });
  assert.equal(denied.res.status, 403);
  assert.equal(denied.data.error.code, 'CSRF_REJECTED');
  const saved = await adminRequest('/api/admin/content', content, { method: 'PUT' });
  assert.equal(saved.res.status, 200);
  const publicContent = await request('/api/creative-content');
  assert.equal(publicContent.data.captions[0].text, 'Một ngày thật xinh');

  const revoke = await adminRequest('/api/admin/accounts/self/revoke', {});
  assert.equal(revoke.res.status, 200);
  assert.equal(revoke.data.revoked, 1);
  assert.equal((await request('/api/session')).data.authenticated, false);
});

test('successful login persistently grants lifetime Gold once through the audited tier path', async t => {
  const grants = [];
  let member = { uid: 'self', tier: 'free', configuredTier: 'free', isGold: false, isBlocked: false,
    tierExpiresAt: null, goldExpiresAt: null };
  const adminStore = {
    upsertMember: async () => member,
    getMember: async () => member,
    setTier: async (uid, payload) => {
      grants.push({ uid, ...payload });
      member = { ...member, tier: 'gold', configuredTier: 'gold', isGold: true };
      return member;
    },
  };
  const { request } = await browser(t, undefined, { adminStore });
  const first = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  assert.equal(first.res.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.membershipTier, 'gold');
  assert.equal(first.data.verifiedMembershipTier, 'gold');
  assert.deepEqual(grants, [{ uid: 'self', tier: 'gold', durationType: 'forever',
    actorUid: 'system_auto_gold', note: 'Tự động cấp Gold vĩnh viễn sau khi đăng nhập Locket thành công.' }]);

  const second = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  assert.equal(second.res.status, 200);
  assert.equal(second.data.membershipTier, 'gold');
  assert.equal(grants.length, 1, 'lifetime Gold members should not receive duplicate history entries');
});

test('login migrates existing legacy and expiring memberships to permanent Gold', async t => {
  const expiry = new Date(Date.now() + 86_400_000).toISOString();
  for (const profile of [
    { tier: 'diamond', tierExpiresAt: null },
    { tier: 'gold', tierExpiresAt: null, needsGoldMigration: true },
    { tier: 'gold', tierExpiresAt: expiry },
  ]) {
    const grants = [];
    const { request } = await browser(t, undefined, { adminStore: {
      upsertMember: async () => ({ ...profile, uid: 'self', isBlocked: false, isGold: true }),
      setTier: async (uid, payload) => {
        grants.push({ uid, ...payload });
        return { uid, tier: payload.tier, isGold: true, tierExpiresAt: null };
      },
    } });
    const login = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
    assert.equal(login.res.status, 200);
    assert.equal(login.data.verifiedMembershipTier, 'gold');
    assert.equal(login.data.verifiedTierExpiresAt, null);
    assert.doesNotMatch(JSON.stringify(login.data), /needsGoldMigration|diamond/);
    assert.equal(grants.length, 1);
    assert.equal(grants[0].tier, 'gold');
    assert.equal(grants[0].durationType, 'forever');
  }
});

test('automatic login grant leaves blocked and existing lifetime Gold accounts unchanged', async t => {
  for (const member of [
    { uid: 'self', tier: 'free', isGold: false, isBlocked: true, tierExpiresAt: null },
    { uid: 'self', tier: 'gold', isGold: true, isBlocked: false, tierExpiresAt: null },
  ]) {
    let grants = 0;
    const { request } = await browser(t, undefined, { adminStore: {
      upsertMember: async () => member,
      setTier: async () => { grants++; return member; },
    } });
    const login = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
    assert.equal(login.res.status, member.isBlocked ? 403 : 200);
    if (member.isBlocked) {
      assert.equal(login.data.error.code, 'ACCOUNT_BLOCKED');
      assert.equal((await request('/api/session')).data.authenticated, false);
    }
    assert.equal(grants, 0);
  }
});

test('login rotates session, returns only public fields, and logout removes access', async t => {
  const { request } = await browser(t);
  const before = await request('/api/session');
  const login = await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  assert.equal(login.res.status, 200);
  assert.equal(login.data.authenticated, true);
  assert.equal(login.data.user.name, 'Test owner');
  assert.notEqual(login.cookie, before.cookie);
  assert.notEqual(login.csrf, before.csrf);
  assert.match(login.res.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal(JSON.stringify(login.data).includes('private'), false);
  assert.equal((await request('/api/feed')).res.status, 200);
  await request('/api/logout', {});
  assert.equal((await request('/api/feed')).res.status, 401);
});

test('login identifier dispatch normalizes Vietnamese local phones and preserves international and legacy email logins', async t => {
  const calls = [];
  const issue = (method, identifier, password) => {
    calls.push({ method, identifier, password });
    return { localId: `${method}-owner`, idToken: `secret-${method}-id-token`,
      refreshToken: `secret-${method}-refresh-token`, expiresAt: Date.now() + 3_600_000 };
  };
  const { request } = await browser(t, adapter({
    login: async (identifier, password) => issue('email', identifier, password),
    loginPhone: async (identifier, password) => issue('phone', identifier, password),
    profile: async auth => ({ uid: auth.localId, name: 'Public name', username: 'publicname',
      idToken: auth.idToken, refreshToken: auth.refreshToken, password: 'adapter-profile-secret' }),
  }));
  for (const [body, method] of [
    [{ identifier: ' owner@example.com ', password: 'email-password' }, 'email'],
    [{ identifier: '+84901234567', email: 'legacy-must-not-win@example.com', password: 'phone-password' }, 'phone'],
    [{ identifier: '0901234567', password: 'phone-password' }, 'phone'],
    [{ email: 'legacy@example.com', password: 'legacy-password' }, 'email'],
  ]) {
    const before = await request('/api/session');
    const login = await request('/api/login', body);
    assert.equal(login.res.status, 200);
    assert.equal(login.data.authenticated, true);
    assert.equal(login.data.user.id, `${method}-owner`);
    assert.equal(login.data.user.name, 'Public name');
    assert.notEqual(login.cookie, before.cookie);
    assert.notEqual(login.csrf, before.csrf);
    assert.match(login.res.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
    const session = await request('/api/session');
    assert.equal(session.data.authenticated, true);
    assert.doesNotMatch(JSON.stringify([login.data, session.data, [...login.res.headers]]),
      /secret-(?:phone|email)-(?:id|refresh)-token|adapter-profile-secret|email-password|phone-password|legacy-password|legacy-must-not-win/);
    assert.equal(login.data.idToken, undefined);
    assert.equal(login.data.refreshToken, undefined);
  }
  assert.deepEqual(calls, [
    { method: 'email', identifier: 'owner@example.com', password: 'email-password' },
    { method: 'phone', identifier: '+84901234567', password: 'phone-password' },
    { method: 'phone', identifier: '+84901234567', password: 'phone-password' },
    { method: 'email', identifier: 'legacy@example.com', password: 'legacy-password' },
  ]);
});

test('phone login rejects malformed numbers and invalid passwords before adapter dispatch', async t => {
  let calls = 0;
  const unexpected = async () => { calls++; throw new Error('Invalid credentials must not reach an adapter'); };
  const { request } = await browser(t, adapter({ login: unexpected, loginPhone: unexpected }));
  for (const identifier of ['09012345678', '84901234567', '+0123456789', '+1234567',
    '+1234567890123456', '+84 901234567', '+84-901234567', 84901234567, '']) {
    const login = await request('/api/login', { identifier, password: 'private-password' });
    assert.equal(login.res.status, 400);
    assert.equal(login.data.error.code, 'INVALID_LOGIN');
    assert.doesNotMatch(JSON.stringify(login.data), /private-password|901234567/);
  }
  for (const password of [undefined, '', 'x'.repeat(4097)]) {
    assert.equal((await request('/api/login', { identifier: '+84901234567', password })).res.status, 400);
  }
  const ambiguous = await request('/api/login', { identifier: 'not-a-phone', email: 'fallback@example.com', password: 'private-password' });
  assert.equal(ambiguous.res.status, 400, 'an invalid explicit identifier must not fall back to another body field');
  assert.equal(calls, 0);
  assert.equal((await request('/api/session')).data.authenticated, false);
});

test('phone login capability is enabled only when the adapter has a callable phone method', async t => {
  for (const method of [undefined, 'not-a-function', async () => { throw new Error('Capability read must not sign in'); }]) {
    let emailCalls = 0;
    const { request } = await browser(t, adapter({ loginPhone: method,
      login: async () => { emailCalls++; throw new Error('Phone must never fall through to email'); },
    }));
    const status = await request('/api/status');
    const supported = typeof method === 'function';
    assert.equal(status.res.status, 200);
    assert.equal(status.data.capabilities.phoneLogin, supported);
    if (!supported) {
      const login = await request('/api/login', { identifier: '+84901234567', password: 'private-password' });
      assert.equal(login.res.status, 501);
      assert.equal(login.data.error.code, 'UNSUPPORTED');
      assert.doesNotMatch(JSON.stringify(login.data), /84901234567|private-password/);
    }
    assert.equal(emailCalls, 0);
  }
});

test('failed phone login returns a safe authentication error without opening or retrying a session', async t => {
  let phoneCalls = 0;
  const { request } = await browser(t, adapter({
    loginPhone: async () => {
      phoneCalls++;
      throw Object.assign(new Error('+84901234567 private-password custom-token-secret private-id-token private-refresh-token'),
        { status: 401, code: 'AUTH_INVALID', response: { token: 'custom-token-secret', password: 'private-password' } });
    },
  }));
  const login = await request('/api/login', { identifier: '+84901234567', password: 'private-password' });
  assert.equal(login.res.status, 401);
  assert.equal(login.data.error.code, 'AUTH_INVALID');
  assert.doesNotMatch(JSON.stringify(login.data), /84901234567|private-password|custom-token-secret|private-id-token|private-refresh-token/);
  assert.equal(phoneCalls, 1);
  assert.equal((await request('/api/session')).data.authenticated, false);
  assert.equal((await request('/api/feed')).res.status, 401);
});

test('cross-origin and invalid CSRF email and phone mutations never reach auth providers', async t => {
  let called = 0;
  const unexpected = async () => { called++; throw new Error(); };
  const { request } = await browser(t, adapter({ login: unexpected, loginPhone: unexpected }));
  for (const creds of [
    { email: 'owner@example.com', password: 'test-password' },
    { identifier: 'owner@example.com', password: 'test-password' },
    { identifier: '+84901234567', password: 'test-password' },
  ]) {
    for (const [extra, code] of [
      [{ origin: 'https://evil.example' }, 'ORIGIN_REJECTED'],
      [{ 'X-CSRF-Token': '' }, 'CSRF_REJECTED'],
      [{ 'X-CSRF-Token': 'wrong' }, 'CSRF_REJECTED'],
      [{ 'X-CSRF-Token': 'é'.repeat(64) }, 'CSRF_REJECTED'],
    ]) {
      const result = await request('/api/login', creds, extra);
      assert.equal(result.res.status, 403);
      assert.equal(result.data.error.code, code);
      assert.doesNotMatch(JSON.stringify(result.data), /test-password|owner@example|84901234567/);
    }
  }
  assert.equal(called, 0);
});

test('upstream denial is reported rather than returning an empty feed or leaking response', async t => {
  const { request } = await browser(t, adapter({ feed: async () => {
    throw Object.assign(new Error('Authorization: Bearer private-id-token'), { status: 403, code: 'PERMISSION_DENIED' });
  } }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const { res, data } = await request('/api/feed');
  assert.equal(res.status, 403);
  assert.equal(data.error.code, 'PERMISSION_DENIED');
  assert.equal(JSON.stringify(data).includes('private-id-token'), false);
  assert.equal(data.moments, undefined);
});

test('adapter error messages and unknown codes cannot expose account credentials', async t => {
  for (const code of ['INVALID_INPUT', 'private-refresh-token']) {
    const { request } = await browser(t, adapter({ feed: async () => {
      throw Object.assign(new Error('Authorization: Bearer private-id-token private-refresh-token'), { status: 400, code });
    } }));
    await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
    const failed = await request('/api/feed');
    assert.equal(failed.res.status, code === 'INVALID_INPUT' ? 400 : 502);
    assert.equal(failed.data.error.code, code === 'INVALID_INPUT' ? 'INVALID_INPUT' : 'SERVER_ERROR');
    assert.doesNotMatch(JSON.stringify(failed.data), /private-id-token|private-refresh-token|Authorization/);
  }
});

test('cached credentialless preflight blocks account submission when auth service refuses integration', async t => {
  let probes = 0;
  let logins = 0;
  const { request } = await browser(t, adapter({
    checkAuthConfiguration: async () => {
      probes++;
      return { state: 'blocked', code: 'AUTH_SERVICE_DENIED', loginVerified: false,
        message: 'Kết nối đăng nhập đang bị từ chối. Chưa cần nhập lại mật khẩu.' };
    },
    login: async () => { logins++; throw new Error('Should not transmit account credentials'); },
  }));
  const status = await request('/api/status');
  assert.equal(status.data.configured, false);
  assert.equal(status.data.connection.state, 'blocked');
  assert.equal(status.data.liveVerified, false);
  const login = await request('/api/login', { email: 'owner@example.com', password: 'private-password' });
  assert.equal(login.res.status, 503);
  assert.equal(login.data.error.code, 'AUTH_SERVICE_DENIED');
  assert.doesNotMatch(JSON.stringify(login.data), /owner@example|private-password/);
  await request('/api/status');
  assert.equal(probes, 1);
  assert.equal(logins, 0);
});

test('parallel reads share one token refresh', async t => {
  let refreshed = 0;
  const { request } = await browser(t, adapter({
    login: async () => ({ localId: 'self', idToken: 'old', refreshToken: 'private', expiresAt: Date.now() }),
    refresh: async auth => { refreshed++; await new Promise(resolve => setTimeout(resolve, 15)); return { ...auth, idToken: 'new', expiresAt: Date.now() + 3_600_000 }; },
    feed: async auth => { assert.equal(auth.idToken, 'new'); return { moments: [] }; },
    friends: async auth => { assert.equal(auth.idToken, 'new'); return { friends: [] }; },
  }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const results = await Promise.all([request('/api/feed'), request('/api/friends')]);
  assert.deepEqual(results.map(x => x.res.status), [200, 200]);
  assert.equal(refreshed, 1);
});

test('publishing checks selected friends, and never retries an uncertain write', async t => {
  let writes = 0;
  const { request } = await browser(t, adapter({ publishImage: async () => { writes++; throw Object.assign(new Error('Lost response'), { code: 'NETWORK_ERROR' }); } }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const rejected = await request('/api/publish', { image, caption: 'hello', recipients: ['stranger'] });
  assert.equal(rejected.res.status, 400);
  assert.equal(writes, 0);
  const failed = await request('/api/publish', { image, caption: 'hello', recipients: ['friend1'] });
  assert.equal(failed.res.status, 502);
  assert.equal(writes, 1);
});

test('publishing consults current friend IDs even immediately after a display refresh', async t => {
  const reads = [], sent = [];
  const { request } = await browser(t, adapter({
    friends: async (_auth, options) => {
      reads.push(options);
      const uid = options.includeProfiles === false ? 'current' : 'previous';
      return { friends: [{ uid, name: 'An' }] };
    },
    publishImage: async (_auth, input) => { sent.push(input.recipients); return { id: 'confirmed' }; },
  }));
  await request('/api/login', { email: 'owner@example.test', password: 'synthetic' });
  assert.equal((await request('/api/friends')).data.friends[0].id, 'previous');
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const publish = recipients => request('/api/publish', { image, caption: '', recipients });
  assert.equal((await publish(['previous', 'current'])).data.error.code, 'INVALID_RECIPIENTS');
  assert.deepEqual(sent, []);
  assert.equal((await publish(['current'])).res.status, 200);
  assert.deepEqual(sent, [['current']]);
  assert.deepEqual(reads, [{ knownProfiles: [] }, { includeProfiles: false }, { includeProfiles: false }]);
});

test('photo publish sends all selected friends once when an account has more than 100 friends', async t => {
  const friends = Array.from({ length: 150 }, (_, index) => ({ uid: `friend-${index}`, name: `Friend ${index}` }));
  const published = [];
  const { request } = await browser(t, adapter({
    friends: async () => ({ friends }),
    publishImage: async (_session, payload) => { published.push(payload); return { id: `moment-${published.length}` }; },
  }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const loaded = await request('/api/friends');
  assert.equal(loaded.data.friends.length, 150);
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  for (const count of [101, 150]) {
    const recipients = loaded.data.friends.slice(0, count).map(friend => friend.id);
    const before = published.length;
    const result = await request('/api/locket/post-moment', { image, caption: '', recipients });
    assert.equal(result.res.status, 200);
    assert.equal(result.data.published, true);
    assert.equal(published.length, before + 1);
    assert.deepEqual(published.at(-1).recipients, recipients);
  }
});

test('publish recipient errors distinguish missing, malformed, unknown and unsupported video audiences without writing', async t => {
  const friends = Array.from({ length: 101 }, (_, index) => ({ uid: `friend-${index}` }));
  let writes = 0;
  const { request } = await browser(t, adapter({
    friends: async () => ({ friends }),
    publishImage: async () => { writes++; return { id: 'unexpected' }; },
    publishVideo: async () => { writes++; return { id: 'unexpected' }; },
  }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  for (const [recipients, expected] of [
    [[], /ít nhất một/],
    [undefined, /ít nhất một/],
    ['friend-0', /ít nhất một/],
    [[null], /không hợp lệ/],
    [['../friend'], /không hợp lệ/],
    [[...friends.map(friend => friend.uid), 'stranger'], /trong danh sách bạn bè/],
  ]) {
    const result = await request('/api/locket/post-moment', { image, caption: '', recipients });
    assert.equal(result.res.status, 400);
    assert.equal(result.data.error.code, 'INVALID_RECIPIENTS');
    assert.match(result.data.error.message, expected);
  }
  const video = await request('/api/locket/post-video', { caption: '', recipients: friends.map(friend => friend.uid) });
  assert.equal(video.res.status, 400);
  assert.equal(video.data.error.code, 'INVALID_RECIPIENTS');
  assert.match(video.data.error.message, /tối đa 100/);
  assert.equal(writes, 0);
});

test('publish 403 responses identify only the confirmed upload or post stage without retrying', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const video = 'data:video/mp4;base64,' + Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex').toString('base64');
  for (const kind of ['image', 'video']) {
    const media = kind === 'video' ? 'video' : 'ảnh';
    const expected = {
      friends: `Locket từ chối kiểm tra người nhận. Chưa gửi ${media}.`,
      refresh: `Locket từ chối gia hạn phiên đăng nhập. Chưa gửi ${media}.`,
      postMomentV2: `${kind === 'video' ? 'Video' : 'Ảnh'} đã tải lên, nhưng Locket từ chối tạo bài đăng.`,
      ...(kind === 'video' ? {
        videoUploadStart: 'Locket từ chối bắt đầu tải tệp cho video. Chưa tạo bài đăng.',
        videoUploadBytes: 'Locket từ chối tải dữ liệu cho video. Chưa tạo bài đăng.',
        videoUploadMetadata: 'Locket từ chối xác nhận tệp video đã tải. Chưa tạo bài đăng.',
      } : {
        uploadStart: 'Locket từ chối bắt đầu tải ảnh. Dữ liệu ảnh chưa được gửi.',
        uploadImage: 'Locket từ chối tải dữ liệu ảnh. Chưa tạo bài đăng.',
        uploadMetadata: 'Locket từ chối xác nhận ảnh đã tải. Chưa tạo bài đăng.',
      }),
    };
    for (const [operation, message] of Object.entries(expected)) {
      let writes = 0;
      const deny = () => { throw Object.assign(new Error('Authorization: private-token https://private.example/private-uid'), {
        code: 'ACCESS_DENIED', status: 403, upstreamStatus: 403, operation,
        response: { token: 'private-token' }, url: 'https://private.example/private-uid',
      }); };
      const custom = adapter({
        publishImage: async () => { writes++; deny(); }, publishVideo: async () => { writes++; deny(); },
        ...(operation === 'friends' ? { friends: async () => deny() } : {}),
        ...(operation === 'refresh' ? {
          login: async () => ({ localId: 'self', idToken: 'private-token', refreshToken: 'private-refresh', expiresAt: Date.now() }),
          refresh: async () => deny(),
        } : {}),
      });
      const { request } = await browser(t, custom);
      await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
      const result = await request(kind === 'video' ? '/api/publish-video' : '/api/publish', {
        caption: '', recipients: ['friend1'], ...(kind === 'video' ? { video, thumbnail: image, duration: 1 } : { image }),
      });
      assert.equal(result.res.status, 403, `${kind}/${operation}`);
      assert.equal(result.data.error.code, 'ACCESS_DENIED');
      assert.equal(result.data.error.message, message);
      assert.equal(result.data.error.stage, operation);
      assert.equal(result.data.error.status, result.res.status);
      assert.equal(result.data.error.upstreamStatus, 403);
      assert.equal(result.data.error.service, operation === 'refresh' ? 'firebase-auth'
        : ['friends', 'postMomentV2'].includes(operation) ? 'locket' : 'firebase-storage');
      assert.match(result.data.error.details, /HTTP 403/);
      assert.doesNotMatch(JSON.stringify(result.data), /private-|https:|Authorization|App.?Check/i);
      assert.equal(writes, ['friends', 'refresh'].includes(operation) ? 0 : 1, 'a denial never retries a publish');
    }
  }
});

test('publish diagnostics omit unlisted operations and never decorate errors from other routes', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  let operation;
  const denied = async () => { throw Object.assign(new Error('private-token https://private.example/private-uid'), {
    code: 'ACCESS_DENIED', status: 403, operation, stage: 'private-stage', token: 'private-token',
  }); };
  const { request } = await browser(t, adapter({ publishImage: denied, feed: denied }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const expected = { error: { code: 'ACCESS_DENIED', message: 'Máy chủ Locket chưa cho phép yêu cầu này từ bản app thử nghiệm.' } };
  for (const value of [undefined, '', '__proto__', 'constructor', 'videoUploadStart',
    'https://private.example/private-uid?token=private-token', { name: 'uploadStart' }]) {
    operation = value;
    const result = await request('/api/publish', { image, caption: '', recipients: ['friend1'] });
    assert.equal(result.res.status, 403);
    assert.deepEqual(result.data, { error: { ...expected.error, status: 403 } });
    assert.doesNotMatch(JSON.stringify(result.data), /private-|https:|App.?Check/i);
  }
  operation = 'uploadStart';
  assert.deepEqual((await request('/api/feed')).data, expected);
});

test('invalid JPEG and oversized payloads are rejected before sending upstream', () => {
  assert.throws(() => decodeImage('data:image/jpeg;base64,/9j/2Q=='), { code: 'INVALID_IMAGE' });
  assert.throws(() => decodeImage('data:image/png;base64,aGVsbG8='), { code: 'INVALID_IMAGE' });
  assert.throws(() => decodeImage('data:image/jpeg;base64,' + Buffer.alloc(1_048_576).toString('base64')), { code: 'IMAGE_TOO_LARGE' });
});

test('video JSON stays below the serverless request limit and oversized MP4 is rejected before upload', async t => {
  let uploads = 0;
  const { request } = await browser(t, adapter({ publishVideo: async () => { uploads++; return { moment: { id: 'unexpected' } }; } }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const bytes = Buffer.alloc(MAX_VIDEO_BYTES + 1);
  Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex').copy(bytes);
  const video = `data:video/mp4;base64,${bytes.toString('base64')}`;
  const thumbnail = `data:image/jpeg;base64,${(await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64')}`;
  const result = await request('/api/publish-video', { video, thumbnail, caption: '', duration: 1, recipients: ['friend1'] });
  assert.equal(result.res.status, 413);
  assert.equal(result.data.error.code, 'BODY_TOO_LARGE');
  assert.equal(uploads, 0);
});

test('remote image URLs are restricted to HTTPS', async t => {
  const { request } = await browser(t, adapter({ feed: async () => ({ moments: [{ id: 'bad', imageUrl: 'javascript:alert(1)', videoUrl: 'http://localhost/private' }] }) }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const { data } = await request('/api/feed');
  assert.equal(data.moments[0].imageUrl, '');
  assert.equal(data.moments[0].videoUrl, '');
});

test('profile edits require auth and CSRF, confirm the same account and return only safe fields', async t => {
  let calls = 0;
  const { request } = await browser(t, adapter({ updateProfile: async (auth, changes) => {
    calls++;
    assert.equal(auth.localId, 'self');
    assert.deepEqual(changes, { firstName: 'New', lastName: 'Name' });
    return { updated: true, user: { uid: 'self', name: 'New Name', firstName: 'New', lastName: 'Name',
      birthdate: '2000-01-02', idToken: 'private-id-token' } };
  } }));
  const changes = { firstName: 'New', lastName: 'Name' };
  assert.equal((await request('/api/profile', changes)).res.status, 401);
  await request('/api/login', { identifier: 'owner@example.com', password: 'test-password' });
  assert.equal((await request('/api/profile', changes, { 'X-CSRF-Token': 'wrong' })).res.status, 403);
  const result = await request('/api/profile', changes);
  assert.equal(result.res.status, 200);
  assert.equal(result.data.updated, true);
  assert.equal(result.data.user.firstName, 'New');
  assert.equal(result.data.user.birthdate, '2000-01-02');
  assert.doesNotMatch(JSON.stringify(result.data), /private-id-token/);
  assert.equal((await request('/api/session')).data.user.name, 'New Name');
  assert.equal(calls, 1);
});

test('profile route refuses unconfirmed or different-account write results and unsupported notifications stay explicit', async t => {
  for (const result of [{ updated: false }, { updated: true, user: { uid: 'other' } }]) {
    const { request } = await browser(t, adapter({ updateProfile: async () => result,
      notifications: async () => { throw Object.assign(new Error('Unsupported inbox'), { code: 'NOT_IMPLEMENTED', status: 501 }); } }));
    assert.equal((await request('/api/notifications')).res.status, 401);
    await request('/api/login', { identifier: 'owner@example.com', password: 'test-password' });
    assert.equal((await request('/api/profile', { firstName: 'New' })).res.status, 502);
    const inbox = await request('/api/notifications');
    assert.equal(inbox.res.status, 501);
    assert.equal(inbox.data.error.code, 'NOT_IMPLEMENTED');
    assert.equal(inbox.data.notifications, undefined);
  }
});


test('friend refresh keeps genuine metadata but removes friendships absent from the latest list', async t => {
  let loads = 0;
  const known = [];
  const {request} = await browser(t, adapter({friends: async(_session,{knownProfiles})=>{
    known.push(structuredClone(knownProfiles));
    return {friends: ++loads === 1 ? [
      {uid:'a',name:'An Nguyễn',username:'an',avatarUrl:'https://example.test/an.jpg'},
      {uid:'removed',name:'Old friend'},
    ] : [{uid:'a',name:'Bạn Locket'}, {uid:'b',name:'Bình'}],warnings:loads>1?[{code:'UPSTREAM_TIMEOUT'}]:[]};
  }}));
  await request('/api/login',{email:'owner@example.com',password:'private-password'});
  const first=await request('/api/friends'); assert.equal(first.data.friends.length,2);
  const next=await request('/api/friends');
  assert.deepEqual(next.data.friends.map(f=>f.id),['a','b']);
  assert.equal(next.data.friends[0].name,'An Nguyễn');
  assert.equal(next.data.friends[0].username,'an');
  assert.equal(next.data.friends[0].avatar,'https://example.test/an.jpg');
  assert.match(next.data.warning,/chưa tải được/);
  assert.deepEqual(known[0],[]);
  assert.deepEqual(known[1],first.data.friends, 'trusted session metadata is available for incremental hydration');
});

test('the bundled admin frame catalog manifest is served locally without starting an account session', async t => {
  const {request} = await browser(t);
  const result = await request('/frame-library.json');
  assert.equal(result.res.status,200);
  assert.match(result.res.headers.get('content-type'),/^application\/json/);
  assert.equal(result.res.headers.get('set-cookie'),null);
  assert.ok(result.data.frames.length > 0);
  assert.ok(result.data.frames.every(frame => frame.localImageUrl?.startsWith('/assets/optimized/')));
});

test('canonical publish routes refresh both media types and return only confirmed IDs and media URLs', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const video = 'data:video/mp4;base64,' + Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex').toString('base64');
  let refreshes = 0, writes = 0;
  const publish = async auth => {
    writes++;
    assert.equal(auth.idToken, `refreshed-${writes}`);
    return { moment: { id: `confirmed-${writes}`, imageUrl: 'https://firebasestorage.googleapis.com/image', videoUrl: 'https://firebasestorage.googleapis.com/video' } };
  };
  const { request } = await browser(t, adapter({
    refresh: async auth => ({ ...auth, idToken: `refreshed-${++refreshes}`, expiresAt: Date.now() + 3_600_000 }),
    publishImage: publish, publishVideo: publish,
  }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  for (const path of ['/api/locket/post-moment', '/api/locket/post-video']) {
    const result = await request(path, { image, video, thumbnail: image, duration: 1, caption: '', recipients: ['friend1'] });
    assert.equal(result.res.status, 200);
    assert.equal(result.data.published, true);
    assert.equal(result.data.id, `confirmed-${writes}`);
    assert.equal(result.data.imageUrl, 'https://firebasestorage.googleapis.com/image');
    assert.doesNotMatch(JSON.stringify(result.data), /idToken|refreshToken|refreshed-/);
  }
  assert.equal(refreshes, 2);
  assert.equal(writes, 2);
});

test('a publish adapter without a remote moment ID cannot produce a success response', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  let writes = 0;
  const { request } = await browser(t, adapter({ publishImage: async () => { writes++; return {}; } }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const result = await request('/api/locket/post-moment', { image, caption: '', recipients: ['friend1'] });
  assert.equal(result.res.status, 502);
  assert.equal(result.data.error.code, 'PUBLISH_UNCONFIRMED');
  assert.equal(result.data.published, undefined);
  assert.equal(writes, 1);
});

test('photo publish forwards validated native caption metadata while keeping plain captions unchanged', async t => {
  const published = [];
  const goldMember = { uid: 'self', tier: 'gold', isGold: true, tierExpiresAt: null, isBlocked: false };
  const adminStore = { getMember: async () => goldMember, upsertMember: async () => goldMember, recordUpload: async () => {} };
  const { request } = await browser(t, adapter({ publishImage: async (_session, payload) => { published.push(payload); return { id: 'styled-moment' }; } }), { adminStore });
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const caption = '💖 Yêu bản thân mỗi ngày 🌸';
  const styled = await request('/api/publish', { image, caption, recipients: ['friend1'],
    captionStyle: { text: '  Yêu bản thân mỗi ngày 🌸  ', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' } });
  assert.equal(styled.res.status, 200);
  assert.equal(styled.data.published, true);
  assert.equal(published[0].caption, caption);
  assert.deepEqual(published[0].captionStyle, { text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', colors: ['#FF758C', '#FF7EB3'], textColor: '#FFFFFF' });
  assert.deepEqual(published[0].recipients, ['friend1']);
  const plain = await request('/api/publish', { image, caption: 'Hello', recipients: ['friend1'] });
  assert.equal(plain.res.status, 200);
  assert.equal(published[1].caption, 'Hello');
  assert.equal(Object.hasOwn(published[1], 'captionStyle'), false);
  assert.equal(published.length, 2);
});

test('photo publish rejects malformed or mismatched native caption styles before adapter activity', async t => {
  let uploads = 0, refreshes = 0, friendReads = 0;
  const { request } = await browser(t, adapter({
    publishImage: async () => { uploads++; return { id: 'unexpected' }; },
    refresh: async auth => { refreshes++; return auth; },
    friends: async () => { friendReads++; return { friends: [{ uid: 'friend1' }] }; },
  }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const style = { text: 'Hello', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' };
  const before = { uploads, refreshes, friendReads };
  for (const captionStyle of [{ ...style, text: 'Another caption' }, { ...style, colors: ['red', '#ffffff'] },
    { ...style, background: { colors: ['red'] } }, { ...style, text: '<img src=x>' }]) {
    const result = await request('/api/publish', { image, caption: '💖 Hello', captionStyle, recipients: ['friend1'] });
    assert.equal(result.res.status, 400);
    assert.equal(result.data.error.code, 'INVALID_CAPTION_STYLE');
  }
  assert.deepEqual({ uploads, refreshes, friendReads }, before);
});
