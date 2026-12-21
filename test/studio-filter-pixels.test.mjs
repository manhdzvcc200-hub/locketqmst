import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import vm from 'node:vm';
import { createStudio, BOOTH_PRESETS, PHOTO_PRESETS, buildFilter, applyPhotoColorFilter } from '../public/studio.js';
import { composePhotobooth, composePhotoboothAsset } from '../public/photobooth.js';
import { mountCameraPixelPreview } from '../public/camera-preview.js';
import { cameraSquareCrop } from '../public/camera-zoom.js';
import { mountBoothWorkspace } from '../public/booth-workspace.js';

const require = createRequire(import.meta.url);
let native;
for (const path of ['@napi-rs/canvas', `${homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/@napi-rs/canvas`]) {
  try { native = require(path); break; } catch { /* Optional local image runtime. */ }
}
const nativeTest = native ? test : test.skip;
const pixels = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;

nativeTest('software preset colors match native canvas filters, including Color-tab presets and alpha', () => {
  const source = native.createCanvas(1, 1), raw = new Uint8ClampedArray([80, 120, 160, 255]);
  source.getContext('2d').putImageData(new native.ImageData(raw, 1, 1), 0, 0);
  for (const preset of [...PHOTO_PRESETS, ...BOOTH_PRESETS]) {
    const canvas = native.createCanvas(1, 1), context = canvas.getContext('2d');
    context.filter = buildFilter({ preset: preset.id }); context.drawImage(source, 0, 0);
    const expected = pixels(canvas), image = { data: raw.slice() };
    applyPhotoColorFilter(image, { preset: preset.id });
    for (let channel = 0; channel < 3; channel++) assert.ok(Math.abs(image.data[channel] - expected[channel]) <= 2, `${preset.id}: ${image.data} != ${expected}`);
    assert.equal(image.data[3], 255);
  }
  const translucent = { data: new Uint8ClampedArray([80, 120, 160, 73]) };
  applyPhotoColorFilter(translucent, { preset: 'mono' }); assert.equal(translucent.data[3], 73);
  assert.equal(translucent.data[0], translucent.data[1]); assert.equal(translucent.data[1], translucent.data[2]);
});

function safariCanvas() {
  const canvas = native.createCanvas(1, 1), context = canvas.getContext('2d'), attributes = new Map(), classes = new Set();
  // Safari's context can accept an ignored JS property even though it has no native filter support.
  const filterless = new Proxy(context, {
    has(target, key) { return key === 'filter' ? false : Reflect.has(target, key); },
    get(target, key) { if (key === 'filter') return undefined; const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value; },
    set(target, key, value) { if (key !== 'filter') Reflect.set(target, key, value); return true; },
  });
  canvas.getContext = () => filterless;
  canvas.getAttribute = name => attributes.get(name) ?? null;
  canvas.setAttribute = (name, value) => attributes.set(name, value);
  canvas.removeAttribute = name => attributes.delete(name);
  canvas.addEventListener = () => {}; canvas.removeEventListener = () => {};
  canvas.classList = { add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name) };
  return canvas;
}

nativeTest('asymmetric camera pixels stay on the same side in live view, review, PNG, JPEG and mixed Photobooth cells', async t => {
  const before = globalThis.document;
  globalThis.document = { createElement: () => safariCanvas() };
  t.after(() => { globalThis.document = before; });
  const video = Object.assign(native.createCanvas(320, 240), {
    videoWidth: 320, videoHeight: 240, readyState: 2, style: {}, hidden: false,
  });
  const live = safariCanvas(), canvas = safariCanvas(), studio = createStudio({ canvas, size: 512 });
  t.after(() => studio.destroy());
  const state = { facing: 'user', mode: 'photo', filter: 'none' };
  let tick;
  const cameraPixelPreview = mountCameraPixelPreview({ video, canvas: live, viewfinder: { clientWidth: 256, clientHeight: 256 },
    getFacing: () => state.facing, getPixelRatio: () => 1, requestFrame(callback) { tick = callback; }, cancelFrame() {} });
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const square = app.slice(app.indexOf('function squareSource('), app.indexOf('function syncCameraFilter('));
  const review = app.slice(app.indexOf('function showPhoto('), app.indexOf('function wait('));
  const run = vm.createContext({ video, state, cameraPixelPreview, canvas, studio, document, cameraSquareCrop, cameraZoom: { cropZoom: () => 1 },
    closeDecoration() {}, updatePublish() {}, studioMessage() {}, boothShotCount: () => 4, $: () => ({}) });
  vm.runInContext(square + review, run);
  const assertBands = (image, cells, mirrors = false) => {
    const context = image.getContext('2d');
    cells.forEach((green, index) => {
      const n = cells.length === 1 ? 1 : 2;
      const sample = x => Array.from(context.getImageData(Math.floor((index % n + x) * image.width / n),
        Math.floor((Math.floor(index / n) + .5) * image.height / n), 1, 1).data);
      const left = sample(.25), right = sample(.75);
      const mirrored = Array.isArray(mirrors) ? mirrors[index] : mirrors;
      assert.ok(mirrored
        ? left[2] > 220 && left[0] < 20 && right[0] > 220 && right[2] < 20
        : left[0] > 220 && left[2] < 20 && right[2] > 220 && right[0] < 20,
      mirrored ? 'mirror blue left and red right' : 'natural red left and blue right');
      assert.ok(Math.abs(left[1] - green) < 10 && Math.abs(right[1] - green) < 10, 'cell order is unchanged');
    });
  };
  async function checkReview(photo, cells, mirrors = false) {
    run.showPhoto(photo, { keepCamera: true });
    assertBands(canvas, cells, mirrors);
    for (const type of ['image/png', 'image/jpeg']) {
      const file = await studio.getBlob({ type, maxBytes: type === 'image/jpeg' ? 300_000 : 25_000_000 });
      const decoded = await native.loadImage(Buffer.from(await file.arrayBuffer()));
      const result = native.createCanvas(decoded.width, decoded.height);
      result.getContext('2d').drawImage(decoded, 0, 0);
      assertBands(result, cells, mirrors);
      assertBands(canvas, cells, mirrors);
    }
  }
  const cells = [0, 50, 100, 150], frames = [], mirrors = [];
  for (const [index, green] of cells.entries()) {
    state.facing = index % 2 ? 'environment' : 'user';
    const source = video.getContext('2d');
    source.fillStyle = 'rgb(255,' + green + ',0)'; source.fillRect(0, 0, 160, 240);
    source.fillStyle = 'rgb(0,' + green + ',255)'; source.fillRect(160, 0, 160, 240);
    video.hidden = false; cameraPixelPreview.start(); tick((index + 1) * 40);
    assertBands(live, [green], state.facing === 'user');
    const shot = run.squareSource(video);
    mirrors.push(state.facing === 'user');
    await checkReview(shot, [green], state.facing === 'user');
    frames.push(shot);
  }
  state.mode = 'booth';
  await checkReview(composePhotobooth(frames, { layout: 'grid' }), cells, mirrors);
});

nativeTest('inline PTB preset clicks change Safari preview and saved pixels for a real composed frame without opening Color', async t => {
  const old = Object.fromEntries(['document', 'requestAnimationFrame', 'cancelAnimationFrame'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const frames = new Map(); let nextFrame = 0;
  globalThis.document = { createElement: tag => { assert.equal(tag, 'canvas'); return safariCanvas(); } };
  globalThis.requestAnimationFrame = callback => { frames.set(++nextFrame, callback); return nextFrame; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  const canvas = safariCanvas(), state = { mode: 'booth', page: 'camera', filter: 'none', original: null, boothFrames: [] };
  const video = { dataset: {}, style: {} };
  const appSource = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  const filterFunctions = appSource.slice(appSource.indexOf('function syncCameraFilter('), appSource.indexOf('// BOOTH_RENDERING_BEGIN'));
  const selectPreset = appSource.match(/setPreset: preset => \{ state.filter = preset; studio.setPreset\(preset\); applyFilter\(\); \}/)?.[0]; assert.ok(selectPreset);
  const context = vm.createContext({ state, video, buildFilter, captureLight: { setFilter() {} } });
  vm.runInContext(filterFunctions, context);
  const studio = createStudio({ canvas, size: 512, onChange: settings => context.syncCameraFilter(settings) }); context.studio = studio;
  t.after(() => { studio.destroy(); for (const [key, descriptor] of Object.entries(old)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  const manifest = JSON.parse(await readFile(new URL('../public/photobooth-library.json', import.meta.url)));
  const frame = manifest.frames.find(item => item.windows?.length === 4 && item.imageUrl?.startsWith('/assets/optimized/'));
  assert.ok(frame);
  const image = await native.loadImage(new URL(`../public${frame.imageUrl}`, import.meta.url).pathname);
  const photos = ['#b4643c', '#329b73', '#467ab4', '#c5a050'].map(color => { const c = native.createCanvas(80, 80); c.getContext('2d').fillStyle = color; c.getContext('2d').fillRect(0, 0, 80, 80); return c; });
  const composed = composePhotoboothAsset(photos, { image, windows: frame.windows, size: 512, createCanvas: () => native.createCanvas(1, 1) });
  state.original = composed; studio.setSource(composed);
  const original = pixels(canvas).slice(), sourceBefore = pixels(composed).slice();
  const presetButtons = BOOTH_PRESETS.map(preset => ({ dataset: { boothPreset: preset.id }, attributes: {}, addEventListener(type, handler) { this[type] = handler; }, setAttribute(name, value) { this.attributes[name] = value; } }));
  const root = { querySelector: () => null, querySelectorAll: selector => selector === '[data-booth-preset]' ? presetButtons : [] };
  const options = vm.runInContext(`({${selectPreset}})`, context);
  mountBoothWorkspace({ root, state, studio, getShotCount: () => 4, ...options });
  const previews = new Set();
  for (const preset of BOOTH_PRESETS) {
    const button = presetButtons.find(button => button.dataset.boothPreset === preset.id); button.click();
    assert.equal(state.filter, preset.id); assert.equal(studio.getSettings().preset, preset.id);
    assert.equal(button.attributes['aria-pressed'], 'true');
    for (const callback of [...frames.values()]) { frames.clear(); callback(); }
    const preview = pixels(canvas).slice(); previews.add(Buffer.from(preview).toString('base64'));
    if (preset.id !== 'none') assert.notDeepEqual(preview, original, `${preset.id} visibly changes photo pixels`);
    const png = await studio.getBlob({ type: 'image/png', maxBytes: 25 * 1024 * 1024 });
    const decoded = await native.loadImage(Buffer.from(await png.arrayBuffer())); const saved = native.createCanvas(512, 512); saved.getContext('2d').drawImage(decoded, 0, 0);
    assert.deepEqual(pixels(saved), preview, `${preset.id} saves the displayed colors`);
  }
  assert.equal(previews.size, BOOTH_PRESETS.length);
  studio.setPreset('mono'); for (const callback of [...frames.values()]) { frames.clear(); callback(); }
  const window = frame.windows[0], x = Math.floor((window.x + window.width / 2) * 512), y = Math.floor((window.y + window.height / 2) * 512);
  const mono = canvas.getContext('2d').getImageData(x, y, 1, 1).data; assert.equal(mono[0], mono[1]); assert.equal(mono[1], mono[2]);
  const jpeg = await studio.getBlob(); const uploaded = await native.loadImage(Buffer.from(await jpeg.arrayBuffer()));
  assert.deepEqual([uploaded.width, uploaded.height], [1080, 1080]);
  studio.setPreset('none'); studio.render(); assert.deepEqual(pixels(canvas), original, 'normal restores source colors rather than compounding edits');
  assert.deepEqual(pixels(composed), sourceBefore, 'the real PNG composition stays untouched');
});
