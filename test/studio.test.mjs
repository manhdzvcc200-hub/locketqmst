import test from 'node:test';
import assert from 'node:assert/strict';
import { getCropTransform, buildFilter, drawPhotoEffect, BOOTH_PRESETS, formatBoothTimestamp, applyBoothPixelEffects } from '../public/studio.js';

test('rotating a landscape source swaps the crop axes without leaving empty canvas', () => {
  const natural = getCropTransform({ sourceWidth: 1600, sourceHeight: 900, size: 1024 });
  const turned = getCropTransform({ sourceWidth: 1600, sourceHeight: 900, size: 1024, rotation: 90 });
  assert.equal(natural.scale, 1024 / 900);
  assert.ok(natural.slackX > 0);
  assert.equal(natural.slackY, 0);
  assert.equal(turned.slackX, 0);
  assert.ok(turned.slackY > 0);
  assert.equal(turned.radians, Math.PI / 2);
});

test('extreme pan and zoom are clamped so all quarter turns keep the square covered', () => {
  for (const rotation of [0, 90, 180, 270, -90]) {
    const transform = getCropTransform({ sourceWidth: 1800, sourceHeight: 800, size: 1024, rotation, zoom: 9, panX: 8, panY: -9 });
    const rotated = transform.angle === 90 || transform.angle === 270;
    const width = (rotated ? 800 : 1800) * transform.scale;
    const height = (rotated ? 1800 : 800) * transform.scale;
    assert.ok(transform.centerX - width / 2 <= 0);
    assert.ok(transform.centerX + width / 2 >= 1024);
    assert.ok(transform.centerY - height / 2 <= 0);
    assert.ok(transform.centerY + height / 2 >= 1024);
    assert.equal(transform.scale, 1024 / 800 * 3);
  }
});

test('filter adjustment clamps extreme input and an unknown preset remains neutral', () => {
  const neutral = buildFilter({ preset: 'unknown' });
  assert.equal(neutral, 'brightness(1) contrast(1) saturate(1)');
  const bounded = buildFilter({ preset: 'mono', brightness: 1000, contrast: -1, saturation: 0 });
  assert.match(bounded, /^grayscale\(1\) contrast\(1\.12\)/);
  assert.match(bounded, /brightness\(1\.5\) contrast\(0\.6\) saturate\(0\)$/);
});

test('light effects are applied as rendered canvas layers with safe no-effect fallback', () => {
  const gradients = [], fills = [];
  const stack = [];
  const context = {
    globalCompositeOperation: 'source-over',
    save() { stack.push(this.globalCompositeOperation); }, restore() { this.globalCompositeOperation = stack.pop(); }, fillRect(...args) { fills.push(args); },
    createLinearGradient(...args) { const value = { args, stops: [], addColorStop(...stop) { this.stops.push(stop); } }; gradients.push(value); return value; },
    createRadialGradient(...args) { const value = { args, stops: [], addColorStop(...stop) { this.stops.push(stop); } }; gradients.push(value); return value; },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {},
  };
  assert.equal(drawPhotoEffect(context, 'none'), false);
  assert.equal(drawPhotoEffect(context, 'unknown'), false);
  for (const effect of ['window', 'leak', 'vignette', 'glow', 'dream']) assert.equal(drawPhotoEffect(context, effect), true, effect);
  assert.ok(gradients.length >= 5);
  assert.ok(gradients.every(gradient => gradient.stops.length >= 3));
  assert.ok(fills.length >= 5);
  assert.equal(context.globalCompositeOperation, 'source-over', 'blend state is restored after an effect');
});

test('Photobooth color presets produce distinct non-neutral filters while retaining neutral output', () => {
  const filters = BOOTH_PRESETS.map(preset => buildFilter({ preset: preset.id }));
  assert.equal(new Set(filters).size, BOOTH_PRESETS.length);
  assert.equal(filters[0], 'brightness(1) contrast(1) saturate(1)');
  assert.match(buildFilter({ preset: 'retro' }), /grayscale\(1\).*sepia/);
  assert.match(buildFilter({ preset: 'soft' }), /contrast\(\.88\)/);
});

test('Photobooth chromatic separation shifts red and blue channels without moving alpha or green', () => {
  const image = { width: 3, height: 1, data: new Uint8ClampedArray([10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]) };
  assert.equal(applyBoothPixelEffects(image, ['chromatic']), image);
  assert.deepEqual([...image.data], [50, 20, 30, 40, 90, 60, 30, 80, 90, 100, 70, 120]);
});

test('Photobooth grain is deterministic, changes actual pixels and preserves alpha', () => {
  const pixels = new Uint8ClampedArray(Array.from({ length: 64 }, (_, index) => index % 4 === 3 ? 180 : 128));
  const first = { width: 4, height: 4, data: pixels.slice() }, second = { width: 4, height: 4, data: pixels.slice() };
  applyBoothPixelEffects(first, ['grain', 'chromatic']);
  applyBoothPixelEffects(second, ['grain', 'chromatic']);
  assert.deepEqual(first.data, second.data);
  assert.notDeepEqual(first.data, pixels);
  for (let index = 0; index < pixels.length; index += 4) {
    assert.equal(first.data[index + 3], 180);
    assert.equal(first.data[index], first.data[index + 1]);
    assert.equal(first.data[index], first.data[index + 2]);
  }
});

test('Photobooth timestamp uses the local capture date and padded time', () => {
  assert.equal(formatBoothTimestamp(new Date(2026, 11, 12, 9, 7)), '12/12/2026 09:07');
});
