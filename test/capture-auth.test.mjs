import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const camera = source.slice(source.indexOf('let cameraRequestVersion = 0;'), source.indexOf('function squareSource('));
const photo = source.slice(source.indexOf('function showPhoto('), source.indexOf('function wait('));
const picker = source.slice(source.indexOf('function openImagePicker()'), source.indexOf("$('#switch-camera').addEventListener"));
const clear = source.slice(source.indexOf('function clearPrivateAccountData()'), source.indexOf('async function api('));
const reset = source.slice(source.indexOf('function resetCameraAfterPublish()'), source.indexOf('function navigate('));
assert.ok(camera && photo && picker && clear && reset);

function harness({ authenticated = false, getUserMedia, enumerateDevices, importError = false } = {}) {
  const nodes = new Map(), notices = [];
  const calls = { login: 0, camera: 0, imports: 0, videos: 0, draftsCleared: 0 };
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { hidden: false, disabled: false, value: '', clicks: 0, listeners: {},
      click() { this.clicks++; this.listeners.click?.(); }, setAttribute(key, value) { this[key] = value; }, addEventListener(type, listener) { this.listeners[type] = listener; },
      width: 120, height: 80, getContext() { return { clearRect: (...args) => { this.cleared = args; } }; },
      close() {}, replaceChildren(...children) { this.children = children; }, classList: { toggle() {} } });
    return nodes.get(selector);
  };
  const state = { session: { authenticated, csrfToken: 'first-session' }, stream: null, processing: false, original: null, mode: 'photo',
    page: 'camera', facing: 'environment', cameraOpening: false, boothRetakeIndex: null, selectedRecipients: new Set(), friends: [], moments: [] };
  const video = { hidden: true, srcObject: null, style: {}, play: async () => {}, classList: { toggle() {}, remove() {} } };
  const reviewSources = [];
  const context = vm.createContext({ state, video, canvas: {}, gallery: { reset() {} }, clips: { reset() {} }, resetRecordedVideo() {}, document: { body: { dataset: {} } },
    cameraPreviewCanvas: node('#camera-preview-canvas'), $$: () => [], clearTimeout, boothLabelPreviewTimer: undefined,
    boothSelectionRevision: 0, boothPicker: null, renderBoothReview() {}, renderBoothThemes() {},
    navigator: { mediaDevices: { enumerateDevices, async getUserMedia(...args) { calls.camera++; return getUserMedia(...args); } } },
    captureLight: { clearCountdown() {} }, cameraZoom: { detach() {}, attach: async () => {}, refresh() {} },
    cameraPixelPreview: { start() {}, stop() {} },
    $: node, studioMessage: text => notices.push(text), openLogin: () => { calls.login++; },
    studio: { clearSource() { calls.draftsCleared++; }, setSource(image) { reviewSources.push(image); }, setPreset() {}, setText() {} }, closeDecoration() {}, applyFilter() {}, updatePublish() {},
    boothShotCount: () => 4, importVideo: async () => { calls.videos++; }, importImage: async () => { calls.imports++; if (importError) throw new Error('invalid image'); }, importBoothPhotos: async () => { calls.imports++; if (importError) throw new Error('invalid image'); },
    updateBoothThemeStatus() {}, badges: { reset() {} }, streak: { reset() {} }, social: { reset() {} }, account: { reset() {} },
    membership: { refresh() {} }, dailyFeatures: { reset() {} }, sharing: { reset() {} },
    feedCards: new Map(), loadedFeedPages: new Set(), deletedMomentIds: new Set(), element: () => ({}), Option: class {},
  });
  vm.runInContext(`let feedController, feedRequestId = 0, friendsRequestId = 0, boothPendingFiles = [];\n${camera}\n${photo}\n${picker}\n${clear}\nthis.actions = { startCamera, toggleCamera, stopCamera, showPhoto, clearPrivateAccountData };`, context);
  vm.runInContext(reset, context);
  return { context, state, video, canvas: context.canvas, nodes, node, calls, notices, reviewSources, ...context.actions };
}

test('guests open sign-in instead of camera permission or the image picker', async () => {
  const h = harness({ getUserMedia() { throw new Error('Guest camera access is forbidden.'); } });
  assert.equal(await h.startCamera(), false);
  h.node('#choose-image').listeners.click(); h.node('#choose-image-empty').listeners.click(); h.node('#import-booth-photos').listeners.click();
  assert.equal(h.calls.camera, 0);
  assert.equal(h.node('#image-input').clicks, 0);
  assert.equal(h.calls.login, 4);
  assert.ok(h.notices.every(text => text.includes('Đăng nhập')));
});

test('file selection arriving after logout never imports an image', () => {
  const h = harness({ authenticated: true });
  h.node('#choose-image').listeners.click();
  assert.equal(h.node('#image-input').clicks, 1);
  h.state.session.authenticated = false;
  const input = { files: [{}], value: 'selected.jpg' };
  h.node('#image-input').listeners.change({ target: input });
  assert.equal(h.calls.imports, 0);
  assert.equal(input.value, '');
  assert.equal(h.calls.login, 1);
});

test('picker results belong only to the session that opened them', async () => {
  for (const mode of ['photo', 'booth']) {
    const h = harness({ authenticated: true }); h.state.mode = mode;
    const input = h.node('#image-input');
    h.node('#choose-image').click();
    h.state.session = { authenticated: true, csrfToken: 'second-session' };
    input.files = [{ name: 'first.jpg' }]; input.value = 'first.jpg';
    await input.listeners.change({ target: input });
    assert.equal(h.calls.imports, 0);
    assert.equal(input.value, '');
    h.node('#choose-image').click();
    input.files = [{ name: 'second.jpg' }];
    await input.listeners.change({ target: input });
    assert.equal(h.calls.imports, 1);
  }
});

test('account cleanup clears private fields and hidden canvases even before the first shot', () => {
  for (const authenticated of [false, true]) {
    const h = harness({ authenticated: true });
    const fields = ['#caption', '#booth-label', '#login-email', '#login-password', '#feed-search', '#image-input', '#booth-slot-input'];
    for (const id of fields) h.node(id).value = 'old';
    h.node('#login-password').type = 'text';
    h.node('#feed-content').children = [{}];
    h.state.session = { authenticated, csrfToken: 'second-session' };
    h.clearPrivateAccountData();
    for (const id of fields) assert.equal(h.node(id).value, '', id);
    assert.equal(h.node('#login-password').type, 'password');
    assert.equal(h.node('#toggle-password')['aria-label'], 'Hiện mật khẩu');
    assert.equal(h.node('#feed-content').children.length, 0);
    for (const id of ['#camera-preview-canvas', '#decoration-preview']) {
      assert.equal(h.node(id).hidden, true);
      assert.deepEqual(h.node(id).cleared, [0, 0, 120, 80]);
    }
    assert.equal(h.state.session.csrfToken, 'second-session');
    assert.equal(h.state.session.authenticated, authenticated);
  }
});

test('Android gallery input accepts any image without forced capture and the same file can be selected twice', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const inputTag = html.match(/<input[^>]+id="image-input"[^>]*>/)?.[0];
  assert.match(inputTag, /accept="image\/\*,video\/\*"/); assert.doesNotMatch(inputTag, /\bcapture\b/);
  const h = harness({ authenticated: true });
  const input = { files: [new Blob(['android image'], { type: '' })], value: 'content://same-image' };
  for (let i = 0; i < 2; i++) {
    h.node('#choose-image').click();
    input.value = 'content://same-image';
    await h.node('#image-input').listeners.change({ target: input });
    assert.equal(input.value, '');
  }
  assert.equal(h.calls.imports, 2);
});

test('the library opens video in photo mode and keeps Photobooth image-only', async () => {
  const h = harness({ authenticated: true });
  const picker = h.node('#image-input');
  h.node('#choose-image').listeners.click();
  assert.equal(picker.accept, 'image/*,video/*');
  assert.equal(picker.multiple, false);
  for (const file of [{ type: 'video/mp4' }, { name: 'Camera.MOV', type: '' }]) {
    h.node('#choose-image').click();
    const target = { files: [file], value: 'clip' };
    await picker.listeners.change({ target });
    assert.equal(target.value, '');
  }
  assert.equal(h.calls.videos, 2);
  h.state.mode = 'booth'; h.node('#choose-image').listeners.click();
  assert.equal(picker.accept, 'image/*');
  assert.equal(picker.multiple, true);
  await picker.listeners.change({ target: { files: [{ type: 'video/webm' }] } });
  assert.equal(h.calls.videos, 2);
  assert.equal(h.calls.imports, 0);
  assert.match(h.notices.at(-1), /Photobooth chỉ nhận ảnh/);
});

test('picker resets even when photo or Photobooth processing fails', async () => {
  for (const mode of ['photo', 'booth']) {
    const h = harness({ authenticated: true, importError: true }); h.state.mode = mode;
    h.node('#choose-image').click();
    const input = { files: [{}], value: 'same-image' };
    await assert.rejects(h.node('#image-input').listeners.change({ target: input }), /invalid image/);
    assert.equal(input.value, '');
  }
});

test('account changes discard partial strips and completed drafts before Photobooth Live can reuse them', () => {
  for (const draft of [{ boothFrames: [{}] }, { original: {} }]) {
    const h = harness({ authenticated: true });
    Object.assign(h.state, draft);
    h.state.session.authenticated = false;
    h.clearPrivateAccountData();
    assert.equal(h.calls.draftsCleared, 1);
  }
});

test('clearing a session stops an active camera and resets the live preview', async () => {
  let stops = 0;
  const stream = { getTracks: () => [{ stop() { stops++; } }] };
  const h = harness({ authenticated: true, getUserMedia: async () => stream });
  assert.equal(await h.startCamera(), true);
  assert.equal(h.state.stream, stream);
  h.state.session.authenticated = false; h.clearPrivateAccountData();
  assert.equal(stops, 1);
  assert.equal(h.state.stream, null); assert.equal(h.video.srcObject, null);
  assert.equal(h.video.hidden, true); assert.equal(h.node('#viewfinder-empty').hidden, false);
  assert.equal(h.state.captureCancelled, true);
});

test('taking a photo keeps the camera session warm; retaking restores preview without another permission prompt', async () => {
  let stops = 0;
  const track = { readyState: 'live', stop() { stops++; } };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const h = harness({ authenticated: true, getUserMedia: async () => stream });
  assert.equal(await h.startCamera(), true);
  h.showPhoto({ width: 10, height: 10 }, { keepCamera: true });
  assert.equal(h.reviewSources[0], h.state.original);
  assert.equal(h.state.stream, stream);
  assert.equal(stops, 0);
  assert.equal(h.video.hidden, true);
  assert.equal(h.node('#viewfinder-empty').hidden, true);
  assert.equal(h.node('#retake').hidden, false);
  assert.equal(await h.startCamera(), true);
  assert.equal(h.calls.camera, 1);
  assert.equal(h.video.hidden, false);
  assert.equal(h.node('#viewfinder-empty').hidden, true);
  assert.equal(h.node('#retake').hidden, true);
  assert.equal(h.node('#shutter').disabled, false);
  assert.equal(h.reviewSources.length, 1);
  assert.equal(stops, 0);
});

test('imported photos release a previously active camera', async () => {
  let stops = 0;
  const stream = { getTracks: () => [{ stop() { stops++; } }], getVideoTracks: () => [{ readyState: 'live' }] };
  const h = harness({ authenticated: true, getUserMedia: async () => stream });
  assert.equal(await h.startCamera(), true);
  h.showPhoto({ width: 10, height: 10 });
  assert.equal(h.reviewSources[0], h.state.original);
  assert.equal(stops, 1);
  assert.equal(h.state.stream, null);
  assert.equal(h.video.srcObject, null);
  assert.equal(h.node('#viewfinder-empty').hidden, true);
});

test('front-camera photo review keeps the captured orientation and does not apply an automatic mirror', () => {
  const h = harness({ authenticated: true });
  h.state.facing = 'user';
  const photo = { width: 10, height: 10 }, gallery = { width: 20, height: 20 };
  h.showPhoto(photo, { keepCamera: true });
  assert.equal(h.reviewSources[0], photo);
  assert.equal(h.state.original, photo);
  h.showPhoto(gallery);
  assert.equal(h.reviewSources[1], gallery);
});

test('late camera permission after a cleared session stops its tracks without activating preview', async () => {
  let resolve, stops = 0;
  const h = harness({ authenticated: true, getUserMedia: () => new Promise(done => { resolve = done; }) });
  const opening = h.startCamera();
  h.state.session.authenticated = false; h.clearPrivateAccountData();
  resolve({ getTracks: () => [{ stop() { stops++; } }] });
  assert.equal(await opening, false);
  assert.equal(stops, 1); assert.equal(h.state.stream, null); assert.equal(h.video.srcObject, null);
});

function cameraStream(facing, events = []) {
  const track = { readyState: 'live', getSettings: () => ({ facingMode: facing }),
    stop() { events.push(`stop:${facing}`); this.readyState = 'ended'; } };
  return { getTracks: () => [track], getVideoTracks: () => [track] };
}

test('camera defaults to an environment preference and uses the actual fallback facing', async () => {
  const requested = [];
  const h = harness({ authenticated: true, getUserMedia: async constraints => {
    requested.push(constraints.video.facingMode); return cameraStream('user');
  } });
  assert.equal(await h.startCamera(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(requested)), [{ ideal: 'environment' }]);
  assert.equal(h.state.facing, 'user');
});

test('rear camera constraint failure retries a front preference and a sole desktop webcam is user-facing', async () => {
  const requested = [];
  const h = harness({ authenticated: true, enumerateDevices: async () => [{ kind: 'videoinput' }], getUserMedia: async constraints => {
    requested.push(constraints.video.facingMode);
    if (requested.length === 1) throw Object.assign(new Error('No rear camera'), { name: 'OverconstrainedError' });
    return cameraStream(undefined);
  } });
  assert.equal(await h.startCamera(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(requested)), [{ ideal: 'environment' }, { ideal: 'user' }]);
  assert.equal(h.state.facing, 'user');
});

test('flipping releases the previous hardware before opening the opposite camera in every capture mode', async () => {
  for (const mode of ['photo', 'booth']) {
    const events = [];
    const h = harness({ authenticated: true, getUserMedia: async constraints => {
      const facing = constraints.video.facingMode.exact || constraints.video.facingMode.ideal;
      events.push(`open:${facing}`); return cameraStream(facing, events);
    } });
    h.state.mode = mode;
    assert.equal(await h.startCamera(), true);
    assert.equal(await h.toggleCamera(), true);
    assert.deepEqual(events, ['open:environment', 'stop:environment', 'open:user']);
    assert.equal(h.state.facing, 'user');
    assert.equal(h.node('#switch-camera').disabled, false);
  }
});

test('rapid opens and flips serialize permission requests and never mutate facing during capture', async () => {
  let resolve;
  const h = harness({ authenticated: true, getUserMedia: () => new Promise(done => { resolve = done; }) });
  const first = h.startCamera();
  assert.equal(await h.startCamera(true), false);
  assert.equal(await h.toggleCamera(), false);
  assert.equal(h.calls.camera, 1);
  resolve(cameraStream('environment')); await first;
  h.state.processing = true;
  assert.equal(await h.toggleCamera(), false);
  assert.equal(h.state.facing, 'environment');
  assert.equal(h.calls.camera, 1);
});

test('flipping a rear-only device restores the existing facing instead of leaving its camera stopped', async () => {
  const events = [];
  const h = harness({ authenticated: true, getUserMedia: async constraints => {
    const facing = constraints.video.facingMode.exact || constraints.video.facingMode.ideal;
    events.push(`open:${facing}`);
    if (facing === 'user') throw Object.assign(new Error('No front camera'), { name: 'OverconstrainedError' });
    return cameraStream('environment', events);
  } });
  assert.equal(await h.startCamera(), true);
  assert.equal(await h.toggleCamera(), true);
  assert.equal(h.state.facing, 'environment');
  assert.deepEqual(events, ['open:environment', 'stop:environment', 'open:user', 'open:environment']);
  assert.equal(h.video.hidden, false);
  assert.equal(h.node('#switch-camera').disabled, false);
  assert.match(h.notices.at(-1), /chỉ mở được camera sau/);
});

test('unrecoverable flip failure exposes the camera-start controls instead of a dead live preview', async () => {
  let fail = false;
  const h = harness({ authenticated: true, getUserMedia: async () => {
    if (fail) throw Object.assign(new Error('Camera disconnected'), { name: 'NotReadableError' });
    return cameraStream('environment');
  } });
  assert.equal(await h.startCamera(), true); fail = true;
  assert.equal(await h.toggleCamera(), false);
  assert.equal(h.state.stream, null);
  assert.equal(h.state.cameraOpening, false);
  assert.equal(h.video.hidden, true);
  assert.equal(h.node('#viewfinder-empty').hidden, false);
  assert.equal(h.node('#start-camera').disabled, false);
});
