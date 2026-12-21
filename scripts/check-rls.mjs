// Run against an isolated PostgreSQL WASM database; never uses live credentials.
// Usage: node scripts/check-rls.mjs /absolute/path/to/@electric-sql/pglite/dist/index.js
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.argv[2]) throw new Error('Pass the installed PGlite module path to run isolated PostgreSQL security checks.');
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const db = new PGlite();
const runMigration = async name => db.exec(await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8'));
const preference = async enabled => (await db.query(
  "select public.luma_profile_preferences_upsert('owner', 'verified', 'Owner', $1) as result", [enabled])).rows[0].result;
const denied = async sql => assert.rejects(db.exec(sql), error => error.code === '42501');

try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role;');
  for (const name of ['20261209_sessions.sql', '20261210_profile_preferences.sql', '20261211_admin_state.sql', '20261211_login_rate_limit.sql']) await runMigration(name);
  // Reproduce a legacy self-selected badge, stale column grant and permissive RLS.
  await db.exec(`
    insert into public.user_profiles(user_id, show_gold_badge) values ('owner', true);
    grant update(show_gold_badge) on public.user_profiles to authenticated;
    create policy old_owner_policy on public.user_profiles for all to authenticated using (true) with check (true);
  `);
  await runMigration('20261211_security_hardening.sql');
  await runMigration('20261211_security_hardening.sql'); // Safe to reapply in SQL Editor.
  const legacy = (await db.query("select is_gold, show_gold_badge from public.user_profiles where user_id = 'owner'")).rows[0];
  assert.deepEqual(legacy, { is_gold: false, show_gold_badge: false });


  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    for (const sql of [
      'select * from public.user_profiles', "update public.user_profiles set is_gold = true where user_id = 'owner'",
      "update public.user_profiles set show_gold_badge = true where user_id = 'owner'",
      'select * from public.luma_sessions', 'select * from public.luma_admin_state',
      'select * from public.luma_login_attempts',
      "select public.luma_profile_preferences_upsert('owner','','Owner',true)",
      'select public.luma_session_list()', "select public.luma_session_revoke('owner')",
      `select public.luma_session_check_login_attempt('${'a'.repeat(64)}')`,
      "select public.luma_admin_open('00000000-0000-0000-0000-000000000001'::uuid)",
    ]) await denied(sql);
    await db.exec('reset role');
  }
  // Even accidental future grants cannot combine with the legacy permissive policy.
  await db.exec('grant select, update on public.user_profiles to authenticated; set role authenticated;');
  assert.deepEqual((await db.query('select * from public.user_profiles')).rows, []);
  assert.equal((await db.query("update public.user_profiles set is_gold = true where user_id = 'owner' returning user_id")).rows.length, 0);
  await db.exec('reset role; revoke select, update on public.user_profiles from authenticated; set role service_role;');

  assert.deepEqual((await db.query('select public.luma_session_list() as result')).rows[0].result, []);
  const adminOwner = '00000000-0000-0000-0000-000000000001';
  const admin = (await db.query('select public.luma_admin_open($1::uuid) as result', [adminOwner])).rows[0].result;
  assert.equal(admin.state, 'ok');
  assert.equal((await db.query('select public.luma_admin_finish($1::uuid, $2::jsonb) as result', [adminOwner, JSON.stringify(admin.data)])).rows[0].result, true);

  assert.deepEqual(await preference(true), { state: 'gold_required' });
  assert.deepEqual(await preference(false), { state: 'ok', profile: { user_id: 'owner', show_gold_badge: false } });
  await db.exec("update public.user_profiles set is_gold = true where user_id = 'owner'");
  assert.deepEqual(await preference(true), { state: 'ok', profile: { user_id: 'owner', show_gold_badge: true } });
  // Revoking entitlement must also clear the badge, even for trusted writes.
  await assert.rejects(db.exec("update public.user_profiles set is_gold = false where user_id = 'owner'"), error => error.code === '23514');
  await db.exec("update public.user_profiles set is_gold = false, show_gold_badge = false where user_id = 'owner'");
  assert.deepEqual(await preference(true), { state: 'gold_required' });
  await db.exec('reset role');
  assert.equal((await db.query("select public.luma_session_check_login_attempt('invalid') as allowed")).rows[0].allowed, false);
  await db.exec('set role service_role');
  const addressHash = 'a'.repeat(64);
  const loginAttempts = await Promise.all(Array.from({ length: 16 }, () => db.query(
    'select public.luma_session_check_login_attempt($1) as allowed', [addressHash])));
  assert.equal(loginAttempts.filter(reply => reply.rows[0].allowed).length, 8);
  await db.exec('reset role');
  await db.exec(`update public.luma_login_attempts set expires_at = clock_timestamp() - interval '1 second' where address_hash = '${addressHash}'`);
  await db.exec('set role service_role');
  assert.equal((await db.query('select public.luma_session_check_login_attempt($1) as allowed', [addressHash])).rows[0].allowed, true);
  await db.exec('reset role');
  await db.exec('reset role');
  for (const name of ['20261212_admin_gold.sql','20261213_engagement.sql','20261213_scheduled_posts.sql','20261213_trial_giftcodes.sql','20261214_community_media.sql','20261214_expiry.sql','20261214_scheduled_media.sql','20261215_membership_limits.sql','20261215_scheduling_limits.sql']) await runMigration(name);
  await db.exec(await readFile(new URL('../supabase/tests/security_assertions.sql', import.meta.url), 'utf8'));
  await db.exec('set role service_role');
  assert.equal((await db.query("select public.luma_session_media_owner('unknown') as id")).rows[0].id, null);
  assert.equal((await db.query('select public.luma_session_cleanup_expired() as n')).rows[0].n, 0);
  await db.exec('reset role');
  console.log('PostgreSQL checks passed: legacy grants, RLS, browser role denials, RPC isolation, verified Gold, entitlement revocation, shared login limits and release security assertions.');
} finally { await db.close(); }
