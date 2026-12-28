import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocketVideoAdapter } from '../src/video.mjs';
import { createApp } from '../src/server.mjs';

const jpeg = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
const image = 'data:image/jpeg;base64,' + jpeg.toString('base64');
const publishBody = { image, caption: 'Upload integration test', recipients: ['friend1'] };
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...headers },
});
const refreshed = n => json({ id_token: `private-id-${n}`, refresh_token: `private-refresh-${n}`,
  user_id: 'private-user', expires_in: '3600' });
const started = () => new Response('', { status: 200,
  headers: { 'X-Goog-Upload-URL': 'https://firebasestorage.googleapis.com/upload?upload_id=private-upload-id' } });
const uploaded = () => json({ downloadTokens: 'private-download-token' });
const posted = n => json({ result: { data: { canonical_uid: `moment-${n}` } } });

async function client(t, replies) {
  const calls = [];
  const logs = [];
  const friendTokens = [];
  const queued = [...replies];
  // Keep production refresh, request, upload and post code. Only account setup
  // and friend discovery use fixtures, so tests need no account credentials.
  class UploadAdapter extends LocketVideoAdapter {
    async checkAuthConfiguration() { return { state: 'reachable' }; }
    async login() {
      return { localId: 'private-user', idToken: 'private-original-id', refreshToken: 'private-original-refresh',
        expiresAt: Date.now() + 3_600_000 };
    }
    async profile() { return { uid: 'private-user', name: 'Test owner' }; }
    async friends(session) {
      friendTokens.push(session.idToken);
      return { friends: [{ uid: 'friend1', name: 'Friend' }] };
    }
  }
  const adapter = new UploadAdapter({ apiKey: 'public-test-key', appCheckToken: 'private-app-check',
    logger: record => logs.push(record), fetchImpl: async (url, options) => {
      calls.push({ url: String(url), ...options });
      assert.ok(queued.length, 'unexpected upstream request');
      const next = queued.shift();
      if (next instanceof Error) throw next;
      return next;
    } });
  const adminDataDir = await mkdtemp(join(tmpdir(), 'locket-upload-'));
  t.after(() => rm(adminDataDir, { recursive: true, force: true }));
  const server = createApp({ adapter, adminDataDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  let csrfToken = '';
  async function request(path, body) {
    const response = await fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, ...(body === undefined ? {} : {
        origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
      }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const nextCookie = response.headers.get('set-cookie');
    if (nextCookie) cookie = nextCookie.split(';')[0];
    const data = await response.json();
    if (data.csrfToken) csrfToken = data.csrfToken;
    return { status: response.status, data };
  }
  await request('/api/session');
  assert.equal((await request('/api/login', { email: 'owner@example.test', password: 'test-password' })).status, 200);
  return { request, calls, logs, friendTokens };
}

test('photo route refreshes a non-expired session and persists rotated credentials for the next publish', async t => {
  const { request, calls, logs, friendTokens } = await client(t, [
    refreshed(1), started(), uploaded(), posted(1),
    refreshed(2), started(), uploaded(), posted(2),
  ]);
  for (const n of [1, 2]) {
    const result = await request('/api/publish', publishBody);
    assert.equal(result.status, 200);
    assert.equal(result.data.published, true);
    assert.equal(result.data.id, `moment-${n}`);
    assert.match(result.data.imageUrl, /token=private-download-token$/);
    const [refresh, start, transfer, post] = calls.slice((n - 1) * 4, n * 4);
    assert.equal(new URL(refresh.url).origin, 'https://securetoken.googleapis.com');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(refresh.body)), {
      grant_type: 'refresh_token', refresh_token: n === 1 ? 'private-original-refresh' : 'private-refresh-1',
    });
    assert.equal(start.headers.Authorization, `Firebase private-id-${n}`);
    const url = new URL(start.url);
    assert.equal(url.searchParams.get('uploadType'), 'resumable');
    assert.equal(url.searchParams.get('name'), JSON.parse(start.body).name);
    assert.match(url.pathname, /\/o\/users%2Fprivate-user%2Fmoments%2Fthumbnails%2F[a-f0-9]{20}\.jpg$/);
    assert.equal(start.headers['X-Goog-Upload-Content-Type'], 'image/jpeg');
    assert.equal(start.headers['X-Goog-Upload-Content-Length'], String(jpeg.length));
    assert.match(start.headers['X-Firebase-Storage-Version'], /^ios\//);
    assert.equal(start.headers['X-Client-Version'], 'iOS/FirebaseSDK/10.23.1/FirebaseCore-iOS');
    assert.equal(start.headers['X-Firebase-GMPID'], '1:641029076083:ios:cc8eb46290d69b234fa606');
    assert.equal(transfer.method, 'PUT');
    assert.equal(transfer.headers.Authorization, `Firebase private-id-${n}`);
    assert.deepEqual(Buffer.from(transfer.body), jpeg);
    assert.equal(transfer.headers['X-Goog-Upload-Command'], 'upload, finalize');
    assert.equal(transfer.headers['X-Goog-Upload-Offset'], '0');
    assert.equal(post.url, 'https://api.locketcamera.com/postMomentV2');
    assert.equal(post.headers.Authorization, `Bearer private-id-${n}`);
    const payload = JSON.parse(post.body).data;
    assert.deepEqual(payload.recipients, ['friend1']);
    assert.equal(payload.sent_to_all, false);
    assert.match(payload.thumbnail_url, /[?&]token=private-download-token$/);
  }
  assert.equal(calls.length, 8);
  assert.deepEqual(friendTokens, ['private-id-1', 'private-id-2']);
  assert.deepEqual(logs.map(log => [log.operation, log.httpStatus]), [
    ['uploadStart', 200], ['uploadImage', 200], ['uploadStart', 200], ['uploadImage', 200],
  ]);
  assert.equal(logs[0].responseBody, '');
  assert.doesNotMatch(JSON.stringify(logs), /private-|original-refresh|original-id/);
  assert.doesNotMatch(JSON.stringify((await request('/api/session')).data), /idToken|refreshToken|private-id/);
});

for (const format of ['JSON', 'non-JSON']) {
  test(`photo route logs a ${format} Storage 403 and sends no image bytes or moment`, async t => {
    const denied = format === 'JSON'
      ? json({ error: { code: 403, message: 'Permission denied for private-user.', status: 'PERMISSION_DENIED',
        details: [{ reason: 'STORAGE_RULES_DENIED' }] }, downloadTokens: 'private-download-token' }, 403)
      : new Response('<html>403 Forbidden: Authorization: Firebase private-id-1; '
        + 'https://firebasestorage.googleapis.com/upload?upload_id=private-upload-id</html>', { status: 403 });
    const { request, calls, logs } = await client(t, [refreshed(1), denied]);
    const result = await request('/api/publish', publishBody);
    assert.equal(result.status, 403);
    assert.equal(result.data.error.stage, 'uploadStart');
    assert.equal(result.data.error.message, 'Locket từ chối bắt đầu tải ảnh. Dữ liệu ảnh chưa được gửi.');
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.method === 'POST'));
    assert.ok(!calls.some(call => call.url.endsWith('/postMomentV2')));
    assert.equal(logs.length, 1);
    assert.equal(logs[0].httpStatus, 403);
    assert.equal(logs[0].operation, 'uploadStart');
    assert.match(logs[0].responseBody, format === 'JSON' ? /STORAGE_RULES_DENIED/ : /403 Forbidden/);
    assert.doesNotMatch(JSON.stringify(logs), /private-/);
    assert.doesNotMatch(JSON.stringify(result.data), /private-|STORAGE_RULES_DENIED|Forbidden|responseBody/);
  });
}

test('photo route stops before Storage when token refresh fails', async t => {
  const { request, calls, logs } = await client(t, [json({ error: { message: 'INVALID_REFRESH_TOKEN' } }, 400)]);
  const result = await request('/api/publish', publishBody);
  assert.equal(result.status, 401);
  assert.equal(calls.length, 1);
  assert.equal(new URL(calls[0].url).hostname, 'securetoken.googleapis.com');
  assert.deepEqual(logs, []);
  assert.equal((await request('/api/session')).data.authenticated, false);
});

test('photo route never retries postMomentV2 after an uncertain network response', async t => {
  const { request, calls } = await client(t, [refreshed(1), started(), uploaded(),
    new Error('Connection closed after the remote write may have committed')]);
  const result = await request('/api/publish', publishBody);
  assert.equal(result.status, 502);
  assert.equal(result.data.error.code, 'PUBLISH_UNCONFIRMED');
  assert.equal(calls.length, 4);
  assert.equal(calls.filter(call => call.url.endsWith('/postMomentV2')).length, 1);
});

test('photo route rejects an image at the 300000-byte boundary before token refresh', async t => {
  const { request, calls, logs } = await client(t, []);
  const bytes = Buffer.alloc(300_000);
  jpeg.copy(bytes);
  bytes[bytes.length - 2] = 0xff;
  bytes[bytes.length - 1] = 0xd9;
  const result = await request('/api/publish', { ...publishBody,
    image: 'data:image/jpeg;base64,' + bytes.toString('base64') });
  assert.equal(result.status, 413);
  assert.equal(result.data.error.code, 'IMAGE_TOO_LARGE');
  assert.deepEqual(calls, []);
  assert.deepEqual(logs, []);
});


test('canonical video route refreshes then uploads both real assets before one confirmed postMomentV2', async t => {
  const mp4 = Buffer.from('000000186674797069736f6d0000000069736f6d6d703432', 'hex');
  const { request, calls, logs } = await client(t, [
    refreshed(1), started(), json({ metadata: { firebaseStorageDownloadTokens: 'private-thumb-token' } }),
    started(), json({ metadata: { firebaseStorageDownloadTokens: 'private-video-token' } }), posted('video'),
  ]);
  const result = await request('/api/locket/post-video', {
    video: 'data:video/mp4;base64,' + mp4.toString('base64'), thumbnail: image,
    caption: 'video', duration: 1, recipients: ['friend1'],
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.published, true);
  assert.equal(result.data.id, 'moment-video');
  assert.match(result.data.imageUrl, /token=private-thumb-token$/);
  assert.match(result.data.videoUrl, /token=private-video-token$/);
  assert.equal(calls.length, 6);
  for (const index of [1, 3]) {
    const start = calls[index], transfer = calls[index + 1];
    assert.match(JSON.parse(start.body).name, /[a-f0-9]{20}\.(?:jpg|mp4)$/);
    assert.equal(start.headers.Authorization, 'Firebase private-id-1');
    assert.equal(transfer.headers.Authorization, 'Firebase private-id-1');
    assert.equal(transfer.method, 'PUT');
  }
  const post = calls[5];
  assert.equal(post.url, 'https://api.locketcamera.com/postMomentV2');
  assert.equal(post.headers.Authorization, 'Bearer private-id-1');
  assert.equal(JSON.parse(post.body).data.video_url, result.data.videoUrl);
  assert.doesNotMatch(JSON.stringify(logs), /private-/);
});
