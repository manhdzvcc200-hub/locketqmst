import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { normalizeFrameGalleryPayload } from '../src/server.mjs';
import { analyzePhotoboothWindows, composePhotoboothAsset } from '../public/photobooth.js';

const source = 'https://khunglocket.com/giai#vote';
const require = createRequire(import.meta.url);
let nativeCanvas;
for (const modulePath of ['@napi-rs/canvas', `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas`]) {
  try { nativeCanvas = require(modulePath); break; } catch { /* Optional local test runtime. */ }
}
const nativeTest = nativeCanvas ? test : test.skip;
const canvasFactory = () => nativeCanvas.createCanvas(1, 1);
const expected = ['419787d6','9fe00313','87d0b87a','104de286','f659d0b1','bc6cf82f','b4dcc32f','f48910d1','4853afee','a231ae9d','5803cdbf','674d8ead','01ce7c5f','ee05ae07','6d594a17','79a56233','ce8bbce3','fbb69183'];
const regular = JSON.parse(await readFile(new URL('../public/frame-library.json', import.meta.url)));
const booth = JSON.parse(await readFile(new URL('../public/photobooth-library.json', import.meta.url)));
const voteRegular = regular.frames.filter(frame => frame.source === source);
const voteBooth = booth.frames.filter(frame => frame.source === source);

test('all 18 vote entries are available in the library matching their real photo windows', () => {
  assert.deepEqual([...voteRegular, ...voteBooth].map(frame => frame.sourceId).sort(), [...expected].sort());
  assert.equal(voteRegular.length, 11);
  assert.equal(voteBooth.length, 7);
  const available = normalizeFrameGalleryPayload(regular);
  for (const frame of voteRegular) assert.ok(available.some(item => item.id === frame.id), `${frame.id} must remain selectable`);
  assert.equal(booth.supplementalCount, voteBooth.length);
});

test('vote frame metadata accepts only its matching local asset and original public origin', () => {
  const valid = voteRegular[0];
  const normalized = normalizeFrameGalleryPayload({ frames: [valid, { ...valid, name: 'Duplicate' }] });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].imageUrl, valid.localImageUrl);
  const invalid = [
    { ...valid, url: valid.url.replace('khunglocket.com', 'khunglocket.com.evil.example') },
    { ...valid, url: valid.url.replace('https:', 'http:') },
    { ...valid, url: valid.url + '?private=1' },
    { ...valid, url: valid.url + '#private' },
    { ...valid, url: valid.url.replace('https://', 'https://user:password@') },
    { ...valid, url: valid.url.replace('.png', '.jpg') },
    { ...valid, localImageUrl: 'https://example.com/overlay.webp' },
    { ...valid, localImageUrl: '/assets/optimized/../../private.webp' },
    { ...valid, localImageUrl: '/assets/optimized/vote-00000000.webp' },
    { ...valid, localImageUrl: undefined },
  ];
  for (const candidate of invalid) assert.equal(normalizeFrameGalleryPayload({ frames: [candidate] }).length, 0);
  const unsafeThumbnail = normalizeFrameGalleryPayload({ frames: [{ ...valid, thumbnailUrl: 'https://example.com/private.webp' }] });
  assert.equal(unsafeThumbnail[0].thumbnailUrl, valid.localImageUrl);
});

nativeTest('vote assets stay local with alpha, valid thumbnails, and verified four-photo compositing', async () => {
  const { createCanvas, loadImage } = nativeCanvas;
  const colors = ['#ef3020', '#20bd35', '#2555ed', '#edce25'];
  const photos = colors.map(color => { const c = createCanvas(120, 120), context = c.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 120, 120); return c; });
  for (const frame of [...voteRegular, ...voteBooth]) {
    assert.match(frame.imageUrl, /^\/assets\/optimized\/vote-[a-f0-9]{8}\.webp$/);
    assert.match(frame.thumbnailUrl, /^\/assets\/thumbnails\/vote-[a-f0-9]{8}\.webp$/);
    const asset = await readFile(new URL(`../public${frame.imageUrl}`, import.meta.url));
    assert.equal(createHash('sha256').update(asset).digest('hex'), frame.sha256);
    const image = await loadImage(asset), thumbnail = await loadImage(new URL(`../public${frame.thumbnailUrl}`, import.meta.url).pathname);
    assert.deepEqual([image.width, image.height], [1080, 1080]);
    assert.deepEqual([thumbnail.width, thumbnail.height], [256, 256]);
    const canvas = createCanvas(1080, 1080), context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, 1080, 1080).data;
    let transparent = 0; for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 32) transparent++;
    assert.ok(transparent / (1080 * 1080) > .3, `${frame.id} has true photo transparency`);
    if (!frame.photoboothCompatible) continue;
    assert.equal(frame.photoCount, 4);
    assert.deepEqual(analyzePhotoboothWindows(image, { createCanvas: canvasFactory }), frame.windows);
    const composed = composePhotoboothAsset(photos, { image, windows: frame.windows, size: 512, createCanvas: canvasFactory });
    for (const [i, window] of frame.windows.entries()) {
      const point = composed.getContext('2d').getImageData(Math.floor((window.x + window.width / 2) * 512), Math.floor((window.y + window.height / 2) * 512), 1, 1).data;
      assert.deepEqual([...point], [...photos[i].getContext('2d').getImageData(60, 60, 1, 1).data]);
    }
  }
});
