import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraSquareCrop, mountCameraZoom } from '../public/camera-zoom.js';

test('camera square crop keeps the center and narrows smoothly with digital zoom', () => {
  assert.deepEqual(cameraSquareCrop(1920, 1080), { x: 420, y: 0, side: 1080 });
  assert.deepEqual(cameraSquareCrop(1920, 1080, 2), { x: 690, y: 270, side: 540 });
  assert.deepEqual(cameraSquareCrop(1920, 1080, 9), cameraSquareCrop(1920, 1080, 4));
  assert.throws(() => cameraSquareCrop(0, 1080), /Camera chưa sẵn sàng/);
});

class Element extends EventTarget {
  constructor(tag) { super(); this.tagName = tag; this.children = []; this.attributes = new Map(); this.hidden = false; this.disabled = false; this.style = {}; this.textContent = ''; }
  append(...nodes) { for (const node of nodes) { this.children.push(node); node.parentElement = this; } }
  setAttribute(name, value) { this.attributes.set(name, value); }
  set type(value) { this.inputType = value; }
  set min(value) { this.minimum = value; }
  set max(value) { this.maximum = value; }
  set step(value) { this.stepping = value; }
  remove() { this.removed = true; }
}
function harness(facing = 'user') {
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  globalThis.document = { createElement: tag => new Element(tag) };
  const viewfinder = new Element('div'), video = new Element('video'); video.hidden = false; viewfinder.append(video);
  const zoom = mountCameraZoom({ video, viewfinder, getFacing: () => facing });
  const panel = viewfinder.children[1];
  const [label, output, reset] = panel.children;
  const range = label.children[0];
  return { zoom, video, panel, range, output, reset, restore() { zoom.dispose(); if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument); else delete globalThis.document; } };
}
class Track extends EventTarget {
  constructor({ capabilities, ignored = false } = {}) { super(); this.readyState = 'live'; this.capabilities = capabilities; this.settings = capabilities ? { zoom: 1 } : {}; this.applied = []; this.ignored = ignored; }
  getCapabilities() { return { zoom: this.capabilities }; }
  getSettings() { return this.settings; }
  async applyConstraints(constraints) {
    this.applied.push(constraints.advanced[0].zoom);
    if (!this.ignored) this.settings.zoom = constraints.advanced[0].zoom;
  }
}
const stream = track => ({ getVideoTracks: () => [track] });

test('hardware zoom applies on the camera and preview/export do not add a second crop', async () => {
  const h = harness(), track = new Track({ capabilities: { min: 1, max: 4, step: .5 } });
  try {
    await h.zoom.attach(stream(track));
    h.range.value = '2'; h.range.dispatchEvent(new Event('input')); await h.zoom.ready();
    assert.deepEqual(track.applied, [1, 2]); assert.equal(h.zoom.cropZoom(), 1);
    assert.equal(h.video.style.transform, 'scale(1)'); assert.equal(h.output.textContent, '2×');
    h.zoom.setLocked(true); assert.equal(h.range.disabled, true);
    h.zoom.setLocked(false); h.reset.dispatchEvent(new Event('click')); await h.zoom.ready();
    assert.equal(h.zoom.cropZoom(), 1); assert.equal(track.applied.at(-1), 1);
  } finally { h.restore(); }
});

test('unsupported or ignored hardware zoom falls back to matching preview and photo crop', async () => {
  for (const capabilities of [undefined, { min: 1, max: 4, step: 1 }]) {
    const h = harness(), track = new Track({ capabilities, ignored: !!capabilities });
    try {
      await h.zoom.attach(stream(track));
      h.range.value = '2'; h.range.dispatchEvent(new Event('input')); await h.zoom.ready();
      assert.equal(h.zoom.cropZoom(), 2);
      assert.equal(h.video.style.transform, 'scale(2)');
    } finally { h.restore(); }
  }
});

test('video recording disables digital zoom and restores camera zoom controls afterwards', async () => {
  const h = harness(), track = new Track();
  try {
    await h.zoom.attach(stream(track)); h.range.value = '2'; h.range.dispatchEvent(new Event('input'));
    h.zoom.setRecording(true);
    assert.equal(h.zoom.cropZoom(), 2);
    assert.equal(h.video.style.transform, 'scale(1)'); assert.equal(h.panel.hidden, true); assert.equal(h.range.disabled, true);
    h.zoom.setRecording(false);
    assert.equal(h.video.style.transform, 'scale(2)'); assert.equal(h.panel.hidden, false); assert.equal(h.range.disabled, false);
  } finally { h.restore(); }
});

test('camera video element keeps the native orientation during preview and recording', async () => {
  for (const facing of ['environment', 'user']) {
    const h = harness(facing);
    try {
      await h.zoom.attach(stream(new Track()));
      assert.equal(h.video.style.transform.includes('scaleX(-1)'), false);
      h.zoom.setRecording(true);
      assert.equal(h.video.style.transform.includes('scaleX(-1)'), false);
    } finally { h.restore(); }
  }
});
