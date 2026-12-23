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
const text = value => [...new TextEncoder().encode(value)];
const u32 = value => [value >>> 24, value >>> 16 & 255, value >>> 8 & 255, value & 255];
const box = (name, ...parts) => {
  const payload = parts.flat();
  return [...u32(8 + payload.length), ...text(name), ...payload];
};
const zeros = n => Array(n).fill(0);
function movie({ brand = 'isom', fps = 30, video = 'avc1', audio = true } = {}) {
  const track = (kind, codec) => box('trak', box('mdia',
    box('hdlr', zeros(8), text(kind)),
    box('mdhd', zeros(12), u32(fps * 100), zeros(8)),
    box('minf', box('stbl',
      box('stsd', zeros(4), u32(1), box(codec)),
      box('stts', zeros(4), u32(1), u32(90), u32(100))))));
  return Uint8Array.from([...box('ftyp', text(brand), zeros(4), text('isom')),
    ...box('moov', track('vide', video), audio ? track('soun', 'mp4a') : []), ...box('mdat', zeros(12))]);
}

function harness(t, { duration = 4, width = 720, height = 720, record = false, webAudio = true,
  resultDuration = Math.min(duration, 30), withOutputSound = true, audioSignal = true, missingFirstVideo = false } = {}) {
  const notifications = [], prepared = [], revoked = [], streams = [], recordings = [], videos = [];
  const saved = new Map();
  const set = (name, value) => {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  let nextId = 0, coverGate;
  const side = Math.min(width, height, 1080);
  class Video extends Element {
    constructor() {
      super('video');
      this.duration = videos.length ? resultDuration : duration;
      this.videoWidth = videos.length ? side : width;
      this.videoHeight = videos.length ? side : height;
      this.currentTime = 0; this.readyState = 2; this.ended = false; videos.push(this);
    }
    set currentTime(time) { this.time = time; queueMicrotask(() => this.dispatchEvent(new Event('seeked'))); }
    get currentTime() { return this.time; }
    pause() {}
    async play() { this.currentTime += Math.min(this.duration, 30); this.ended = true; }
    load() { if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadeddata'))); }
  }
  class Stream {
    constructor(tracks) { this.tracks = tracks; streams.push(this); }
    getTracks() { return this.tracks; }
    getAudioTracks() { return this.tracks.filter(track => track.kind === 'audio'); }
    getVideoTracks() { return this.tracks.filter(track => track.kind === 'video'); }
  }
  const track = kind => ({ kind, stop() { this.stopped = true; } });
  class Canvas extends Element {
    constructor() { super('canvas'); }
    getContext() { return { drawImage() {}, fillRect() {} }; }
    captureStream(fps) { assert.equal(fps, 30); return new Stream([track('video')]); }
    toBlob(callback) {
      const done = () => callback(new Blob(['jpeg'], { type: 'image/jpeg' }));
      if (coverGate) { const gate = coverGate; coverGate = undefined; gate.started.resolve(); gate.allow.promise.then(done); }
      else done();
    }
  }
  class AudioContext {
    constructor() { this.state = 'running'; }
    createMediaStreamDestination() { return { stream: new Stream([track('audio')]) }; }
    createAnalyser() { return { connect() {}, disconnect() {}, frequencyBinCount: 64, getByteFrequencyData(data) { data.fill(audioSignal ? 100 : 0); } }; }
    createMediaElementSource(source) { assert.equal(source, videos[0]); return { connect() {}, disconnect() {} }; }
    async close() {}
  }
  class MediaRecorder extends EventTarget {
    static isTypeSupported(type) { return type.startsWith('video/mp4'); }
    constructor(stream, options) { super(); recordings.push({ stream, options }); this.state = 'inactive'; }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      const bytes = movie({ audio: withOutputSound });
      if (missingFirstVideo && recordings.length === 1) bytes.set(text('skip'), bytes.findIndex((_, i) => text('vide').every((byte, j) => bytes[i+j] === byte)));
      this.dispatchEvent(Object.assign(new Event('dataavailable'), { data: new Blob([bytes]) }));
      this.dispatchEvent(new Event('stop'));
    }
  }
  set('HTMLElement', Element); set('HTMLCanvasElement', Canvas);
  set('document', { createElement: tag => tag === 'video' ? new Video() : tag === 'canvas' ? new Canvas() : new Element(tag) });
  set('window', { MediaRecorder: record ? MediaRecorder : undefined, AudioContext: webAudio ? AudioContext : undefined });
  set('MediaStream', Stream); set('MediaRecorder', MediaRecorder);
  set('cancelAnimationFrame', () => {});
  set('URL', { createObjectURL: () => `blob:studio-${++nextId}`, revokeObjectURL: url => revoked.push(url) });
  const mount = new Element();
  const api = mountVideoStudio({ mount, notify: (...args) => notifications.push(args), onPrepared: value => prepared.push(value) });
  const find = className => descendants(mount).find(node => node.className === className);
  t.after(() => {
    api.destroy();
    for (const [name, descriptor] of saved) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
  });
  return {
    api, prepared, notifications, revoked, find, recordings, streams,
    mp4: options => new Blob([movie(options)], { type: 'video/mp4' }),
    webm: () => new Blob([Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, ...zeros(36)])], { type: 'video/webm' }),
    holdCover() { return coverGate = { started: deferred(), allow: deferred() }; },
    ranges: () => find('video-edit-controls').querySelectorAll('input'),
  };
}

test('square H.264 imports prepare automatically and keep compact source bytes intact', async t => {
  const h = harness(t);
  const file = h.mp4();
  assert.equal(await h.api.loadFile(file), true);
  const result = h.api.getPrepared();
  assert.equal(result.duration, 4);
  assert.equal(result.blob.type, 'video/mp4'); assert.equal(result.thumbnail.type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await result.blob.arrayBuffer()), new Uint8Array(await file.arrayBuffer()));
  assert.equal(h.find('video-result').hidden, false);
  assert.equal(h.prepared.filter(Boolean).length, 1);
  assert.equal(h.recordings.length, 0);
  assert.equal(h.api.loadRecording, undefined);
});

test('compatible MP4 larger than the old function limit remains usable without an encoder', async t => {
  const h = harness(t);
  const file = new Blob([movie(), new Uint8Array(3 * 1024 * 1024)], { type: 'video/mp4' });
  assert.equal(await h.api.loadFile(file), true);
  assert.equal(h.api.getPrepared().blob.size, file.size);
});

test('an MP4 without an audio track does not require a microphone or silent-export consent', async t => {
  const h = harness(t, { record: true, width: 1280, webAudio: false, withOutputSound: false });
  assert.equal(await h.api.loadFile(h.mp4({ audio: false })), true);
  assert.equal(h.api.getPrepared().silent, true);
  assert.equal(h.find('video-audio-choice').hidden, true);
  assert.equal(h.recordings[0].stream.getAudioTracks().length, 0);
});

test('invalid or unmeasurable imports are rejected without a prepared result', async t => {
  const h = harness(t, { duration: Infinity });
  for (const file of [h.webm(), h.mp4(), new Blob(['invalid input'], { type: 'video/mp4' })]) {
    assert.equal(await h.api.loadFile(file), false);
    assert.equal(h.api.getPrepared(), null); assert.equal(h.find('video-edit-controls').hidden, true);
  }
});

test('MOV and WebM are never relabeled as MP4 if the browser cannot encode them', async t => {
  const h = harness(t);
  for (const file of [h.webm(), h.mp4({ brand: 'qt  ' }), h.mp4({ video:'hvc1' }), h.mp4({ fps:60 })]) {
    assert.equal(await h.api.loadFile(file), true);
    assert.equal(h.api.getPrepared(), null);
    assert.match(h.find('video-studio-status').textContent, /chưa xuất được MP4/);
  }
});

test('Video import supports 30 seconds, square 1080p, Web Audio and editable trim', async t => {
  const h = harness(t, { duration: 48, width: 1920, height: 1440, record: true });
  assert.equal(await h.api.loadFile(h.mp4({ brand: 'qt  ' })), true);
  const result = h.api.getPrepared();
  assert.equal(result.duration, 30); assert.equal(result.width, 1080); assert.equal(result.height, 1080);
  assert.equal(result.silent, false); assert.equal(h.recordings[0].stream.getAudioTracks().length, 1);
  assert.equal(h.recordings[0].options.audioBitsPerSecond, 128000);
  assert.ok(h.recordings[0].options.videoBitsPerSecond >= 2250000 && h.recordings[0].options.videoBitsPerSecond <= 4500000);
  assert.ok(h.streams.every(stream => stream.getTracks().every(track => track.stopped)));
  const [start, end] = h.ranges();
  assert.equal(Number(start.value), 0); assert.equal(Number(end.value), 30);
  start.value = 10; start.dispatchEvent(new Event('input'));
  assert.equal(Number(end.value), 40);
  end.value = 48; end.dispatchEvent(new Event('input'));
  assert.equal(Number(start.value), 18); assert.equal(h.api.getPrepared(), null);
  assert.equal(await h.api.prepare(), true);
  assert.equal(h.prepared.filter(Boolean).length, 2);
});

test('short cold-start export without a video track is retried once locally', async t => {
  const h = harness(t, { duration: 2, record: true, missingFirstVideo: true });
  assert.equal(await h.api.loadFile(h.webm()), true);
  assert.equal(h.recordings.length, 2);
  assert.ok(h.api.getPrepared());
});

test('missing audio route needs explicit silent consent, reset clears that choice', async t => {
  const h = harness(t, { record: true, webAudio: false, withOutputSound: false });
  assert.equal(await h.api.loadFile(h.webm()), true);
  assert.equal(h.api.getPrepared(), null);
  assert.equal(h.find('video-audio-choice').hidden, false);
  const checkbox = h.ranges().at(-1);
  checkbox.checked = true; checkbox.dispatchEvent(new Event('change'));
  assert.equal(await h.api.prepare(), true); assert.equal(h.api.getPrepared().silent, true);
  assert.match(h.find('video-result-details').textContent, /Không âm thanh/);
  h.api.reset(); assert.equal(checkbox.checked, false);
});

for (const options of [{ audioSignal:false }, { withOutputSound:false }]) {
  test('missing audio signal or missing encoded audio track is surfaced before publication ' + JSON.stringify(options), async t => {
    const h = harness(t, { record: true, ...options });
    assert.equal(await h.api.loadFile(h.webm()), true);
    assert.equal(h.api.getPrepared(), null);
    assert.match(h.find('video-studio-status').textContent, /âm thanh/);
  });
}

test('rejects a recorder result longer than 30 seconds even if input bounds were valid', async t => {
  const h = harness(t, { record: true, duration: 32, resultDuration: 30.4 });
  await h.api.loadFile(h.webm());
  assert.equal(h.api.getPrepared(), null);
  assert.match(h.find('video-studio-status').textContent, /thời lượng/);
});

test('reset during the asynchronous thumbnail cannot restore a stale result or status', async t => {
  const h = harness(t), gate = h.holdCover();
  const pending = h.api.loadFile(h.mp4());
  await gate.started.promise; h.api.reset();
  gate.allow.resolve(); assert.equal(await pending, false);
  assert.equal(h.api.getPrepared(), null); assert.equal(h.find('video-result').hidden, true);
  assert.equal(h.find('video-studio-status').textContent, '');
  assert.equal(h.prepared.some(Boolean), false);
});

test('old preparation cannot unlock or overwrite a newer selection', async t => {
  const h = harness(t), old = h.holdCover();
  const first = h.api.loadFile(h.mp4()); await old.started.promise;
  const current = h.holdCover(), second = h.api.loadFile(h.mp4()); await current.started.promise;
  const status = h.find('video-studio-status').textContent;
  old.allow.resolve(); await first;
  assert.equal(h.ranges()[0].disabled, true); assert.equal(h.find('video-studio-status').textContent, status);
  assert.equal(h.api.getPrepared(), null);
  current.allow.resolve(); assert.equal(await second, true);
  assert.equal(h.api.getPrepared().duration, 4); assert.equal(h.prepared.filter(Boolean).length, 1);
});

test('destroy clears the file and prevents a late callback', async t => {
  const h = harness(t), gate = h.holdCover();
  const pending = h.api.loadFile(h.mp4()); await gate.started.promise;
  h.api.destroy(); gate.allow.resolve(); await pending;
  assert.equal(h.api.getPrepared(), null); assert.equal(h.prepared.some(Boolean), false);
  assert.ok(h.revoked.length > 0); assert.equal(await h.api.prepare(), false);
});
