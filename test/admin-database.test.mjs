import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { createSupabaseAdminStore } from '../src/admin-store.mjs';

const memberRow = (uid = 'owner') => ({ uid, display_name: 'Owner', username: 'qmau', avatar: '', is_gold: false,
  gold_expires_at: null, is_blocked: false, created_at: '2026-12-11T00:00:00Z', successful_uploads: 0 });
function fixture(reply, key = 'sb_secret_server_only') {
  const calls = [];
  return { calls, store: createSupabaseAdminStore({ url: 'https://locket-project.supabase.co', serviceRoleKey: key,
    fetchImpl: async (url, init) => {
      calls.push({ url, ...init });
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : new Response(JSON.stringify(reply));
    } }) };
}

test('admin store sends only named server RPC arguments and normalizes untrusted rows', async () => {
  for (const key of ['sb_secret_server_only', 'legacy.service.key']) {
    const { store, calls } = fixture({ ...memberRow(), private_token: 'must not leave' }, key);
    const result = await store.upsertMember({ uid: 'owner', displayName: 'Owner', username: 'qmau', avatar: '' });
    assert.deepEqual(result, { uid: 'owner', displayName: 'Owner', username: 'qmau', avatar: '', isGold: false,
      tier: 'free', configuredTier: 'free', tierExpiresAt: null,
      goldExpiresAt: null, isBlocked: false, createdAt: '2026-12-11T00:00:00Z', successfulUploads: 0 });
    assert.equal(calls[0].url, 'https://locket-project.supabase.co/rest/v1/rpc/luma_admin_control');
    assert.equal(calls[0].headers.apikey, key);
    assert.equal(calls[0].headers.Authorization, key.startsWith('sb_secret_') ? undefined : `Bearer ${key}`);
    assert.equal(calls[0].redirect, 'error');
    assert.deepEqual(JSON.parse(calls[0].body), { p_action: 'upsert_member', p_payload: { uid: 'owner', displayName: 'Owner', username: 'qmau', avatar: '' } });
  }
});

test('admin store rejects mismatched identities, unsafe rows and credential-bearing transport errors', async () => {
  for (const reply of [memberRow('other'), { ...memberRow(), is_gold: 'true' }, { ...memberRow(), successful_uploads: -1 },
    new Error('secret service-role key'), new Response('secret database details', { status: 403 }), new Response('invalid json')]) {
    await assert.rejects(fixture(reply).store.getMember('owner'), error => error.code === 'ADMIN_STORE_UNAVAILABLE' && error.status === 503 && !/secret|service-role|database/.test(error.message));
  }
  for (const url of ['http://example.com', 'https://secret@example.com', 'https://example.com/rest', 'https://example.com/?secret']) {
    assert.throws(() => createSupabaseAdminStore({ url, serviceRoleKey: 'key' }), /SUPABASE_URL/);
  }
});

test('invalid admin payloads never contact Supabase; malformed gift guesses do reach the shared limiter', async () => {
  const { store, calls } = fixture({ error: 'GIFT_CODE_INVALID', details: 'must not leave' });
  for (const promise of [store.getMember('bad,id'), store.setGold('owner', { enabled: true, plan: 'forever' }),
    store.setBlocked('owner', 'true'), store.listMembers({ pageSize: 100 }), store.createGiftCode({ code: 'bad', maxUses: 1, plan: '30d' }),
    store.setBanner({ enabled: true, message: ' ' }), store.listBadgeProfiles(['owner', 'bad.uid'])]) {
    await assert.rejects(promise, error => error.code === 'INVALID_INPUT');
  }
  assert.equal(calls.length, 0);
  await assert.rejects(store.redeem('owner', 'bad'), error => error.code === 'GIFT_CODE_INVALID' && !/details/.test(error.message));
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].body), { p_action: 'redeem', p_payload: { uid: 'owner', code: 'BAD' } });
  await assert.rejects(fixture({ error: 'GIFT_CODE_RATE_LIMIT' }).store.redeem('owner', 'bad'), error => error.status === 429);
});

test('badge reads require requested unique IDs and effective entitlement', async () => {
  const row = { user_id: 'owner', show_gold_badge: true, is_gold: true, gold_expires_at: null, tier: 'gold', tier_expires_at: null };
  assert.deepEqual(await fixture([row]).store.listBadgeProfiles(['owner', 'owner']), [row]);
  for (const rows of [[row, row], [{ ...row, user_id: 'other' }], [{ ...row, is_gold: false }]]) {
    await assert.rejects(fixture(rows).store.listBadgeProfiles(['owner']), error => error.code === 'ADMIN_STORE_UNAVAILABLE');
  }
});

test('tier writes retain trusted actor/note and reject invalid calendar dates before contacting the database', async () => {
  const row = { ...memberRow(), is_gold: true, tier: 'gold', configured_tier: 'gold', gold_expires_at: null };
  const { store, calls } = fixture(row);
  const result = await store.setTier('owner',{tier:'gold',durationType:'forever',note:'  Gift from admin  ',actorUid:'verified-admin'});
  assert.equal(result.tier,'gold'); assert.equal(result.configuredTier,'gold'); assert.equal(result.tierExpiresAt,null);
  assert.deepEqual(JSON.parse(calls[0].body),{p_action:'set_tier',p_payload:{uid:'owner',tier:'gold',durationType:'forever',customDate:null,note:'Gift from admin',actorUid:'verified-admin'}});
  for (const patch of [{tier:'owner'},{tier:'diamond'},{durationType:'weekly'},{customDate:'2030-02-30',durationType:'custom'},
    {customDate:'2020-01-01',durationType:'custom'},{note:'bad\ncontrol'},{note:'a'.repeat(501)},{actorUid:'bad.uid'}]) {
    await assert.rejects(store.setTier('owner',{tier:'gold',durationType:'forever',note:'',actorUid:'verified-admin',...patch}),error=>error.code==='INVALID_INPUT');
  }
  assert.equal(calls.length,1);
});

test('legacy records and codes map to Gold without changing the stored code or allowing new Diamond grants', async () => {
  const row = { user_id: 'owner', show_gold_badge: true, is_gold: true, gold_expires_at: null, tier: 'diamond', tier_expires_at: null };
  assert.deepEqual(await fixture([row]).store.listBadgeProfiles(['owner']), [{ ...row, tier: 'gold' }]);
  const legacy = { ...memberRow(), tier: 'diamond', is_gold: true, configured_tier: 'diamond' };
  const member = await fixture(legacy).store.getMember('owner');
  assert.equal(member.tier, 'gold');
  assert.equal(member.needsGoldMigration, true);
  assert.equal((await fixture(legacy).store.upsertMember({ uid: 'owner' })).needsGoldMigration, true);
  const code = { id: '11111111-1111-4111-8111-111111111111', code: 'QMST-DIAMOND-ABCDEF1234567890', tier: 'diamond', max_uses: 2, used_count: 0, plan: '1y', enabled: true, expires_at: null, created_at: '2026-12-11T00:00:00Z' };
  const [saved] = await fixture([code]).store.listGiftCodes();
  assert.equal(saved.tier, 'gold');
  assert.equal(saved.code, code.code);
  const { store, calls } = fixture({ ...code, tier: 'gold', code: 'QMST-GOLD-ABCDEF1234567890' });
  for (const tier of ['gold', 'diamond']) {
    await assert.rejects(store.createGiftCode({ code: code.code, tier, maxUses: 2, plan: '1y' }), error => error.code === 'INVALID_INPUT');
  }
  assert.equal(calls.length, 0);
  const created = await store.createGiftCode({ code: 'QMST-GOLD-ABCDEF1234567890', tier: 'gold', maxUses: 2, plan: '1y' });
  assert.equal(created.tier, 'gold');
  assert.equal(JSON.parse(calls[0].body).p_payload.tier, 'gold');
});

test('overview preserves all distinct accounts and combines only active premium categories', async () => {
  const stats = { members: 12, goldMembers: 6, activeGiftCodes: 1, successfulUploads: 27 };
  const banner = { enabled: false, message: '' };
  assert.deepEqual(await fixture({ stats, banner }).store.overview(), { stats, banner });
  const combined = await fixture({ stats: { ...stats, diamondMembers: 4 }, banner }).store.overview();
  assert.deepEqual(combined.stats, { ...stats, goldMembers: 10 });
  for (const diamondMembers of [-1, '4', 7]) {
    await assert.rejects(fixture({ stats: { ...stats, diamondMembers }, banner }).store.overview(), { code: 'ADMIN_STORE_UNAVAILABLE' });
  }
});

test('missing schema is classified separately without exposing database diagnostics', async () => {
  const reply = new Response(JSON.stringify({ code: 'PGRST202', details: 'private SQL details' }), { status: 404 });
  await assert.rejects(fixture(reply).store.getMember('owner'), error => error.code === 'ADMIN_SCHEMA_MISSING' && !/private|SQL/.test(error.message));
});

test('isolated PostgreSQL: privileges, gift concurrency, expiry, replay, lifetime and upload idempotency', { skip: !process.env.PGLITE_MODULE_PATH }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
  const db = new PGlite();
  const migration = await readFile(new URL('../supabase/migrations/20261212_admin_gold.sql', import.meta.url), 'utf8');
  const rpc = async (action, payload = {}) => (await db.query('select public.luma_admin_control($1,$2::jsonb) as result', [action, JSON.stringify(payload)])).rows[0].result;
  const create = (uid) => rpc('upsert_member', { uid, displayName: uid, username: uid, avatar: '' });
  const code = (suffix, extra = {}) => rpc('create_gift_code', { code: `QMST-GOLD-${suffix}`, maxUses: 1, plan: '30d', expiresAt: null, ...extra });
  const deny = sql => assert.rejects(db.exec(sql), error => error.code === '42501');
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon,authenticated,service_role;');
    await db.exec(await readFile(new URL('../supabase/migrations/20261210_profile_preferences.sql', import.meta.url), 'utf8'));
    await db.exec("insert into public.user_profiles(user_id,username,display_name,show_gold_badge) values('legacy','old','Legacy',true); grant update(show_gold_badge) on public.user_profiles to authenticated; create policy legacy_allow on public.user_profiles for all to authenticated using(true) with check(true);");
    await db.exec(migration);
    await db.exec(migration);
    assert.equal((await db.query("select show_gold_badge from public.user_profiles where user_id='legacy'")).rows[0].show_gold_badge,false);
    for (const role of ['anon','authenticated']) {
      await db.exec(`set role ${role}`);
      for (const table of ['profiles','gift_codes','system_settings','gift_code_redemptions','successful_upload_events','gold_redemption_attempts','tier_change_history','user_profiles']) {
        await deny(`select * from public.${table}`);
      }
      await deny("update public.user_profiles set show_gold_badge=true where user_id='legacy'");
      await deny("select public.luma_admin_control('overview')");
      await db.exec('reset role');
    }
    await db.exec("grant select,update on public.profiles to authenticated; create policy hostile_permissive on public.profiles for all to authenticated using(true) with check(true); set role authenticated;");
    assert.deepEqual((await db.query('select * from public.profiles')).rows,[]);
    assert.deepEqual((await db.query("update public.profiles set is_gold=true returning uid")).rows,[]);
    await db.exec('reset role; set role service_role;');
    for (const user of ['owner','friend','blocked','lifetime','rate']) await create(user);
    await assert.rejects(db.exec("update public.user_profiles set show_gold_badge=true where user_id='owner'"), error => error.code === '23514');
    await code('ONEUSE00');
    const concurrent = await Promise.all(['owner','friend'].map(user => rpc('redeem',{uid:user,code:'QMST-GOLD-ONEUSE00'})));
    assert.equal(concurrent.filter(row=>row.is_gold===true).length,1);
    assert.equal(concurrent.filter(row=>row.error==='GIFT_CODE_INVALID').length,1);
    await code('REPLAY00',{maxUses:2});
    assert.equal((await rpc('redeem',{uid:'owner',code:'QMST-GOLD-REPLAY00'})).is_gold,true);
    assert.equal((await rpc('redeem',{uid:'owner',code:'QMST-GOLD-REPLAY00'})).error,'GIFT_CODE_REDEEMED');
    const before = await rpc('member',{uid:'owner'});
    await code('EXTEND00');
    const extended = await rpc('redeem',{uid:'owner',code:'QMST-GOLD-EXTEND00'});
    assert.equal(Date.parse(extended.gold_expires_at)-Date.parse(before.gold_expires_at),30*24*3600*1000);
    await rpc('set_gold',{uid:'lifetime',enabled:true,plan:'lifetime'});
    await code('LIFETIME');
    const lifetime = await rpc('redeem',{uid:'lifetime',code:'QMST-GOLD-LIFETIME'});
    assert.equal(lifetime.is_gold,true); assert.equal(lifetime.gold_expires_at,null);
    const disabled = await code('DISABLED');
    await rpc('set_gift_code_enabled',{id:disabled.id,enabled:false});
    assert.equal((await rpc('redeem',{uid:'friend',code:'QMST-GOLD-DISABLED'})).error,'GIFT_CODE_INVALID');
    await code('EXPIRED0');
    await db.exec("update public.gift_codes set expires_at=now()-interval '1 second' where code='QMST-GOLD-EXPIRED0'");
    assert.equal((await rpc('redeem',{uid:'friend',code:'QMST-GOLD-EXPIRED0'})).error,'GIFT_CODE_INVALID');
    await rpc('set_blocked',{uid:'blocked',blocked:true});
    assert.equal((await rpc('redeem',{uid:'blocked',code:'QMST-GOLD-REPLAY00'})).error,'ACCOUNT_BLOCKED');
    for(let i=0;i<10;i++) assert.equal((await rpc('redeem',{uid:'rate',code:'bad'})).error,'GIFT_CODE_INVALID');
    assert.equal((await rpc('redeem',{uid:'rate',code:'QMST-GOLD-REPLAY00'})).error,'GIFT_CODE_RATE_LIMIT');
    await db.exec("update public.gold_redemption_attempts set window_started_at=now()-interval '16 minutes' where uid='rate'");
    assert.equal((await rpc('redeem',{uid:'rate',code:'QMST-GOLD-REPLAY00'})).is_gold,true);
    await rpc('set_gold',{uid:'owner',enabled:true,plan:'30d'});
    assert.equal((await rpc('badge_profiles',{ids:['owner']}))[0].show_gold_badge,true);
    await db.exec("update public.profiles set gold_expires_at=now()-interval '1 second' where uid='owner'");
    assert.equal((await rpc('member',{uid:'owner'})).is_gold,false);
    assert.equal((await rpc('badge_profiles',{ids:['owner']}))[0].show_gold_badge,false);
    // Expired display preferences must not make session/login metadata sync fail.
    assert.equal((await create('owner')).is_gold,false);
    assert.deepEqual((await db.query("select is_gold,show_gold_badge from public.user_profiles where user_id='owner'")).rows[0],{is_gold:false,show_gold_badge:false});
    await rpc('set_gold',{uid:'owner',enabled:false,plan:'30d'});
    assert.equal((await rpc('badge_profiles',{ids:['owner']}))[0].show_gold_badge,false);
    await create('diamond-gift');
    await rpc('create_gift_code',{code:'QMST-DIAMOND-DIAMOND0',tier:'diamond',maxUses:1,plan:'30d',expiresAt:null});
    const directDiamond = await rpc('redeem',{uid:'diamond-gift',code:'QMST-DIAMOND-DIAMOND0'});
    assert.equal(directDiamond.tier,'diamond');
    assert.equal(directDiamond.tier_expires_at,directDiamond.gold_expires_at);
    const diamondBadge = (await rpc('badge_profiles',{ids:['diamond-gift']}))[0];
    assert.equal(diamondBadge.tier,'diamond'); assert.equal(diamondBadge.show_gold_badge,true);
    assert.ok((await rpc('overview')).stats.diamondMembers >= 1);
    await db.exec("update public.profiles set tier_expires_at=now()-interval '1 second' where uid='diamond-gift'");
    const expiredDiamond = await rpc('member',{uid:'diamond-gift'}); assert.equal(expiredDiamond.tier,'free');
    assert.equal(expiredDiamond.gold_expires_at,expiredDiamond.tier_expires_at);
    assert.equal((await rpc('badge_profiles',{ids:['diamond-gift']}))[0].show_gold_badge,false);
    await Promise.all(Array.from({length:8},()=>rpc('record_upload',{uid:'owner',eventId:'moment-001'})));
    assert.equal((await rpc('member',{uid:'owner'})).successful_uploads,1);
    assert.equal((await rpc('overview')).stats.successfulUploads,1);
    assert.equal((await rpc('members',{query:'@OWNER',page:1,pageSize:20})).total,1);
    assert.equal((await rpc('members',{query:'%',page:1,pageSize:20})).total,0);
    await rpc('set_banner',{enabled:true,message:'Hello <script>plain text</script>'});
    assert.deepEqual(await rpc('banner'),{enabled:true,message:'Hello <script>plain text</script>'});
    const tierArgs = {uid:'friend',actorUid:'owner',tier:'diamond',durationType:'30days',note:'Diamond upgrade'};
    const diamond = await rpc('set_tier',tierArgs);
    assert.equal(diamond.tier,'diamond'); assert.equal(diamond.is_gold,true);
    assert.equal(diamond.configured_tier,'diamond');
    const history = (await db.query("select actor_uid,previous_tier,tier,note from public.tier_change_history where uid='friend'")).rows;
    assert.equal(history.length,1); assert.equal(history[0].actor_uid,'owner'); assert.equal(history[0].note,'Diamond upgrade');
    const beforeGift = Date.parse(diamond.gold_expires_at);
    await code('DIAMOND0');
    const diamondGift = await rpc('redeem',{uid:'friend',code:'QMST-GOLD-DIAMOND0'});
    assert.equal(diamondGift.tier,'diamond'); assert.equal(Date.parse(diamondGift.gold_expires_at)-beforeGift,30*24*3600*1000);
    await rpc('set_tier',{...tierArgs,durationType:'forever'});
    await code('DIAMOND1');
    assert.equal((await rpc('redeem',{uid:'friend',code:'QMST-GOLD-DIAMOND1'})).gold_expires_at,null);
    await rpc('set_tier',{...tierArgs,durationType:'1year'});
    const nextYear = await rpc('member',{uid:'friend'});
    assert.ok(Math.abs((Date.parse(nextYear.gold_expires_at)-Date.now())/86400000-365)<0.01);
    const customDate = new Date(Date.now()+10*86400000).toISOString().slice(0,10);
    const custom = await rpc('set_tier',{...tierArgs,durationType:'custom',customDate});
    assert.ok(Math.abs(Date.parse(custom.gold_expires_at)-Date.parse(`${customDate}T23:59:59.999+07:00`))<2);
    const countBeforeInvalid = (await db.query("select count(*)::int as n from public.tier_change_history where uid='friend'")).rows[0].n;
    for (const patch of [{durationType:'custom',customDate:'2020-01-01'},{durationType:'custom',customDate:'2027-02-30'},{note:'bad\ncontrol'},{tier:'owner'},{actorUid:'bad.uid'}]) {
      assert.equal((await rpc('set_tier',{...tierArgs,...patch})).error,'INVALID_INPUT');
    }
    assert.equal((await db.query("select count(*)::int as n from public.tier_change_history where uid='friend'")).rows[0].n,countBeforeInvalid);
    await db.exec("update public.profiles set gold_expires_at=now()-interval '1 second' where uid='friend'");
    assert.equal((await rpc('member',{uid:'friend'})).tier,'free');
    await code('DIAMOND2');
    assert.equal((await rpc('redeem',{uid:'friend',code:'QMST-GOLD-DIAMOND2'})).tier,'gold');
    const free = await rpc('set_tier',{...tierArgs,tier:'free'});
    assert.equal(free.tier,'free'); assert.equal(free.is_gold,false); assert.equal(free.gold_expires_at,null);
    await db.exec('reset role');
    // Even an accidental future EXECUTE grant is refused inside SECURITY DEFINER.
    await db.exec('grant execute on function public.luma_admin_control(text,jsonb) to authenticated; set role authenticated;');
    await deny("select public.luma_admin_control('overview')");
  } finally { await db.close(); }
});

test('isolated PostgreSQL: coexists with the earlier security-hardening migration in either order',
  { skip: !process.env.PGLITE_MODULE_PATH || !process.env.LOCKET_SECURITY_MIGRATIONS_DIR }, async () => {
    const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
    const db = new PGlite();
    const readLegacy = name => readFile(join(process.env.LOCKET_SECURITY_MIGRATIONS_DIR,name),'utf8');
    const current = await readFile(new URL('../supabase/migrations/20261212_admin_gold.sql',import.meta.url),'utf8');
    const rpc = async (action,payload={}) => (await db.query('select public.luma_admin_control($1,$2::jsonb) as r',[action,JSON.stringify(payload)])).rows[0].r;
    const metadata = {uid:'owner',displayName:'Owner',username:'owner',avatar:''};
    const stored = async () => (await db.query("select is_gold,show_gold_badge from public.user_profiles where user_id='owner'")).rows[0];
    try {
      await db.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon,authenticated,service_role;');
      for (const name of ['20261209_sessions.sql','20261210_profile_preferences.sql','20261211_admin_state.sql','20261211_login_rate_limit.sql','20261211_security_hardening.sql']) {
        await db.exec(await readLegacy(name));
      }
      await db.exec(current);
      await db.exec('set role service_role');
      await rpc('upsert_member',metadata);
      await rpc('set_gold',{uid:'owner',enabled:true,plan:'30d'});
      assert.deepEqual(await stored(),{is_gold:true,show_gold_badge:true});
      assert.equal((await db.query("select public.luma_profile_preferences_upsert('owner','owner','Owner',true) as r")).rows[0].r.state,'ok');
      await db.exec("update public.profiles set gold_expires_at=now()-interval '1 second' where uid='owner'");
      // Old RPC reads a stale legacy flag but the new trigger refuses the grant.
      await assert.rejects(db.query("select public.luma_profile_preferences_upsert('owner','owner','Owner',true)"),error=>error.code==='23514');
      await rpc('upsert_member',metadata);
      assert.deepEqual(await stored(),{is_gold:false,show_gold_badge:false});
      await rpc('create_gift_code',{code:'QMST-GOLD-COMPAT00',maxUses:1,plan:'lifetime',expiresAt:null});
      assert.equal((await rpc('redeem',{uid:'owner',code:'QMST-GOLD-COMPAT00'})).is_gold,true);
      assert.deepEqual(await stored(),{is_gold:true,show_gold_badge:true});
      await rpc('set_gold',{uid:'owner',enabled:false,plan:'30d'});
      assert.deepEqual(await stored(),{is_gold:false,show_gold_badge:false});
      await db.exec('reset role');
      // Applying or reapplying the earlier patch after this feature remains safe.
      await db.exec(await readLegacy('20261211_security_hardening.sql'));
      await db.exec('set role service_role');
      await rpc('set_gold',{uid:'owner',enabled:true,plan:'lifetime'});
      assert.deepEqual(await stored(),{is_gold:true,show_gold_badge:true});
      await rpc('set_blocked',{uid:'owner',blocked:true});
      assert.deepEqual(await stored(),{is_gold:false,show_gold_badge:false});
      await rpc('set_blocked',{uid:'owner',blocked:false});
      assert.deepEqual(await stored(),{is_gold:true,show_gold_badge:false});
    } finally { await db.close(); }
  });
