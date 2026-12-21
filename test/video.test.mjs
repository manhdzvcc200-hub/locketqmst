import test from 'node:test';
import assert from 'node:assert/strict';
import { LocketVideoAdapter, isMp4, MAX_VIDEO_BYTES } from '../src/video.mjs';

const session = { idToken: 'test-id', refreshToken: 'test-refresh', localId: 'me', expiresAt: Date.now() + 60_000 };
const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 0xff, 0xd9]);
const mp4 = Uint8Array.from([0, 0, 0, 24, ...Buffer.from('ftypisom'), 0, 0, 0, 0, ...Buffer.from('isommp42'), 0, 0, 0, 8, ...Buffer.from('mdat')]);
const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const start = index => response({}, 200, { 'x-goog-upload-url': `https://firebasestorage.googleapis.com/upload-${index}` });
const input = () => ({ bytes: mp4, thumbnail: jpeg, caption: 'một chút hôm nay', recipients: ['friend', 'friend'], duration: 4 });
function setup(replies) {
  const calls = [];
  const adapter = new LocketVideoAdapter({ fetchImpl: async (url, options) => {
    calls.push({ url: String(url), ...options });
    assert.ok(replies.length, 'unexpected upstream request');
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  } });
  return { adapter, calls };
}

test('video validation rejects mislabeled files, invalid thumbnails, duration and recipients before upload', async () => {
  assert.equal(isMp4(mp4), true);
  assert.equal(isMp4(new TextEncoder().encode('webm disguised as video/mp4')), false);
  const { adapter, calls } = setup([]);
  for (const change of [
    { bytes: jpeg }, { contentType: 'video/webm' }, { thumbnail: mp4 },
    { bytes: new Uint8Array(MAX_VIDEO_BYTES + 1) }, { duration: 11 }, { duration: 0 },
    { recipients: [] }, { recipients: ['../someone'] },
  ]) await assert.rejects(adapter.publishVideo(session, { ...input(), ...change }), { code: 'INVALID_INPUT' });
  assert.equal(calls.length, 0);
});

test('video publishing uses issued Storage tokens, distinct buckets and explicit recipients', async () => {
  const { adapter, calls } = setup([
    start(1), response({ downloadTokens: 'thumb-issued' }),
    start(2), response({ downloadTokens: 'video-issued,second' }),
    response({ result: { status: 200, data: { canonical_uid: 'moment' } } }),
  ]);
  const result = await adapter.publishVideo(session, input());
  assert.equal(result.moment.id, 'moment');
  assert.match(result.moment.imageUrl, /b\/locket-img\/o\/.+token=thumb-issued$/);
  assert.match(result.moment.videoUrl, /b\/locket-video\/o\/.+token=video-issued$/);
  assert.match(new URL(calls[0].url).pathname, /^\/v0\/b\/locket-img\/o\/users%2Fme%2Fmoments%2Fthumbnails%2F[a-f0-9]{20}\.jpg$/);
  assert.match(new URL(calls[0].url).searchParams.get('name'), /^users\/me\/moments\/thumbnails\/[a-f0-9]{20}\.jpg$/);
  assert.match(new URL(calls[2].url).pathname, /^\/v0\/b\/locket-video\/o\/users%2Fme%2Fmoments%2Fvideos%2F[a-f0-9]{20}\.mp4$/);
  assert.match(new URL(calls[2].url).searchParams.get('name'), /^users\/me\/moments\/videos\/[a-f0-9]{20}\.mp4$/);
  for (const index of [0, 2]) {
    assert.equal(new URL(calls[index].url).searchParams.get('name'), JSON.parse(calls[index].body).name);
    assert.equal(new URL(calls[index].url).searchParams.get('uploadType'), 'resumable');
  }
  assert.equal(calls[0].headers.Authorization, 'Firebase test-id');
  assert.equal(calls[2].headers['X-Goog-Upload-Content-Type'], 'video/mp4');
  assert.equal(calls[2].headers['X-Goog-Upload-Content-Length'], String(mp4.length));
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[3].method, 'PUT');
  assert.equal(calls[1].body, jpeg);
  assert.equal(calls[3].body, mp4);
  assert.equal(calls[1].headers.Authorization, 'Firebase test-id');
  assert.equal(calls[3].headers['X-Firebase-AppCheck'], undefined);
  const payload = JSON.parse(calls[4].body).data;
  assert.deepEqual(payload.recipients, ['friend']);
  assert.equal(payload.sent_to_all, false);
  assert.equal(payload.sent_to_self_only, false);
  assert.equal(payload.overlays[0].data.text, input().caption);
  assert.equal(payload.video_url, result.moment.videoUrl);
  for (const call of calls.slice(0, 4)) {
    assert.equal(call.headers.Authorization, 'Firebase test-id');
    assert.match(call.headers['X-Firebase-Storage-Version'], /^ios\//);
  }
  assert.equal(calls[4].headers.Authorization, 'Bearer test-id');
});

test('missing final upload token is read from exact metadata and is never invented', async () => {
  const { adapter, calls } = setup([
    start(1), response({}), response({ downloadTokens: 'metadata-issued' }),
    start(2), response({}), response({}),
  ]);
  await assert.rejects(adapter.publishVideo(session, input()), { code: 'UPSTREAM_PROTOCOL' });
  assert.equal(calls.length, 6);
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[5].method, 'GET');
  assert.equal(calls[2].headers.Authorization, 'Firebase test-id');
  assert.ok(!calls.some(call => call.url.endsWith('/postMomentV2')));
});

test('an untrusted resumable upload host never receives bytes or credentials', async () => {
  const { adapter, calls } = setup([response({}, 200, { 'x-goog-upload-url': 'https://example.test/steal' })]);
  await assert.rejects(adapter.publishVideo(session, input()), { code: 'UPSTREAM_PROTOCOL' });
  assert.equal(calls.length, 1);
});

test('uncertain video publication is not retried and does not report success', async () => {
  const { adapter, calls } = setup([
    start(1), response({ downloadTokens: 'thumb-issued' }), start(2), response({ downloadTokens: 'video-issued' }),
    new TypeError('connection lost'),
  ]);
  await assert.rejects(adapter.publishVideo(session, input()), { code: 'PUBLISH_UNCONFIRMED' });
  assert.equal(calls.filter(call => call.url.endsWith('/postMomentV2')).length, 1);
});

test('server entitlement denial is propagated without retry or emulated identity', async () => {
  const { adapter, calls } = setup([
    start(1), response({ downloadTokens: 'thumb-issued' }), start(2), response({ downloadTokens: 'video-issued' }),
    response({ error: { message: 'PERMISSION_DENIED' } }, 403),
  ]);
  await assert.rejects(adapter.publishVideo(session, input()), { code: 'ACCESS_DENIED' });
  assert.equal(calls.length, 5);
  assert.ok(calls.every(call => !call.headers['X-Ios-Bundle-Identifier']));
});


test('video accepts Firebase custom download-token metadata for both real assets', async () => {
  const { adapter, calls } = setup([
    start(1), response({ metadata: { firebaseStorageDownloadTokens: 'thumb-token' } }),
    start(2), response({}), response({ metadata: { firebaseStorageDownloadTokens: 'video-token,second-token' } }),
    response({ result: { data: { canonical_uid: 'video-moment' } } }),
  ]);
  const result = await adapter.publishVideo(session, input());
  assert.match(result.moment.imageUrl, /token=thumb-token$/);
  assert.match(result.moment.videoUrl, /token=video-token$/);
  assert.equal(calls[4].method, 'GET');
  assert.equal(new URL(calls[4].url).pathname, new URL(calls[2].url).pathname);
});

test('an HTTP success without a Locket moment ID never confirms video publication', async () => {
  const { adapter, calls } = setup([
    start(1), response({ downloadTokens: 'thumb-token' }), start(2), response({ downloadTokens: 'video-token' }),
    response({ result: { status: 200, data: {} } }),
  ]);
  await assert.rejects(adapter.publishVideo(session, input()), { code: 'PUBLISH_UNCONFIRMED' });
  assert.equal(calls.filter(call => call.url.endsWith('/postMomentV2')).length, 1);
});
