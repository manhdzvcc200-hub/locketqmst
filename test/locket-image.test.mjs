import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLocketImage, prepareImageForUpload } from '../public/locket-image.js';

function browser(t, { width = 1024, height = 1024, sizes = [250_000], type = 'image/jpeg', decodeError = false } = {}) {
  const previous = new Map(['document', 'Image'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const originalUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  const revoked = [], draws = [], fills = [], encodes = [];
  const context = { fillRect(...values) { fills.push({ color: this.fillStyle, values }); }, drawImage(image, ...values) { draws.push(values); } };
  const canvas = { getContext: () => context, toBlob(callback, mime, quality) {
    encodes.push({ width: this.width, height: this.height, mime, quality });
    const size = sizes[Math.min(encodes.length - 1, sizes.length - 1)];
    callback(size === null ? null : new Blob([new Uint8Array(size)], { type }));
  } };
  globalThis.document = { createElement: tag => { assert.equal(tag, 'canvas'); return canvas; } };
  globalThis.Image = class { naturalWidth = width; naturalHeight = height; async decode() { if (decodeError) throw new Error('decode failed'); } };
  URL.createObjectURL = () => 'blob:finished-editor-image'; URL.revokeObjectURL = url => revoked.push(url);
  t.after(() => {
    for (const [key, descriptor] of previous) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
    URL.createObjectURL = originalUrl.create; URL.revokeObjectURL = originalUrl.revoke;
  });
  return { revoked, fills, draws, encodes };
}

test('publication keeps all four corners of a portrait photobooth inside a white 1080px JPEG', async t => {
  const h = browser(t, { width: 600, height: 1800 });
  const jpeg = await prepareLocketImage(new Blob(['finished photobooth']));
  assert.equal(jpeg.type, 'image/jpeg');
  assert.ok(jpeg.size < 300_000);
  assert.deepEqual(h.draws, [[360, 0, 360, 1080]]);
  assert.deepEqual(h.fills, [{ color: '#ffffff', values: [0, 0, 1080, 1080] }]);
  assert.deepEqual(h.encodes, [{ width: 1080, height: 1080, mime: 'image/jpeg', quality: .82 }]);
  assert.deepEqual(h.revoked, ['blob:finished-editor-image']);
});

test('detailed images lower JPEG quality until strictly below 300KB without reducing resolution', async t => {
  const h = browser(t, { sizes: [500_000, 300_000, 299_999] });
  assert.equal((await prepareLocketImage(new Blob())).size, 299_999);
  assert.deepEqual(h.draws, [[0, 0, 1080, 1080]]);
  assert.deepEqual(h.encodes.map(item => item.quality), [.82, .72, .62]);
  assert.ok(h.encodes.every(item => item.width === 1080 && item.height === 1080));
});

test('an image that cannot fit the upload limit fails before API submission', async t => {
  const h = browser(t, { sizes: [300_000] });
  await assert.rejects(prepareLocketImage(new Blob()), /dưới 300 KB/);
  assert.ok(h.encodes.every(item => item.width <= 1080 && item.height <= 1080));
  assert.equal(h.encodes.at(-1).width, 128);
  assert.deepEqual(h.revoked, ['blob:finished-editor-image']);
});

test('decoder and encoder failures release the temporary image URL', async t => {
  for (const options of [{ decodeError: true }, { sizes: [null] }, { type: 'image/png' }]) {
    await t.test(JSON.stringify(options), async t => {
      const h = browser(t, options);
      await assert.rejects(prepareLocketImage(new Blob()));
      assert.deepEqual(h.revoked, ['blob:finished-editor-image']);
    });
  }
});

test('Android files with empty MIME decode through bitmap and return a bounded named JPEG File', async t => {
  const h = browser(t, { sizes: [299_999] });
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  const input = new File(['pixels from Android picker'], 'content-android', { type: '' });
  let closed = 0;
  globalThis.createImageBitmap = async source => {
    assert.equal(source, input);
    return { width: 4032, height: 3024, close() { closed++; } };
  };
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'createImageBitmap', saved); else delete globalThis.createImageBitmap; });
  const result = await prepareImageForUpload(input);
  assert.ok(result instanceof File);
  assert.match(result.name, /^locket_\d+\.jpg$/);
  assert.equal(result.type, 'image/jpeg');
  assert.ok(result.size < 350_000);
  assert.equal(closed, 1);
  assert.equal(h.revoked.length, 0, 'bitmap decoding does not allocate an object URL');
  assert.deepEqual(h.draws, [[0, 135, 1080, 810]]);
  const body = JSON.stringify({ image: `data:${result.type};base64,${Buffer.from(await result.arrayBuffer()).toString('base64')}`, caption: 'Ảnh từ Android', recipients: Array.from({ length: 100 }, (_, i) => `friend-${i}`) });
  assert.ok(Buffer.byteLength(body) < 450_000, 'base64 plus recipients remains well below Vercel 4.5MB');
});

test('a failed bitmap decoder falls back to Image and releases its URL', async t => {
  const h = browser(t);
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  globalThis.createImageBitmap = async () => { throw new Error('unsupported codec'); };
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'createImageBitmap', saved); else delete globalThis.createImageBitmap; });
  assert.equal((await prepareImageForUpload(new Blob(['image'], { type: '' }))).type, 'image/jpeg');
  assert.deepEqual(h.revoked, ['blob:finished-editor-image']);
});

test('camera and finished Photobooth canvases bypass decoding and keep every cell', async t => {
  const h = browser(t);
  const result = await prepareImageForUpload({ width: 1200, height: 3600, getContext() {} });
  assert.ok(result instanceof File);
  assert.deepEqual(h.draws, [[360, 0, 360, 1080]]);
  assert.equal(h.revoked.length, 0);
});

test('bitmap pixels are released even when JPEG encoding fails', async t => {
  browser(t, { sizes: [null] });
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
  let closed = 0;
  globalThis.createImageBitmap = async () => ({ width: 1080, height: 1080, close() { closed++; } });
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'createImageBitmap', saved); else delete globalThis.createImageBitmap; });
  await assert.rejects(prepareImageForUpload(new Blob(['image'])), /chưa xuất được ảnh/);
  assert.equal(closed, 1);
});
