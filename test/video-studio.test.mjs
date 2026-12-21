import test from 'node:test';
import assert from 'node:assert/strict';
import { mountVideoStudio } from '../public/video-studio.js';

class Element extends EventTarget {
  constructor(tag = 'div') {
    super(); this.tagName = tag; this.children = []; this.style = {}; this.hidden = false; this.disabled = false;
    this.classList = { toggle() {}, remove() {} };
  }
  append(...nodes) { this.children.push(...nodes); for (const node of nodes) node.parentElement = this; }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this[name] = value; }
  removeAttribute(name) { delete this[name]; }
  querySelectorAll(selector) {
    return this.children.flatMap(child => [...(selector.split(',').includes(child.tagName) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  remove() { this.parentElement?.replaceChildren(...this.parentElement.children.filter(node => node !== this)); }
}
const descendants = node => [node, ...node.children.flatMap(descendants)];
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const mp4Bytes = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109, ...Array(28).fill(0)]);
const webmBytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...Array(36).fill(0)]);

function harness({ duration = 4 } = {}) {
  const saved = new Map(), notifications = [], prepared = [], revoked = [], headerReads = [];
  const NativeBlob = globalThis.Blob;
  let gateNextHeader = false, objectId = 0;
  const set = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  class Video extends Element {
    constructor() { super('video'); this.duration = duration; this.videoWidth = this.videoHeight = 720; this.currentTime = 0; this.readyState = 2; }
    pause() {}
    load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadeddata'))); }
  }
  class Canvas extends Element {
    constructor() { super('canvas'); }
    getContext() { return { drawImage() {}, fillRect() {} }; }
    toBlob(callback) { callback(new NativeBlob(['jpeg'], { type: 'image/jpeg' })); }
  }
  class GatedBlob extends NativeBlob {
    slice(...args) {
      const slice = super.slice(...args);
      if (gateNextHeader && this.type === 'video/mp4') {
        gateNextHeader = false; const gate = deferred(); const started = deferred();
        headerReads.push({ release: async () => gate.resolve(await slice.arrayBuffer()), started: started.promise });
        return { arrayBuffer: () => { started.resolve(); return gate.promise; } };
      }
      return slice;
    }
  }
  set('HTMLElement', Element); set('HTMLCanvasElement', Canvas); set('Blob', GatedBlob);
  set('document', { createElement: tag => tag === 'video' ? new Video() : tag === 'canvas' ? new Canvas() : new Element(tag) });
  set('window', {});
  set('URL', { createObjectURL: () => `blob:studio-${++objectId}`, revokeObjectURL: url => revoked.push(url) });
  const mount = new Element();
  const api = mountVideoStudio({ mount, notify: (...args) => notifications.push(args), onPrepared: value => prepared.push(value) });
  const find = className => descendants(mount).find(node => node.className === className);
  return {
    api, prepared, notifications, revoked, find, headerReads,
    mp4: () => new GatedBlob([mp4Bytes], { type: 'video/mp4' }),
    webm: () => new GatedBlob([webmBytes], { type: 'video/webm' }),
    gateHeader() { gateNextHeader = true; },
    async waitForHeader(index = 0) {
      for (let turn = 0; !headerReads[index] && turn < 100; turn++) await new Promise(resolve => setImmediate(resolve));
      assert.ok(headerReads[index], 'preparation should reach the async MP4 header read');
      await headerReads[index].started;
      return headerReads[index];
    },
    restore() { api.destroy(); for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } },
  };
}

test('recorded WebM with missing media duration uses the measured capture duration for clip bounds', async () => {
  const h = harness({ duration: Infinity });
  try {
    assert.equal(await h.api.loadRecording(h.webm(), 'capture.webm', 6.4), true);
    const ranges = h.find('video-edit-controls').querySelectorAll('input').slice(0, 5);
    assert.ok(Math.abs(ranges[0].max - 6.3) < .001);
    assert.equal(ranges[1].max, 6.4); assert.equal(Number(ranges[1].value), 6.4);
    assert.match(h.find('video-file-label').textContent, /6\.4 giây/);
    assert.equal(h.find('video-edit-controls').hidden, false);
    assert.equal(await h.api.loadRecording(h.webm(), 'capture.webm', 30), true);
    assert.equal(Number(ranges[1].value), 10);
    assert.equal(h.api.getPrepared(), null);
  } finally { h.restore(); }
});

test('nonfinite source duration without a valid measured recording duration remains rejected', async () => {
  const h = harness({ duration: Infinity });
  try {
    for (const hint of [undefined, NaN, 0, -1, 30.1, '4']) {
      assert.equal(await h.api.loadRecording(h.webm(), 'capture.webm', hint), false);
      assert.equal(h.find('video-edit-controls').hidden, true);
    }
    assert.equal(await h.api.loadRecording(h.mp4(), 'capture.mp4', 4), false, 'MP4 cannot borrow the WebM duration fallback');
  } finally { h.restore(); }
});

test('a finite square MP4 prepares its real bytes and preview without transcoding', async () => {
  const h = harness();
  try {
    assert.equal(await h.api.loadRecording(h.mp4(), 'capture.mp4', 30), true);
    await h.api.prepare();
    const result = h.api.getPrepared();
    assert.equal(result.duration, 4); assert.equal(result.blob.type, 'video/mp4');
    assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()), mp4Bytes);
    assert.equal(result.thumbnail.type, 'image/jpeg');
    assert.equal(h.find('video-result').hidden, false);
  } finally { h.restore(); }
});

test('reset during the async MP4 signature read cannot restore an old prepared video or status', async () => {
  const h = harness();
  try {
    await h.api.loadRecording(h.mp4(), 'capture.mp4'); h.gateHeader();
    const work = h.api.prepare(); const read = await h.waitForHeader();
    h.api.reset(); const status = h.find('video-studio-status').textContent;
    await read.release(); await work;
    assert.equal(h.api.getPrepared(), null); assert.equal(h.find('video-result').hidden, true);
    assert.equal(h.find('video-studio-status').textContent, status);
    assert.equal(h.prepared.some(Boolean), false);
    assert.equal(h.find('video-file-row').children[0].disabled, false);
  } finally { h.restore(); }
});

test('an old preparation cannot unlock or replace the result of a newer recording preparation', async () => {
  const h = harness();
  try {
    await h.api.loadRecording(h.mp4(), 'first.mp4'); h.gateHeader();
    const first = h.api.prepare(); const oldRead = await h.waitForHeader();
    assert.equal(await h.api.loadRecording(h.mp4(), 'second.mp4'), true);
    h.gateHeader(); const second = h.api.prepare(); const newRead = await h.waitForHeader(1);
    const status = h.find('video-studio-status').textContent;
    await oldRead.release(); await first;
    assert.equal(h.find('video-file-row').children[0].disabled, true, 'new work must retain its busy controls');
    assert.equal(h.find('video-studio-status').textContent, status);
    assert.equal(h.api.getPrepared(), null);
    await newRead.release(); await second;
    assert.equal(h.api.getPrepared().duration, 4);
    assert.equal(h.prepared.filter(Boolean).length, 1);
  } finally { h.restore(); }
});

test('destroy during preparation clears the selected file and prevents a late result callback', async () => {
  const h = harness();
  try {
    await h.api.loadRecording(h.mp4(), 'capture.mp4'); h.gateHeader();
    const work = h.api.prepare(); const read = await h.waitForHeader();
    h.api.destroy(); await read.release(); await work;
    assert.equal(h.api.getPrepared(), null);
    assert.equal(h.prepared.some(Boolean), false);
    assert.ok(h.revoked.length > 0);
    await h.api.prepare();
    assert.equal(h.api.getPrepared(), null);
  } finally { h.restore(); }
});
