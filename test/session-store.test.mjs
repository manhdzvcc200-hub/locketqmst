import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createSupabaseSessionStore } from '../src/session-store.mjs';

const id = value => value.repeat(64);
function fixture() {
  let clock = 1_800_000_000_000;
  const rows = new Map(), calls = [], loginBuckets = new Map();
  const fetchImpl = async (url, options) => {
    const action = new URL(url).pathname.split('luma_session_')[1];
    const body = JSON.parse(options.body);
    calls.push({ action, body, options, url });
    const row = rows.get(body.p_id);
    const held = row && row.owner === body.p_owner && row.leaseUntil > clock && row.record.expiresAt > clock;
    let result;
    if (action === 'check_login_attempt') {
      let bucket = loginBuckets.get(body.p_address_hash);
      if (!bucket || bucket.until <= clock) { bucket = { count: 0, until: clock + 15 * 60_000 }; loginBuckets.set(body.p_address_hash, bucket); }
      bucket.count = Math.min(bucket.count + 1, 9);
      result = bucket.count <= 8;
    } else if (action === 'create') {
      assert.equal(rows.has(body.p_record.id), false);
      rows.set(body.p_record.id, { record: structuredClone(body.p_record), owner: body.p_owner, leaseUntil: clock + 150_000 });
      result = true;
    } else if (action === 'open') {
      if (!row || row.record.expiresAt <= clock) result = { state: 'missing' };
      else if (row.leaseUntil > clock) result = { state: 'busy' };
      else {
        row.owner = body.p_owner; row.leaseUntil = clock + 150_000;
        result = { state: 'ok', record: structuredClone(row.record) };
      }
    } else if (action === 'finish') {
      result = Boolean(held);
      if (held) { row.record = structuredClone(body.p_record); row.owner = null; row.leaseUntil = 0; }
    } else if (action === 'rotate') {
      result = Boolean(held);
      if (held) {
        assert.equal(rows.has(body.p_record.id), false);
        rows.delete(body.p_id);
        rows.set(body.p_record.id, { record: structuredClone(body.p_record), owner: null, leaseUntil: 0 });
      }
    } else if (action === 'remove') {
      result = Boolean(held);
      if (held) rows.delete(body.p_id);
    } else if (action === 'list') {
      result = [...rows.values()].filter(value => value.record.expiresAt > clock).map(value => structuredClone(value.record));
    } else if (action === 'revoke') {
      result = 0;
      for (const [key, value] of rows) {
        if (value.record.auth?.localId === body.p_account_id || value.record.auth?.profile?.uid === body.p_account_id) {
          rows.delete(key); result++;
        }
      }
    } else throw new Error('Unknown RPC');
    return new Response(JSON.stringify(result), { status: 200 });
  };
  let afterPause;
  const client = () => createSupabaseSessionStore({ url: 'https://dedicated.supabase.co', serviceRoleKey: 'test.service.key', fetchImpl, now: () => clock, pause: async milliseconds => { clock += milliseconds; await afterPause?.(); } });
  const record = character => ({ id: id(character), csrfToken: id('f'), createdAt: clock, lastActive: clock, expiresAt: clock + 8 * 60 * 60_000 });
  return { client, record, rows, calls, now: () => clock, advance: milliseconds => { clock += milliseconds; }, onPause: callback => { afterPause = callback; } };
}
const rejectsStore = promise => assert.rejects(promise, error => error.status === 503 && error.code === 'SESSION_STORE_UNAVAILABLE');

test('login attempts share a fixed limit across instances, hash addresses and recover after fifteen minutes', async () => {
  const f = fixture();
  const address = '203.0.113.42';
  const results = await Promise.all(Array.from({ length: 16 }, () => f.client().checkLoginAttempt(address)));
  assert.equal(results.filter(Boolean).length, 8);
  assert.equal(await f.client().checkLoginAttempt(address), false);
  assert.equal(await f.client().checkLoginAttempt('203.0.113.43'), true);
  const call = f.calls[0];
  assert.equal(call.action, 'check_login_attempt');
  assert.deepEqual(call.body, { p_address_hash: createHash('sha256').update(address).digest('hex') });
  assert.equal(JSON.stringify(call.body).includes(address), false);
  f.advance(15 * 60_000 - 1);
  assert.equal(await f.client().checkLoginAttempt(address), false);
  f.advance(1);
  assert.equal(await f.client().checkLoginAttempt(address), true);
});

test('login limiter fails closed on storage outages, malformed responses and invalid addresses', async () => {
  for (const value of [null, {}, [], 'true', 1]) {
    const store = createSupabaseSessionStore({ url: 'https://dedicated.supabase.co', serviceRoleKey: 'secret',
      fetchImpl: async () => new Response(JSON.stringify(value)) });
    await rejectsStore(store.checkLoginAttempt('203.0.113.42'));
  }
  const store = createSupabaseSessionStore({ url: 'https://dedicated.supabase.co', serviceRoleKey: 'secret',
    fetchImpl: async () => { throw new Error('private upstream diagnostic'); } });
  await rejectsStore(store.checkLoginAttempt('203.0.113.42'));
  for (const value of ['', undefined, 'a'.repeat(257)]) await rejectsStore(store.checkLoginAttempt(value));
});

test('independent clients preserve CSRF and auth across instances without serializing runtime state', async () => {
  const f = fixture(), first = f.client(), second = f.client();
  const record = { ...f.record('a'), friends: [{ id: 'private-cache' }], publishing: true, password: 'must-not-save', refreshPromise: Promise.resolve() };
  const guest = await first.create(record);
  await first.finish(guest);
  const fromOtherInstance = await second.open(record.id);
  assert.equal(fromOtherInstance.record.csrfToken, record.csrfToken);
  assert.deepEqual(Object.keys(fromOtherInstance.record).sort(), ['createdAt', 'csrfToken', 'expiresAt', 'id', 'lastActive'].sort());
  fromOtherInstance.record.auth = { localId: 'account-a', idToken: 'server-only-token', refreshToken: 'server-only-refresh' };
  await second.finish(fromOtherInstance);
  const afterRestart = await f.client().open(record.id);
  assert.equal(afterRestart.record.auth.localId, 'account-a');
  assert.equal(afterRestart.record.auth.refreshToken, 'server-only-refresh');
  assert.notEqual(afterRestart.owner, fromOtherInstance.owner);
  await first.finish(afterRestart);
  assert.equal(f.calls[0].url, 'https://dedicated.supabase.co/rest/v1/rpc/luma_session_create');
  assert.equal(f.calls[0].options.redirect, 'error');
  assert.equal(f.calls[0].options.headers.Authorization, 'Bearer test.service.key');
  assert.equal(f.calls[0].options.headers.apikey, 'test.service.key');
});

test('held session blocks a second instance for at most thirty seconds and expired leases recover', async () => {
  const f = fixture(), store = f.client();
  const handle = await store.create(f.record('a'));
  const before = f.now();
  await rejectsStore(f.client().open(handle.record.id));
  assert.equal(f.now() - before, 30_000);
  assert.ok(f.calls.filter(call => call.action === 'open').length <= 36, 'busy sessions must not poll every 150 ms');
  f.advance(150_000);
  const recovered = await f.client().open(handle.record.id);
  assert.ok(recovered);
  assert.notEqual(recovered.owner, handle.owner);
  await rejectsStore(store.finish(handle));
  await store.finish(recovered);
});

test('a queued account request waits for a slower read then receives its saved credentials', async () => {
  const f = fixture(), first = f.client(), second = f.client();
  const handle = await first.create(f.record('a'));
  const started = f.now();
  let released = false;
  f.onPause(async () => {
    if (!released && f.now() - started >= 6000) {
      released = true;
      handle.record.auth = { localId: 'same-account', idToken: 'fresh-server-token', refreshToken: 'fresh-refresh-token' };
      await first.finish(handle);
    }
  });
  const queued = await second.open(handle.record.id);
  assert.equal(released, true);
  assert.ok(f.now() - started >= 6000 && f.now() - started <= 7200);
  assert.ok(f.calls.filter(call => call.action === 'open').length <= 10);
  assert.equal(queued.record.auth.idToken, 'fresh-server-token');
  assert.equal(queued.record.csrfToken, handle.record.csrfToken);
  await second.finish(queued);
});

test('rotation and logout cannot be undone by stale requests', async () => {
  const f = fixture(), store = f.client();
  const guest = await store.create(f.record('a'));
  const next = { ...f.record('b'), auth: { localId: 'account-a', idToken: 'secret', refreshToken: 'secret-refresh' } };
  await store.rotate(guest, next);
  assert.equal(await store.open(guest.record.id), null);
  await rejectsStore(store.finish(guest));
  const signedIn = await f.client().open(next.id);
  assert.equal(signedIn.record.auth.localId, 'account-a');
  await store.remove(signedIn);
  await rejectsStore(store.finish(signedIn));
  await rejectsStore(store.rotate(signedIn, f.record('c')));
  assert.equal(await f.client().open(next.id), null);
  assert.equal(f.rows.size, 0);
});

test('stored sessions keep only restorable fields and admin summaries omit private session material', async () => {
  const f = fixture(), store = f.client();
  const profile = { uid: 'owner', name: 'An', avatarUrl: 'https://example.test/image', birthdate: null };
  const pendingVideo = { digest: 'd'.repeat(64), expiresAt: f.now() + 3000 };
  const expected = { localId: 'owner', idToken: 'test-token', refreshToken: 'test-refresh',
    expiresAt: f.now() + 5000, lifetimeGoldChecked: true, profile, pendingVideo };
  const next = { ...f.record('b'), auth: { ...expected, password: 'discard', request: { body: 'discard' },
    profile: { ...profile, username: { diagnostic: 'discard' }, friends: ['discard'] },
    pendingVideo: { ...pendingVideo, uploadUrl: 'discard' } } };
  await store.rotate(await store.create(f.record('a')), next);
  assert.deepEqual(f.calls.at(-1).body.p_record.auth, expected);
  const restored = await store.open(next.id);
  assert.deepEqual(restored.record.auth, expected);
  restored.record.auth.diagnostic = 'discard';
  await store.finish(restored);
  assert.deepEqual(f.calls.at(-1).body.p_record.auth, expected);
  assert.deepEqual(await store.list(), [{ createdAt: next.createdAt, lastActive: next.lastActive,
    expiresAt: next.expiresAt, auth: { localId: 'owner' } }]);
});

test('account revocation deletes every matching session, including an in-flight lease', async () => {
  const f = fixture(), store = f.client();
  const handles = [];
  for (const [character, auth] of [['a', { localId: 'revoke-me' }], ['b', { profile: { uid: 'revoke-me' } }], ['c', { localId: 'keep-me' }]]) {
    handles.push(await store.create({ ...f.record(character), auth }));
  }
  assert.equal((await store.list()).length, 3);
  assert.equal(await store.revoke('revoke-me'), 2);
  assert.equal((await store.list()).length, 1);
  await rejectsStore(store.finish(handles[0]));
  await rejectsStore(store.finish(handles[1]));
  await store.finish(handles[2]);
  f.advance(8 * 60 * 60_000);
  assert.equal(await store.open(id('c')), null);
  assert.deepEqual(await store.list(), []);
});

test('outages, malformed responses, redirects and expired handles fail closed without exposing upstream details', async () => {
  for (const fetchImpl of [
    async () => { throw new Error('private upstream token secret'); },
    async () => new Response('private database detail', { status: 403 }),
    async () => new Response('not JSON', { status: 200 }),
    async () => new Response(JSON.stringify({ state: 'unknown' }), { status: 200 }),
  ]) {
    const store = createSupabaseSessionStore({ url: 'https://dedicated.supabase.co', serviceRoleKey: 'secret', fetchImpl });
    await assert.rejects(store.open(id('a')), error => error.status === 503 && error.code === 'SESSION_STORE_UNAVAILABLE' && !/private|token|secret|database/.test(error.message));
  }
  for (const url of ['http://dedicated.supabase.co', 'https://user:password@dedicated.supabase.co', 'https://dedicated.supabase.co/path', 'https://dedicated.supabase.co?key=secret']) {
    assert.throws(() => createSupabaseSessionStore({ url, serviceRoleKey: 'secret' }), /SUPABASE_URL/);
  }
});

test('database migration restricts all RPCs to the server role and guards writes by live lease owner', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261209_sessions.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.luma_sessions enable row level security/i);
  assert.match(sql, /revoke all on public\.luma_sessions from public, anon, authenticated/i);
  assert.equal((sql.match(/security definer set search_path = ''/gi) || []).length, 7);
  assert.match(sql, /revoke all on function[\s\S]*from public, anon, authenticated;/i);
  assert.match(sql, /grant execute on function[\s\S]*to service_role;/i);
  for (const name of ['finish', 'rotate', 'remove']) {
    const body = sql.split(`function public.luma_session_${name}`)[1].split('$$;')[0];
    assert.match(body, /lease_owner = p_owner and lease_until > now\(\)/);
  }
  assert.doesNotMatch(sql, /on conflict|create policy/i);
});
