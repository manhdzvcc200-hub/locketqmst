import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadVideoFiles } from '../public/direct-video.js';

const destinations = {
  videoUploadUrl: 'https://firebasestorage.googleapis.com/v0/b/locket-video/o?upload_id=private-video',
  thumbnailUploadUrl: 'https://storage.googleapis.com/upload/storage/v1/b/locket-img/o?upload_id=private-cover',
};
const files = {
  blob: new Blob([new Uint8Array(5 * 1024 * 1024)], { type: 'video/mp4' }),
  thumbnail: new Blob([Uint8Array.of(255, 216, 255, 217)], { type: 'image/jpeg' }),
};
const done = () => new Response(null, { status: 200, headers: { 'X-Goog-Upload-Status': 'final' } });
const safeError = error => {
  assert.doesNotMatch(String(error) + error.stack + JSON.stringify(error), /private-|googleapis|https?:|upload_id/);
  assert.match(error.message, /[Đđảệêưọáă]/u);
  assert.equal(error.cause, undefined);
  return true;
};

test('direct upload sends each original blob once without credentials and reports completion only after both files', async t => {
  const progress = [], controller = new AbortController();
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    assert.ok(!progress.includes(100));
    // The status header may be hidden by the browser's CORS policy.
    return url === destinations.videoUploadUrl ? new Response(null, { status: 204 }) : done();
  });
  const result = await uploadVideoFiles(destinations, files, { signal: controller.signal, onProgress: value => progress.push(value) });
  assert.equal(result, undefined);
  assert.deepEqual(progress, [0, 1, 100]);
  assert.equal(fetch.mock.callCount(), 2);
  for (const [index, [url, body]] of [[destinations.thumbnailUploadUrl, files.thumbnail], [destinations.videoUploadUrl, files.blob]].entries()) {
    const [target, options] = fetch.mock.calls[index].arguments;
    assert.equal(target, url);
    assert.equal(options.method, 'POST');
    assert.equal(options.body, body);
    assert.equal(options.mode, 'cors');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.signal, controller.signal);
    assert.deepEqual(options.headers, {
      'Content-Type': 'application/octet-stream',
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'upload, finalize',
      'X-Goog-Upload-Offset': '0',
    });
  }
});

test('both destinations and files are checked before any bytes leave the browser', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', done);
  for (const key of Object.keys(destinations)) {
    for (const invalid of [
      null, 42, '/api/publish-video', 'http://storage.googleapis.com/upload',
      'https://other.test/upload', 'https://storage.googleapis.com.other.test/upload',
      'https://private-id@firebasestorage.googleapis.com/upload',
      'https://storage.googleapis.com@other.test/upload', 'https://storage.googleapis.com:8080/upload',
      'https://storage.googleapis.com/upload#private-secret', 'https://storage.googleapis.com\\@other.test/upload',
      'https://storage.googleapis.com/u\npload', 'https://@storage.googleapis.com/upload',
    ]) await assert.rejects(uploadVideoFiles({ ...destinations, [key]: invalid }, files), safeError);
  }
  await assert.rejects(uploadVideoFiles({ ...destinations, videoUploadUrl: destinations.thumbnailUploadUrl }, files), safeError);
  for (const change of [
    { blob: new Blob() }, { blob: 'data:video/mp4;base64,private-secret' }, { thumbnail: { size: 2 } },
    { thumbnail: new Blob() }, { thumbnail: new Blob([new Uint8Array(300_001)]) },
  ]) await assert.rejects(uploadVideoFiles(destinations, { ...files, ...change }), safeError);
  assert.equal(fetch.mock.callCount(), 0);
});

test('CORS, HTTP, redirect and incomplete upload errors stop immediately without retries or destination details', async t => {
  for (const failure of [
    () => { throw new TypeError('CORS ' + destinations.videoUploadUrl); },
    () => new Response(destinations.videoUploadUrl, { status: 403 }),
    () => new Response(null, { status: 503 }),
    () => Response.redirect(destinations.thumbnailUploadUrl, 307),
    () => new Response(null, { headers: { 'X-Goog-Upload-Status': 'active' } }),
  ]) for (const rejectAt of [1, 2]) {
    const progress = [];
    let calls = 0;
    const fetch = t.mock.method(globalThis, 'fetch', async () => ++calls === rejectAt ? failure() : done());
    await assert.rejects(uploadVideoFiles(destinations, files, { onProgress: value => progress.push(value) }), safeError);
    assert.equal(calls, rejectAt);
    assert.ok(!progress.includes(100));
    fetch.mock.restore();
  }
});

test('cancellation before, during or between uploads prevents further writes and hides the cancellation reason', async t => {
  for (const when of ['before', 'during', 'between']) {
    const controller = new AbortController();
    const abort = () => controller.abort(new Error(destinations.videoUploadUrl));
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
      if (when === 'during') { abort(); throw controller.signal.reason; }
      return done();
    });
    if (when === 'before') abort();
    const progress = [];
    await assert.rejects(uploadVideoFiles(destinations, files, {
      signal: controller.signal, onProgress(value) { progress.push(value); if (when === 'between' && value > 0) abort(); },
    }), error => error.name === 'AbortError' && safeError(error));
    assert.equal(fetch.mock.callCount(), when === 'before' ? 0 : 1);
    assert.ok(!progress.includes(100));
    fetch.mock.restore();
  }
});
