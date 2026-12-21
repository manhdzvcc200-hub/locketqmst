import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraPreviewCrop, mountCameraPixelPreview } from '../public/camera-preview.js';

test('live preview crops to the viewfinder while preserving the stream framing', () => {
  assert.deepEqual(cameraPreviewCrop(1920, 1080, 360, 360), { x: 420, y: 0, width: 1080, height: 1080 });
  assert.deepEqual(cameraPreviewCrop(1920, 1080, 360, 360, 2), { x: 690, y: 270, width: 540, height: 540 });
  assert.deepEqual(cameraPreviewCrop(1920, 1080, 400, 300), { x: 240, y: 0, width: 1440, height: 1080 });
  assert.equal(cameraPreviewCrop(0, 1080, 360, 360), null);
});

test('rear camera preview stays natural and cleans up on stop', () => {
  const draws = [], transforms = [], callbacks = new Map(), cancelled = [];
  let nextFrame = 0;
  const video = { hidden: false, readyState: 2, videoWidth: 1920, videoHeight: 1080, style: {} };
  const canvas = { hidden: true, width: 0, height: 0, getContext: () => ({
    drawImage: (...args) => draws.push(args), save: () => transforms.push('save'), restore: () => transforms.push('restore'),
    translate: (...args) => transforms.push(['translate', ...args]), scale: (...args) => transforms.push(['scale', ...args]),
  }) };
  const viewfinder = { clientWidth: 360, clientHeight: 360 };
  const preview = mountCameraPixelPreview({ video, canvas, viewfinder, getZoom: () => 2,
    getPixelRatio: () => 1,
    requestFrame(callback) { const id = ++nextFrame; callbacks.set(id, callback); return id; },
    cancelFrame(id) { cancelled.push(id); callbacks.delete(id); },
  });

  preview.start();
  assert.equal(canvas.hidden, false);
  assert.equal(video.style.visibility, 'hidden');
  callbacks.get(1)(34);
  assert.deepEqual(draws[0], [video, 690, 270, 540, 540, 0, 0, 360, 360]);
  preview.stop();
  assert.equal(canvas.hidden, true);
  assert.equal(video.style.visibility, '');
  assert.deepEqual(cancelled, [2]);
  assert.deepEqual(transforms, []);
});

test('front camera preview mirrors left and right like a mirror', () => {
  const draws = [], transforms = [], callbacks = new Map(); let nextFrame = 0, direction = 1;
  const video = { hidden: false, readyState: 2, videoWidth: 1280, videoHeight: 720, style: {} };
  const canvas = { hidden: true, width: 0, height: 0, getContext: () => ({
    drawImage: (...args) => draws.push({ args, direction }), save: () => transforms.push('save'), restore: () => { transforms.push('restore'); direction = 1; },
    translate: (...args) => transforms.push(['translate', ...args]), scale: (x, y) => { transforms.push(['scale', x, y]); direction *= x; },
  }) };
  const preview = mountCameraPixelPreview({ video, canvas, viewfinder: { clientWidth: 360, clientHeight: 360 },
    getPixelRatio: () => 1, getFacing: () => 'user',
    requestFrame(callback) { callbacks.set(++nextFrame, callback); return nextFrame; }, cancelFrame(id) { callbacks.delete(id); },
  });
  preview.start(); callbacks.get(1)(34);
  assert.deepEqual(transforms, ['save', ['translate', 360, 0], ['scale', -1, 1], 'restore']);
  assert.deepEqual(draws[0], { args: [video, 280, 0, 720, 720, 0, 0, 360, 360], direction: -1 });
  preview.stop();
});

function previewClock() {
  let callback;
  const stats = { draws: 0, reads: 0 };
  const video = { hidden: false, readyState: 2, videoWidth: 1280, videoHeight: 720, style: {} };
  const preview = mountCameraPixelPreview({
    video, canvas: { getContext: () => ({ drawImage() { stats.draws++; } }) },
    viewfinder: { get clientWidth() { stats.reads++; return 360; }, get clientHeight() { stats.reads++; return 360; } },
    getPixelRatio: () => 1,
    requestFrame(fn) { assert.equal(callback, undefined); callback = fn; return 1; },
    cancelFrame() { callback = undefined; },
  });
  function tick(timestamp) {
    const run = callback;
    callback = undefined;
    run?.(timestamp);
  }
  return { preview, video, stats, tick };
}

test('rounded display timestamps maintain 30 fps without measuring skipped frames', () => {
  for (const hz of [15, 24, 30, 60, 90, 120]) {
    const { preview, stats, tick } = previewClock();
    preview.start();
    for (let i = 1; i <= 10 * hz; i++) tick(Math.round(i * 10000 / hz) / 10);
    preview.stop();
    assert.equal(stats.draws, 10 * Math.min(30, hz), `${hz} Hz`);
    assert.equal(stats.reads, 2 * stats.draws);
  }
});

test('preview waits for video, skips catch-up after a long pause and draws promptly on restart', () => {
  const { preview, video, stats, tick } = previewClock();
  preview.start();
  video.readyState = 1; tick(50);
  video.readyState = 2; video.hidden = true; tick(100);
  assert.equal(stats.reads, 0);
  video.hidden = false; tick(110);
  assert.equal(stats.draws, 1);
  tick(5100); tick(5117);
  assert.equal(stats.draws, 2);
  preview.stop(); tick(5120);
  assert.equal(stats.draws, 2);
  preview.start(); preview.start(); tick(5125);
  assert.equal(stats.draws, 3);
  preview.stop();
});
