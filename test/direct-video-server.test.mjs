import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createApp } from '../src/server.mjs';
import { createMemoryScheduleStore } from '../src/scheduled-posts.mjs';
import { createMemoryEngagementStore } from '../src/engagement-store.mjs';

const origin = 'https://locketqmst.vercel.app';
const start = '/api/video/start', publish = '/api/video/publish';
const assetId = '1234567890abcdef1234';
const upload = {
  assetId,
  videoUploadUrl: 'https://firebasestorage.googleapis.com/upload?upload_id=video-only',
  thumbnailUploadUrl: 'https://storage.googleapis.com/upload?upload_id=thumbnail-only',
};
const moment = { id: 'confirmed', imageUrl: 'https://media.example/thumbnail.jpg', videoUrl: 'https://media.example/video.mp4' };
const input = {
  videoBytes: 24 * 1024 * 1024, thumbnailBytes: 300_000, duration: 30,
  recipients: ['friend'], caption: 'Chiều ở Đà Lạt',
};

const publishBody = { ...input, assetId };
const initialTime = Date.parse('2026-12-23T00:00:00Z');

// Every request goes through a new hosted app and a serialized session, with no
// bound HTTP port, media files, third-party storage or provider connections.
function fixture({ onPublish, friendIds = ['friend'] } = {}) {
  let time = initialTime;
  const now = () => time;
  const ids = { owner: 'a'.repeat(64), other: 'b'.repeat(64), guest: 'c'.repeat(64), secondDevice: 'd'.repeat(64) };
  const records = new Map();
  for (const [key, id] of Object.entries(ids)) {
    const record = { id, csrfToken: id, createdAt: time, lastActive: time, expiresAt: time + 86_400_000 };
    if (key !== 'guest') record.auth = {
      localId: key === 'other' ? 'other-user' : 'owner-user', expiresAt: time + 3_600_000,
      idToken: 'provider-token', refreshToken: 'provider-refresh',
    };
    records.set(id, record);
  }
  const store = {
    async open(id) { return records.has(id) ? { record: structuredClone(records.get(id)) } : null; },
    async finish({ record }) {
      const { id, csrfToken, createdAt, lastActive, expiresAt, auth } = record;
      records.set(id, JSON.parse(JSON.stringify({ id, csrfToken, createdAt, lastActive, expiresAt, auth })));
    },
  };
  const friends = new Set(friendIds);
  const starts = [], posts = [], legacy = [];
  const adapter = {
    async refresh(auth) { return { ...auth, expiresAt: time + 3_600_000 }; },
    async friends() { return { friends: [...friends].map(uid => ({ uid })) }; },
    async beginDirectVideo(auth, options) {
      starts.push({ uid: auth.localId, options: structuredClone(options) });
      return { ...upload };
    },
    async publishDirectVideo(auth, options) {
      posts.push({ uid: auth.localId, options: structuredClone(options) });
      if (onPublish) return onPublish();
      return { moment: { ...moment, userId: auth.localId, caption: options.caption } };
    },
    async publishVideo() { legacy.push('publishVideo'); return { moment }; },
  };
  async function request(path, body, { as = 'owner', headers = {} } = {}) {
    const app = createApp({
      hostedDeployment: true, publicOrigin: origin, adapter, now, sessionStore: store, adminStore: null,
      engagementStore: createMemoryEngagementStore({ now }), scheduleStore: createMemoryScheduleStore({ now }),
      mediaEncryptionKey: null, adminUids: '',
    });
    const req = Readable.from([Buffer.from(JSON.stringify(body))]);
    req.method = 'POST';
    req.url = path;
    req.headers = {
      host: new URL(origin).host, origin, cookie: 'luma_session=' + ids[as],
      'content-type': 'application/json', 'x-csrf-token': ids[as], ...headers,
    };
    req.socket = { remoteAddress: '203.0.113.4', encrypted: true };
    const res = {
      headers: {}, headersSent: false,
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, headers = {}) {
        this.status = status; this.headersSent = true;
        for (const [name, value] of Object.entries(headers)) this.setHeader(name, value);
      },
      end(value) { this.body = String(value); this.headersSent = true; },
    };
    await app.listeners('request')[0](req, res);
    assert.match(res.headers['cache-control'], /no-store/);
    assert.doesNotMatch(res.body, /provider-token|provider-refresh/);
    return { status: res.status, data: JSON.parse(res.body) };
  }
  return { request, starts, posts, legacy, friends, advance: ms => { time += ms; },
    pending: () => records.get(ids.owner).auth.pendingVideo,
    storedRecord: () => records.get(ids.owner) };
}

function rejected(result) {
  assert.ok([400, 403, 409, 410, 413].includes(result.status), JSON.stringify(result));
  assert.ok(result.data.error?.code);
}

test('direct video stores only a digest and a 15-minute deadline and publishes once', async () => {
  const h = fixture();
  const result = await h.request(start, input);
  assert.equal(result.status, 200);
  assert.deepEqual(result.data, upload);
  assert.equal(h.starts.length, 1);
  assert.equal(h.starts[0].uid, 'owner-user');
  assert.equal(h.posts.length, 0);
  const pending = h.pending();
  assert.deepEqual(Object.keys(pending).sort(), ['digest', 'expiresAt']);
  assert.match(pending.digest, /^[0-9a-f]{64}$/);
  assert.equal(pending.expiresAt, initialTime + 15 * 60_000);
  const saved = JSON.stringify(h.storedRecord());
  for (const value of [assetId, input.caption, input.recipients[0], upload.videoUploadUrl, upload.thumbnailUploadUrl]) {
    assert.ok(!saved.includes(value));
  }
  assert.doesNotMatch(saved, /videoBytes|thumbnailBytes|duration|recipients|caption|upload_id|base64|data:|UploadUrl/);
  const published = await h.request(publish, publishBody);
  assert.equal(published.status, 200);
  assert.deepEqual(published.data, { published: true, ...moment });
  assert.equal(h.posts.length, 1);
  assert.equal(h.posts[0].uid, 'owner-user');
  for (const [key, value] of Object.entries({ ...input, assetId })) assert.deepEqual(h.posts[0].options[key], value);
  assert.ok(!h.pending());
  rejected(await h.request(publish, publishBody));
  assert.equal(h.posts.length, 1);
  assert.equal(h.legacy.length, 0);
});

test('both direct video routes require a signed-in session, same origin and session CSRF', async () => {
  const h = fixture();
  for (const [path, body] of [[start, input], [publish, publishBody]]) {
    assert.equal((await h.request(path, body, { as: 'guest' })).status, 401);
    for (const headers of [{ origin: 'https://other.example' }, { 'x-csrf-token': undefined }, { 'x-csrf-token': '0'.repeat(64) }]) {
      assert.equal((await h.request(path, body, { headers })).status, 403);
    }
  }
  assert.equal(h.starts.length, 0);
  assert.equal(h.posts.length, 0);
});

test('hosted direct video validates metadata, recipients and extra fields before opening uploads', async () => {
  const h = fixture();
  for (const change of [
    { videoBytes: 0 }, { videoBytes: 1.5 }, { videoBytes: Number.MAX_SAFE_INTEGER + 1 },
    { thumbnailBytes: 0 }, { thumbnailBytes: 300_001 }, { thumbnailBytes: '123' },
    { duration: 0 }, { duration: 30.001 }, { duration: null }, { duration: undefined },
    { caption: 'x'.repeat(501) }, { recipients: [] }, { recipients: ['friend', 'stranger'] },
    { video: 'data:video/mp4;base64,AAAA' }, { thumbnail: 'data:image/jpeg;base64,AAAA' }, { assetId },
  ]) rejected(await h.request(start, { ...input, ...change }));
  assert.equal(h.starts.length, 0);
  assert.ok(!h.pending());
});

test('a direct video allows exactly 100 verified recipients but rejects 101 without truncation', async () => {
  const friendIds = Array.from({ length: 101 }, (_, index) => 'friend-' + index);
  const h = fixture({ friendIds });
  rejected(await h.request(start, { ...input, recipients: friendIds }));
  assert.equal(h.starts.length, 0);
  const recipients = friendIds.slice(0, 100);
  assert.equal((await h.request(start, { ...input, recipients })).status, 200);
  assert.equal((await h.request(publish, { ...publishBody, recipients })).status, 200);
  assert.deepEqual(h.posts[0].options.recipients, recipients);
});

test('only the browser session that started an upload may publish it', async () => {
  const h = fixture();
  assert.equal((await h.request(start, input)).status, 200);
  for (const as of ['other', 'secondDevice']) rejected(await h.request(publish, publishBody, { as }));
  assert.equal(h.posts.length, 0);
  assert.equal((await h.request(publish, publishBody)).status, 200);
  assert.equal(h.posts.length, 1);
});

test('publish must repeat the original metadata and asset ID without changes', async () => {
  // Both people are current friends. A change of recipient must still fail.
  for (const body of [
    { assetId }, { ...input }, { ...publishBody, assetId: assetId.toUpperCase() },
    { ...publishBody, assetId: assetId.slice(1) }, { ...publishBody, assetId: '0'.repeat(20) },
    { ...publishBody, recipients: ['another-friend'] }, { ...publishBody, caption: 'edited' },
    { ...publishBody, duration: 1 }, { ...publishBody, videoBytes: input.videoBytes + 1 },
    { ...publishBody, thumbnailBytes: input.thumbnailBytes - 1 }, { ...publishBody, videoUploadUrl: upload.videoUploadUrl },
  ]) {
    const h = fixture({ friendIds: ['friend', 'another-friend'] });
    assert.equal((await h.request(start, input)).status, 200);
    rejected(await h.request(publish, body));
    assert.equal(h.posts.length, 0);
  }
});

test('direct video expires after 15 minutes and rechecks friendship before publishing', async () => {
  const expired = fixture();
  assert.equal((await expired.request(start, input)).status, 200);
  expired.advance(15 * 60_000 + 1);
  rejected(await expired.request(publish, publishBody));
  assert.equal(expired.posts.length, 0);
  const changed = fixture();
  assert.equal((await changed.request(start, input)).status, 200);
  changed.friends.delete('friend');
  rejected(await changed.request(publish, publishBody));
  assert.equal(changed.posts.length, 0);
});

test('an uncertain publication consumes pending state without replaying the write', async () => {
  const h = fixture({ onPublish: () => {
    throw Object.assign(new Error('private failure'), { code: 'PUBLISH_UNCONFIRMED', operation: 'postMomentV2', status: 502 });
  } });
  assert.equal((await h.request(start, input)).status, 200);
  const failed = await h.request(publish, publishBody);
  assert.equal(failed.status, 502);
  assert.equal(failed.data.error.code, 'PUBLISH_UNCONFIRMED');
  assert.ok(!h.pending());
  rejected(await h.request(publish, publishBody));
  assert.equal(h.posts.length, 1);
});

test('hosted deployments retire both legacy server-side video uploads', async () => {
  const h = fixture();
  for (const path of ['/api/publish-video', '/api/locket/post-video']) {
    assert.equal((await h.request(path, {})).status, 410);
  }
  assert.equal(h.legacy.length, 0);
  assert.equal(h.starts.length, 0);
  assert.equal(h.posts.length, 0);
});
