import test from 'node:test';
import assert from 'node:assert/strict';
import { compressImage, encodeLocketImage, prepareLocketImage, LOCKET_IMAGE_SIDE, LOCKET_IMAGE_MAX_BYTES } from '../public/locket-image.js';

function harness(t, encode) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const calls = [], draws = [], fills = [], canvases = [];
  globalThis.document = { createElement(tag) {
    assert.equal(tag, 'canvas');
    const context = { fillRect(...values) { fills.push(values); }, drawImage(...values) { draws.push(values); } };
    const canvas = { getContext: () => context, toBlob(callback, type, quality) {
      const call = { canvas, width: canvas.width, height: canvas.height, type, quality }; calls.push(call);
      callback(encode(call, calls.length - 1));
    } };
    canvases.push(canvas); return canvas;
  } };
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'document', saved); else delete globalThis.document; });
  return { calls, draws, fills, canvases };
}
const jpeg = size => new Blob([new Uint8Array(size)], { type: 'image/jpeg' });

test('photo output starts as a 1080 square JPEG at quality .82 and an exact 300 KB result is recompressed', async t => {
  const h = harness(t, (_, index) => jpeg(index ? 299_999 : 300_000));
  const source = { width: 3024, height: 3024 };
  const result = await encodeLocketImage(source);
  assert.equal(result.type, 'image/jpeg'); assert.equal(result.size, 299_999);
  assert.equal(LOCKET_IMAGE_SIDE, 1080); assert.equal(LOCKET_IMAGE_MAX_BYTES, 300_000);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[0].quality, .82);
  assert.ok(h.calls.every(call => call.width === 1080 && call.height === 1080 && call.type === 'image/jpeg'));
  assert.ok(h.calls[1].quality < h.calls[0].quality);
  assert.deepEqual(h.draws, [[source, 0, 0, 1080, 1080]]);
  assert.deepEqual(source, { width: 3024, height: 3024 }, 'encoding does not resize the editor canvas');
});

test('a tall photobooth composition retains every frame inside the square', async t => {
  const h = harness(t, () => jpeg(250_000));
  const source = { width: 1200, height: 3600, frames: ['first', 'second', 'third', 'fourth'] };
  await encodeLocketImage(source);
  assert.deepEqual(h.draws, [[source, 360, 0, 360, 1080]]);
  assert.deepEqual(h.fills, [[0, 0, 1080, 1080]], 'transparent edges are flattened before JPEG encoding');
});

test('the encoder honors a tighter thumbnail limit and cannot expand the upload budget', async t => {
  const h = harness(t, (_, index) => jpeg(index % 2 ? 120_000 : 800_000));
  assert.equal((await encodeLocketImage({ width: 1080, height: 1080 }, { maxBytes: 256 * 1024 })).size, 120_000);
  assert.equal((await encodeLocketImage({ width: 1080, height: 1080 }, { maxBytes: 25_000_000 })).size, 120_000);
  assert.equal(h.calls.length, 4);
});

test('uncompressible output fails before upload even after the bounded size fallback', async t => {
  const h = harness(t, () => jpeg(800_000));
  await assert.rejects(encodeLocketImage({ width: 1080, height: 1080 }), /dưới 300 KB/);
  assert.ok(h.calls.length >= 8);
  assert.equal(h.canvases.length, 1);
  assert.ok(h.calls.every(call => call.width <= 1080 && call.height <= 1080));
  assert.equal(h.canvases[0].width, 128);
});

test('unsupported encoders and absent pixels fail before a result can be uploaded', async t => {
  const h = harness(t, () => new Blob(['fallback'], { type: 'image/png' }));
  await assert.rejects(encodeLocketImage({ width: 1080, height: 1080 }), /JPEG hợp lệ/);
  await assert.rejects(encodeLocketImage({ width: 0, height: 1080 }), /chưa sẵn sàng/);
  await assert.rejects(encodeLocketImage({ width: 1080, height: 1080 }, { maxBytes: Infinity }), /Giới hạn/);
  assert.equal(h.calls.length, 1);
});

test('null browser output fails with an actionable encoding error', async t => {
  harness(t, () => null);
  await assert.rejects(encodeLocketImage({ width: 1080, height: 1080 }), /chưa xuất được ảnh/);
});

test('Blob upload compatibility decodes source pixels and always releases the object URL', async t => {
  const h = harness(t, () => jpeg(100_000));
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const createObjectURL = URL.createObjectURL, revokeObjectURL = URL.revokeObjectURL;
  const revoked = []; let decodingFails = false;
  globalThis.Image = class {
    naturalWidth = 1200; naturalHeight = 3600;
    async decode() { if (decodingFails) throw new Error('invalid image'); }
  };
  URL.createObjectURL = () => 'blob:local-image'; URL.revokeObjectURL = value => revoked.push(value);
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, 'Image', saved); else delete globalThis.Image;
    URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL;
  });
  assert.equal((await prepareLocketImage(jpeg(2_000_000))).size, 100_000);
  assert.deepEqual(h.draws[0].slice(1), [360, 0, 360, 1080]);
  decodingFails = true;
  await assert.rejects(prepareLocketImage(jpeg(100)), /invalid image/);
  assert.deepEqual(revoked, ['blob:local-image', 'blob:local-image']);
});

// A noisy image that cannot fit at the first resolution must still retain every cell.
test('noisy photobooth output reduces dimensions without cropping and stays under 300KB', async t => {
  const h = harness(t, ({ width }) => jpeg(width > 864 ? 400_000 : 250_000));
  const source = { width: 1200, height: 3600 };
  const result = await compressImage(source);
  assert.equal(result.size, 250_000);
  assert.deepEqual(h.calls.map(call => [call.width, call.quality]), [[1080, .82], [1080, .72], [1080, .62], [864, .82]]);
  assert.deepEqual(h.draws, [[source, 360, 0, 360, 1080], [source, 288, 0, 288, 864]]);
  assert.deepEqual(h.fills, [[0, 0, 1080, 1080], [0, 0, 864, 864]]);
  assert.equal(encodeLocketImage, compressImage, 'existing video thumbnail callers use the same compressor');
});
