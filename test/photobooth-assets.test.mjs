import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { analyzePhotoboothWindows, composePhotoboothAsset } from '../public/photobooth.js';

const require = createRequire(import.meta.url);
let nativeCanvas;
for (const path of ['@napi-rs/canvas', `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas`]) {
  try { nativeCanvas = require(path); break; } catch { /* Optional local test runtime. */ }
}
const nativeTest = nativeCanvas ? test : test.skip;
const createCanvas = () => nativeCanvas.createCanvas(1, 1);
const pixel = (canvas, x, y) => [...canvas.getContext('2d').getImageData(Math.floor(x), Math.floor(y), 1, 1).data];
const colors = ['#ef3020', '#20bd35', '#2555ed', '#edce25'];

function photos() {
  return colors.map(color => {
    const canvas = createCanvas(); canvas.width = 320; canvas.height = 180;
    const context = canvas.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 320, 180);
    // These cropped-away side bands make a stretch or contain bug visible at the center.
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, 40, 180); context.fillRect(280, 0, 40, 180);
    return canvas;
  });
}
function strip({ count = 4, irregular = false } = {}) {
  const canvas = createCanvas(); canvas.width = 240; canvas.height = 800;
  const context = canvas.getContext('2d');
  context.fillStyle = '#f4dfbd'; context.fillRect(16, 8, 208, 784);
  context.globalCompositeOperation = 'destination-out';
  for (let index = 0; index < count; index++) {
    if (irregular) { context.beginPath(); context.ellipse(120, 92 + index * 178, 82, 65, 0, 0, Math.PI * 2); context.fill(); }
    else context.fillRect(38, 28 + index * 178, 164, 130);
  }
  // Small decorative cutouts must not count as photo windows.
  context.fillRect(20, 772, 3, 3); context.fillRect(216, 772, 3, 3);
  context.globalCompositeOperation = 'source-over';
  context.fillStyle = '#aa4970'; context.fillRect(97, 749, 46, 8);
  return canvas;
}

nativeTest('asset analysis detects four strip windows while ignoring exterior alpha and tiny cutouts', () => {
  const image = strip();
  const windows = analyzePhotoboothWindows(image, { createCanvas });
  assert.equal(windows.length, 4);
  windows.forEach((window, index) => {
    assert.ok(Math.abs(window.x - 38 / 240) < .012);
    assert.ok(Math.abs(window.y - (28 + index * 178) / 800) < .012);
    assert.ok(Math.abs(window.width - 164 / 240) < .012);
    assert.ok(Math.abs(window.height - 130 / 800) < .012);
  });
  assert.equal(analyzePhotoboothWindows(strip({ count: 3 }), { createCanvas }).length, 3);
  assert.throws(() => analyzePhotoboothWindows(strip({ count: 1 }), { createCanvas }), /2 đến 8 ô ảnh/);
  assert.throws(() => analyzePhotoboothWindows(strip({ count: 3 }), { createCanvas, expectedCount: 4 }), /đúng 4 ô ảnh/);
  assert.throws(() => composePhotoboothAsset(photos(), { image, windows: windows.map(window => ({ ...window, x: window.x + .1 })), createCanvas }), /không khớp/);
});

nativeTest('four irregular grid windows use row-major photo order', () => {
  const image = createCanvas(); image.width = image.height = 400;
  const context = image.getContext('2d'); context.fillStyle = '#f4dfbd'; context.fillRect(0, 0, 400, 400);
  context.globalCompositeOperation = 'destination-out';
  for (const [x, y] of [[100, 100], [300, 100], [100, 300], [300, 300]]) {
    context.beginPath(); context.arc(x, y, 72, 0, Math.PI * 2); context.fill();
  }
  const windows = analyzePhotoboothWindows(image, { createCanvas });
  assert.ok(windows[0].x < windows[1].x && windows[1].y < windows[2].y && windows[2].x < windows[3].x);
  const output = composePhotoboothAsset(photos(), { image, windows, size: 512, createCanvas });
  for (const [index, [x, y]] of [[128, 128], [384, 128], [128, 384], [384, 384]].entries()) {
    const expected = photos()[index].getContext('2d').getImageData(160, 90, 1, 1).data;
    assert.deepEqual(pixel(output, x, y), [...expected]);
  }
  assert.deepEqual(pixel(output, 29, 29), [244, 223, 189, 255], 'opaque corners cover the circular crop');
});

nativeTest('square export preserves the full strip ratio and paints each image only through its alpha window', () => {
  const image = strip({ irregular: true }), frames = photos();
  const windows = analyzePhotoboothWindows(image, { createCanvas });
  const output = composePhotoboothAsset(frames, { image, windows, size: 1024, createCanvas });
  assert.deepEqual([output.width, output.height], [1024, 1024]);
  assert.deepEqual(pixel(output, 30, 400), [24, 24, 22, 255], 'square padding stays neutral');
  for (let index = 0; index < 4; index++) {
    assert.deepEqual(pixel(output, 512, (92 + index * 178) * 1024 / 800), pixel(frames[index], 160, 90));
  }
  const left = (1024 - 240 * 1024 / 800) / 2;
  assert.deepEqual(pixel(output, left + 30 * 1024 / 800, 28 * 1024 / 800), [244, 223, 189, 255], 'irregular window corners do not leak photo color');
  const label = pixel(output, 512, 752 * 1024 / 800);
  assert.ok(label[0] > label[1] && label[2] > label[1], 'actual PNG decoration is retained');
});

nativeTest('original export retains native strip proportions, exterior alpha, and bounds', () => {
  const image = strip({ irregular: true });
  const output = composePhotoboothAsset(photos(), { image, shape: 'original', createCanvas });
  assert.deepEqual([output.width, output.height], [614, 2048]);
  assert.equal(pixel(output, 0, 0)[3], 0, 'exterior PNG alpha is preserved');
  assert.equal(pixel(output, 5, 230)[3], 0, 'photos never fill the exterior component');
  assert.equal(pixel(output, output.width / 2, 92 * 2048 / 800)[3], 255);
  assert.throws(() => composePhotoboothAsset(photos().slice(0, 3), { image, createCanvas }), /đúng 3 ô ảnh/);
  assert.throws(() => composePhotoboothAsset(photos(), { image, shape: 'wide', createCanvas }), /chưa được hỗ trợ/);
});

nativeTest('three-shot strips fill all windows and cached analysis rejects a mismatched photo count', () => {
  const image = strip({ count: 3 }), windows = analyzePhotoboothWindows(image, { createCanvas }), frames = photos().slice(0, 3);
  const output = composePhotoboothAsset(frames, { image, windows, size: 512, createCanvas });
  for (let index = 0; index < 3; index++) assert.deepEqual(pixel(output, 256, (92 + index * 178) * 512 / 800), pixel(frames[index], 160, 90));
  assert.throws(() => composePhotoboothAsset(photos(), { image, windows, createCanvas }), /đủ 3 khung hình/);
});

nativeTest('the bundled two-photo PNG fills two distinct windows and the real library offers two, three, and four photos', async () => {
  const manifest = JSON.parse(await readFile(new URL('../public/photobooth-library.json', import.meta.url), 'utf8'));
  const frame = manifest.frames.find(item => item.id === 'qmst-two-photo');
  assert.equal(frame?.photoCount, 2);
  assert.equal(frame.origin, 'bundled-original');
  const image = await nativeCanvas.loadImage(new URL(`../public${frame.imageUrl}`, import.meta.url).pathname);
  const windows = analyzePhotoboothWindows(image, { createCanvas, expectedCount: 2 });
  assert.deepEqual(windows, frame.windows, 'manifest geometry comes from the shipped PNG alpha');
  const frames = photos().slice(0, 2);
  const output = composePhotoboothAsset(frames, { image, windows: frame.windows, size: 512, createCanvas });
  for (let index = 0; index < 2; index++) {
    const window = windows[index];
    assert.deepEqual(pixel(output, 256, (window.y + window.height / 2) * 512), pixel(frames[index], 160, 90));
  }
  const renderedOverlayWidth = image.width * 512 / image.height;
  const left = (512 - renderedOverlayWidth) / 2;
  assert.deepEqual(pixel(output, left + renderedOverlayWidth / 2, 512 * .44), [249, 244, 232, 255], 'the cream divider remains opaque');
  assert.throws(() => composePhotoboothAsset(photos().slice(0, 3), { image, createCanvas }), /đúng 3 ô ảnh/);
  for (const count of [2, 3, 4]) assert.ok(manifest.frames.some(item => item.photoboothCompatible && item.photoCount === count));
  assert.equal(manifest.frameCount, manifest.frames.length);
  assert.equal(manifest.frameCount, manifest.catalogCount + manifest.builtInCount + (manifest.supplementalCount || 0));
  assert.equal(manifest.builtInCount, manifest.frames.filter(item => item.bundled).length);
  assert.equal(manifest.compatibleCount, manifest.frames.filter(item => item.photoboothCompatible).length);
  const distribution = manifest.frames.reduce((counts, item) => {
    const key = item.photoboothCompatible ? item.photoCount : 'other';
    counts[key] = (counts[key] || 0) + 1; return counts;
  }, {});
  assert.deepEqual(manifest.photoCountDistribution, distribution);
});

nativeTest('a smaller identity-card portrait remains a real photo window', () => {
  const image = createCanvas(); image.width = 240; image.height = 800;
  const context = image.getContext('2d'); context.fillStyle = '#faf6ef'; context.fillRect(0, 0, 240, 800);
  context.globalCompositeOperation = 'destination-out'; context.fillRect(25, 25, 57, 74);
  for (let index = 0; index < 3; index++) context.fillRect(25, 150 + index * 175, 190, 150);
  context.fillRect(220, 750, 3, 3); context.globalCompositeOperation = 'source-over';
  const windows = analyzePhotoboothWindows(image, { createCanvas });
  assert.equal(windows.length, 4);
  assert.ok(windows[0].width < windows[1].width / 2);
  const frames = photos(), output = composePhotoboothAsset(frames, { image, windows, size: 512, createCanvas });
  const left = (512 - 240 * 512 / 800) / 2;
  assert.deepEqual(pixel(output, left + 53 * 512 / 800, 62 * 512 / 800), pixel(frames[0], 160, 90));
});

nativeTest('film end windows remain usable and overlapping alpha islands share one photo', () => {
  const film = createCanvas(); film.width = 240; film.height = 800;
  const context = film.getContext('2d'); context.fillStyle = '#111111'; context.fillRect(0, 0, 240, 800);
  context.globalCompositeOperation = 'destination-out';
  context.fillRect(25, 0, 190, 250); context.fillRect(25, 275, 190, 250); context.fillRect(25, 550, 190, 250);
  context.globalCompositeOperation = 'source-over';
  const windows = analyzePhotoboothWindows(film, { createCanvas });
  assert.equal(windows.length, 3);
  assert.equal(windows[0].y, 0);
  assert.equal(windows[2].y + windows[2].height, 1);
  const decorated = strip(); const decoratedContext = decorated.getContext('2d');
  decoratedContext.strokeStyle = '#a43475'; decoratedContext.lineWidth = 4;
  decoratedContext.beginPath(); decoratedContext.ellipse(120, 92 + 178, 60, 45, 0, 0, Math.PI * 2); decoratedContext.stroke();
  const islands = analyzePhotoboothWindows(decorated, { createCanvas });
  assert.equal(islands.length, 4, 'outlined decoration does not add a fifth photo');
  const frames = photos(), output = composePhotoboothAsset(frames, { image: decorated, windows: islands, size: 512, createCanvas });
  assert.deepEqual(pixel(output, 256, (92 + 178) * 512 / 800), pixel(frames[1], 160, 90));
});
