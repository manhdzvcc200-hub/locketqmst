import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSupabaseAdminStateStore } from '../src/admin-state-store.mjs';

const initial = () => ({ version: 1, credentials: null, content: { captions: [], frames: [] }, accounts: [], sessions: [], attempts: [] });
function fixture() {
  let clock = 1_800_000_000_000;
  const calls = [];
  const row = { state: initial(), owner: null, leaseUntil: 0 };
  let failFetch = false;
  const fetchImpl = async (url, options) => {
    if (failFetch) throw new Error('private upstream detail');
    const action = new URL(url).pathname.split('luma_admin_')[1];
    const body = JSON.parse(options.body);
    calls.push({ action, body, options, url });
    let result;
    if (action === 'open') {
      if (row.leaseUntil > clock) result = { state: 'busy' };
      else { row.owner = body.p_owner; row.leaseUntil = clock + 150_000; result = { state: 'ok', data: structuredClone(row.state) }; }
    } else if (action === 'finish') {
      result = row.owner === body.p_owner && row.leaseUntil > clock;
      if (result) { row.state = structuredClone(body.p_state); row.owner = null; row.leaseUntil = 0; }
    } else throw new Error('Unknown RPC');
    return new Response(JSON.stringify(result), { status: 200 });
  };
  const client = () => createSupabaseAdminStateStore({
    url: 'https://dedicated.supabase.co', serviceRoleKey: 'server.service.key', fetchImpl,
    now: () => clock, pause: async milliseconds => { clock += milliseconds; },
  });
  return { client, calls, row, now: () => clock, advance: ms => { clock += ms; }, set fail(value) { failFetch = value; } };
}
const rejectsStore = promise => assert.rejects(promise, error => error.status === 503 && error.code === 'ADMIN_STATE_STORE_UNAVAILABLE' && !/private|upstream/.test(error.message));

test('independent clients read and persist the single shared JSON state through server-only RPCs', async () => {
  const f = fixture(), first = f.client(), second = f.client();
  const handle = await first.open();
  assert.deepEqual(handle.state, initial());
  handle.state.credentials = { salt: 'a'.repeat(64), hash: 'b'.repeat(128) };
  handle.state.content.captions.push({ id: 'shared-caption', text: 'Hello' });
  handle.state.accounts.push({ id: 'account-1', loginCount: 1 });
  handle.state.sessions.push({ id: 'c'.repeat(64), csrfToken: 'd'.repeat(64), authenticated: true, expiresAt: 1_800_000_028_800_000 });
  handle.state.attempts.push({ address: '203.0.113.5', timestamps: [1_800_000_000_000] });
  await first.finish(handle, handle.state);

  const cold = await second.open();
  assert.notEqual(cold.owner, handle.owner);
  assert.deepEqual(cold.state, handle.state);
  assert.equal(f.calls[0].url, 'https://dedicated.supabase.co/rest/v1/rpc/luma_admin_open');
  assert.equal(f.calls[0].options.redirect, 'error');
  assert.equal(f.calls[0].options.headers.Authorization, 'Bearer server.service.key');
  assert.equal(f.calls[0].options.headers.apikey, 'server.service.key');
  await second.finish(cold, cold.state);
});

test('one request leases shared state, queued opens wait and expired leases recover', async () => {
  const f = fixture(), first = f.client(), second = f.client();
  const handle = await first.open();
  const start = f.now();
  await rejectsStore(second.open());
  assert.equal(f.now() - start, 30_000);
  f.advance(150_000);
  const recovered = await second.open();
  assert.notEqual(recovered.owner, handle.owner);
  await rejectsStore(first.finish(handle, handle.state));
  await second.finish(recovered, recovered.state);
});

test('invalid states and storage failures fail closed without exposing upstream details', async () => {
  const f = fixture(), store = f.client();
  const handle = await store.open();
  const badSession = change => {
    const state = initial(); state.sessions.push({ id: 'a'.repeat(64), csrfToken: 'b'.repeat(64), authenticated: false, expiresAt: 1_800_000_000_000 });
    change(state.sessions[0]); return state;
  };
  const duplicateSessions = badSession(() => {}); duplicateSessions.sessions.push({ ...duplicateSessions.sessions[0] });
  const badAttempt = change => {
    const state = initial(); state.attempts.push({ address: '203.0.113.5', timestamps: [1_800_000_000_000] });
    change(state.attempts[0]); return state;
  };
  const duplicateAttempts = badAttempt(() => {}); duplicateAttempts.attempts.push({ ...duplicateAttempts.attempts[0] });
  const manyAttempts = initial();
  manyAttempts.attempts = Array.from({ length: 2_001 }, (_, index) => ({ address: `address-${index}`, timestamps: [] }));
  const manySessions = initial();
  manySessions.sessions = Array.from({ length: 10_001 }, (_, index) => ({
    id: index.toString(16).padStart(64, '0'), csrfToken: 'b'.repeat(64), authenticated: false, expiresAt: 1_800_000_000_000,
  }));
  for (const state of [null, [], { ...initial(), version: 2 }, { ...initial(), credentials: { salt: 'x', hash: 'y' } }, { ...initial(), hidden: true },
    { ...initial(), sessions: {} }, badSession(session => { session.id = 'invalid'; }), badSession(session => { session.csrfToken = 'invalid'; }),
    badSession(session => { session.id = ['a'.repeat(64)]; }), badSession(session => { session.csrfToken = ['b'.repeat(64)]; }),
    badSession(session => { session.authenticated = 'false'; }), badSession(session => { session.expiresAt = 1.5; }),
    badSession(session => { session.expiresAt = -1; }),
    badSession(session => { session.extra = true; }), duplicateSessions, manySessions,
    { ...initial(), attempts: {} }, badAttempt(attempt => { attempt.address = ''; }),
    badAttempt(attempt => { attempt.address = 'x'.repeat(129); }), badAttempt(attempt => { attempt.address = 123; }),
    badAttempt(attempt => { attempt.timestamps = [0, 1, 2, 3, 4, 5]; }), badAttempt(attempt => { attempt.timestamps = [-1]; }),
    badAttempt(attempt => { attempt.timestamps = [1.5]; }), badAttempt(attempt => { attempt.timestamps = ['123']; }),
    badAttempt(attempt => { attempt.extra = true; }), duplicateAttempts, manyAttempts]) {
    await rejectsStore(store.finish(handle, state));
  }
  f.fail = true;
  await rejectsStore(store.open());
  f.fail = false;
  await store.finish(handle, handle.state);
});

test('configuration and migration restrict admin data to the service role and live lease owner', async () => {
  for (const url of ['http://dedicated.supabase.co', 'https://user:password@dedicated.supabase.co', 'https://dedicated.supabase.co/path', 'https://dedicated.supabase.co?key=secret']) {
    assert.throws(() => createSupabaseAdminStateStore({ url, serviceRoleKey: 'secret' }), /SUPABASE_URL/);
  }
  const sql = await readFile(new URL('../supabase/migrations/20261211_admin_state.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter table public\.luma_admin_state enable row level security/i);
  assert.match(sql, /revoke all on public\.luma_admin_state from public, anon, authenticated/i);
  assert.equal((sql.match(/security definer set search_path = ''/gi) || []).length, 2);
  assert.match(sql, /revoke all on function[\s\S]*from public, anon, authenticated;/i);
  assert.match(sql, /grant execute on function[\s\S]*to service_role;/i);
  assert.match(sql, /lease_owner = p_owner and lease_until > clock_timestamp\(\)/i);
  assert.match(sql, /"sessions":\[\]/i);
  assert.match(sql, /"attempts":\[\]/i);
  assert.match(sql, /jsonb_array_length\(p_state->'sessions'\) > 10000/i);
  assert.match(sql, /jsonb_array_length\(p_state->'attempts'\) > 2000/i);
  assert.match(sql, /jsonb_array_length\(attempt_item->'timestamps'\) > 5/i);
  assert.match(sql, /csrfToken[\s\S]*authenticated[\s\S]*expiresAt/i);
  assert.doesNotMatch(sql, /jsonb_object_length/i);
  assert.equal((sql.match(/select count\(\*\) from jsonb_object_keys/g) || []).length, 5);
  assert.doesNotMatch(sql, /create policy/i);
});
