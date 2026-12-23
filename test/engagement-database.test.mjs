import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createSupabaseEngagementStore } from '../src/engagement-store.mjs';
import { shieldAllowance } from '../src/membership.mjs';

// Execute the real RPC and policies; isolated database only, no live credentials.
test('PostgreSQL engagement: secret permissions, atomic reveal/join and monthly shield consumption', { skip: !process.env.PGLITE_MODULE_PATH }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
  const db = new PGlite();
  const rpc = async (action, uid, payload = {}) => (await db.query('select public.luma_engagement($1,$2,$3::jsonb) as r', [action, uid, JSON.stringify(payload)])).rows[0].r;
  const media = (uid, suffix) => ({ storagePath: `users/${uid}/moments/thumbnails/${suffix.repeat(20)}.jpg`,
    encryptedDownloadUrl: `v1.${'i'.repeat(16)}.${'t'.repeat(22)}.${suffix.repeat(50)}` });
  const image = media('alice', 'a'), preview = media('alice', 'b'), invite = media('alice','c'), joined = media('bob','d');
  const ownerSessionId = 'a'.repeat(64), partnerSessionId = 'b'.repeat(64);
  const stage = (uid, sessionId, imageRef) => rpc('stage', uid, { sessionId, imageRef });
  const secretRequest = '11111111-1111-4111-8111-111111111111';
  const secretPayload = { mode: 'secret', caption: 'Đoán xem đâu đây?', userName: 'Alice', recipients: ['bob'], requestId: secretRequest, imageRef: image, previewRef: preview, ownerSessionId };
  try {
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;');
    const migration = await readFile(new URL('../supabase/migrations/20261213_engagement.sql', import.meta.url), 'utf8');
    await db.exec(migration); await db.exec(migration);
    const metadata = await readFile(new URL('../supabase/migrations/20261214_community_media.sql', import.meta.url), 'utf8');
    const legacy = 'data:image/jpeg;base64,/9j/legacy/9k=';
    await db.query("insert into public.community_moments(owner_uid,owner_name,mode,caption,image,recipients,request_id,status) values('alice','Alice','secret','old',$1,array['bob'],$2,'published')", [legacy, secretRequest]);
    await assert.rejects(db.exec(metadata), /Upload legacy community images/);
    await db.exec('rollback');
    assert.equal((await db.query('select image from public.community_moments')).rows[0].image, legacy);
    await db.query('delete from public.community_moments where request_id=$1', [secretRequest]);
    await db.exec(metadata); await db.exec(metadata);
    const limits = await readFile(new URL('../supabase/migrations/20261215_membership_limits.sql', import.meta.url), 'utf8');
    await db.exec(limits); await db.exec(limits);
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role}`);
      await assert.rejects(db.query('select * from public.community_moments'), e => e.code === '42501');
      await assert.rejects(db.query('select * from public.streak_shield_uses'), e => e.code === '42501');
      await assert.rejects(db.query('select * from public.community_pending_media'), e => e.code === '42501');
      await assert.rejects(db.query('select * from public.luma_engagement_cleanup_candidates(10)'), e => e.code === '42501');
      await assert.rejects(db.query('select public.luma_engagement_cleanup_finalize(null,null)'), e => e.code === '42501');
      await assert.rejects(rpc('feed', 'bob', { friendIds: ['alice'] }), e => e.code === '42501');
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    await db.exec('begin');
    // Exercise the deployed RPC through the same tier translation as production.
    const store = createSupabaseEngagementStore({
      url: 'https://test.invalid', serviceRoleKey: 'fixture',
      async fetchImpl(_url, options) {
        const { p_action, p_uid, p_payload } = JSON.parse(options.body);
        return Response.json(await rpc(p_action, p_uid, p_payload));
      },
    });
    for (let i = 0; i < 4; i++) {
      const imageRef = media('quota', 'abcd'[i]);
      assert.equal(await stage('quota', ownerSessionId, imageRef), true);
      const item = { ...secretPayload, tier: 'gold', requestId: secretRequest.slice(0, -1) + i, imageRef, previewRef: undefined };
      const result = await rpc('create', 'quota', item);
      if (i < 3) assert.ok(result.id);
      else {
        assert.equal(result.error, 'ENGAGEMENT_LIMIT');
        assert.ok((await store.createMoment('quota', item)).id);
        assert.equal(item.tier, 'gold');
      }
    }
    await db.exec('rollback');
    assert.equal((await rpc('create', 'alice', { ...secretPayload, image: 'data:image/jpeg;base64,/9j/' })).error,'INVALID_INPUT');
    assert.equal((await stage('alice', ownerSessionId, { ...image, encryptedDownloadUrl: 'data:image/jpeg;base64,/9j/' })).error,'INVALID_INPUT');
    assert.equal((await stage('alice', ownerSessionId, joined)).error, 'INVALID_INPUT');
    assert.equal((await rpc('create', 'alice', secretPayload)).error, 'INVALID_INPUT');
    for (const ref of [image, preview, invite]) assert.equal(await stage('alice', ownerSessionId, ref), true);
    assert.equal(await stage('bob', partnerSessionId, joined), true);
    const created = await Promise.all(Array.from({ length: 5 }, () => rpc('create', 'alice', secretPayload)));
    const secret = created[0]; assert.equal(new Set(created.map(m => m.id)).size, 1); assert.deepEqual(secret.imageRef, image); assert.equal(secret.locked, false);
    const raw=(await db.query("select * from public.community_moments where id=$1", [secret.id])).rows[0];
    assert.equal(raw.image,undefined);assert.equal(raw.preview,undefined);
    assert.equal(raw.encrypted_download_url,image.encryptedDownloadUrl);assert.equal(raw.preview_encrypted_download_url,preview.encryptedDownloadUrl);
    assert.doesNotMatch(JSON.stringify(raw),/https:|data:image/);
    const hidden = await rpc('feed', 'bob', { friendIds: ['alice'] });
    assert.equal(hidden.moments.length, 1); assert.equal(hidden.moments[0].image, null); assert.deepEqual(hidden.moments[0].previewRef, preview); assert.equal(hidden.moments[0].imageRef, null); assert.equal(hidden.moments[0].locked, true);
    assert.ok(!JSON.stringify(hidden).includes(image.encryptedDownloadUrl)); assert.ok(!Object.hasOwn(hidden.moments[0], 'interactions'));
    assert.equal((await rpc('feed', 'bob', { friendIds: [] })).moments.length, 0);
    assert.equal((await rpc('feed', 'eve', { friendIds: ['alice'] })).moments.length, 0);
    assert.equal((await rpc('get', 'eve', { id: secret.id })).error, 'ENGAGEMENT_NOT_FOUND');
    assert.equal((await rpc('reveal', 'eve', { id: secret.id, emoji: '❤️' })).error, 'ENGAGEMENT_NOT_FOUND');
    assert.equal((await rpc('reveal', 'bob', { id: secret.id, emoji: 'x' })).error, 'INVALID_INPUT');
    assert.equal((await rpc('get','bob',{id:secret.id})).imageRef,null);
    const reveals = await Promise.all(Array.from({ length: 8 }, (_, n) => rpc('reveal', 'bob', { id: secret.id, ...(n % 2 ? { message: 'Muốn xem quá!' } : { emoji: '❤️' }) })));
    assert.ok(reveals.every(m => m.imageRef.encryptedDownloadUrl === image.encryptedDownloadUrl && m.locked === false));
    const owner = await rpc('get', 'alice', { id: secret.id }); assert.equal(owner.interactions.length, 1); assert.equal(owner.interactions[0].userId, 'bob');
    assert.deepEqual((await rpc('feed', 'bob', { friendIds: ['alice'] })).moments[0].imageRef, image);
    const coop = await rpc('create', 'alice', { ...secretPayload, mode: 'coop', imageRef: invite, previewRef: undefined, requestId: '22222222-2222-4222-8222-222222222222' });
    assert.equal(coop.status, 'waiting');
    assert.equal((await rpc('join', 'eve', { id: coop.id, imageRef: media('eve','f'), partnerSessionId, partnerName: 'Eve', requestId: '33333333-3333-4333-8333-333333333333' })).error, 'ENGAGEMENT_NOT_FOUND');
    const joins = await Promise.all([
      rpc('join', 'bob', { id: coop.id, imageRef: joined, partnerSessionId, partnerName: 'Bob', requestId: '33333333-3333-4333-8333-333333333333' }),
      rpc('join', 'bob', { id: coop.id, imageRef: joined, partnerSessionId, partnerName: 'Bob', requestId: '44444444-4444-4444-8444-444444444444' }),
    ]);
    assert.equal(joins.filter(m => m.status === 'complete').length, 1); assert.equal(joins.filter(m => m.error === 'ENGAGEMENT_CONFLICT').length, 1);
    const winner = joins[0].status === 'complete' ? '33333333-3333-4333-8333-333333333333' : '44444444-4444-4444-8444-444444444444';
    const repeated = await rpc('join', 'bob', { id: coop.id, imageRef: joined, partnerSessionId, partnerName: 'Bob', requestId: winner });
    assert.equal(repeated.status, 'complete'); assert.equal(repeated.partnerId, 'bob'); assert.deepEqual(repeated.imageRef, joined);
    assert.deepEqual((await rpc('get', 'alice', { id: coop.id })).imageRef, joined);
    assert.deepEqual((await db.query('select * from public.community_pending_media')).rows, []);
    const cleanup = async () => (await db.query('select * from public.luma_engagement_cleanup_candidates(10)')).rows;
    const finish = async (id, paths) => (await db.query('select public.luma_engagement_cleanup_finalize($1::uuid,$2::text[]) as done', [id, paths])).rows[0].done;
    assert.deepEqual(await cleanup(), []);
    assert.equal(await finish(secret.id,[image.storagePath,preview.storagePath]),false);
    assert.equal(await stage('bob', partnerSessionId, media('bob','e')),true);
    await db.exec("update public.community_pending_media set expires_at=now()-interval '1 day';update public.community_moments set created_at=now()-interval '31 days'");
    assert.equal((await rpc('get','bob',{id:secret.id})).error,'ENGAGEMENT_NOT_FOUND');
    assert.deepEqual((await rpc('feed','alice',{friendIds:['bob']})).moments,[]);
    const candidates = await cleanup();
    assert.equal(candidates.length,3);
    assert.deepEqual(await cleanup(),[]);
    assert.equal(candidates.find(item=>item.id===coop.id).partner_uid,'bob');
    assert.equal(candidates.find(item=>item.id===secret.id).preview_encrypted_download_url,preview.encryptedDownloadUrl);
    assert.equal(await finish(secret.id,[image.storagePath]),false);
    assert.equal(await finish(secret.id,[image.storagePath,preview.storagePath]),true);
    assert.equal(await finish(coop.id,[joined.storagePath,invite.storagePath]),true);
    const orphan = candidates.find(item => item.owner_uid==='bob');
    assert.equal(await finish(orphan.id,[orphan.storage_path]),true);
    assert.deepEqual((await db.query('select * from public.community_pending_media')).rows,[]);
    assert.deepEqual((await db.query('select * from public.community_moments')).rows,[]);
    const { month, yesterday, previous } = (await db.query("select to_char(clock_timestamp() at time zone 'Asia/Ho_Chi_Minh','YYYY-MM') as month, to_char((clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date-1,'YYYY-MM-DD') as yesterday, to_char((clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date-2,'YYYY-MM-DD') as previous")).rows[0];
    const free = await rpc('shield', 'free', { month, allowance: 0 }); assert.equal(free.allowance, 0); assert.equal(free.remaining, 0);
    assert.equal((await rpc('protect', 'free', { month, allowance: 0, date: yesterday })).error, 'INVALID_INPUT');
    const protectedResults = await Promise.all(Array.from({ length: 8 }, () => rpc('protect', 'gold', { month, allowance: 1, date: yesterday })));
    assert.ok(protectedResults.every(r => r.used === 1 && r.remaining === 0 && r.protectedDay === yesterday));
    assert.deepEqual((await rpc('shield', 'gold', { month, allowance: 1 })).protectedDays, [yesterday]);
    assert.equal((await db.query("select count(*)::int as n from public.streak_shield_uses where uid='gold'")).rows[0].n, 1);
    // A prior restoration exhausts the legacy allowance. Current Gold gets a second use.
    await db.query('insert into public.streak_shield_uses(uid,protected_day,consumed_month) values($1,$2::date,$3),($4,$2::date,$3)', ['legacy-exhausted', previous, month, 'current-gold']);
    assert.equal((await rpc('protect', 'legacy-exhausted', { month, allowance: 1, date: yesterday })).error, 'SHIELD_EMPTY');
    const gold = await store.protectDay('current-gold', { month, allowance: shieldAllowance('gold'), date: yesterday });
    assert.equal(gold.used, 2); assert.equal(gold.remaining, 0);
    assert.equal((await rpc('shield', 'gold', { month: '2000-01', allowance: 1 })).error, 'INVALID_INPUT');
    // Even accidental future grants cannot bypass the restrictive policies or RPC role gate.
    await db.exec('reset role;grant select on public.community_moments,public.streak_shield_uses to authenticated;grant execute on function public.luma_engagement(text,text,jsonb) to authenticated;set role authenticated;');
    assert.deepEqual((await db.query('select * from public.community_moments')).rows, []); assert.deepEqual((await db.query('select * from public.streak_shield_uses')).rows, []);
    await assert.rejects(rpc('feed', 'bob', { friendIds: ['alice'] }), e => e.code === '42501');
  } finally { await db.close(); }
});
