import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import test from 'node:test';
import { encodeClip } from '../public/clip-encoder.js';
import { inspectVideo } from '../public/video-studio.js';

function harness(t, { drop, flush, webm, failRecorder } = {}) {
  const previous = new Map();
  const state = { frames: [], canvas: {}, tracks: [], draws: [], progress: [] };
  const controller = new AbortController();
  const document = new EventTarget();
  const track = { stop() { this.stopped = true; } };
  const ctx = { depth: 0, save() { this.depth++; }, restore() { this.depth--; } };
  document.createElement = tag => {
    assert.equal(tag, 'canvas');
    return Object.assign(state.canvas, {
      getContext(type) { assert.equal(type, '2d'); return ctx; },
      captureStream(fps) {
        assert.equal(fps, 30); state.tracks.push(track);
        return { getTracks: () => [track] };
      },
    });
  };
  class VideoFrame {
    constructor(canvas, args) { assert.equal(canvas, state.canvas); Object.assign(this, args); state.frames.push(this); }
    close() { this.closed = true; }
  }
  class VideoEncoder {
    static async isConfigSupported(config) { state.config = config; return { supported: !webm }; }
    constructor({ output }) { this.output = output; state.encoder = this; }
    configure(config) { assert.equal(config, state.config); }
    encode(frame, { keyFrame }) {
      const i = state.frames.length - 1;
      if (drop === i) return;
      this.output({ timestamp: frame.timestamp, type: keyFrame ? 'key' : 'delta', byteLength: 5,
        copyTo(data) { data.set([0, 0, 0, 1, i]); } }, i ? {} : { decoderConfig: { description: Uint8Array.of(1, 66, 0, 40) } });
    }
    async flush() { await flush?.(controller); }
    close() { this.closed = true; }
  }
  class Recorder {
    static isTypeSupported(type) { return type.startsWith('video/webm'); }
    constructor(stream, config) { this.state = 'inactive'; state.recorder = this; state.mimeType = config.mimeType; }
    start() { this.state = 'recording'; if (failRecorder) queueMicrotask(() => this.onerror()); }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({ data: new Blob([Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 1)]) });
      this.onstop?.();
    }
  }
  const MediaRecorder = webm ? Recorder : undefined;
  for (const [name, value] of Object.entries({ document, VideoEncoder, VideoFrame, MediaRecorder, window: { MediaRecorder },
    requestAnimationFrame: fn => setTimeout(fn, 8), cancelAnimationFrame: clearTimeout })) {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  t.after(() => {
    for (const [name, descriptor] of previous) if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
    assert.equal(getEventListeners(document, 'visibilitychange').length, 0);
    assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
    assert.equal(ctx.depth, 0);
    assert.ok(!state.canvas.width && !state.canvas.height);
    assert.ok(state.frames.every(frame => frame.closed));
    assert.ok(!state.encoder || state.encoder.closed);
    assert.ok(!state.recorder || state.recorder.state === 'inactive');
    assert.ok(state.tracks.every(track => track.stopped));
  });
  const run = overrides => encodeClip({ duration: .1, signal: controller.signal,
    draw(context, time, size) { assert.equal(context, ctx); assert.equal(ctx.depth, 1); assert.equal(size, state.canvas.width); state.draws.push(time); },
    onProgress: value => state.progress.push(value), ...overrides });
  return { document, controller, state, run };
}

test('WebCodecs muxes a constant rate silent track and publishes exact frame times', async t => {
  const { run, state, controller } = harness(t);
  const blob = await run({ fps: 24, duration: 2.5, size: 640 });
  assert.equal(blob.type, 'video/mp4');
  assert.deepEqual(await inspectVideo(blob, controller.signal), { mp4: true, vide: 'avc1', fps: 24, audio: false });
  assert.equal(state.config.width, 640); assert.equal(state.config.height, 640);
  assert.equal(state.frames.length, 60);
  assert.deepEqual(state.draws, Array.from({ length: 60 }, (_, i) => i / 24));
  assert.equal(state.frames.reduce((total, frame) => total + frame.duration, 0), 2500000);
  assert.equal(state.progress[0], 0); assert.equal(state.progress.at(-1), 1);
  assert.ok(state.progress.every((v, i, values) => i === 0 || v > values[i - 1]));
  const bytes = Buffer.from(await blob.arrayBuffer());
  const field = (name, index = 0) => bytes.readUInt32BE(bytes.indexOf(name) + 8 + 4 * index);
  assert.equal(field('stsz', 1), 60);
  assert.equal(field('stss'), 2); assert.equal(field('stss', 1), 1); assert.equal(field('stss', 2), 49);
  const offset = field('stco', 1);
  assert.equal(offset, bytes.indexOf('mdat') + 4);
  assert.equal(bytes.length - offset, 60 * 5);
  assert.equal(bytes.at(-1), 59);
});

test('invalid inputs or cancelled job cannot allocate canvas', async t => {
  const { state, run, controller } = harness(t);
  for (const args of [{ fps: 0 }, { fps: 31 }, { fps: 3.4 }, { duration: NaN }, { duration: 30.1 },
    { duration: .05 }, { size: 721 }, { size: 1082 }, { draw: null }]) await assert.rejects(run(args), RangeError);
  controller.abort(); await assert.rejects(run(), { name: 'AbortError' });
  assert.deepEqual(state.canvas, {}); assert.equal(state.encoder, undefined);
});

test('hardware flush abort releases the encoder', async t => {
  const { run } = harness(t, { flush: controller => { controller.abort(); return new Promise(() => {}); } });
  await assert.rejects(run(), { name: 'AbortError' });
});

test('drawing errors and page backgrounding never restart rendering', async t => {
  const { run, state, document } = harness(t);
  await assert.rejects(run({ draw() { throw new Error('bad source'); } }), /bad source/);
  await assert.rejects(run({ draw() { document.hidden = true; document.dispatchEvent(new Event('visibilitychange')); } }), /gián đoạn/);
  assert.equal(state.tracks.length, 0);
});

test('missing samples cause rejection', async t => {
  const { run, state } = harness(t, { drop: 2 });
  await assert.rejects(run(), /chưa xuất/);
  assert.ok(!state.progress.includes(1));
});

test('WebM fallback has the correct MIME type and signature', async t => {
  const { run, state } = harness(t, { webm: true });
  const blob = await run();
  assert.equal(blob.type, 'video/webm'); assert.equal(state.mimeType, 'video/webm;codecs=vp8');
  assert.equal(new DataView(await blob.arrayBuffer()).getUint32(0), 0x1a45dfa3);
  assert.equal(state.progress.at(-1), 1);
});

test('recorder failures release all tracks', async t => {
  const { run, state } = harness(t, { webm: true, failRecorder: true });
  await assert.rejects(run(), /chưa xuất/);
  assert.equal(state.tracks.length, 1); assert.ok(!state.progress.includes(1));
});
