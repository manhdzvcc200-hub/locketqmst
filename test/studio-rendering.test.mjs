import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudio } from '../public/studio.js';

const initialDrawingState = () => ({
  transform: [1, 0, 0, 1, 0, 0], globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none',
  shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, handedness: 1,
  fillStyle: '#000000', strokeStyle: '#000000', font: '10px sans-serif',
});

function canvasContext() {
  const calls = [], stack = [];
  let scene = [];
  const paint = value => typeof value === 'object' ? { kind: value.kind, values: value.values, stops: structuredClone(value.stops) } : value;
  const context = {
    ...initialDrawingState(), calls,
    snapshot() { return structuredClone(scene); },
    reset() { Object.assign(this, initialDrawingState()); scene = []; stack.length = 0; },
    save() { stack.push(Object.fromEntries(Object.keys(initialDrawingState()).map(key => [key, structuredClone(this[key])]))); },
    restore() { Object.assign(this, stack.pop()); },
    setTransform(...values) { this.transform = values; calls.push({ op: 'setTransform', values }); },
    translate(...values) { calls.push({ op: 'translate', values }); },
    rotate(...values) { calls.push({ op: 'rotate', values }); },
    scale(...values) { if (values[0] * values[1] < 0) this.handedness *= -1; calls.push({ op: 'scale', values }); },
    clearRect(...values) { scene = []; calls.push({ op: 'clearRect', values }); },
    fillRect(...values) { const value = { op: 'fillRect', values, fill: paint(this.fillStyle) }; scene.push(value); calls.push(value); },
    drawImage(source, ...values) {
      const state = Object.fromEntries(['transform', 'globalAlpha', 'globalCompositeOperation', 'filter', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'handedness'].map(key => [key, structuredClone(this[key])]));
      calls.push({ op: 'drawImage', source, values, state });
      scene.push({ op: 'drawImage', source: source.getContext('2d').snapshot(), values, state });
    },
    fillText(text, x, y) { const value = { op: 'fillText', text, x, y, fill: this.fillStyle, font: this.font }; scene.push(value); calls.push(value); },
    strokeText(text, x, y) { const value = { op: 'strokeText', text, x, y, stroke: this.strokeStyle, width: this.lineWidth }; scene.push(value); calls.push(value); },
    measureText(text) { return { width: Array.from(text).length * (Number.parseFloat(this.font.match(/([\d.]+)px/)?.[1]) || 10) * .5 }; },
    beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {},
    fill() { const value = { op: 'fill', fill: paint(this.fillStyle) }; scene.push(value); calls.push(value); },
    createLinearGradient(...values) { return { kind: 'linear', values, stops: [], addColorStop(...stop) { this.stops.push(stop); } }; },
    createRadialGradient(...values) { return { kind: 'radial', values, stops: [], addColorStop(...stop) { this.stops.push(stop); } }; },
  };
  return context;
}

class MockCanvas {
  constructor(width = 300, height = 150) {
    this._width = width; this._height = height; this.widthWrites = 0; this.heightWrites = 0;
    this.context = canvasContext(); this.attributes = new Map(); this.listeners = new Map(); this.classes = new Set(); this.capture = new Set();
    this.classList = { add: (...values) => values.forEach(value => this.classes.add(value)), remove: (...values) => values.forEach(value => this.classes.delete(value)), contains: value => this.classes.has(value) };
  }
  get width() { return this._width; }
  set width(value) { this._width = value; this.widthWrites++; this.context.reset(); }
  get height() { return this._height; }
  set height(value) { this._height = value; this.heightWrites++; this.context.reset(); }
  getContext() { return this.context; }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, callback) { this.listeners.set(type, [...this.listeners.get(type) || [], callback]); }
  removeEventListener(type, callback) { this.listeners.set(type, (this.listeners.get(type) || []).filter(value => value !== callback)); }
  emit(type, values = {}) { const event = { preventDefault() {}, ...values }; for (const callback of this.listeners.get(type) || []) callback(event); }
  getBoundingClientRect() { return { left: 0, top: 0, width: 512, height: 512 }; }
  setPointerCapture(id) { this.capture.add(id); }
  hasPointerCapture(id) { return this.capture.has(id); }
  releasePointerCapture(id) { this.capture.delete(id); }
  toBlob(callback, type) { callback(new Blob([JSON.stringify({ width: this.width, height: this.height, scene: this.context.snapshot() })], { type })); }
}

function harness(t) {
  const old = Object.fromEntries(['document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let nextId = 0;
  const frames = new Map(), cancelled = [], changes = [];
  globalThis.document = { createElement(tag) { assert.equal(tag, 'canvas'); return new MockCanvas(); } };
  globalThis.requestAnimationFrame = callback => { const id = ++nextId; frames.set(id, callback); return id; };
  globalThis.cancelAnimationFrame = id => { cancelled.push(id); frames.delete(id); };
  const canvas = new MockCanvas(), studio = createStudio({ canvas, onChange: settings => changes.push(settings) });
  t.after(() => {
    studio.destroy();
    for (const [key, descriptor] of Object.entries(old)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
  });
  function source(color = '#123456') { const result = new MockCanvas(1600, 1000); const context = result.getContext('2d'); context.fillStyle = color; context.fillRect(0, 0, 1600, 1000); return result; }
  function flush() { const work = [...frames]; frames.clear(); for (const [, callback] of work) callback(16); }
  const draws = target => target.getContext('2d').calls.filter(call => call.op === 'drawImage');
  const base = () => draws(canvas).at(-1)?.source;
  return { canvas, studio, frames, cancelled, changes, source, flush, draws, base };
}

test('rapid caption changes update settings immediately and paint once without resizing the output', t => {
  const h = harness(t); h.studio.setSource(h.source());
  const paints = h.draws(h.canvas).length, widthWrites = h.canvas.widthWrites, heightWrites = h.canvas.heightWrites;
  for (let index = 1; index <= 20; index++) h.studio.setText(`Caption ${index}`);
  assert.equal(h.studio.getSettings().text, 'Caption 20');
  assert.equal(h.changes.at(-1).text, 'Caption 20');
  assert.equal(h.frames.size, 1);
  assert.equal(h.draws(h.canvas).length, paints);
  h.flush();
  assert.equal(h.draws(h.canvas).length, paints + 1);
  assert.equal(h.canvas.getContext('2d').calls.filter(call => call.op === 'fillText').at(-1).text, 'Caption 20');
  assert.equal(h.canvas.widthWrites, widthWrites);
  assert.equal(h.canvas.heightWrites, heightWrites);
  assert.equal(h.frames.size, 0);
  h.studio.setText('Caption 20');
  assert.equal(h.frames.size, 0, 'An unchanged value does not repaint.');
});

test('caption changes reuse the filtered base while crop movement rebuilds it once', t => {
  const h = harness(t); h.studio.setSource(h.source());
  h.studio.setFilter('mono'); h.flush();
  const base = h.base(), filteredDraws = h.draws(base).length;
  assert.match(h.draws(base).at(-1).state.filter, /grayscale\(1\)/);
  h.studio.setText('A new caption'); h.flush();
  assert.equal(h.base(), base);
  assert.equal(h.draws(base).length, filteredDraws);
  h.canvas.emit('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100 });
  for (let index = 1; index <= 20; index++) h.canvas.emit('pointermove', { pointerId: 1, clientX: 100 + index, clientY: 100 });
  h.canvas.emit('pointerup', { pointerId: 1 });
  assert.equal(h.frames.size, 1);
  assert.equal(h.draws(base).length, filteredDraws);
  assert.ok(h.studio.getSettings().panX > 0);
  h.flush();
  assert.equal(h.draws(base).length, filteredDraws + 1);
});

test('export flushes the latest caption immediately and cancels a duplicate delayed paint', async t => {
  const h = harness(t); h.studio.setSource(h.source());
  h.studio.setText('Latest export caption');
  assert.equal(h.frames.size, 1);
  const paints = h.draws(h.canvas).length;
  const exporting = h.studio.getBlob();
  assert.equal(h.frames.size, 0);
  assert.equal(h.draws(h.canvas).length, paints + 1);
  assert.ok(h.cancelled.length > 0);
  const blob = await exporting;
  assert.equal(blob.type, 'image/jpeg');
  assert.deepEqual([JSON.parse(await blob.text()).width, JSON.parse(await blob.text()).height], [1080, 1080]);
  assert.ok(blob.size < 800_000);
  assert.match(await blob.text(), /Latest export caption/);
  h.flush();
  assert.equal(h.draws(h.canvas).length, paints + 1);
  assert.equal(h.studio.getSettings().text, 'Latest export caption');
});

test('review and both export formats use the native orientation by default', async t => {
  const h = harness(t);
  h.studio.setSource(h.source());
  assert.equal(h.draws(h.base()).at(-1).state.handedness, 1);
  for (const type of ['image/png', 'image/jpeg']) {
    const blob = await h.studio.getBlob({ type });
    assert.doesNotMatch(await blob.text(), /"handedness":-1/);
    assert.equal(h.draws(h.base()).at(-1).state.handedness, 1);
  }
  assert.equal(h.studio.getSettings().flip, false);
});

test('local PNG downloads retain their editor size while uploaded JPEG uses the safe 1080 format', async t => {
  const h = harness(t); h.studio.setSource(h.source());
  const png = await h.studio.getBlob({ type: 'image/png', maxBytes: 25 * 1024 * 1024 });
  const image = JSON.parse(await png.text());
  assert.equal(png.type, 'image/png');
  assert.deepEqual([image.width, image.height], [h.canvas.width, h.canvas.height]);
  const jpeg = await h.studio.getBlob();
  const upload = JSON.parse(await jpeg.text());
  assert.equal(jpeg.type, 'image/jpeg');
  assert.deepEqual([upload.width, upload.height], [1080, 1080]);
});

test('typing a caption hides its canvas duplicate while retaining the caption in saved output', async t => {
  const h = harness(t); h.studio.setSource(h.source());
  h.studio.setText('Caption before editing'); h.flush();
  const scene = () => JSON.stringify(h.canvas.getContext('2d').snapshot());
  assert.match(scene(), /Caption before editing/);

  h.studio.setCaptionEditing(true); h.flush();
  assert.equal(h.studio.getSettings().text, 'Caption before editing');
  assert.doesNotMatch(scene(), /Caption before editing/, 'Only the native input shows the caption while typing.');
  h.studio.setText('Latest caption while typing'); h.flush();
  assert.equal(h.studio.getSettings().text, 'Latest caption while typing');
  assert.doesNotMatch(scene(), /Latest caption while typing/);

  const blob = await h.studio.getBlob();
  const exported = await blob.text();
  assert.match(exported, /Latest caption while typing/, 'Saving while the input is focused still includes the latest caption.');
  assert.doesNotMatch(exported, /Caption before editing/);
  assert.doesNotMatch(scene(), /Latest caption while typing/, 'Export restores the live editing preview without a duplicate caption.');

  h.studio.setCaptionEditing(false); h.flush();
  assert.match(scene(), /Latest caption while typing/, 'Leaving the native input restores the styled caption on the photo.');
  assert.equal(h.studio.getSettings().text, 'Latest caption while typing');
});

test('clearing or destroying the editor cancels queued paint and cannot restore the removed source', async t => {
  const h = harness(t); h.studio.setSource(h.source()); h.studio.setText('Discard this');
  const paints = h.draws(h.canvas).length;
  h.studio.clearSource();
  assert.equal(h.frames.size, 0);
  assert.deepEqual(h.canvas.getContext('2d').snapshot(), []);
  h.flush();
  assert.equal(h.draws(h.canvas).length, paints);
  await assert.rejects(h.studio.getBlob(), /Chọn hoặc chụp/);
  h.studio.setSource(h.source()); h.studio.setText('Also discard');
  const nextPaints = h.draws(h.canvas).length;
  h.studio.destroy();
  assert.equal(h.frames.size, 0);
  h.flush(); h.studio.setText('Ignored'); h.studio.render();
  assert.equal(h.draws(h.canvas).length, nextPaints);
  assert.equal(h.frames.size, 0);
});

test('replacing a source invalidates its cached pixels while preserving current caption settings', t => {
  const h = harness(t), first = h.source('#111111'), second = h.source('#eeeeee');
  h.studio.setSource(first); h.studio.setText('Keep this caption');
  const base = h.base(), before = h.draws(base).length;
  h.studio.setSource(second, { preserveSettings: true });
  assert.equal(h.frames.size, 0);
  assert.equal(h.studio.getSettings().text, 'Keep this caption');
  assert.equal(h.draws(base).length, before + 1);
  const sourceSnapshot = h.draws(base).at(-1).source;
  assert.equal(h.draws(sourceSnapshot).at(-1).source, second);
  assert.match(JSON.stringify(h.canvas.getContext('2d').snapshot()), /#eeeeee/);
  assert.doesNotMatch(JSON.stringify(h.canvas.getContext('2d').snapshot()), /#111111/);
});

test('repeated paints reset root drawing state and replace the image instead of accumulating layers', t => {
  const h = harness(t); h.studio.setSource(h.source()); h.studio.setFilter('mono'); h.studio.setText('Caption shadow'); h.flush();
  const context = h.canvas.getContext('2d'), base = h.base(), filteredDraws = h.draws(base).length;
  const scene = context.snapshot(), writes = [h.canvas.widthWrites, h.canvas.heightWrites];
  Object.assign(context, { transform: [2, 0, 0, 2, 30, 40], globalAlpha: .1, globalCompositeOperation: 'screen', filter: 'blur(20px)', shadowColor: 'red', shadowBlur: 50, shadowOffsetX: 9, shadowOffsetY: 9 });
  assert.equal(h.studio.render(), h.canvas);
  const latest = h.draws(h.canvas).at(-1);
  assert.deepEqual(latest.state, { transform: [1, 0, 0, 1, 0, 0], globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, handedness: 1 });
  assert.deepEqual(context.snapshot(), scene);
  h.studio.render();
  assert.deepEqual(context.snapshot(), scene);
  assert.equal(h.draws(base).length, filteredDraws);
  assert.deepEqual([h.canvas.widthWrites, h.canvas.heightWrites], writes);
});


test('native caption exports omit the painted label and restore the complete preview and PNG download', async t => {
  const h = harness(t); h.studio.setSource(h.source());
  h.studio.setText('One native caption'); h.flush();
  const upload = await h.studio.getBlob({ includeCaption: false });
  assert.doesNotMatch(await upload.text(), /One native caption/);
  assert.match(JSON.stringify(h.canvas.getContext('2d').snapshot()), /One native caption/);
  const png = await h.studio.getBlob({ type: 'image/png', maxBytes: 25 * 1024 * 1024 });
  assert.match(await png.text(), /One native caption/);
  assert.equal(h.studio.getNativeCaption(), null, 'ordinary text retains the existing export behavior');
});

test('Photobooth timestamp and light toggles persist through capture, preview and export', async t => {
  const h = harness(t);
  h.studio.setPreset('dazz-classic');
  h.studio.setBoothEffect('timestamp', true);
  h.studio.setBoothEffect('leak', true);
  h.studio.setBoothEffect('vignette', true);
  const selected = h.studio.getSettings(), timestamp = selected.boothTimestamp;
  assert.match(timestamp, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  selected.boothEffects.push('grain');
  assert.deepEqual(h.studio.getSettings().boothEffects, ['timestamp', 'leak', 'vignette']);
  h.studio.setSource(h.source(), { preserveSettings: true });
  const scene = JSON.stringify(h.canvas.getContext('2d').snapshot());
  assert.ok(scene.includes(timestamp));
  assert.match(scene, /#ff7e5760/);
  assert.match(scene, /#15100b99/);
  assert.match(scene, /sepia\(\.18\)/);
  h.studio.setText('A new note'); h.flush();
  assert.equal(h.studio.getSettings().boothTimestamp, timestamp);
  const png = await h.studio.getBlob({ type: 'image/png', maxBytes: 25 * 1024 * 1024 });
  assert.ok((await png.text()).includes(timestamp));
  h.studio.setBoothEffect('leak'); h.flush();
  assert.deepEqual(h.studio.getSettings().boothEffects, ['timestamp', 'vignette']);
  assert.doesNotMatch(JSON.stringify(h.canvas.getContext('2d').snapshot()), /#ff7e5760/);
  h.studio.clearBoothEffects(); h.flush();
  assert.deepEqual(h.studio.getSettings().boothEffects, []);
  assert.equal(h.studio.getSettings().boothTimestamp, '');
  assert.ok(!JSON.stringify(h.canvas.getContext('2d').snapshot()).includes(timestamp));
});
