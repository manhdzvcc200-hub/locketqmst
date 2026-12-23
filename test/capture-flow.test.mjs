import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const capture = source.slice(source.indexOf('async function capture()'), source.indexOf('function setProcessing('));
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function harness(mode) {
  const nodes = new Map(), photos = [], messages = [], frames = [{}, {}, {}, {}];
  let finishFlash, pixels = 0;
  const countdowns = [];
  const state = { session: { authenticated: true, csrfToken: 'first' }, stream: {}, page: 'camera', processing: false,
    mode: mode === 'retake' ? 'booth' : mode, boothRetakeIndex: mode === 'retake' ? 1 : null,
    boothFrames: frames, boothDelay: 3, boothInterval: 2, facing: 'user' };
  const context = vm.createContext({ state, cameraRequestVersion: 1, video: {},
    requireAuthenticatedCapture: () => true, cameraZoom: { ready: async () => {} }, setProcessing() {},
    $: selector => { if (!nodes.has(selector)) nodes.set(selector, {}); return nodes.get(selector); },
    countdown: async (...args) => { countdowns.push(args); }, captureLight: { flash: () => new Promise(resolve => { finishFlash = resolve; }), clearCountdown() {} },
    squareSource: () => { pixels++; return {}; }, composeCurrentPhotobooth: () => ({}), boothShotCount: () => 4,
    showPhoto: photo => photos.push(photo), renderBoothReview() {}, studioMessage: text => messages.push(text), message: error => error.message });
  vm.runInContext(`${capture}\nthis.capture = capture;`, context);
  return { state, frames, photos, messages, run: context.capture, finish: () => finishFlash(), pixels: () => pixels, countdowns, nodes };
}

test('cancel during the shutter flash never reveals or commits a photo or final booth frame', async () => {
  for (const mode of ['photo', 'booth', 'retake']) {
    const h = harness(mode), pending = h.run(); await tick();
    assert.equal(h.pixels(), 1);
    h.state.captureCancelled = true; h.finish(); await pending;
    assert.equal(h.photos.length, 0, mode);
    if (mode !== 'photo') assert.equal(h.state.boothFrames, h.frames);
    assert.match(h.messages.at(-1), /huỷ hẹn giờ/);
    assert.equal(h.state.processing, false);
  }
});

test('a stale capture cannot show private pixels or feedback in a new session', async () => {
  const h = harness('photo'), pending = h.run(); await tick();
  h.state.session = { authenticated: true, csrfToken: 'second' };
  h.finish(); await pending;
  assert.equal(h.photos.length, 0); assert.equal(h.messages.length, 0);
});

test('photo pixels are captured at the shutter and revealed after the flash completes', async () => {
  const h = harness('photo'), pending = h.run(); await tick();
  assert.equal(h.pixels(), 1); assert.equal(h.photos.length, 0);
  h.finish(); await pending;
  assert.equal(h.photos.length, 1); assert.equal(h.state.processing, false);
});


test('Photo captures immediately without a countdown or cancel overlay; Photobooth retains its chosen timer', async () => {
  const photo = harness('photo'), pending = photo.run(); await tick();
  assert.equal(photo.pixels(), 1);
  assert.equal(photo.countdowns.length, 0);
  assert.equal(photo.nodes.get('#cancel-booth-capture').hidden, true);
  photo.finish(); await pending;
  const booth = harness('retake'), retaking = booth.run(); await tick();
  assert.deepEqual(booth.countdowns, [[3, 2, 4]]);
  assert.equal(booth.nodes.get('#cancel-booth-capture').hidden, false);
  booth.finish(); await retaking;
});

test('camera keeps Photo and Photobooth modes and opens imported videos in a review dialog', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /data-(?:mode|page)="video"|id="page-video"/);
  assert.match(html, /id="recording-review-dialog"[^>]*aria-labelledby="recording-review-heading"/);
  assert.match(html, /id="publish-recorded-video"[^>]*disabled/);
  assert.doesNotMatch(source, /cameraRecorder|mountCameraRecorder|giữ để quay/);
  assert.match(source, /\$\('#shutter'\)\.addEventListener\('click', \(\) => state\.stream \? capture\(\) : startCamera\(\)/);
  assert.match(source, /await importVideo\(files\[0\]\)/);
});
