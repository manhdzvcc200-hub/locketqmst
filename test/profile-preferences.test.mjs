import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApp } from '../src/server.mjs';

const origin = 'https://locketqmst.vercel.app';
const sessionId = 'a'.repeat(64), csrfToken = 'b'.repeat(64);
function harness({ authenticated = true, profileStore, missingStore = false } = {}) {
  const calls = [];
  const record = { id: sessionId, csrfToken, createdAt: Date.now(), lastActive: Date.now(), expiresAt: Date.now() + 60_000,
    ...(authenticated ? { auth: { localId: 'owner', idToken: 'server-private', refreshToken: 'refresh-private', expiresAt: Date.now() + 60_000,
      profile: { uid: 'owner', name: 'Verified Person', username: 'verified_username' } } } : {}) };
  const sessionStore = {
    async open(id) { assert.equal(id, sessionId); return { record: structuredClone(record), owner: 'lease' }; },
    async finish() {},
  };
  const store = profileStore || {
    async list(ids) { calls.push({ action: 'list', ids }); return []; },
    async upsert(row) { calls.push({ action: 'upsert', row }); return { user_id: row.user_id, show_gold_badge: row.show_gold_badge }; },
  };
  const app = createApp({ adapter: {}, publicOrigin: origin, sessionStore, ...(missingStore ? {} : { profileStore: store }) });
  const request = async (path, { method = 'GET', body, csrf = csrfToken, source = origin } = {}) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method; req.url = path;
    req.headers = { host: 'locketqmst.vercel.app', cookie: `luma_session=${sessionId}`, origin: source,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }), 'x-csrf-token': csrf };
    req.socket = { remoteAddress: '203.0.113.4', encrypted: false };
    const res = { headers: {}, headersSent: false,
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, headers = {}) { this.status = status; this.headersSent = true; for (const [key, value] of Object.entries(headers)) this.setHeader(key, value); },
      end(body) { this.body = body; this.headersSent = true; },
    };
    await app.listeners('request')[0](req, res);
    return { status: res.status, headers: res.headers, data: JSON.parse(res.body) };
  };
  return { request, calls };
}

test('own preferences default false and updates derive identity and display metadata from server session', async () => {
  const h = harness();
  assert.deepEqual((await h.request('/api/profile-preferences')).data, { user_id: 'owner', show_gold_badge: false });
  const updated = await h.request('/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true } });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.data, { user_id: 'owner', show_gold_badge: true });
  assert.deepEqual(h.calls, [{ action: 'list', ids: ['owner'] }, { action: 'upsert', row: { user_id: 'owner', username: 'verified_username', display_name: 'Verified Person', show_gold_badge: true } }]);
  assert.equal(updated.headers['cache-control'], 'no-store');
  assert.doesNotMatch(JSON.stringify(updated.data), /server-private|refresh-private/);
});

test('saved own preference is read from storage', async () => {
  const h = harness({ profileStore: { async list(ids) { assert.deepEqual(ids, ['owner']); return [{ user_id: 'owner', show_gold_badge: true }]; } } });
  assert.deepEqual((await h.request('/api/profile-preferences')).data, { user_id: 'owner', show_gold_badge: true });
});

test('ordinary users cannot enable Gold and request payloads cannot supply entitlement', async () => {
  let writes = 0;
  const h = harness({ profileStore: { async upsert(row) {
    writes++;
    assert.equal(row.user_id, 'owner');
    assert.equal(Object.hasOwn(row, 'is_gold'), false);
    throw Object.assign(new Error('private database details'), { status: 403, code: 'GOLD_REQUIRED' });
  } } });
  const denied = await h.request('/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true } });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.error.code, 'GOLD_REQUIRED');
  assert.doesNotMatch(JSON.stringify(denied.data), /private database|server-private|refresh-private/);
  for (const key of ['is_gold', 'isGold', 'gold', 'role', 'is_admin', 'subscription_status']) {
    const injected = await h.request('/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true, [key]: true } });
    assert.equal(injected.status, 400, key);
  }
  assert.equal(writes, 1);
});

test('owner overrides, unexpected metadata and nonboolean preference input are rejected before writing', async () => {
  const h = harness();
  for (const body of [
    { user_id: 'someone_else', show_gold_badge: true }, { username: 'fake', show_gold_badge: true },
    { show_gold_badge: 'true' }, { show_gold_badge: 1 }, {}, { show_gold_badge: null },
  ]) {
    const response = await h.request('/api/profile-preferences', { method: 'POST', body });
    assert.equal(response.status, 400);
    assert.equal(response.data.error.code, 'INVALID_INPUT');
  }
  assert.equal(h.calls.length, 0);
});

test('anonymous users cannot read public badge batches or own preferences or change them', async () => {
  const h = harness({ authenticated: false });
  for (const [path, options] of [
    ['/api/profile-preferences', {}], ['/api/user-profiles?ids=owner', {}],
    ['/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true } }],
  ]) {
    const result = await h.request(path, options);
    assert.equal(result.status, 401);
    assert.equal(result.data.error.code, 'AUTH_REQUIRED');
  }
  assert.equal(h.calls.length, 0);
});

test('preference updates enforce CSRF and exact same origin before storing', async () => {
  const h = harness();
  for (const options of [{ csrf: '0'.repeat(64) }, { source: 'https://evil.example' }]) {
    const result = await h.request('/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true }, ...options });
    assert.equal(result.status, 403);
    assert.match(result.data.error.code, /CSRF_REJECTED|ORIGIN_REJECTED/);
  }
  assert.equal(h.calls.length, 0);
});

test('badge batches accept valid public IDs up to 100 and return only requested public fields', async () => {
  const h = harness({ profileStore: { async list(ids) {
    assert.deepEqual(ids, ['friend-one', 'stranger_2']);
    return [{ user_id: 'friend-one', show_gold_badge: true }, { user_id: 'stranger_2', show_gold_badge: false }];
  } } });
  const result = await h.request('/api/user-profiles?ids=friend-one,stranger_2,friend-one');
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, { profiles: [{ user_id: 'friend-one', show_gold_badge: true }, { user_id: 'stranger_2', show_gold_badge: false }] });
  const hundred = Array.from({ length: 100 }, (_, i) => `user${i}`);
  const boundary = harness({ profileStore: { async list(ids) { assert.deepEqual(ids, hundred); return []; } } });
  assert.equal((await boundary.request(`/api/user-profiles?ids=${hundred.join(',')}`)).status, 200);
  const invalid = harness();
  for (const ids of ['', 'owner,,friend', 'owner.bad', 'owner%29%2Cuser_id.eq.other', 'a'.repeat(129), Array.from({ length: 101 }, (_, i) => `user${i}`).join(',')]) {
    const response = await invalid.request(`/api/user-profiles?ids=${ids}`);
    assert.equal(response.status, 400);
  }
  assert.equal(invalid.calls.length, 0);
});

test('missing storage and backend outages fail safely without a local preference fallback', async () => {
  const unavailable = () => { throw Object.assign(new Error('private Supabase secret'), { status: 503, code: 'PROFILE_STORE_UNAVAILABLE' }); };
  for (const h of [harness({ missingStore: true }), harness({ profileStore: { list: unavailable, upsert: unavailable } })]) {
    for (const [path, options] of [
      ['/api/profile-preferences', {}], ['/api/user-profiles?ids=owner', {}],
      ['/api/profile-preferences', { method: 'POST', body: { show_gold_badge: true } }],
    ]) {
      const response = await h.request(path, options);
      assert.equal(response.status, 503);
      assert.equal(response.data.error.code, 'PROFILE_STORE_UNAVAILABLE');
      assert.doesNotMatch(response.data.error.message, /private|Supabase|secret/);
    }
  }
});
