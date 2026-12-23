import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMemoryScheduleStore } from '../src/scheduled-posts.mjs';
import { createApp } from '../src/server.mjs';

const origin = 'https://locketqmst.vercel.app';
const photoBytes = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
const image = `data:image/jpeg;base64,${photoBytes.toString('base64')}`;
async function fixture(t, { tier = 'gold', tierExpiresAt = null, grantGoldToAll = false, fetchImpl, history, verifiedOwnMoment, secret = 'cron-test-secret' } = {}) {
  let clock = Date.parse('2026-12-13T03:00:00Z'), cookie = '', csrf = '';
  const calls = [], uploads = [], deletes = [], folder = await mkdtemp(join(tmpdir(), 'creative-server-'));
  const member = { uid: 'owner', isGold: tier !== 'free', tier, tierExpiresAt, isBlocked: false };
  const adapter = {
    login: async () => ({ localId: 'owner', idToken: 'PRIVATE-TOKEN', refreshToken: 'PRIVATE-REFRESH', expiresAt: clock + 3600000 }),
    refresh: async auth => ({ ...auth, expiresAt: clock + 3600000 }),
    profile: async () => ({ uid: 'owner', name: 'Owner' }), friends: async () => ({ friends: [{ uid: 'friend' }] }),
    uploadImageAsset: async (auth, { bytes, contentType, objectPath }) => {
      assert.equal(auth.localId,'owner'); assert.equal(contentType, 'image/jpeg'); assert.deepEqual(bytes,photoBytes);
      const asset = { storagePath: objectPath, downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/'+encodeURIComponent(objectPath)+'?alt=media&token=PRIVATE' };
      uploads.push(asset); return asset;
    },
    deleteStorageAsset: async (auth,{storagePath}) => { assert.equal(auth.localId,'owner'); deletes.push(storagePath); return true; },
    publishImageUrl: async (auth, payload) => { calls.push(payload); return { id: `published-${calls.length}` }; },
    history: history || (async () => ({ moments: [], hasMore: false })), verifiedOwnMoment,
  };
  const scheduleStore = createMemoryScheduleStore({ now: () => clock });
  const app = createApp({ adapter, scheduleStore, now: () => clock, publicOrigin: origin, adminDataDir: folder, grantGoldToAll, autoGoldOnLogin: false,
    adminStore: { getMember: async () => member, upsertMember: async () => member }, schedulerSecret: secret, fetchImpl });
  t.after(async () => { app.emit('close'); await rm(folder, { recursive: true, force: true }); });
  async function request(path, body, headers = {}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { url: path, method: body === undefined ? 'GET' : 'POST', socket: { remoteAddress: '127.0.0.1' },
      headers: { host: 'locketqmst.vercel.app', cookie, ...(body === undefined ? {} : { origin, 'content-type': 'application/json', 'x-csrf-token': csrf }), ...headers } });
    let bytes;
    const res = { headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, values = {}) { this.status = status; this.headersSent = true; for (const [key, value] of Object.entries(values)) this.setHeader(key, value); },
      end(value = '') { bytes = Buffer.from(value); this.headersSent = true; } };
    await app.listeners('request')[0](req, res);
    if (res.headers['set-cookie']) cookie = res.headers['set-cookie'].split(';')[0];
    const data = res.headers['content-type']?.includes('application/json') ? JSON.parse(bytes) : bytes;
    if (data.csrfToken) csrf = data.csrfToken;
    return { status: res.status, data, headers: res.headers };
  }
  await request('/api/session');
  return { request, app, calls, uploads, deletes, adapter, scheduleStore, login: () => request('/api/login', { email: 'owner@example.com', password: 'demo-only' }), advance: value => { clock += value; } };
}

test('scheduled batch validates recipients and CSRF, replays once, cancels and runs after tab-independent due times', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/scheduled-posts')).status, 401); await f.login();
  const payload = { requestId: randomUUID(), images: [1, 2, 3].map(number => ({ image, caption: `Photo ${number}` })), recipients: ['friend'], intervalMinutes: 5 };
  assert.equal((await f.request('/api/scheduled-posts', payload, { 'x-csrf-token': 'bad' })).status, 403);
  assert.equal((await f.request('/api/scheduled-posts', { ...payload, recipients: ['stranger'] })).status, 400);
  assert.equal((await f.request('/api/scheduled-posts', { ...payload, images: [] })).status, 400);
  const created = await f.request('/api/scheduled-posts', payload); assert.equal(created.status, 200); assert.equal(created.data.jobs.length, 3);
  assert.equal((await f.request('/api/scheduled-posts', payload)).data.batchId, created.data.batchId);
  assert.equal(f.uploads.length, 3); assert.equal(f.deletes.length, 0); assert.doesNotMatch(JSON.stringify(created.data), /PRIVATE|storagePath|downloadUrl/);
  const listed = await f.request('/api/scheduled-posts'); assert.doesNotMatch(JSON.stringify(listed.data), /PRIVATE|base64|sessionId|recipients/);
  await f.app.runScheduledPosts(); assert.equal(f.calls.length, 0);
  f.advance(61000); await f.app.runScheduledPosts(); assert.equal(f.calls.length, 1); assert.equal(f.calls[0].caption, 'Photo 1');
  assert.equal(f.calls[0].downloadUrl, f.uploads[0].downloadUrl); assert.match(f.calls[0].md5, /^[a-f0-9]{32}$/); assert.ok(!('bytes' in f.calls[0]));
  const cancel = await f.request(`/api/scheduled-posts/${created.data.jobs[1].id}/cancel`, {}); assert.equal(cancel.data.cancelled, true);
  assert.equal(cancel.data.cleanupPending, false); assert.deepEqual(f.deletes, [f.uploads[1].storagePath]);
  f.advance(11 * 60000); await Promise.all([f.app.runScheduledPosts(), f.app.runScheduledPosts()]); assert.equal(f.calls.length, 2);
  const jobs = (await f.request('/api/scheduled-posts')).data.jobs;
  assert.equal(jobs.filter(job => job.status === 'published').length, 2); assert.equal(jobs.filter(job => job.status === 'cancelled').length, 1);
  assert.equal((await f.request('/api/internal/scheduled-posts')).status, 403);
  assert.equal((await f.request('/api/internal/scheduled-posts', undefined, { authorization: 'Bearer cron-test-secret' })).status, 200);
});

test('logout invalidates queued work rather than sending from an abandoned session', async t => {
  const f = await fixture(t); await f.login();
  await f.request('/api/scheduled-posts', { requestId: randomUUID(), images: [1, 2, 3].map(() => ({ image, caption: '' })), recipients: ['friend'], intervalMinutes: 5 });
  await f.request('/api/logout', {}); f.advance(3600000); await f.app.runScheduledPosts(); assert.equal(f.calls.length, 0);
});

test('ZIP endpoints require verified paid tier even with blanket Gold and export only owner photos in Vietnam period', async t => {
  const free = await fixture(t, { tier: 'free', grantGoldToAll: true }); await free.login();
  assert.equal((await free.request('/api/memories?year=2026&month=12')).status, 403);
  const calls = [];
  const f = await fixture(t, { history: async (auth, options) => { calls.push(options); return { moments: [
    { id: 'dec', userId: 'owner', caption: 'Mine', imageUrl: 'https://cdn.locketcamera.com/dec.jpg', createdAt: '2026-11-30T18:00:00Z' },
    { id: 'nov', userId: 'owner', imageUrl: 'https://cdn.locketcamera.com/nov.jpg', createdAt: '2026-11-30T16:00:00Z' },
    { id: 'other', userId: 'friend', imageUrl: 'https://cdn.locketcamera.com/other.jpg', createdAt: '2026-12-03T00:00:00Z' },
  ], hasMore: false }; } }); await f.login();
  const result = await f.request('/api/memories?year=2026&month=12'); assert.equal(result.status, 200);
  assert.deepEqual(result.data.moments.map(moment => moment.id), ['dec']); assert.equal(result.data.complete, true); assert.equal(calls[0].userId, 'owner');
  assert.equal(result.data.moments[0].imageUrl, '/api/memory-image?momentId=dec');
});

test('image proxy resolves ownership and known storage host before fetching bytes', async t => {
  let source = 'https://cdn.locketcamera.com/mine.jpg', downloads = 0;
  const f = await fixture(t, { verifiedOwnMoment: async () => ({ userId: 'owner', imageUrl: source }), fetchImpl: async url => {
    assert.equal(url, source); downloads++; return new Response(photoBytes, { headers: { 'content-type': 'image/jpeg' } });
  } }); await f.login();
  let result = await f.request('/api/memory-image?momentId=mine'); assert.equal(result.status, 200); assert.deepEqual(result.data, photoBytes);
  source = 'https://127.0.0.1/private'; result = await f.request('/api/memory-image?momentId=mine'); assert.equal(result.status, 400); assert.equal(downloads, 1);
});

test('weather uses bounded approximate coordinates and a fixed provider, caching real readings', async t => {
  let calls = 0;
  const f = await fixture(t, { tier: 'gold', fetchImpl: async url => { calls++; const parsed = new URL(url); assert.equal(parsed.hostname, 'api.open-meteo.com'); assert.equal(parsed.searchParams.get('latitude'), '21.03'); return Response.json({ current: { temperature_2m: 21.4, weather_code: 2, time: '2026-12-13T10:00' } }); } }); await f.login();
  const result = await f.request('/api/live-weather?latitude=21.03452&longitude=105.83'); assert.equal(result.data.temperature, 21); assert.equal(result.data.weatherCode, 2);
  await f.request('/api/live-weather?latitude=21.03452&longitude=105.83'); assert.equal(calls, 1);
  assert.equal((await f.request('/api/live-weather?latitude=NaN&longitude=0')).status, 400);
  assert.equal((await f.request('/api/live-weather?latitude=91&longitude=0')).status, 400);
  assert.match(result.headers['permissions-policy'], /geolocation=\(self\)/);
});

const scheduledBatch = (count = 3) => ({ requestId: randomUUID(), images: Array.from({ length: count }, () => ({ image, caption: '' })), recipients: ['friend'], intervalMinutes: 5 });

test('verified tier controls queue size and start time before any file upload', async t => {
  const path = '/api/scheduled-posts';
  const free = await fixture(t, { tier: 'free', grantGoldToAll: true }); await free.login();
  assert.equal((await free.request(path, scheduledBatch(1))).status, 403);
  assert.equal(free.uploads.length, 0);
  const gold = await fixture(t); await gold.login();
  const startAt = '2026-12-20T03:00:00.000Z';
  for (const invalid of ['2026-12-20T03:00:00.001Z', '2026-12-13T02:59:59.999Z', 'bad']) {
    assert.equal((await gold.request(path, { ...scheduledBatch(1), startAt: invalid })).status, 400);
  }
  assert.equal((await gold.request(path, scheduledBatch(6))).status, 400);
  assert.equal((await gold.request(path, { ...scheduledBatch(1), intervalMinutes: 7 })).status, 400);
  assert.equal(gold.uploads.length, 0);
  for (const count of [1, 2, 4]) {
    const response = await gold.request(path, { ...scheduledBatch(count), intervalMinutes: 10 });
    assert.equal(response.status, 200); assert.equal(response.data.jobs.length, count);
    assert.equal(response.data.jobs[0].scheduledAt, '2026-12-13T03:01:00.000Z');
    if (count === 2) assert.equal(response.data.jobs[1].scheduledAt, '2026-12-13T03:11:00.000Z');
  }
  const response = await gold.request(path, { ...scheduledBatch(5), startAt });
  assert.equal(response.status, 200); assert.equal(response.data.jobs.length, 5);
  assert.equal(response.data.jobs[0].scheduledAt, startAt);
  assert.equal((await gold.request(path, scheduledBatch(1))).status, 200);
});

test('scheduled upload validates every JPEG and strict 300 KB boundary before storing files', async t => {
  const f = await fixture(t); await f.login();
  const body = scheduledBatch();
  const bytes = Buffer.concat([photoBytes.subarray(0, -2), Buffer.alloc(300_000 - photoBytes.length), photoBytes.subarray(-2)]);
  body.images[2].image = 'data:image/jpeg;base64,' + bytes.toString('base64');
  assert.equal((await f.request('/api/scheduled-posts', body)).status, 413);
  assert.equal(f.uploads.length, 0);
  assert.deepEqual((await f.request('/api/scheduled-posts')).data.jobs, []);
});

test('a partial failure cleans all reserved Storage paths and does not publish a partial batch', async t => {
  const f = await fixture(t); await f.login();
  const upload = f.adapter.uploadImageAsset;
  let count = 0;
  f.adapter.uploadImageAsset = async (...args) => {
    if (++count === 2) throw Object.assign(Error('ambiguous upload'), { code: 'UPSTREAM_TIMEOUT', status: 504 });
    return upload(...args);
  };
  const response = await f.request('/api/scheduled-posts', scheduledBatch());
  assert.ok(response.status >= 500);
  assert.equal(f.uploads.length, 2); assert.equal(new Set(f.deletes).size, 3);
  assert.ok(f.uploads.every(file => f.deletes.includes(file.storagePath)));
  assert.deepEqual((await f.request('/api/scheduled-posts')).data.jobs, []);
});

test('cron authenticates both endpoints, retries storage deletion after cancellation, and never reposts the cancelled image', async t => {
  const f = await fixture(t); await f.login();
  const headers = { authorization: 'Bearer cron-test-secret' };
  const cron = '/api/cron/scheduled-posts';
  for (const path of [cron, '/api/cron/cleanup']) {
    assert.equal((await f.request(path)).status, 403);
    assert.equal((await f.request(path, undefined, { authorization: 'Bearer wrong' })).status, 403);
    assert.equal((await f.request(path, {}, headers)).status, 403);
    assert.equal((await f.request(path, undefined, headers)).status, 200);
  }
  const created = await f.request('/api/scheduled-posts', scheduledBatch());
  const remove = f.adapter.deleteStorageAsset;
  f.adapter.deleteStorageAsset = async () => { throw Error('Storage unavailable'); };
  const response = await f.request('/api/scheduled-posts/' + created.data.jobs[0].id + '/cancel', {});
  assert.deepEqual(response.data, { cancelled: true, cleanupPending: true });
  f.adapter.deleteStorageAsset = remove;
  assert.equal((await f.request(cron, undefined, headers)).data.cleanup.processed, 0);
  f.advance(125_000);
  assert.equal((await f.request(cron, undefined, headers)).data.cleanup.removed, 1);
  assert.deepEqual(f.deletes, [f.uploads[0].storagePath]); assert.equal(f.calls.length, 0);
  assert.equal((await f.request(cron, undefined, headers)).data.cleanup.processed, 0);
});

test('loss of enqueue acknowledgment never removes already committed media and replay uses the original batch', async t => {
  const f = await fixture(t); await f.login();
  const enqueue = f.scheduleStore.enqueue;
  f.scheduleStore.enqueue = async (...args) => {
    await enqueue(...args);
    throw Object.assign(Error('lost response'), { code: 'SCHEDULE_STORE_UNAVAILABLE', status: 503 });
  };
  const body = scheduledBatch();
  assert.ok((await f.request('/api/scheduled-posts', body)).status >= 500);
  const replay = await f.request('/api/scheduled-posts', body);
  assert.equal(replay.status, 200); assert.equal(replay.data.jobs.length, 3);
  assert.equal(f.uploads.length, 3); assert.deepEqual(f.deletes, []);
  f.advance(61_000); await f.app.runScheduledPosts();
  assert.equal(f.calls[0].downloadUrl, f.uploads[0].downloadUrl);
});

test('automatic metadata and whole-year exports require active Gold, including legacy subscriptions', async t => {
  const music = '/api/live-music?track=' + encodeURIComponent('https://youtu.be/abcDEF12345');
  for (const options of [{ tier: 'free' }, { tier: 'diamond', tierExpiresAt: '2026-12-13T03:00:00Z' }]) {
    const free = await fixture(t, options); await free.login();
    for (const path of [music, '/api/live-weather?latitude=0&longitude=1', '/api/memories?year=2026']) {
      const result = await free.request(path);
      assert.equal(result.status, 403);
      assert.equal(result.data.error.code, 'GOLD_REQUIRED');
    }
  }
  for (const tier of ['gold', 'diamond']) {
    const gold = await fixture(t, { tier, fetchImpl: async url => {
      assert.equal(new URL(url).hostname, 'www.youtube.com');
      return Response.json({ title: 'Một bài hát' });
    } });
    await gold.login();
    assert.equal((await gold.request(music)).data.title, 'Một bài hát');
    assert.equal((await gold.request('/api/live-music?track=unknown')).status, 400);
    assert.equal((await gold.request('/api/memories?year=2026')).status, 200);
  }
});
