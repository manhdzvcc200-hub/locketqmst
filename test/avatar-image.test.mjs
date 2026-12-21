import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareAvatarImage } from '../public/avatar-image.js';

test('avatar preparation center-crops landscape and portrait sources to a 512px JPEG', async t => {
  for (const [width, height, expected] of [[1200, 800, [200, 0, 800, 800]], [600, 1000, [0, 200, 600, 600]]]) {
    let closed = false, drawn, encoding;
    const bitmap = { width, height, close() { closed = true; } };
    const canvas = { getContext: () => ({ fillRect() {}, drawImage(...args) { drawn = args; } }),
      toDataURL(type, quality) { encoding = [type, quality]; return 'data:image/jpeg;base64,/9j/2Q=='; } };
    globalThis.createImageBitmap = async () => bitmap;
    globalThis.document = { createElement: () => canvas };
    assert.equal(await prepareAvatarImage({ type: 'image/png' }), 'data:image/jpeg;base64,/9j/2Q==');
    assert.deepEqual([canvas.width, canvas.height], [512, 512]);
    assert.equal(drawn[0], bitmap); assert.deepEqual(drawn.slice(1), [...expected, 0, 0, 512, 512]);
    assert.deepEqual(encoding, ['image/jpeg', .85]); assert.equal(closed, true);
  }
});

test('avatar encoding lowers quality until the JPEG is below 150 KB and releases failed images', async t => {
  const qualities = []; let closed = 0, alwaysLarge = false;
  globalThis.createImageBitmap = async () => ({ width: 512, height: 512, close() { closed++; } });
  globalThis.document = { createElement: () => ({ getContext: () => ({ fillRect() {}, drawImage() {} }),
    toDataURL(_, quality) { qualities.push(quality); return 'data:image/jpeg;base64,' + 'A'.repeat(alwaysLarge || quality >= .75 ? 200_000 : 199_996); } }) };
  const image = await prepareAvatarImage({ type: 'image/jpeg' });
  assert.deepEqual(qualities, [.85, .75, .65]); assert.equal((image.split(',')[1].length * 3 / 4) < 150_000, true);
  alwaysLarge = true; qualities.length = 0;
  await assert.rejects(prepareAvatarImage({ type: 'image/jpeg' }), /vẫn lớn/);
  assert.equal(qualities.length, 6); assert.equal(closed, 2);
});
