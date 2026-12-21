import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseProfileStore } from '../src/profile-store.mjs';

const rejected = promise => assert.rejects(promise, error => error.code === 'PROFILE_STORE_UNAVAILABLE' && error.status === 503);
const saved = (overrides = {}) => ({ user_id: 'owner', show_gold_badge: true, is_gold: true, ...overrides });
function fixture({ key = 'sb_secret_server_only', replies = [[saved({ display_name: 'Private extra' })]] } = {}) {
  const calls = [];
  const store = createSupabaseProfileStore({ url: 'https://locket-project.supabase.co', serviceRoleKey: key,
    fetchImpl: async (url, options) => {
      calls.push({ url: new URL(url), ...options });
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : new Response(JSON.stringify(reply));
    } });
  return { store, calls };
}

test('public badge reads return only IDs and verified badge booleans using server-only headers', async () => {
  for (const key of ['sb_secret_server_only', 'legacy.service.key']) {
    const { store, calls } = fixture({ key });
    assert.deepEqual(await store.list(['owner', 'friend', 'owner']), [{ user_id: 'owner', show_gold_badge: true }]);
    assert.equal(calls[0].url.origin, 'https://locket-project.supabase.co');
    assert.equal(calls[0].url.pathname, '/rest/v1/user_profiles');
    assert.equal(calls[0].url.searchParams.get('select'), 'user_id,show_gold_badge,is_gold');
    assert.equal(calls[0].url.searchParams.get('user_id'), 'in.(owner,friend)');
    assert.equal(calls[0].headers.apikey, key);
    assert.equal(calls[0].headers.Authorization, key.startsWith('sb_secret_') ? undefined : `Bearer ${key}`);
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].redirect, 'error');
  }
  assert.deepEqual(await fixture({ replies: [[saved({ is_gold: false })]] }).store.list(['owner']),
    [{ user_id: 'owner', show_gold_badge: false }]);
});

test('profile updates use the atomic entitlement-checking RPC without supplying Gold status', async () => {
  const { store, calls } = fixture({ replies: [{ state: 'ok', profile: saved() }] });
  assert.deepEqual(await store.upsert({ user_id: 'owner', username: 'verified_name', display_name: 'Verified Person', show_gold_badge: true }),
    { user_id: 'owner', show_gold_badge: true });
  assert.deepEqual(JSON.parse(calls[0].body), { p_user_id: 'owner', p_username: 'verified_name', p_display_name: 'Verified Person', p_show_gold_badge: true });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url.pathname, '/rest/v1/rpc/luma_profile_preferences_upsert');
  assert.equal(calls[0].url.search, '');
});

test('unverified Gold entitlement is rejected and cannot be granted through profile input', async () => {
  const { store, calls } = fixture({ replies: [{ state: 'gold_required' }] });
  const input = { user_id: 'owner', username: '', display_name: 'Owner', show_gold_badge: true };
  await assert.rejects(store.upsert(input), error => error.code === 'GOLD_REQUIRED' && error.status === 403);
  for (const key of ['is_gold', 'gold', 'gold_status', 'role', 'subscription']) {
    await assert.rejects(store.upsert({ ...input, [key]: true }), error => error.code === 'INVALID_INPUT');
  }
  assert.equal(calls.length, 1);
});

test('invalid identifiers, oversize batches and nonboolean preferences never contact Supabase', async () => {
  const { store, calls } = fixture();
  for (const ids of [null, ['a,b'], ['a.b'], [''], [123], ['a'.repeat(129)], Array.from({ length: 101 }, (_, i) => `user${i}`)]) {
    await assert.rejects(store.list(ids), error => error.code === 'INVALID_INPUT');
  }
  for (const show_gold_badge of ['true', 1, null, undefined]) {
    await assert.rejects(store.upsert({ user_id: 'owner', username: '', display_name: 'Person', show_gold_badge }), error => error.code === 'INVALID_INPUT');
  }
  for (const input of [null, [], 'owner']) await assert.rejects(store.upsert(input), error => error.code === 'INVALID_INPUT');
  assert.deepEqual(await store.list([]), []);
  assert.equal(calls.length, 0);
});

test('unrequested IDs, duplicate IDs and malformed rows fail closed', async () => {
  for (const reply of [
    [saved({ user_id: 'other' })], [saved({ user_id: 123 })], [saved({ show_gold_badge: 'false' })],
    [saved({ is_gold: undefined })], [saved({ is_gold: 'true' })], [saved(), saved()], saved(),
  ]) await rejected(fixture({ replies: [reply] }).store.list(['owner']));
});

test('upsert never reports success if the returned identity or preference differs', async () => {
  for (const reply of [[], { state: 'ok' }, { state: 'ok', profile: saved({ user_id: 'other' }) },
    { state: 'ok', profile: saved({ show_gold_badge: false }) }]) {
    await rejected(fixture({ replies: [reply] }).store.upsert({ user_id: 'owner', username: '', display_name: 'Person', show_gold_badge: true }));
  }
});

test('transport and database failures expose no upstream details', async () => {
  for (const reply of [new Error('private service secret'), new Response('private database details', { status: 403 }), new Response('not JSON')]) {
    await assert.rejects(fixture({ replies: [reply] }).store.list(['owner']), error => error.status === 503 && error.code === 'PROFILE_STORE_UNAVAILABLE' && !/private|secret|database/.test(error.message));
  }
  for (const url of ['http://locket-project.supabase.co', 'https://user:secret@locket-project.supabase.co', 'https://locket-project.supabase.co/path']) {
    assert.throws(() => createSupabaseProfileStore({ url, serviceRoleKey: 'server' }), /SUPABASE_URL/);
  }
});
