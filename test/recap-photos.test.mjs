import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRecapPhotos } from '../public/recap-photos.js';
import { createCreativeRoutes } from '../src/creative-routes.mjs';
import { readMemoryImage } from '../public/locket-image.js';
import { readFile } from 'node:fs/promises';

const day = 86_400_000;
const first = Date.parse('2025-12-31T17:00:00Z'); // 1 January, UTC+7
const photo = (id, createdAt = first) => ({ id, createdAt, imageUrl: '/api/memory-image?momentId=' + id });
const jpeg = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
const image = (bytes = 'image', type = 'image/jpeg') => new Response(
  typeof bytes === 'string' && bytes && type.startsWith('image/') ? Buffer.concat([jpeg, Buffer.from(bytes)]) : bytes,
  { headers: { 'Content-Type': type } });
const options = { tier: 'gold', year: 2026, fetchImpl: async () => image() };

function mockImages(t, onDecode = () => {}) {
  const canvases = [], closed = [];
  const prior = { document: globalThis.document, createImageBitmap: globalThis.createImageBitmap };
  t.after(() => {
    for (const [key, value] of Object.entries(prior)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.createImageBitmap = async blob => {
    const id = await blob.slice(jpeg.length).text();
    if (id === 'broken') throw new Error('bad image');
    onDecode(id);
    return { width: 1440, height: 1080, close: () => closed.push(id) };
  };
  globalThis.document = { createElement(name) {
    assert.equal(name, 'canvas');
    const canvas = { getContext: () => ({ drawImage(source, x, y, w, h) {
      assert.deepEqual([x, y, w, h], [0, 0, 720, 540]);
    } }) };
    canvases.push(canvas);
    return canvas;
  } };
  return { canvases, closed };
}

test('Recap samples by time across a busy year, keeping both ends, with at most 18 private downloads', async t => {
  const { canvases, closed } = mockImages(t);
  const regular = Array.from({ length: 18 }, (_, i) => photo('day' + i, first + i * 20 * day));
  const burst = Array.from({ length: 75 }, (_, i) => photo('extra' + i, first + 1 + i));
  const paths = [];
  const result = await loadRecapPhotos({
    ...options, tier: 'diamond',
    api: async path => {
      assert.equal(path, '/api/memories?year=2026&recap=1');
      return { moments: [...regular, ...burst].reverse(), hasMore: false, complete: true };
    },
    fetchImpl: async (url, opts) => {
      paths.push(url);
      assert.equal(opts.credentials, 'same-origin');
      assert.equal(opts.mode, 'same-origin');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.cache, 'no-store');
      assert.equal(closed.length, paths.length - 1);
      return image();
    },
  });
  assert.deepEqual(paths, regular.map(p => p.imageUrl));
  assert.deepEqual(result.photos.map(p => p.createdAt), regular.map(p => p.createdAt));
  assert.deepEqual([result.total, result.truncated, result.skipped, closed.length], [93, false, 0, 18]);
  assert.ok(result.photos.every(p => p.image.width === 720 && p.image.height === 540));
  result.release(); result.release();
  assert.equal(result.photos.length, 0);
  assert.ok(canvases.every(c => c.width === 0 && c.height === 0));
});

test('Recap handles empty pages and overlap, rejects external and mismatched paths, filters by Vietnam calendar month', async t => {
  mockImages(t);
  const controller = new AbortController(), paths = [], calls = [];
  const pages = [
    { moments: [], cursor: 'next +', hasMore: true, complete: false },
    { moments: [photo('start', first / 1000), photo('prev', first - 1), photo('feb', first + 31 * day),
      { ...photo('video'), videoUrl: 'video' }, { ...photo('other'), imageUrl: 'https://example.org' },
      { ...photo('mismatch'), imageUrl: photo('alternate').imageUrl }, photo('../a'), photo('missing', 'bad-date')],
      cursor: 'last', hasMore: true },
    { moments: [photo('start'), photo('end', '2026-01-31T16:59:59Z')], hasMore: false, complete: true },
  ];
  const result = await loadRecapPhotos({
    ...options, month: 1, signal: controller.signal,
    api: async (path, body, opts) => {
      assert.equal(opts.signal, controller.signal);
      assert.equal(body, undefined); calls.push(path); return pages.shift();
    },
    fetchImpl: async (path, opts) => { assert.equal(opts.signal.aborted, false); paths.push(path); return image(); },
  });
  assert.equal(calls.length, 3);
  assert.equal(calls[1], '/api/memories?year=2026&month=1&recap=1&cursor=next+%2B');
  assert.deepEqual(paths, [photo('start').imageUrl, photo('end').imageUrl]);
  assert.deepEqual(result.photos.map(p => p.createdAt), [first, first + 31 * day - 1000]);
  assert.equal(result.total, 2);
  assert.equal(result.truncated, false);
  result.release();
});

test('Recap flags partial results on a warning, invalid or repeated cursor, or page cap instead of looping', async t => {
  mockImages(t);
  for (const [limit, makePage] of [
    [1, () => ({ complete: false, hasMore: false })],
    [1, () => ({ hasMore: true, cursor: '' })],
    [1, () => ({ hasMore: true, warning: 'incomplete', cursor: 'next' })],
    [2, () => ({ hasMore: true, cursor: 'same' })],
    [20, n => ({ hasMore: true, cursor: 'cursor' + n })],
  ]) {
    let calls = 0;
    const result = await loadRecapPhotos({ ...options, api: async () => ({ moments: [photo('a')], ...makePage(++calls) }) });
    assert.deepEqual([calls, result.total, result.truncated], [limit, 1, true]);
    result.release();
  }
});

test('Recap skips unavailable and invalid media and reports exact sampled failures', async t => {
  mockImages(t);
  const responses = [
    new Response('', { status: 404 }), image('', 'image/webp'), image('broken'), image('<html>', 'text/html'),
    new Response('oversized', { headers: { 'Content-Length': String(4 * 1024 * 1024 + 1), 'Content-Type': 'image/jpeg' } }),
    image('valid', 'image/png'),
  ];
  const moments = responses.map((_, i) => photo('p' + i, first + i));
  const result = await loadRecapPhotos({ ...options, api: async () => ({ moments, hasMore: false }), fetchImpl: async () => responses.shift() });
  assert.deepEqual([result.total, result.skipped, result.photos.length], [6, 5, 1]);
  result.release();
  await assert.rejects(loadRecapPhotos({ ...options, api: async () => ({ moments: [photo('a')] }), fetchImpl: async () => image('broken') }), /Không mở được/);
});

test('Recap requires valid Gold and dates, stops before requesting images on empty history or cancellation', async () => {
  let calls = 0;
  const base = { ...options, api: async () => { calls++; return { moments: [] }; }, fetchImpl: () => assert.fail('unexpected photo') };
  for (const bad of [{ tier: 'free' }, { tier: undefined }, { month: 0 }, { month: 13 }, { year: 2100 }]) {
    await assert.rejects(loadRecapPhotos({ ...base, ...bad }), /Gold|hợp lệ/);
  }
  const controller = new AbortController(); controller.abort();
  await assert.rejects(loadRecapPhotos({ ...base, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(calls, 0);
  await assert.rejects(loadRecapPhotos(base), /chưa có ảnh/);
  await assert.rejects(loadRecapPhotos({ ...base, api: async () => ({ moments: [], complete: false }) }), /phần lịch sử/);
});

test('Recap abort while decoding releases source and previous canvases, never fetching the next photo', async t => {
  const controller = new AbortController();
  const { canvases, closed } = mockImages(t, id => { if (id === '2') controller.abort(); });
  let calls = 0;
  await assert.rejects(loadRecapPhotos({
    ...options, signal: controller.signal,
    api: async () => ({ moments: [photo('a'), photo('b'), photo('c')] }),
    fetchImpl: async () => image(String(++calls)),
  }), { name: 'AbortError' });
  assert.deepEqual([calls, closed, canvases.length, canvases[0].width], [2, ['1', '2'], 1, 0]);
});

test('Recap stops on lost account access and clears already decoded images', async t => {
  const { canvases } = mockImages(t);
  let calls = 0;
  await assert.rejects(loadRecapPhotos({
    ...options, api: async () => ({ moments: [photo('a'), photo('b'), photo('c')] }),
    fetchImpl: async () => ++calls === 1 ? image() : new Response('', { status: 403 }),
  }), /Gold/);
  assert.deepEqual([calls, canvases[0].width], [2, 0]);
});

async function memoryPage(query, moments, tier = 'gold') {
  let payload, options;
  await createCreativeRoutes()({
    req: { method: 'GET' }, url: new URL('/api/memories?' + query, 'https://example.org'),
    tier, record: { auth: { localId: 'me' } },
    authenticated: async (record, run) => run(record.auth),
    adapter: { history: async (auth, params) => { options = params; return { moments, hasMore: true, cursor: 'older' }; } },
    send: async (code, data) => { assert.equal(code, 200); payload = JSON.parse(JSON.stringify(data)); },
    fail: (status, code) => { throw new Error(code); },
  });
  return { ...payload, options };
}

test('Recap stops after an older owner entry, keeps the UTC+7 boundary photo, omits captions and leaves ZIP intact', async () => {
  const me = { ...photo('dec31', first), userId: 'me', caption: 'private' };
  const earlier = { ...me, createdAt: first - 1, id: 'earlier', videoUrl: 'video' };
  const records = [{ ...me, id: 'other', userId: 'friend' }, me, earlier];
  const query = 'year=2026&month=1';
  await assert.rejects(memoryPage(query + '&recap=1', records, 'free'), /GOLD_REQUIRED/);
  const recap = await memoryPage(query + '&recap=1', records);
  assert.deepEqual([recap.hasMore, recap.complete, recap.cursor], [false, true, null]);
  assert.deepEqual(recap.moments, [photo('dec31', first)]);
  assert.equal(recap.options.userId, 'me');
  assert.equal(recap.options.limit, 100);
  const zip = await memoryPage(query, records);
  const directZip = await memoryPage(query + '&direct=1', records);
  assert.deepEqual([directZip.hasMore, directZip.complete, directZip.cursor, directZip.options.limit], [false, true, null, 100]);
  assert.deepEqual(directZip.moments, zip.moments);
  assert.deepEqual([zip.hasMore, zip.complete, zip.cursor, zip.options.limit, zip.moments[0].caption], [true, false, 'older', 30, 'private']);
  for (const last of [me, { ...earlier, createdAt: null }, { ...earlier, userId: 'other' }, { ...me, createdAt: first + 200 * day }]) {
    assert.equal((await memoryPage(query + '&recap=1', [last])).hasMore, true);
  }
  assert.equal((await memoryPage('year=2026&recap=1', [earlier])).hasMore, false);
});

const ownUrl = 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/users%2Fme%2Fmoments%2Fthumbnails%2Fsample.jpg?alt=media&token=sample-test';
test('Recap only uses direct Locket thumbnails of the signed-in owner and never changes ZIP links', async t => {
  mockImages(t);
  const urls = [ownUrl, ownUrl.replace('2Fme%', '2Fsomeone%'), ownUrl.replace('https:', 'http:'),
    ownUrl.replace('locket-img', 'other'), ownUrl.replace('googleapis.com', 'googleapis.com.invalid'),
    ownUrl.replace('sample.jpg', 'path%2Fsample.jpg'), ownUrl + '&other=123', ownUrl.replace('//', '//user@')];
  const records = urls.map((imageUrl, i) => ({ ...photo('p' + i, first + i), userId: 'me', imageUrl }));
  const page = await memoryPage('year=2026&recap=1', records);
  assert.deepEqual(page.moments.map(m => m.directImageUrl).filter(Boolean), [ownUrl]);
  const zip = await memoryPage('year=2026', records);
  assert.ok(zip.moments.every(m => !m.directImageUrl));
  const calls = [];
  const result = await loadRecapPhotos({ ...options, ownerId: 'me',
    api: async () => ({ moments: page.moments.map((item, i) => ({ ...item, directImageUrl: urls[i] })) }),
    fetchImpl: async (path, opts) => {
      calls.push(path);
      if (path === ownUrl) assert.deepEqual([opts.credentials, opts.mode, opts.redirect, opts.referrerPolicy], ['omit', 'cors', 'error', 'no-referrer']);
      return image();
    },
  });
  assert.deepEqual(calls, [ownUrl, ...page.moments.slice(1).map(p => p.imageUrl)]);
  result.release();
});

test('Recap switches to the verified proxy once on CORS refusal or oversized streams, never on cancellation', async t => {
  mockImages(t);
  const moments = ['one', 'two'].map(id => ({ ...photo(id), directImageUrl: ownUrl }));
  const base = { ...options, ownerId: 'me', api: async () => ({ moments }) };
  for (const blocked of [() => { throw new TypeError('CORS'); }, () => image(new Uint8Array(4 * 1024 * 1024 + 1))]) {
    const calls = [];
    const album = await loadRecapPhotos({ ...base, fetchImpl: async path => { calls.push(path); return path === ownUrl ? blocked() : image(); } });
    assert.deepEqual(calls, [ownUrl, ...moments.map(p => p.imageUrl)]);
    assert.equal(album.photos.length, 2);
    album.release();
  }
  const controller = new AbortController(), paths = [];
  await assert.rejects(loadRecapPhotos({ ...base, signal: controller.signal, fetchImpl: async (path, opts) => {
    paths.push(path); controller.abort(); assert.ok(opts.signal.aborted); throw new TypeError();
  } }), { name: 'AbortError' });
  assert.deepEqual(paths, [ownUrl]);
});

test('Recap recognizes storage JPEGs by bytes, with missing, legacy or generic MIME metadata and split headers', async () => {
  for (const type of ['', 'image/jpg', 'IMAGE/JPEG; charset=binary', 'application/octet-stream', 'binary/octet-stream']) {
    const stream = new ReadableStream({ start(controller) {
      controller.enqueue(jpeg.subarray(0, 1)); controller.enqueue(jpeg.subarray(1)); controller.close();
    } });
    const result = await readMemoryImage(new Response(stream, { headers: type ? { 'content-type': type } : {} }));
    assert.equal(result.type, 'image/jpeg');
    assert.deepEqual(Buffer.from(result.bytes), jpeg);
  }
  const legacy = { headers: new Headers({ 'content-length': String(jpeg.length) }), arrayBuffer: () => Uint8Array.from(jpeg).buffer };
  assert.equal((await readMemoryImage(legacy)).type, 'image/jpeg');
  const png = await readFile(new URL('../public/brand-logo-192.png', import.meta.url));
  const webp = await readFile(new URL('../public/brand-admin.webp', import.meta.url));
  assert.equal((await readMemoryImage(new Response(png))).type, 'image/png');
  assert.equal((await readMemoryImage(new Response(webp))).type, 'image/webp');
  for (const type of ['image/jpeg', 'application/octet-stream', 'text/html', 'image/svg+xml']) {
    const result = await readMemoryImage(new Response('<svg/>', { headers: { 'content-type': type } }));
    assert.deepEqual(result, { reason: 'format' });
  }
});

test('Recap recovers a corrupt or expired direct photo by entry ID without disabling other direct downloads', async t => {
  mockImages(t);
  const next = ownUrl.replace('sample.jpg', 'next.jpg').replaceAll('%2F', '%2f');
  const moments = [{ ...photo('one'), directImageUrl: ownUrl, entryId: 'entry_1' },
    { ...photo('two'), directImageUrl: next, entryId: 'entry_2' }];
  for (const fail of [() => image('broken'), () => new Response(null, { status: 404 }), () => new Response('<html>'),
    () => new Response(null, { headers: { 'Content-Length': String(4 * 1024 * 1024 + 1) } })]) {
    const paths = [];
    const album = await loadRecapPhotos({ ...options, ownerId: 'me', api: async () => ({ moments }), fetchImpl: async path => {
      paths.push(path);
      return path === ownUrl ? fail() : new Response(jpeg, { headers: { 'content-type': 'application/octet-stream' } });
    } });
    assert.deepEqual(paths, [ownUrl, moments[0].imageUrl + '&entryId=entry_1', next]);
    assert.deepEqual([album.photos.length, album.skipped], [2, 0]);
    album.release();
  }
});

test('Recap reports actionable failures without showing untrusted messages or accepting query injection', async () => {
  const item = { ...photo('one'), entryId: 'injected&momentId=other' };
  for (const [status, message] of [[400, /nguồn lưu/], [401, /đăng nhập lại/], [403, /Gold/], [404, /lịch sử/],
    [413, /4 MB/], [415, /JPEG/], [429, /ít phút/], [502, /tải được ảnh từ Locket/], [504, /quá nhiều thời gian/]]) {
    await assert.rejects(loadRecapPhotos({ ...options, api: async () => ({ moments: [item] }), fetchImpl: async path => {
      assert.equal(path, item.imageUrl);
      return new Response('secret-url', { status });
    } }), error => message.test(error.message) && !error.message.includes('secret-url'));
  }
});
