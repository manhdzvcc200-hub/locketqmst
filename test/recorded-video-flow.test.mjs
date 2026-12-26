import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { composeLiveCaption } from '../public/daily-features.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const flow = source.split('// RECORDED_VIDEO_BEGIN')[1]?.split('// RECORDED_VIDEO_END')[0];
assert.ok(flow);
const start = '/api/video/start', publish = '/api/video/publish';
const target = { assetId: '1234567890abcdef1234', videoUploadUrl: 'https://storage.googleapis.com/video', thumbnailUploadUrl: 'https://storage.googleapis.com/cover' };
const confirmed = { published: true, id: 'confirmed', videoUrl: 'https://locket/video.mp4', imageUrl: 'https://locket/thumb.jpg' };
const clip = new File(['local-video'], 'sample.mov', { type: 'video/quicktime' });
const draft = {
  blob: new Blob([new Uint8Array(5 * 1024 * 1024)], { type: 'video/mp4' }),
  thumbnail: new Blob(['jpeg'], { type: 'image/jpeg' }),
  duration: 30, width: 1080, height: 1080, contentType: 'video/mp4',
};
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness({ begin, finish, upload, restore, loadFile } = {}) {
  const nodes = new Map(), calls = { requests: [], uploads: [], files: [], inserts: [], notices: [], refresh: 0 };
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { open: false, value: '', disabled: false, textContent: '', attributes: {},
      classList: { toggle() {}, remove() {}, add() {} },
      showModal() { this.open = true; }, close() { this.open = false; }, focus() {},
      querySelector: () => node('review-close'), setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
    });
    return nodes.get(selector);
  };
  let prepared = draft;
  const state = { session: { authenticated: true, csrfToken: 'session-one', user: { id: 'owner' } }, page: 'camera', processing: false,
    status: { capabilities: { video: true } }, friendsLoaded: true, friendsError: '', recipientMode: 'custom', selectedRecipients: new Set(['friend']) };
  const context = vm.createContext({
    currentMembershipTier: () => state.tier, dailyFeatures: { composeCaption: value => String(value || '').trim() }, state, AbortController, Blob, File,
    recordingReviewVersion: 0, videoPublishBusy: false, videoUploadController: undefined,
    $: node, videoStudio: {
      getPrepared: () => prepared,
      reset() { prepared = null; },
      async loadFile(file) {
        calls.files.push(file);
        if (loadFile) return loadFile(file);
        prepared = draft;
        return true;
      },
    },
    setProcessing() {}, updateRecipients() {},
    loadFriends: async () => { state.friendsLoaded = true; },
    openLogin() { calls.notices.push('login'); }, notify: (...args) => calls.notices.push(args),
    studioMessage() {}, message: error => error.message, safeUrl: value => value || '',
    insertPublishedMoment: (...args) => calls.inserts.push(args), loadFeed: async () => {}, streak: { refresh() { calls.refresh++; } },
    verifySessionAfterUnauthorized: async () => restore ? restore(state) : state.session,
    uploadVideoFiles: async (destination, files, options) => {
      calls.uploads.push({ destination, files, options });
      options.onProgress(25);
      if (upload) await upload(options);
      options.onProgress(100);
    },
    api: async (path, body) => {
      calls.requests.push({ path, body: JSON.parse(JSON.stringify(body)) });
      if (path === start) return begin ? begin(body) : target;
      if (path === publish) return finish ? finish(body) : confirmed;
      throw new Error('Unexpected endpoint: ' + path);
    },
  });
  vm.runInContext(`${flow}\nthis.actions = { importVideo, resetRecordedVideo, publishRecordedVideo, updateVideoPublish };`, context);
  node('#recording-review-dialog').open = true;
  node('#recorded-video-caption').value = 'Hello';
  return { ...context.actions, context, state, node, calls, getPrepared: () => prepared };
}

test('import opens a local preview and does not upload until explicitly published', async () => {
  const h = harness();
  h.node('#recording-review-dialog').open = false;
  await h.importVideo(clip);
  assert.equal(h.node('#recording-review-dialog').open, true);
  assert.deepEqual(h.calls.files, [clip]);
  assert.equal(h.calls.requests.length, 0);
  assert.equal(h.calls.uploads.length, 0);
  assert.equal(h.node('#publish-recorded-video').disabled, false);
});

test('reset drops a local draft and a signed-out user cannot open another one', async () => {
  const h = harness();
  h.resetRecordedVideo();
  assert.equal(h.getPrepared(), null);
  assert.equal(h.node('#recording-review-dialog').open, false);
  h.state.session = { authenticated: false, csrfToken: 'guest' };
  await h.importVideo(clip);
  assert.equal(h.calls.files.length, 0);
  assert.equal(h.calls.requests.length, 0);
});

test('a session change while a file loads cannot restore the old review status', async () => {
  const gate = deferred(), h = harness({ loadFile: () => gate.promise });
  const opening = h.importVideo(clip);
  await tick();
  assert.equal(h.calls.files.length, 1);
  h.state.session = { authenticated: false, csrfToken: 'guest' }; h.resetRecordedVideo();
  gate.resolve(true); await opening;
  assert.equal(h.node('#recording-review-dialog').open, false);
  assert.equal(h.node('#recorded-video-status').textContent, '');
});

test('publishing sends only metadata, awaits both direct uploads and confirms the same asset once', async () => {
  const files = deferred(), confirmation = deferred();
  const h = harness({
    restore: state => (state.session = { ...state.session, csrfToken: 'session-fresh' }),
    upload: () => files.promise, finish: () => confirmation.promise,
  });
  const first = h.publishRecordedVideo(); await tick();
  await h.publishRecordedVideo();
  const metadata = { videoBytes: draft.blob.size, thumbnailBytes: draft.thumbnail.size, duration: 30, caption: 'Hello', recipients: ['friend'] };
  assert.deepEqual(h.calls.requests, [{ path: start, body: metadata }]);
  assert.equal(h.calls.uploads.length, 1);
  const { destination, files: actual, options } = h.calls.uploads[0];
  assert.equal(destination.assetId, target.assetId);
  assert.equal(destination.videoUploadUrl, target.videoUploadUrl);
  assert.equal(destination.thumbnailUploadUrl, target.thumbnailUploadUrl);
  assert.equal(actual.blob, draft.blob); assert.equal(actual.thumbnail, draft.thumbnail);
  assert.equal(options.signal.aborted, false);
  assert.equal(h.node('#video-studio-root').inert, true);
  files.resolve(); await tick();
  assert.deepEqual(h.calls.requests, [{ path: start, body: metadata }, { path: publish, body: { ...metadata, assetId: target.assetId } }]);
  assert.equal(h.calls.inserts.length, 0);
  confirmation.resolve(confirmed); await first;
  assert.equal(h.calls.inserts.length, 1);
  assert.equal(h.calls.inserts[0][1].videoUrl, confirmed.videoUrl);
  assert.equal(h.getPrepared(), null);
  assert.equal(h.node('#recording-review-dialog').open, false);
  assert.equal(h.state.processing, false);
  assert.equal(h.node('#video-studio-root').inert, false);
  assert.equal(h.calls.refresh, 1);
});

test('video recipient counts outside 1 to 100 are shown and blocked without truncating or uploading', async () => {
  for (const count of [0, 101, 150]) {
    const h = harness(); h.state.selectedRecipients = new Set(Array.from({ length: count }, (_, i) => `friend-${i}`));
    h.updateVideoPublish();
    assert.equal(h.node('#publish-recorded-video').disabled, true);
    if (count > 100) assert.match(h.node('#recorded-video-limit').textContent, /tối đa 100/);
    await h.publishRecordedVideo();
    assert.equal(h.calls.requests.length, 0); assert.equal(h.calls.uploads.length, 0);
    assert.equal(h.state.selectedRecipients.size, count);
    assert.match(h.node('#recorded-video-status').textContent, /1 đến 100/);
  }
});

test('failure at start or during a direct upload preserves the draft and never invokes publish', async () => {
  for (const stage of ['begin','upload']) {
    const h = harness({ [stage]: async () => { throw new Error('Lỗi khi tải tệp'); } });
    await h.publishRecordedVideo();
    assert.deepEqual(h.calls.requests.map(call => call.path), [start]);
    assert.equal(h.calls.uploads.length, stage === 'upload' ? 1 : 0);
    assert.equal(h.getPrepared(), draft); assert.equal(h.state.processing, false);
    assert.match(h.node('#recorded-video-status').textContent, /Lỗi khi tải tệp/);
    assert.doesNotMatch(h.node('#recorded-video-status').textContent, /kiểm tra Locket trước khi gửi lại/i);
  }
});

test('an uncertain or rejected publish never retries the write or clears the editable draft', async () => {
  for (const failure of [new Error('Không kết nối được với máy chủ.'), Object.assign(new Error('Expired token'), { status: 401 }), null]) {
    const h = harness({ finish: async () => { if (failure) throw failure; return { published: true }; } });
    await h.publishRecordedVideo();
    assert.deepEqual(h.calls.requests.map(call => call.path), [start, publish]);
    assert.equal(h.calls.uploads.length, 1);
    assert.notEqual(h.getPrepared(), null);
    assert.equal(h.calls.inserts.length, 0); assert.equal(h.state.processing, false);
    assert.ok(h.node('#recorded-video-status').textContent);
    if (!failure?.status) assert.match(h.node('#recorded-video-status').textContent, /kiểm tra Locket trước khi gửi lại/i);
  }
});

test('restoring another owner or clearing the review during preparation prevents uploading the old draft', async () => {
  for (const scenario of ['other-owner', 'discard']) {
    const h = harness({ restore: state => {
      if (scenario === 'other-owner') state.session = { ...state.session, user: { id: 'another-owner' } };
      else h.resetRecordedVideo();
      return state.session;
    } });
    await h.publishRecordedVideo();
    assert.equal(h.calls.requests.length, 0); assert.equal(h.calls.uploads.length, 0);
    assert.equal(h.state.processing, false);
  }
});

test('reset aborts an in-flight upload and prevents late upload callbacks from publishing', async () => {
  const gate = deferred(), h = harness({ upload: () => gate.promise });
  const pending = h.publishRecordedVideo(); await tick();
  assert.equal(h.calls.uploads.length, 1);
  h.resetRecordedVideo();
  assert.equal(h.calls.uploads[0].options.signal.aborted, true);
  gate.resolve(); await pending;
  assert.deepEqual(h.calls.requests.map(call => call.path), [start]);
  assert.equal(h.calls.inserts.length, 0); assert.equal(h.node('#recorded-video-status').textContent, '');
});

test('a late confirmed video response cannot insert media into a different account', async () => {
  const confirmation = deferred(), h = harness({ finish: () => confirmation.promise });
  const pending = h.publishRecordedVideo(); await tick();
  assert.deepEqual(h.calls.requests.map(call => call.path), [start, publish]);
  h.state.session = { authenticated: true, csrfToken: 'new-account', user: { id: 'new-owner' } }; h.resetRecordedVideo();
  confirmation.resolve(confirmed); await pending;
  assert.equal(h.calls.inserts.length, 0); assert.equal(h.calls.notices.length, 0);
});

test('an imported video keeps the complete music widget in both metadata requests and the feed', async () => {
  const h = harness();
  const suffix = 'Đang phát 🎵 Đêm muộn https://www.youtube.com/watch?v=abcDEF12345';
  h.node('#recorded-video-caption').value = 'Hôm nay '.repeat(40);
  h.context.dailyFeatures.composeCaption = value => composeLiveCaption(value, suffix);
  await h.publishRecordedVideo();
  assert.equal(h.calls.requests.length, 2);
  const caption = h.calls.requests[0].body.caption;
  assert.equal(caption.length, 200); assert.ok(caption.endsWith(suffix));
  assert.equal(h.calls.requests[1].body.caption, caption);
  assert.equal(h.calls.inserts[0][1].caption, caption);
});

test('Live and Recap open the matching local review only and never send automatically', async () => {
  const h = harness(), { state } = h.context;
  state.mode = 'booth';
  await h.importVideo(clip);
  assert.equal(h.calls.files.length, 0);
  await h.importVideo(clip, 'live');
  assert.equal(h.node('#recording-review-source').textContent, 'PHOTOBOOTH LIVE');
  state.page = 'profile';
  await h.importVideo(clip, 'live');
  await h.importVideo(clip, 'recap');
  assert.equal(h.calls.files.length, 1);
  state.tier = 'gold';
  await h.importVideo(clip, 'recap');
  assert.equal(h.node('#recording-review-source').textContent, 'QMST RECAP');
  assert.equal(h.calls.files.length, 2);
  assert.deepEqual(h.calls.requests, []);
  assert.deepEqual(h.calls.uploads, []);
});
