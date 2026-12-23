import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { composeLiveCaption } from '../public/daily-features.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const publishing = source.slice(source.indexOf('async function publish() {'), source.indexOf('async function openRecipients()'));
const insertion = source.slice(source.indexOf('function insertPublishedMoment('), source.indexOf('async function publish()'));
const helpers = source.split('// FEED_HELPERS_BEGIN')[1].split('// FEED_HELPERS_END')[0];
const picker = source.slice(source.indexOf('function syncMediaPicker()'), source.indexOf("$('#choose-image').addEventListener"));
const resetting = source.slice(source.indexOf('function resetCameraAfterPublish() {'), source.indexOf('function navigate('));
const errorMessage = source.slice(source.indexOf('function message('), source.indexOf('function notify('));
const transport = source.slice(source.indexOf('function apiWithUploadProgress('), source.indexOf('let publishProgressTimer;'));

function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function node() {
  return { hidden: false, value: '', style: {}, textContent: '', dataset: {}, attributes: {}, firstChild: { textContent: 'Đăng ngay' },
    classList: { remove() {}, toggle() {} }, setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute(key) { delete this.attributes[key]; }, close() {},
  };
}
function harness(post = async () => ({ published: true, id: 'moment-photo-1' })) {
  const nodes = new Map();
  const $ = selector => { if (!nodes.has(selector)) nodes.set(selector, node()); return nodes.get(selector); };
  const photo = { image: true };
  const state = { session: { authenticated: true, csrfToken: 'account-a', user: { id: 'self', name: 'Owner' } }, original: photo, processing: false,
    selectedRecipients: new Set(['friend-a']), recipientMode: 'custom', friendsLoaded: true,
    moments: [{ id: 'cached', userId: 'friend' }], publishedMoments: [], feedBuffer: [], feedLoaded: true, page: 'camera', feedScope: 'latest', feedPerson: '', boothFrames: [{}, {}, {}, {}], boothLayout: 'strip', boothTheme: 'gold', boothLabel: 'together', mode: 'booth', filter: 'film' };
  const events = { exports: [], progress: [], posts: [], toasts: [], feed: 0, streak: 0, ownPosts: [], renders: 0, settingsCleared: 0, errors: [], selected: [] };
  $('#caption').value = 'A day together';
  const context = vm.createContext({ dailyFeatures: { composeCaption: value => String(value || '').trim(), refresh() {} }, state, $, $$: () => [], video: node(), canvas: node(),
    boothSelectionRevision: 0, boothPendingFiles: [{ photo: true }], boothLabelPreviewTimer: undefined, selectedBoothAsset: {}, selectedBoothImage: {}, publishProgressTimer: undefined,
    boothPicker: { setSelected: value => events.selected.push(value) }, document: { body: { dataset: {} } },
    studio: { getNativeCaption: () => null, getBlob: async options => { events.exports.push(options); return photo; }, clearSource: () => events.settingsCleared++, setText: value => { $('#caption').value = value; } },
    setProcessing: active => { $('#publish-photo').disabled = active || !state.original; $('#publish-selected').disabled = active || !state.original; },
    setPublishProgress: (label, percent) => events.progress.push({ label, percent }),
    notify: (...args) => events.toasts.push(args), studioMessage: (message = '', error) => { $('#studio-message').textContent = message; if (error) events.errors.push(message); },
    blobDataUrl: async () => 'data:image/jpeg;base64,prepared', flushBoothPreview() {}, updateRecipients() {},
    apiWithUploadProgress: async (path, body, hooks) => { events.posts.push({ path, body, hooks }); return await post(hooks); },
    verifySessionAfterUnauthorized: async () => state.session,
    loadFeed: async () => { events.feed++; }, streak: { sync: () => events.streak++ },
    account: { addOwnMoment: moment => events.ownPosts.push(moment) }, renderFeed: () => events.renders++,
    stopCamera() {}, closeDecoration() {}, applyFilter() {}, renderBoothReview() {}, renderBoothThemes() {}, updateBoothThemeStatus() {}, updatePublish() {},
    setTimeout: () => 1, clearTimeout() {}, openLogin() {}, loadFriends() {}, openRecipients() {},
  });
  vm.runInContext(`${errorMessage}\n${helpers}\n${insertion}\n${picker}\n${resetting}\n${publishing}\nthis.publish = publish;`, context);
  return { context, state, $, events, photo };
}

test('confirmed publish blocks repeat submission, clears camera and updates feed without navigating', async () => {
  const pending = deferred();
  const h = harness(async hooks => {
    hooks.onProgress(.5); hooks.onUploadComplete(); hooks.onResponse(200);
    return await pending.promise;
  });
  const first = h.context.publish();
  await new Promise(resolve => setImmediate(resolve));
  await h.context.publish();
  assert.equal(h.events.posts.length, 1);
  assert.equal(h.$('#publish-photo').disabled, true);
  assert.equal(h.$('#publish-selected').disabled, true);
  assert.ok(h.events.progress.every(event => event.percent < 100));
  pending.resolve({ published: true, id: 'moment-photo-1' }); await first;
  assert.equal(h.state.original, null);
  assert.equal(h.$('#caption').value, '');
  assert.equal(h.state.mode, 'photo');
  assert.equal(h.$('#image-input').accept, 'image/*,video/*');
  assert.equal(h.$('#image-input').multiple, false);
  assert.equal(h.state.boothFrames.length, 0);
  assert.equal(h.state.boothLayout, 'grid');
  assert.equal(h.state.boothTheme, 'original');
  assert.equal(h.state.filter, 'none');
  assert.equal(h.events.settingsCleared, 1);
  assert.deepEqual(h.events.selected, ['']);
  assert.equal(h.$('#viewfinder-empty').hidden, false);
  assert.equal(h.context.canvas.hidden, true);
  assert.equal(h.state.page, 'camera');
  assert.equal(h.events.feed, 0);
  assert.equal(h.state.moments.length, 2); assert.equal(h.state.moments[1].id, 'cached');
  assert.equal(h.state.moments[0].imageUrl, 'data:image/jpeg;base64,prepared');
  assert.equal(h.events.ownPosts[0], h.state.moments[0]); assert.equal(h.events.renders, 1); assert.equal(h.events.streak, 1);
  assert.equal(h.events.progress.at(-1).percent, 100);
  assert.match(h.events.toasts[0][0], /Đã đăng lên Locket thật/);
  assert.match(h.$('#studio-message').textContent, /Đã đăng lên Locket thật/);
  assert.match(h.$('#studio-message').textContent, /moment-photo-1/);
  assert.equal(h.state.processing, false);
  assert.equal(h.events.posts[0].body.caption, 'A day together');
  assert.deepEqual(JSON.parse(JSON.stringify(h.events.exports)), [{ type: 'image/jpeg', maxBytes: 300_000 }], 'upload encodes once directly from editor pixels');
  assert.equal(h.events.posts[0].path, '/api/locket/post-moment');
  await h.context.publish(); assert.equal(h.events.posts.length, 1);
});

test('an HTTP success without published confirmation preserves the camera for retry', async () => {
  const h = harness(async () => ({ published: false })); await h.context.publish();
  assert.equal(h.state.original, h.photo); assert.equal(h.$('#caption').value, 'A day together');
  assert.equal(h.state.boothFrames.length, 4); assert.equal(h.events.settingsCleared, 0);
  assert.ok(h.events.progress.every(event => event.percent < 100));
  assert.equal(h.events.feed, 0); assert.equal(h.state.processing, false);
  assert.equal(h.events.errors.length, 1);
});

test('network failure retains the photo, selected frame and caption', async () => {
  const h = harness(async () => { throw new Error('Connection lost'); }); await h.context.publish();
  assert.equal(h.state.original, h.photo); assert.equal(h.$('#caption').value, 'A day together');
  assert.equal(h.state.boothTheme, 'gold'); assert.equal(h.events.settingsCleared, 0);
  assert.equal(h.$('#publish-progress').hidden, true); assert.equal(h.state.processing, false);
});

test('a late success from a previous session cannot reset a new account camera or show success', async () => {
  const pending = deferred(); const h = harness(async () => await pending.promise);
  const first = h.context.publish();
  await new Promise(resolve => setImmediate(resolve));
  h.state.session = { authenticated: true, csrfToken: 'account-b' };
  h.state.original = { nextAccount: true }; h.$('#caption').value = 'New account draft';
  pending.resolve({ published: true, id: 'moment-photo-1' }); await first;
  assert.equal(h.state.original.nextAccount, true); assert.equal(h.$('#caption').value, 'New account draft');
  assert.equal(h.events.settingsCleared, 0); assert.equal(h.events.toasts.length, 0); assert.equal(h.events.feed, 0);
  assert.ok(h.events.progress.every(event => event.percent < 100));
});



test('HTTP 200 with published true but no real moment ID cannot clear or confirm a photo', async () => {
  for (const id of [undefined, '', '   ', 123]) {
    const h = harness(async () => ({ published: true, id }));
    await h.context.publish();
    assert.equal(h.state.original, h.photo); assert.equal(h.events.settingsCleared, 0);
    assert.equal(h.events.feed, 0); assert.ok(h.events.errors.length);
    assert.ok(h.events.progress.every(event => event.percent < 100));
    assert.ok(!h.$('#studio-message').textContent.includes('Đã đăng lên Locket thật'));
  }
});

test('photo publish reports safe upstream HTTP and Locket codes while retaining the draft', async () => {
  const h = harness(async () => { throw Object.assign(new Error('Locket từ chối tạo bài đăng.'),
    { code: 'AUTH_EXPIRED', status: 401, upstreamStatus: 401, stage: 'postMomentV2' }); });
  await h.context.publish();
  assert.equal(h.state.original, h.photo);
  assert.match(h.events.errors[0], /401/); assert.match(h.events.errors[0], /AUTH_EXPIRED/);
});

class Request {
  static HEADERS_RECEIVED = 2;
  constructor() { Request.current = this; this.headers = {}; this.events = {}; this.upload = { addEventListener: (name, callback) => { this.events[`upload:${name}`] = callback; } }; }
  open(method, path) { this.method = method; this.path = path; }
  setRequestHeader(key, value) { this.headers[key] = value; }
  addEventListener(name, callback) { this.events[name] = callback; }
  send(body) { this.body = body; }
}
test('upload transport measures bytes with CSRF credentials and parses confirmed response', async () => {
  const progress = [];
  const context = vm.createContext({ XMLHttpRequest: Request, state: { session: { authenticated: true, csrfToken: 'csrf-a' } }, verifySessionAfterUnauthorized() {} });
  vm.runInContext(`${transport}\nthis.send = apiWithUploadProgress;`, context);
  const result = context.send('/api/publish', { image: 'photo' }, { onProgress: ratio => progress.push(ratio) });
  const request = Request.current;
  assert.equal(request.headers['X-CSRF-Token'], 'csrf-a'); assert.equal(request.withCredentials, true);
  assert.equal(request.method, 'POST'); assert.equal(request.path, '/api/publish');
  request.events['upload:progress']({ lengthComputable: true, loaded: 25, total: 100 });
  assert.deepEqual(progress, [.25]);
  request.status = 200; request.responseText = '{"published":true}'; request.events.load();
  assert.equal((await result).published, true);
});


test('confirmed publish with a session warning stays successful and cannot invite a duplicate retry', async () => {
  const h = harness(async () => ({ published:true, id:'moment-photo-1', sessionWarning:'Phiên đăng nhập chưa lưu được. Hãy đăng nhập lại khi cần.' }));
  await h.context.publish();
  assert.equal(h.state.original,null);
  assert.equal(h.events.posts.length,1);
  assert.equal(h.events.errors.length,0);
  assert.match(h.events.toasts.at(-1)[0],/Đã đăng lên Locket thật.*Phiên/);
  await h.context.publish(); assert.equal(h.events.posts.length,1);
});

test('publication waits for session restoration and sends with fresh CSRF only for the same owner', async () => {
  const pending = deferred(), h = harness();
  h.context.verifySessionAfterUnauthorized = async options => {
    assert.equal(options.required, true);
    return await pending.promise;
  };
  const posting = h.context.publish();
  assert.equal(h.events.posts.length, 0); assert.equal(h.events.exports.length, 0);
  const restored = { authenticated: true, csrfToken: 'fresh-csrf', user: { id: 'self' } };
  h.state.session = restored; pending.resolve(restored); await posting;
  assert.equal(h.events.posts.length, 1); assert.equal(h.state.original, null);
});

test('expired restored sessions never upload and retain the editable photo with a 401 toast', async () => {
  const h = harness();
  h.context.verifySessionAfterUnauthorized = async () => (h.state.session = { authenticated: false, csrfToken: 'guest' });
  await h.context.publish();
  assert.equal(h.events.posts.length, 0); assert.equal(h.events.exports.length, 0);
  assert.equal(h.state.original, h.photo); assert.equal(h.$('#caption').value, 'A day together');
  assert.match(h.events.toasts[0][0], /HTTP 401.*Token/);
});

test('restoring another account while preparing a photo cannot publish the previous account draft', async () => {
  const h = harness();
  h.context.verifySessionAfterUnauthorized = async () => (h.state.session = { authenticated: true, csrfToken: 'other-csrf', user: { id: 'other' } });
  await h.context.publish();
  assert.equal(h.events.posts.length, 0); assert.equal(h.events.exports.length, 0); assert.equal(h.state.original, h.photo);
});

test('API errors show the actual diagnostic toast and preserve the draft', async () => {
  const text = 'Lỗi HTTP 413 · Firebase Storage (UPSTREAM_REJECTED): Không tải được ảnh.';
  const h = harness(async () => { const error = new Error(text); error.status = 413; throw error; });
  await h.context.publish();
  assert.equal(h.state.original, h.photo); assert.equal(h.events.toasts.at(-1)[0], text); assert.equal(h.events.errors.at(-1), text);
});

test('upload errors retain HTTP status for non-JSON Vercel 413 and structured 401/Storage failures', async t => {
  for (const [status, body, expected] of [
    [413, '<html>Payload Too Large</html>', /HTTP 413.*Ảnh vượt/],
    [401, JSON.stringify({ error: { code: 'AUTH_EXPIRED', message: 'Phiên hết hạn.', service: 'firebase-auth' } }), /HTTP 401.*Token.*AUTH_EXPIRED.*Phiên hết hạn/],
    [502, JSON.stringify({ error: { code: 'UPSTREAM_REJECTED', message: 'Tải ảnh thất bại.', service: 'firebase-storage', upstreamStatus: 403 } }), /HTTP 502.*Firebase Storage.*Locket HTTP 403.*Tải ảnh thất bại/],
  ]) await t.test(String(status), async () => {
    const context = vm.createContext({ XMLHttpRequest: Request, state: { session: { authenticated: true, csrfToken: 'csrf' } }, verifySessionAfterUnauthorized: async () => {} });
    vm.runInContext(`${transport}\nthis.send = apiWithUploadProgress;`, context);
    const pending = context.send('/api/publish', { image: 'photo' });
    const request = Request.current; request.status = status; request.responseText = body; request.events.load();
    await assert.rejects(pending, error => { assert.equal(error.status, status); assert.match(error.message, expected); assert.doesNotMatch(error.message, /<html>/); return true; });
  });
});

test('upload transport retains safe HTTP, upstream status and stage from a Locket rejection', async () => {
  const context = vm.createContext({ XMLHttpRequest: Request, state: { session: { authenticated: true, csrfToken: 'csrf-a' } }, verifySessionAfterUnauthorized() {} });
  vm.runInContext(`${transport}\nthis.send = apiWithUploadProgress;`, context);
  const result = context.send('/api/locket/post-moment', { image: 'photo' });
  const request = Request.current;
  request.status = 403; request.responseText = JSON.stringify({ error: { code: 'PERMISSION_DENIED',
    message: 'Locket từ chối tải ảnh.', upstreamStatus: 403, stage: 'uploadStart' } });
  request.events.load();
  await assert.rejects(result, error => error.code === 'PERMISSION_DENIED' && error.status === 403
    && error.upstreamStatus === 403 && error.stage === 'uploadStart');
});

test('a confirmed post with a session-save warning stays successful and cannot be resent', async () => {
  const h = harness(async () => ({ published: true, id: 'moment-photo-1', sessionWarning: 'Hãy đăng nhập lại khi cần.' }));
  await h.context.publish();
  assert.equal(h.state.original, null); assert.equal(h.events.errors.length, 0);
  assert.match(h.$('#studio-message').textContent, /Đã đăng lên Locket thật.*moment-photo-1/);
  assert.match(h.$('#studio-message').textContent, /Hãy đăng nhập lại khi cần/);
  await h.context.publish(); assert.equal(h.events.posts.length, 1);
});


test('native caption metadata accompanies photo bytes without burning a second caption into the image', async () => {
  const h = harness();
  const style = { text: 'Yêu bản thân mỗi ngày 🌸', emoji: '💖', colors: ['#ff758c', '#ff7eb3'], textColor: '#ffffff' };
  h.$('#caption').value = `${style.emoji} ${style.text}`;
  h.context.studio.getNativeCaption = () => style;
  await h.context.publish();
  assert.deepEqual(h.events.posts[0].body.captionStyle, style);
  assert.equal(h.events.posts[0].body.caption, '💖 Yêu bản thân mỗi ngày 🌸');
  assert.equal(h.events.exports[0].includeCaption, false);
});


test('native photo publishing preserves a live music widget and omits stale native caption metadata', async () => {
  const h = harness();
  const suffix = '8:35 · Hà Nội • 21°C 🌤️ · Đang phát 🎵 Bình yên https://open.spotify.com/track/123456789';
  h.$('#caption').value = 'Một ngày đẹp trời '.repeat(20);
  h.context.dailyFeatures.composeCaption = value => composeLiveCaption(value, suffix);
  h.context.studio.getNativeCaption = () => ({ text: 'old text', type: 'default' });
  await h.context.publish();
  assert.equal(h.events.posts.length, 1);
  const payload = h.events.posts[0].body;
  assert.equal(payload.caption.length, 200); assert.ok(payload.caption.endsWith(suffix));
  assert.equal(payload.captionStyle, undefined, 'Stale native caption style cannot replace the live widget caption.');
  assert.equal(h.state.moments[0].caption, payload.caption);
  assert.equal(h.events.exports[0].includeCaption, undefined, 'Existing image decorations remain in the flattened export.');
});
