import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { createApp, normalizeFrameGalleryPayload } from '../src/server.mjs';
import { CAPTION_LIBRARY, drawFrameAsset, normalizeFrameLibrary } from '../public/studio.js';

test('public frame metadata restricts remote hosts and gives clients direct static or CDN URLs', () => {
  const url = 'https://img.nodns.vn/i/abcdef0123456789abcdef0123456789.png';
  const result = normalizeFrameGalleryPayload({ frames: [{ url, localImageUrl: '/assets/optimized/regular-abcdef0123456789abcdef0123456789.webp',
    thumbnailUrl: '/assets/thumbnails/regular-abcdef0123456789abcdef0123456789.webp', name: 'Shin-chan' }, { url, name: 'Duplicate' },
    { url: 'https://img.nodns.vn/i/1234567890abcdef1234567890abcdef.png', name: 'Direct CDN' },
    { url: 'https://example.com/private.png', name: 'Outside' }, { url: url + '?uid=private', name: 'Query' }, { url, name: '<script>' }] });
  assert.equal(result.length, 2);
  assert.equal(result[0].imageUrl, '/assets/optimized/regular-abcdef0123456789abcdef0123456789.webp');
  assert.equal(result[0].thumbnailUrl, '/assets/thumbnails/regular-abcdef0123456789abcdef0123456789.webp');
  assert.equal(result[1].imageUrl, 'https://img.nodns.vn/i/1234567890abcdef1234567890abcdef.png');
  assert.equal(normalizeFrameLibrary(result).length, 2);
  assert.deepEqual(normalizeFrameLibrary([{ id: 'unsafe', name: 'Unsafe', url: 'javascript:alert(1)' }]), []);
});

test('frame compositing preserves asset proportions and leaves alpha compositing to canvas', () => {
  const calls = [], image = { width: 500, height: 500 };
  const geometry = drawFrameAsset({ drawImage: (...args) => calls.push(args) }, image, 1024);
  assert.deepEqual(geometry, { x: 0, y: 0, width: 1024, height: 1024 });
  assert.deepEqual(calls[0], [image, 0, 0, 1024, 1024]);
  assert.equal(drawFrameAsset({}, { width: 0, height: 0 }), null);
});

test('caption reference presets retain the zodiac and love groups with valid gradient stops', () => {
  assert.equal(CAPTION_LIBRARY.filter(item => item.id.startsWith('star_sign_')).length, 12);
  assert.ok(CAPTION_LIBRARY.some(item => item.text === 'Đang bận tương tư' && item.emoji === '💭'));
  for (const item of CAPTION_LIBRARY) {
    assert.ok(item.colors.length >= 2);
    assert.ok(item.colors.every(color => /^#[0-9a-f]{6}$/i.test(color)));
  }
});

test('the single-photo catalog excludes the eight red-marked assets and keeps the red-shirt frame', async () => {
  const library = JSON.parse(await readFile(new URL('../public/frame-library.json', import.meta.url), 'utf8'));
  // Stable asset IDs from the user's annotated sheet, whose labels start at zero.
  const marked = [
    '0c6e61b5907b512ba4d66aa474a68ca013ef9d3e', '27febb467aa4e7a2c4e76d84b9efa76aa4db07dd',
    'ec521dd5fc5adac031bd81d9e7fc1dbd681b38e1', '130d6065a57de17a78008fe7eb17bd6404a5c68d',
    '88aad589578f8286733ac2822dccaa5fe05f4dc6', '6254c8a1a876e5ed9db343aa444279dfcd077068',
    '66c93de47d59b2656a77213cac0a63d2de38d42e', '4d3e99abd2b7ab4a5ef172c4ca438e09e42306ca',
  ];
  const ids = library.frames.map(frame => new URL(frame.url).pathname.split('/').at(-1).split('.')[0]);
  for (const id of marked) assert.ok(!ids.includes(id), `Marked asset ${id} must be absent`);
  const gallery = normalizeFrameGalleryPayload(library);
  assert.ok(gallery.some(frame => frame.id === '290202f081a304fb0a89b8cadb6aedd85c2bca9f'));
  // Two birthday templates share a name with the rejected portrait; keep their exact assets.
  assert.ok(ids.includes('da9aede916f37257ba1c33e61fad89feb62efc3a'));
  assert.ok(ids.includes('b4aafd364dd5deda457c0b2b6985c6a8bfd92af6'));
  assert.equal(library.sourceGalleryCount, library.frames.length);
  assert.equal(library.usableOverlayCount, gallery.length);
  assert.equal(gallery.length, 168);
  assert.equal(normalizeFrameLibrary(gallery).length, 168);
  assert.equal(gallery.filter(frame => frame.id.startsWith('qmst-')).length, 10);
});

test('public gallery responds once and its compatibility image route redirects without streaming bytes', async t => {
  const library = JSON.parse(await readFile(new URL('../public/frame-library.json', import.meta.url), 'utf8'));
  const originalFetch = globalThis.fetch;
  const upstreamCalls = [];
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://img.nodns.vn/')) {
      upstreamCalls.push({ url, options });
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
    }
    return originalFetch(url, options);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const app = createApp({ adapter: {}, publicOrigin: 'https://locketqmst.vercel.app' });
  async function dispatch(path, method = 'GET') {
    const req = Readable.from([]); req.url = path; req.method = method;
    req.headers = { host: 'locketqmst.vercel.app' }; req.socket = { remoteAddress: '203.0.113.5', encrypted: false };
    const response = { statusCode: 200, headers: {}, body: Buffer.alloc(0),
      setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
      writeHead(status, headers = {}) { this.statusCode = status; for (const [name, value] of Object.entries(headers)) this.setHeader(name, value); },
      end(value = '') { this.body = Buffer.isBuffer(value) ? value : Buffer.from(String(value)); } };
    await app.listeners('request')[0](req, response); return response;
  }
  const response = await dispatch('/api/frame-library');
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['set-cookie'], undefined);
  const content = JSON.parse(response.body.toString());
  assert.equal(content.frames.length, library.frames.filter(item => item.usableOverlay !== false).length);
  const image = await dispatch(content.frames[0].imageUrl);
  assert.equal(image.statusCode, 200);
  assert.equal(image.headers['content-type'], 'image/webp');
  assert.ok(image.body.byteLength > 4);
  assert.equal(upstreamCalls.length, 0, 'Downloaded originals do not need a remote request');
  const legacy = await dispatch('/api/frame-library/image/c05e108f62fe11fb8beb4a3436832d710838db47.png');
  assert.equal(legacy.statusCode, 302);
  assert.equal(legacy.headers.location, '/assets/optimized/regular-c05e108f62fe11fb8beb4a3436832d710838db47.webp');
  assert.equal(upstreamCalls.length, 0, 'The compatibility route redirects instead of proxying image bytes');
  const unknown = await dispatch('/api/frame-library/image/00000000000000000000000000000000.png');
  assert.equal(unknown.statusCode, 502);
  assert.equal(upstreamCalls.length, 0);
});
