import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/server.mjs';
import { LocketAdapter } from '../src/locket.mjs';

function adapter(overrides = {}) {
  return {
    login: async () => ({ localId: 'self', idToken: 'private-id-token', refreshToken: 'private-refresh-token', expiresAt: Date.now() + 3_600_000 }),
    profile: async () => ({ uid: 'self', name: 'Test owner', username: 'test' }),
    friends: async () => ({ friends: [{ uid: 'friend1', name: 'Friend' }] }),
    refresh: async auth => ({ ...auth, idToken: 'new-private-id-token', expiresAt: Date.now() + 3_600_000 }),
    publishImage: async () => ({ id: 'new-moment' }),
    ...overrides,
  };
}

// Exercise the actual HTTP handler with Node streams, without a listening socket.
async function browser(t, customAdapter) {
  const adminDataDir = await mkdtemp(join(tmpdir(), 'luma-publish-errors-'));
  t.after(() => rm(adminDataDir, { recursive: true, force: true }));
  const origin = 'https://locketqmst.vercel.app';
  const app = createApp({ adapter: customAdapter, adminDataDir, publicOrigin: origin });
  let cookie = '', csrf = '';
  async function request(path, body, extra = {}) {
    const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = Readable.from(bytes ? [bytes] : []);
    req.url = path; req.method = bytes ? 'POST' : 'GET';
    req.headers = { host: new URL(origin).host, cookie,
      ...(bytes ? { origin, 'content-type': 'application/json', 'content-length': String(bytes.length), 'x-csrf-token': csrf } : {}),
      ...Object.fromEntries(Object.entries(extra).map(([key, value]) => [key.toLowerCase(), value])) };
    req.socket = { remoteAddress: '203.0.113.4', encrypted: false };
    const res = {
      status: 200, headers: {}, headersSent: false,
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, headers) { this.status = status; this.headersSent = true; Object.entries(headers).forEach(([key, value]) => this.setHeader(key, value)); },
      end(value) { this.body = String(value); this.headersSent = true; },
    };
    await app.listeners('request')[0](req, res);
    const data = JSON.parse(res.body);
    cookie = res.headers['set-cookie']?.split(';')[0] || cookie;
    csrf = data.csrfToken || csrf;
    return { res, data };
  }
  await request('/api/session');
  return { request };
}

test('publish validation reports its HTTP status without sending an unauthenticated or oversized upload', async t => {
  let uploads = 0;
  const { request } = await browser(t, adapter({ publishImage: async () => { uploads++; return { id: 'unexpected' }; } }));
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const unauthenticated = await request('/api/publish', { image, caption: '', recipients: ['friend1'] });
  assert.equal(unauthenticated.res.status, 401);
  assert.equal(unauthenticated.data.error.status, 401);
  assert.equal(unauthenticated.data.error.code, 'AUTH_REQUIRED');
  assert.match(unauthenticated.data.error.details, /phiên đăng nhập hợp lệ/);
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  for (const [image, code] of [
    ['data:image/jpeg;base64,' + Buffer.alloc(800_000).toString('base64'), 'IMAGE_TOO_LARGE'],
    ['data:image/jpeg;base64,' + 'A'.repeat(1_500_000), 'BODY_TOO_LARGE'],
  ]) {
    const result = await request('/api/publish', { image, caption: '', recipients: ['friend1'] });
    assert.equal(result.res.status, 413);
    assert.equal(result.data.error.status, 413);
    assert.equal(result.data.error.code, code);
    assert.match(result.data.error.details, /vượt giới hạn tải lên/);
    assert.equal(result.data.error.upstreamStatus, undefined);
    assert.equal(result.data.error.service, undefined);
  }
  const csrf = await request('/api/publish', { image, caption: '', recipients: ['friend1'] }, { 'X-CSRF-Token': 'invalid' });
  assert.equal(csrf.res.status, 403);
  assert.equal(csrf.data.error.status, 403, 'publish errors before the route handler retain their status');
  assert.equal(uploads, 0);
});

test('publish preserves timeout and remote HTTP diagnostics while exposing only fixed service details', async t => {
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  let error, writes = 0;
  const { request } = await browser(t, adapter({ publishImage: async () => { writes++; throw error; } }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  for (const [code, internalStatus, upstreamStatus, expectedStatus] of [
    ['UPSTREAM_TIMEOUT', 504, undefined, 504],
    ['AUTH_EXPIRED', 401, 401, 401],
    ['UPSTREAM_REJECTED', 400, 413, 413],
    ['RATE_LIMITED', 429, 429, 429],
    ['UPSTREAM_REJECTED', 502, 503, 502],
    ['UPSTREAM_PROTOCOL', 502, 'private-token', 502],
    ['UPSTREAM_PROTOCOL', 502, 200, 502],
  ]) {
    error = Object.assign(new Error('private-token https://private.example/users/private-uid'), {
      code, status: internalStatus, upstreamStatus, operation: 'uploadStart',
      details: { authorization: 'private-token' }, service: 'private-token',
    });
    const result = await request('/api/publish', { image, caption: '', recipients: ['friend1'] });
    assert.equal(result.res.status, expectedStatus, code);
    assert.equal(result.data.error.status, result.res.status);
    assert.equal(result.data.error.code, code);
    assert.equal(result.data.error.stage, 'uploadStart');
    assert.equal(result.data.error.service, 'firebase-storage');
    assert.match(result.data.error.details, /Firebase Storage/);
    assert.equal(result.data.error.upstreamStatus, Number.isInteger(upstreamStatus) && upstreamStatus >= 400 ? upstreamStatus : undefined);
    assert.doesNotMatch(JSON.stringify(result.data), /private-|https:|authorization/i);
  }
  assert.equal(writes, 7, 'each failed publish invokes the write exactly once');
});

test('a real Firebase Storage 413 remains identifiable through the publish HTTP response', async t => {
  let uploads = 0;
  const remote = new LocketAdapter({ logger() {}, fetchImpl: async () => {
    uploads++;
    return new Response(JSON.stringify({ error: { code: 413, message: 'private-token users/private-uid too large' } }), { status: 413 });
  } });
  const { request } = await browser(t, adapter({ publishImage: (...args) => remote.publishImage(...args) }));
  await request('/api/login', { email: 'owner@example.com', password: 'test-password' });
  const image = 'data:image/jpeg;base64,' + (await readFile(new URL('./fixtures/tiny.jpg', import.meta.url))).toString('base64');
  const result = await request('/api/publish', { image, caption: '', recipients: ['friend1'] });
  assert.equal(result.res.status, 413);
  assert.equal(result.data.error.status, 413);
  assert.equal(result.data.error.upstreamStatus, 413);
  assert.equal(result.data.error.service, 'firebase-storage');
  assert.equal(result.data.error.stage, 'uploadStart');
  assert.match(result.data.error.message, /tệp quá lớn/);
  assert.doesNotMatch(JSON.stringify(result.data), /private-|users\//);
  assert.equal(uploads, 1);
});

