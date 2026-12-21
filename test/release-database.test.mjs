import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

test('PostgreSQL release: all migrations apply in filename order and security assertions pass together', { skip: !process.env.PGLITE_MODULE_PATH }, async () => {
  const { PGlite } = await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);
  const db = new PGlite();
  const directory = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
  const assertions = await readFile(new URL('../supabase/tests/security_assertions.sql', import.meta.url), 'utf8');
  try {
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role;');
    for (const file of files) await db.exec(await readFile(new URL(file, directory), 'utf8'));
    await db.exec(assertions);
    assert.ok(files.includes('20261213_engagement.sql')); assert.ok(files.includes('20261213_scheduled_posts.sql')); assert.ok(files.includes('20261213_trial_giftcodes.sql'));
    assert.ok(files.includes('20261214_scheduled_media.sql')); assert.ok(files.includes('20261214_community_media.sql'));
    const stored = (await db.query("select count(*)::int as n from public.gift_codes")).rows[0].n; assert.equal(stored, 0, 'release must not create campaign codes implicitly');
    await db.exec('set role service_role;');
    const rpc = async (action, payload = {}) => (await db.query('select public.luma_admin_control($1,$2::jsonb) as r', [action, JSON.stringify(payload)])).rows[0].r;
    const member = await rpc('upsert_member', { uid: 'release-check', displayName: 'Release', username: 'release', avatar: '' }); assert.equal(member.tier, 'free');
    const gift = await rpc('create_gift_code', { code: 'QMSTVIP', tier: 'gold', maxUses: 1, plan: '3d', expiresAt: null }); assert.equal(gift.plan, '3d');
    const redeemed = await rpc('redeem', { uid: 'release-check', code: 'QMSTVIP' }); assert.equal(redeemed.tier, 'gold'); assert.ok(Date.parse(redeemed.tier_expires_at) > Date.now());
    const banner = await rpc('banner'); assert.equal(banner.enabled, false);
    const schedule = (await db.query("select public.luma_schedule_list('release-check') as r")).rows[0].r; assert.deepEqual(schedule, []);
    const feed = (await db.query("select public.luma_engagement('feed','release-check','{\"friendIds\":[]}'::jsonb) as r")).rows[0].r; assert.deepEqual(feed.moments, []);
    await db.exec('reset role;'); await db.exec(assertions);
  } finally { await db.close(); }
});
