import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCameraRecorder, chooseRecordingMime, recordingFilename, recordingElapsed,
  HOLD_DELAY_MS, MAX_RECORDING_SECONDS, MAX_RECORDING_BYTES, RECORDING_VIDEO_BITRATE, STOP_EVENT_TIMEOUT_MS } from '../public/camera-recorder.js';

test('native MIME negotiation and filenames never relabel WebM as MP4', () => {
  assert.equal(chooseRecordingMime({ isTypeSupported: type => type === 'video/webm;codecs=vp8,opus' }), 'video/webm;codecs=vp8,opus');
  assert.equal(chooseRecordingMime({ isTypeSupported: type => type === 'video/mp4' || type === 'video/webm' }), 'video/mp4');
  assert.equal(chooseRecordingMime(undefined), '');
  assert.match(recordingFilename('video/webm;codecs=vp9,opus', new Date('2026-12-07T12:30:00Z')), /\.webm$/);
  assert.match(recordingFilename('video/mp4'), /\.mp4$/);
});
test('monotonic elapsed time is clamped at zero and the exact 30 second cap', () => {
  assert.equal(recordingElapsed(400, 300), 0);
  assert.equal(recordingElapsed(400, 1900), 1.5);
  assert.equal(recordingElapsed(400, 130400), MAX_RECORDING_SECONDS);
});

class Node extends EventTarget {
  constructor(tag = 'div') { super(); this.tagName = tag; this.children = []; this.attributes = new Map(); this.captures = new Set(); this.hidden = false; this.disabled = false;
    this.classList = { toggle() {} }; }
  append(...nodes) { this.children.push(...nodes); for (const node of nodes) node.parentElement = this; }
  after(node) { const parent = this.parentElement; parent.children.splice(parent.children.indexOf(this) + 1, 0, node); node.parentElement = parent; }
  querySelector(selector) { return this.children.find(node => `.${node.className}` === selector); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
  setPointerCapture(id) { this.captures.add(id); }
  hasPointerCapture(id) { return this.captures.has(id); }
  releasePointerCapture(id) { this.captures.delete(id); this.emit('lostpointercapture', { pointerId: id }); }
  pause() {} load() {}
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(node => node !== this); }
  emit(type, properties = {}) { const event = new Event(type, { cancelable: true }); Object.assign(event, properties); this.dispatchEvent(event); return event; }
}
class Track extends EventTarget {
  constructor(kind) { super(); this.kind = kind; this.readyState = 'live'; this.stops = 0; this.clones = []; }
  clone() { const copy = new Track(this.kind); this.clones.push(copy); return copy; }
  stop() { this.stops++; this.readyState = 'ended'; }
  unplug() { this.readyState = 'ended'; this.dispatchEvent(new Event('ended')); }
  getSettings() { return { width: 1920, height: 1080, frameRate: 30 }; }
}
class Stream {
  constructor(tracks) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
  getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
}

function harness({ denyAudio = false, delayedAudio = false, mode = 'photo', recorderBehavior = {}, captureThrows = false } = {}) {
  const saved = new Map(), timers = new Map(), records = [], busy = [], ready = [], messages = [], revoked = [];
  let now = 0, nextTimer = 1, taps = 0, resolveAudio;
  const set = (name, value) => { saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name)); Object.defineProperty(globalThis, name, { configurable: true, writable: true, value }); };
  const schedule = (fn, delay, repeat = false) => { const id = nextTimer++; timers.set(id, { fn, due: now + delay, repeat, delay }); return id; };
  class Recorder extends EventTarget {
    static isTypeSupported(type) { return !recorderBehavior.nativeMime && type === 'video/webm;codecs=vp8,opus'; }
    constructor(stream, options) { super(); if (recorderBehavior.constructorThrows) throw new Error('constructor failed'); this.stream = stream; this.options = options; this.mimeType = options.mimeType || recorderBehavior.nativeMime; this.state = 'inactive'; records.push(this); }
    start() { if (recorderBehavior.startThrows) throw new Error('start failed'); this.state = 'recording'; }
    data(blob) { const event = new Event('dataavailable'); event.data = blob; this.dispatchEvent(event); }
    stop() { this.stopCalls = (this.stopCalls || 0) + 1; if (this.state === 'inactive') throw new Error('inactive'); this.state = 'inactive'; const index = records.indexOf(this); if (!recorderBehavior.stopHangs || (recorderBehavior.stopHangsFor && !recorderBehavior.stopHangsFor.includes(index))) { this.data(new Blob(['native-video'], { type: this.mimeType })); this.emitStop(); } }
    emitStop() { this.dispatchEvent(new Event('stop')); }
    fail() { this.state = 'inactive'; this.dispatchEvent(new Event('error')); }
  }
  const sourceTrack = new Track('video'), micTrack = new Track('audio'), document = new Node('document'), window = new Node('window'); document.visibilityState = 'visible'; document.createElement = tag => new Node(tag);
  set('document', document); set('window', window); set('MediaRecorder', Recorder); set('MediaStream', Stream); set('performance', { now: () => now });
  set('navigator', { mediaDevices: { getUserMedia: () => denyAudio ? Promise.reject(new Error('denied')) : delayedAudio ? new Promise(resolve => { resolveAudio = resolve; }) : Promise.resolve(new Stream([micTrack])) } });
  set('URL', { createObjectURL: () => 'blob:recording', revokeObjectURL: url => revoked.push(url) });
  set('setTimeout', (fn, delay) => schedule(fn, delay)); set('setInterval', (fn, delay) => schedule(fn, delay, true));
  set('clearTimeout', id => timers.delete(id)); set('clearInterval', id => timers.delete(id));
  const parent = new Node(), viewfinder = new Node(), controls = new Node(), shutter = new Node('button'); controls.className = 'camera-controls'; parent.append(viewfinder, controls);
  if (captureThrows) shutter.setPointerCapture = () => { throw new Error('Pointer capture unavailable'); };
  const api = mountCameraRecorder({ shutter, viewfinder, video: {}, getStream: () => new Stream([sourceTrack]), getMode: () => mode,
    onTap: () => taps++, onBusy: value => busy.push(value), onReady: value => ready.push(value), onStatus: (...message) => messages.push(message) });
  const panel = parent.children.find(node => node.className === 'camera-recorder');
  const [toggle, silent] = panel.children[0].children;
  function advance(ms) {
    const target = now + ms;
    for (;;) {
      const entry = [...timers].filter(([, timer]) => timer.due <= target).sort((a, b) => a[1].due - b[1].due)[0];
      if (!entry) break;
      const [id, timer] = entry; now = timer.due; if (timer.repeat) timer.due += timer.delay; else timers.delete(id); timer.fn();
    }
    now = target;
  }
  return { api, shutter, toggle, silent, sourceTrack, micTrack, records, busy, ready, messages, timers, revoked, document, window, advance,
    indicator: viewfinder.children.find(node => node.className === 'camera-record-indicator'),
    get taps() { return taps; }, resolveAudio: () => resolveAudio(new Stream([micTrack])),
    restore() { api.dispose(); for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } } };
}
const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
const down = h => h.shutter.emit('pointerdown', { pointerId: 7, pointerType: 'touch', button: 0 });
const up = h => h.shutter.emit('pointerup', { pointerId: 7 });

test('short pointer tap captures once; keyboard click remains available', () => {
  const h = harness(); try {
    down(h); h.advance(100); up(h); h.shutter.emit('click', { detail: 1 });
    assert.equal(h.taps, 1); assert.equal(h.records.length, 0);
    h.shutter.emit('click', { detail: 0 }); assert.equal(h.taps, 2);
    assert.equal(h.shutter.captures.size, 0);
  } finally { h.restore(); }
});
test('a second pointer cannot clear suppression of the active press click', () => {
  const h = harness(); try {
    down(h); h.shutter.emit('pointerdown', { pointerId: 8, pointerType: 'touch', button: 0 });
    h.advance(100); up(h); h.shutter.emit('click', { detail: 1 });
    assert.equal(h.taps, 1); assert.equal(h.records.length, 0);
  } finally { h.restore(); }
});
test('reset discards an active recording and ignores late recorder events', async () => {
  const h = harness({ recorderBehavior: { stopHangs: true } }); try {
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    assert.equal(h.indicator.hidden, false);
    h.advance(1200); assert.match(h.indicator.textContent, /0:01/);
    h.api.reset();
    assert.equal(h.api.isBusy(), false); assert.equal(h.indicator.hidden, true);
    assert.deepEqual(h.ready, [null]); assert.equal(h.sourceTrack.stops, 0);
    assert.ok(h.sourceTrack.clones[0].stops > 0); assert.ok(h.micTrack.stops > 0);
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    h.records[0].data(new Blob(['late'])); h.records[0].emitStop(); h.records[0].fail();
    assert.equal(h.api.isBusy(), true); assert.equal(h.records[1].state, 'recording');
    assert.deepEqual(h.ready, [null]); h.api.reset(); assert.equal(h.timers.size, 0);
  } finally { h.restore(); }
});
test('reset cancels a pending microphone and revokes a finished preview', async () => {
  const pending = harness({ delayedAudio: true }); try {
    down(pending); pending.advance(HOLD_DELAY_MS); pending.api.reset(); pending.resolveAudio(); await settle();
    assert.equal(pending.records.length, 0); assert.deepEqual(pending.ready, [null]); assert.ok(pending.micTrack.stops > 0);
  } finally { pending.restore(); }
  const complete = harness(); try {
    down(complete); complete.advance(HOLD_DELAY_MS); await settle(); up(complete); await settle();
    complete.api.reset(); assert.deepEqual(complete.revoked, ['blob:recording']); assert.equal(complete.ready.at(-1), null);
  } finally { complete.restore(); }
});
test('hold records native resolution, then release cleans only owned tracks and saves truthful file', async () => {
  const h = harness(); try {
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    assert.equal(h.api.isBusy(), true); assert.equal(h.records[0].options.videoBitsPerSecond, RECORDING_VIDEO_BITRATE);
    h.advance(2500); up(h); h.shutter.emit('click', { detail: 1 }); await settle();
    assert.equal(h.taps, 0); assert.deepEqual(h.busy, [true, false]);
    assert.equal(h.ready[0].duration, 2.5); assert.equal(h.ready[0].width, 1920); assert.equal(h.ready[0].height, 1080);
    assert.match(h.ready[0].filename, /\.webm$/); assert.equal(h.ready[0].blob.type, 'video/webm;codecs=vp8,opus');
    assert.equal(h.sourceTrack.stops, 0); assert.ok(h.sourceTrack.clones[0].stops > 0); assert.ok(h.micTrack.stops > 0);
    assert.equal(h.timers.size, 0);
  } finally { h.restore(); }
});
test('a hold still records when pointer capture fails, and release outside the shutter stops it', async () => {
  const h = harness({ captureThrows: true }); try {
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    assert.equal(h.api.isBusy(), true); assert.equal(h.records.length, 1);
    h.advance(1200); h.document.emit('pointerup', { pointerId: 7 }); await settle();
    h.shutter.emit('click', { detail: 1 });
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready[0].duration, 1.2);
    assert.equal(h.records[0].stopCalls, 1); assert.equal(h.taps, 0); assert.equal(h.timers.size, 0);
  } finally { h.restore(); }
});
test('pointer cancellation never takes a photo and stops an active hold exactly once', async () => {
  const h = harness(); try {
    down(h); h.advance(HOLD_DELAY_MS - 1); h.document.emit('pointercancel', { pointerId: 7 });
    h.advance(HOLD_DELAY_MS); await settle();
    assert.equal(h.records.length, 0); assert.equal(h.taps, 0);
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    h.shutter.emit('pointercancel', { pointerId: 7 }); h.document.emit('pointercancel', { pointerId: 7 });
    await settle(); h.shutter.emit('click', { detail: 1 });
    assert.equal(h.records[0].stopCalls, 1); assert.equal(h.taps, 0); assert.equal(h.api.isBusy(), false);
  } finally { h.restore(); }
});
test('native recording remains available when a browser does not accept a preferred MIME', async () => {
  const h = harness({ recorderBehavior: { nativeMime: 'video/mp4' } }); try {
    down(h); h.advance(HOLD_DELAY_MS); await settle();
    assert.equal(h.records.length, 1); assert.equal(h.records[0].options.mimeType, undefined);
    up(h); await settle();
    assert.equal(h.ready[0].blob.type, 'video/mp4'); assert.match(h.ready[0].filename, /\.mp4$/);
  } finally { h.restore(); }
});
test('recording auto-stops at 30 seconds using monotonic time', async () => {
  const h = harness(); try {
    h.toggle.emit('click'); await settle(); h.advance(30000); await settle();
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready[0].duration, 30); assert.equal(h.timers.size, 0);
  } finally { h.restore(); }
});
test('releasing during mic permission prevents a delayed recording and stops the late mic', async () => {
  const h = harness({ delayedAudio: true }); try {
    down(h); h.advance(HOLD_DELAY_MS); up(h); h.resolveAudio(); await settle();
    assert.equal(h.records.length, 0); assert.equal(h.api.isBusy(), false); assert.ok(h.micTrack.stops > 0); assert.equal(h.taps, 0);
    assert.ok(h.messages.some(([message]) => message.includes('giữ lại nút chụp')));
  } finally { h.restore(); }
});
test('a permission prompt that takes window focus cancels the hold without starting a late recording', async () => {
  const h = harness({ delayedAudio: true }); try {
    down(h); h.advance(HOLD_DELAY_MS); h.window.emit('blur');
    h.resolveAudio(); await settle();
    assert.equal(h.records.length, 0); assert.equal(h.api.isBusy(), false); assert.equal(h.taps, 0);
    assert.ok(h.micTrack.stops > 0); assert.equal(h.shutter.captures.size, 0);
  } finally { h.restore(); }
});
test('microphone denial requires explicit silent recording consent', async () => {
  const h = harness({ denyAudio: true }); try {
    h.toggle.emit('click'); await settle(); assert.equal(h.records.length, 0); assert.equal(h.silent.hidden, false);
    assert.ok(h.messages.some(([message, error]) => error && message.includes('Quay không âm thanh')));
    h.silent.emit('click'); await settle(); assert.equal(h.records[0].stream.getAudioTracks().length, 0);
    await h.api.stop(); assert.equal(h.ready.length, 1);
  } finally { h.restore(); }
});
test('keyboard or pointer activation of the shutter stops a recording and repeated stop stays idempotent', async () => {
  for (const detail of [0, 1]) {
    const h = harness(); try {
      h.toggle.emit('click'); await settle();
      h.shutter.emit('click', { detail }); await settle();
      assert.equal(h.ready.length, 1); assert.equal(h.records[0].stopCalls, 1);
      await h.api.stop(); assert.equal(h.records[0].stopCalls, 1); assert.equal(h.taps, 0);
    } finally { h.restore(); }
  }
});
test('unsupported recorder construction or start failure releases acquired tracks', async () => {
  for (const recorderBehavior of [{ constructorThrows: true }, { startThrows: true }]) {
    const h = harness({ recorderBehavior }); try {
      h.toggle.emit('click'); await settle();
      assert.equal(h.api.isBusy(), false); assert.equal(h.ready.length, 0);
      assert.ok(h.messages.some(([message, error]) => error && message));
      assert.ok(h.micTrack.stops > 0); assert.ok(h.sourceTrack.clones[0].stops > 0);
    } finally { h.restore(); }
  }
});
test('stop errors and missing stop events settle callers and stale sessions cannot end a newer recording', async () => {
  const h = harness({ recorderBehavior: { stopHangs: true, stopHangsFor: [0] } }); try {
    h.toggle.emit('click'); await settle();
    const first = h.api.stop();
    h.advance(STOP_EVENT_TIMEOUT_MS); await first; await settle();
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready.length, 0);
    assert.ok(h.messages.some(([message, error]) => error && message.includes('không hoàn tất')));
    h.toggle.emit('click'); await settle(); assert.equal(h.api.isBusy(), true);
    h.records[0].emitStop(); await settle();
    assert.equal(h.api.isBusy(), true);
    const second = h.api.stop(); await second;
    assert.equal(h.ready.length, 1);
  } finally { h.restore(); }
});
test('MediaRecorder error that makes stop throw cannot leave the recording promise busy', async () => {
  const h = harness(); try {
    h.toggle.emit('click'); await settle();
    h.records[0].fail(); await settle();
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready.length, 0); assert.equal(h.timers.size, 0);
    assert.ok(h.messages.some(([message, error]) => error && message.includes('Thiết bị ngừng quay')));
  } finally { h.restore(); }
});
test('an ended microphone stops capture and preserves a truthful note with the video', async () => {
  const h = harness(); try {
    h.toggle.emit('click'); await settle(); h.micTrack.unplug(); await settle();
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready.length, 1);
    assert.ok(h.messages.some(([message]) => message.includes('Micro đã ngắt kết nối')));
  } finally { h.restore(); }
});
test('hidden page and dispose stop recording; oversized output cannot be downloaded', async () => {
  const h = harness(); try {
    h.toggle.emit('click'); await settle();
    h.records[0].data({ size: MAX_RECORDING_BYTES + 1 }); await settle();
    assert.equal(h.ready.length, 0); assert.ok(h.messages.some(([message]) => message.includes('256 MB')));
    h.toggle.emit('click'); await settle(); h.document.visibilityState = 'hidden'; h.document.emit('visibilitychange');
    assert.equal(h.api.isBusy(), false); assert.equal(h.ready.length, 1);
    h.api.dispose(); assert.equal(h.timers.size, 0); assert.deepEqual(h.revoked, ['blob:recording']);
    h.toggle.emit('click'); assert.equal(h.records.length, 2);
  } finally { h.restore(); }
});
test('hold recording ignores the photobooth mode', () => {
  const h = harness({ mode: 'booth' }); try {
    down(h); h.advance(500); up(h); assert.equal(h.records.length, 0);
  } finally { h.restore(); }
});

test('Video tab supports both tap-to-record and hold-release using native unmirrored camera tracks', async () => {
  for (const gesture of ['tap', 'hold']) {
    const h = harness({ mode: 'video' });
    try {
      down(h); h.advance(gesture === 'hold' ? HOLD_DELAY_MS : 100);
      if (gesture === 'tap') up(h);
      await settle();
      assert.equal(h.records.length, 1);
      assert.equal(h.api.isBusy(), true);
      assert.equal(h.records[0].stream.getVideoTracks()[0], h.sourceTrack.clones[0]);
      h.advance(1000);
      if (gesture === 'hold') up(h); else h.shutter.emit('click', { detail: 0 });
      await settle();
      assert.equal(h.ready.length, 1);
      assert.equal(h.taps, 0);
      assert.equal(h.sourceTrack.stops, 0);
    } finally { h.restore(); }
  }
});
