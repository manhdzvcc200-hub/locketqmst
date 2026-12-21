import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { adminRequest } from '../src/admin-routes.mjs';
import { createSupabaseAdminStore } from '../src/admin-store.mjs';
import { readGiftInvite, giftInviteUrl, effectiveMembershipTier } from '../public/membership.js';

const NOW = Date.parse('2026-12-13T01:00:00Z');
const request = (body, calls) => adminRequest({ req:{method:'POST'}, url:new URL('https://locketqmst.vercel.app/api/admin/gift-codes'), store:{async createGiftCode(value){calls.push(value);return value;}}, readBody:async()=>body, now:()=>NOW });
test('campaign codes are normalized by authenticated admin router with a three-day Gold default', async()=>{
  const calls=[];
  const result=await request({customCode:' qmStVip ',maxUses:500},calls);
  assert.equal(result.status,201); assert.deepEqual(calls,[{code:'QMSTVIP',tier:'gold',maxUses:500,plan:'3d',expiresAt:null}]);
  for(const customCode of ['abc','BAD CODE','x'.repeat(65),'QMST-DIAMOND-ABCD',123]) await assert.rejects(request({customCode,maxUses:1},calls),e=>e.status===400);
  assert.equal(calls.length,1);
});
test('campaign store accepts custom code trial rows and exposes duplicate-code conflict safely', async()=>{
  const payload={code:'TET2027',tier:'gold',maxUses:100,plan:'3d',expiresAt:null}; let sent;
  const store=createSupabaseAdminStore({url:'https://example.supabase.co',serviceRoleKey:'server-only',fetchImpl:async(_url,init)=>{sent=JSON.parse(init.body);return new Response(JSON.stringify({id:'11111111-1111-4111-8111-111111111111',code:payload.code,tier:'gold',max_uses:100,used_count:0,plan:'3d',enabled:true,expires_at:null,created_at:new Date(NOW).toISOString()}));}});
  assert.equal((await store.createGiftCode(payload)).plan,'3d'); assert.deepEqual(sent,{p_action:'create_gift_code',p_payload:payload});
  const duplicate=createSupabaseAdminStore({url:'https://example.supabase.co',serviceRoleKey:'server-only',fetchImpl:async()=>new Response(JSON.stringify({error:'GIFT_CODE_EXISTS',private:'secret'}))});
  await assert.rejects(duplicate.createGiftCode(payload),e=>e.status===409&&e.code==='GIFT_CODE_EXISTS'&&!e.message.includes('secret'));
});
test('invite links preserve only a valid code and membership respects verified trial expiration',()=>{
  assert.equal(giftInviteUrl('QMSTVIP','https://locketqmst.vercel.app/admin'),'https://locketqmst.vercel.app/?gift=QMSTVIP');
  assert.equal(readGiftInvite('https://locketqmst.vercel.app/?gift=qmstvip'),'QMSTVIP');
  assert.equal(readGiftInvite('https://locketqmst.vercel.app/?gift=%3Cscript%3E'),'');
  assert.throws(()=>giftInviteUrl('<script>','https://locketqmst.vercel.app'));
  assert.equal(effectiveMembershipTier({tier:'gold',tierExpiresAt:null,verifiedTier:'gold',verifiedTierExpiresAt:'2020-01-01T00:00:00Z'}),'free');
  assert.equal(effectiveMembershipTier({tier:'gold',tierExpiresAt:null,verifiedTier:'free',verifiedTierExpiresAt:null}),'free');
});
test('PostgreSQL trials: campaign uniqueness, exact duration, concurrency, replay, expiry and Diamond protection', {skip:!process.env.PGLITE_MODULE_PATH}, async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href); const db=new PGlite();
  const rpc=async(action,payload={})=>(await db.query('select public.luma_admin_control($1,$2::jsonb) as r',[action,JSON.stringify(payload)])).rows[0].r;
  const create=uid=>rpc('upsert_member',{uid,displayName:uid,username:uid,avatar:''});
  const code=(name,extra={})=>rpc('create_gift_code',{code:name,tier:'gold',maxUses:10,plan:'3d',expiresAt:null,...extra});
  try {
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;');
    for(const name of ['20261210_profile_preferences.sql','20261212_admin_gold.sql','20261213_trial_giftcodes.sql','20261213_trial_giftcodes.sql']) await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
    await db.exec('set role authenticated');
    await assert.rejects(rpc('create_gift_code',{code:'MALICIOUS'}),e=>e.code==='42501'); await db.exec('reset role;set role service_role');
    assert.equal((await db.query('select count(*)::int as n from public.gift_codes')).rows[0].n,0);
    for(const uid of ['new-user','other','third','diamond','trial-expired','rate']) await create(uid);
    assert.equal((await code('QMSTVIP')).plan,'3d'); assert.equal((await code('QMSTVIP')).error,'GIFT_CODE_EXISTS');
    const before=Date.now(); const trial=await rpc('redeem',{uid:'new-user',code:'QMSTVIP'}); const after=Date.now();
    const expiry=Date.parse(trial.tier_expires_at);assert.ok(expiry>=before+3*86400000-1000&&expiry<=after+3*86400000+1000); assert.equal(trial.tier,'gold');
    assert.equal((await rpc('redeem',{uid:'new-user',code:'QMSTVIP'})).error,'GIFT_CODE_REDEEMED');
    await code('ONEUSE',{maxUses:1}); const concurrent=await Promise.all(['other','third'].map(uid=>rpc('redeem',{uid,code:'ONEUSE'}))); assert.equal(concurrent.filter(r=>r.is_gold).length,1);assert.equal(concurrent.filter(r=>r.error==='GIFT_CODE_INVALID').length,1);
    await rpc('set_tier',{uid:'diamond',actorUid:'owner',tier:'diamond',durationType:'forever',note:''});
    assert.equal((await rpc('redeem',{uid:'diamond',code:'QMSTVIP'})).error,'GIFT_TIER_CONFLICT'); assert.equal((await rpc('member',{uid:'diamond'})).tier,'diamond');
    assert.equal((await db.query("select count(*)::int as n from public.gift_code_redemptions where uid='diamond'")).rows[0].n,0);
    await rpc('redeem',{uid:'trial-expired',code:'QMSTVIP'}); await db.exec("update public.profiles set tier_expires_at=clock_timestamp()-interval '1 second' where uid='trial-expired'");
    assert.equal((await rpc('member',{uid:'trial-expired'})).tier,'free'); assert.equal((await rpc('badge_profiles',{ids:['trial-expired']}))[0].show_gold_badge,false);
    for(let i=0;i<10;i++) assert.equal((await rpc('redeem',{uid:'rate',code:'bad'})).error,'GIFT_CODE_INVALID'); assert.equal((await rpc('redeem',{uid:'rate',code:'QMSTVIP'})).error,'GIFT_CODE_RATE_LIMIT');
  } finally {await db.close();}
});
