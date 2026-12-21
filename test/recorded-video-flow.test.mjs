import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { composeLiveCaption } from '../public/daily-features.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const flow = source.split('// RECORDED_VIDEO_BEGIN')[1]?.split('// RECORDED_VIDEO_END')[0];
assert.ok(flow);
const tick = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function harness({ write, restore, loadRecording } = {}) {
  const nodes = new Map(), calls = { writes: [], recordings: [], inserts: [], notices: [], resets: 0, friendReads: 0, refresh: 0 };
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, { open: false, value: '', disabled: false, textContent: '', attributes: {},
      classList: { toggle() {}, remove() {}, add() {} },
      showModal() { this.open = true; }, close() { this.open = false; }, focus() {},
      querySelector: () => node('review-close'), setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; },
    });
    return nodes.get(selector);
  };
  let prepared = { blob: 'video-bytes', thumbnail: 'jpeg-bytes', duration: 3 };
  const state = { session: { authenticated: true, csrfToken: 'session-one', user: { id: 'owner' } }, page: 'camera', processing: false,
    status: { capabilities: { video: true } }, friendsLoaded: true, friendsError: '', recipientMode: 'custom', selectedRecipients: new Set(['friend']) };
  const context = vm.createContext({ dailyFeatures: { composeCaption: value => String(value || '').trim(), refresh() {} }, state, TextEncoder, recordingReviewVersion: 0, recordingSessionToken: 'session-one', videoPublishBusy: false, recordingBusy: false,
    $: node, videoStudio: { getPrepared: () => prepared, reset() { prepared = null; calls.resets++; },
      async loadRecording(...args) { calls.recordings.push(args); return loadRecording ? loadRecording(...args) : true; } },
    cameraRecorder: { reset() { calls.resets++; } },
    setProcessing() {}, updateRecipients() {},
    loadFriends: async () => { calls.friendReads++; state.friendsLoaded = true; },
    openLogin() { calls.notices.push('login'); }, notify: (...args) => calls.notices.push(args), studioMessage() {}, message: error => error.message,
    blobDataUrl: async value => `data:${value}`, safeUrl: value => value || '',
    insertPublishedMoment: (...args) => calls.inserts.push(args), loadFeed: async () => {}, streak: { refresh() { calls.refresh++; } },
    verifySessionAfterUnauthorized: async () => restore ? restore(state) : state.session,
    api: async (path, body) => { calls.writes.push({ path, body }); return write ? write(path, body) : { published: true, id: 'confirmed', videoUrl: 'https://locket/video.mp4', imageUrl: 'https://locket/thumb.jpg' }; },
  });
  vm.runInContext(`${flow}\nthis.actions = { handleCameraRecording, resetRecordedVideo, publishRecordedVideo, updateVideoPublish };`, context);
  node('#recording-review-dialog').open = true;
  node('#recorded-video-caption').value = 'Hello';
  return { ...context.actions, context, state, node, calls, getPrepared: () => prepared };
}

test('a completed hold opens a local review with the measured duration and never sends video automatically', async () => {
  const h = harness();
  h.node('#recording-review-dialog').open = false;
  await h.handleCameraRecording({ blob: 'local-recording', filename: 'camera.webm', duration: 4.2 });
  assert.equal(h.node('#recording-review-dialog').open, true);
  assert.deepEqual(h.calls.recordings, [['local-recording', 'camera.webm', 4.2]]);
  assert.equal(h.calls.writes.length, 0);
  assert.match(h.node('#recorded-video-status').textContent, /Chỉ gửi khi/);
});

test('recording reset discards the local draft and a late recording from a cleared session cannot reopen review', async () => {
  const h = harness();
  h.resetRecordedVideo();
  assert.equal(h.getPrepared(), null);
  assert.equal(h.node('#recording-review-dialog').open, false);
  await h.handleCameraRecording({ blob: 'late-recording', filename: 'late.mp4', duration: 1 });
  assert.equal(h.calls.recordings.length, 0);
  assert.equal(h.calls.writes.length, 0);
});

test('session change while a recording loads cannot restore the old review status', async () => {
  let finishLoad;
  const h = harness({ loadRecording: () => new Promise(resolve => { finishLoad = resolve; }) });
  const opening = h.handleCameraRecording({ blob: 'recording', filename: 'camera.mp4', duration: 2 });
  h.state.session = { authenticated: false, csrfToken: 'guest' }; h.resetRecordedVideo();
  finishLoad(true); await opening;
  assert.equal(h.node('#recording-review-dialog').open, false);
  assert.equal(h.node('#recorded-video-status').textContent, '');
});

test('explicit video publication refreshes the same owner session, sends once and inserts the confirmed video', async () => {
  let finishWrite;
  const h = harness({
    restore: state => (state.session = { ...state.session, csrfToken: 'session-fresh' }),
    write: () => new Promise(resolve => { finishWrite = resolve; }),
  });
  const first = h.publishRecordedVideo(); await tick();
  await h.publishRecordedVideo();
  assert.equal(h.calls.writes.length, 1);
  assert.equal(h.node('#video-studio-root').inert, true);
  const request = h.calls.writes[0];
  assert.equal(request.path, '/api/publish-video');
  assert.deepEqual(JSON.parse(JSON.stringify(request.body)), { video: 'data:video-bytes', thumbnail: 'data:jpeg-bytes', duration: 3, caption: 'Hello', recipients: ['friend'] });
  finishWrite({ published: true, id: 'real-id', videoUrl: 'https://locket/video.mp4', imageUrl: 'https://locket/thumb.jpg' });
  await first;
  assert.equal(h.calls.inserts.length, 1);
  assert.equal(h.calls.inserts[0][1].videoUrl, 'https://locket/video.mp4');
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
    assert.equal(h.calls.writes.length, 0);
    assert.equal(h.state.selectedRecipients.size, count);
    assert.match(h.node('#recorded-video-status').textContent, /1 đến 100/);
  }
});

test('an uncertain or rejected video response never retries the write or clears the editable draft', async () => {
  for (const failure of [new Error('Không kết nối được với máy chủ. Hãy thử lại.'), Object.assign(new Error('Expired token'), { status: 401 }), null]) {
    const h = harness({ write: async () => { if (failure) throw failure; return { published: true }; } });
    await h.publishRecordedVideo();
    assert.equal(h.calls.writes.length, 1);
    assert.notEqual(h.getPrepared(), null);
    assert.equal(h.calls.inserts.length, 0);
    assert.equal(h.state.processing, false);
    assert.ok(h.node('#recorded-video-status').textContent);
    if (!failure?.status) assert.match(h.node('#recorded-video-status').textContent, /kiểm tra Locket trước khi gửi lại/);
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
    assert.equal(h.calls.writes.length, 0);
    assert.equal(h.state.processing, false);
  }
});

test('a late confirmed video response cannot insert media into a different account', async () => {
  let finishWrite;
  const h = harness({ write: () => new Promise(resolve => { finishWrite = resolve; }) });
  const pending = h.publishRecordedVideo(); await tick();
  h.state.session = { authenticated: true, csrfToken: 'new-account', user: { id: 'new-owner' } }; h.resetRecordedVideo();
  finishWrite({ published: true, id: 'old-post', videoUrl: 'https://locket/private.mp4' }); await pending;
  assert.equal(h.calls.inserts.length, 0);
  assert.equal(h.calls.notices.length, 0);
});


test('recorded video sends the selected live widget intact in its native caption', async () => {
  const h = harness();
  const suffix = 'Đang phát 🎵 Đêm muộn https://www.youtube.com/watch?v=abcDEF12345';
  h.node('#recorded-video-caption').value = 'Hôm nay '.repeat(40);
  h.context.dailyFeatures.composeCaption = value => composeLiveCaption(value, suffix);
  await h.publishRecordedVideo();
  assert.equal(h.calls.writes.length, 1);
  assert.equal(h.calls.writes[0].body.caption.length, 200);
  assert.ok(h.calls.writes[0].body.caption.endsWith(suffix));
  assert.equal(h.calls.inserts[0][1].caption, h.calls.writes[0].body.caption);
});
