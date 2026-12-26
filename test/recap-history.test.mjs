import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LocketVideoAdapter } from '../src/video.mjs';
import { createCreativeRoutes } from '../src/creative-routes.mjs';

const jpeg = await readFile(new URL('./fixtures/tiny.jpg', import.meta.url));
const history = 'projects/locket-4252a/databases/locket/documents/history/owner';
const entry = history + '/entries/entry-1';
const firestore = 'https://firestore.googleapis.com/v1/';
const thumbnail = 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/users%2Fowner%2Fmoments%2Fthumbnails%2Fframe.jpg?alt=media&token=example';
const createdAt = '2026-12-01T03:00:00.000Z';
const memories = '/api/memories?year=2026';
const imageUrl = '/api/memory-image?momentId=post-1';
const proxy = imageUrl + '&entryId=entry-1';
const string = stringValue => ({ stringValue });
const photo = () => new Response(jpeg, { headers: { 'Content-Type': 'image/jpeg' } });

function document(fields = {}, name = entry) {
  return { name, fields: {
    user: string('owner'), canonical_uid: string('post-1'), date: { timestampValue: createdAt },
    thumbnail_url: string(thumbnail), caption: string('For ZIP only'), ...fields,
  } };
}

// Keep the production adapter, including Firestore normalization and ownership checks.
// Mock only its network boundary and the media host, independently.
function fixture(doc, download = photo) {
  const reads = [], downloads = [];
  const adapter = new LocketVideoAdapter({ fetchImpl: async (url, opts) => {
    const query = opts.body && JSON.parse(opts.body).structuredQuery;
    reads.push({ method: opts.method, url, filter: query?.where.fieldFilter, query });
    return Response.json(opts.method === 'GET' ? doc : [{ document: doc }]);
  } });
  const handle = createCreativeRoutes({ fetchImpl: async (url, opts) => {
    downloads.push({ url, opts });
    return download(url);
  } });
  async function request(path, tier = 'gold') {
    let result;
    const handled = await handle({
      req: { method: 'GET' }, url: new URL(path, 'https://example.test'), tier, adapter,
      record: { auth: { localId: 'owner', idToken: 'synthetic' } },
      authenticated: (record, run) => run(record.auth),
      send: (status, value) => { assert.equal(status, 200); result = JSON.parse(JSON.stringify(value)); },
      sendBytes: (bytes, type) => { result = { bytes, type }; },
      fail: (status, code) => { throw Object.assign(new Error(code), { status, code }); },
    });
    assert.equal(handled, true);
    return result;
  }
  return { request, reads, downloads };
}

test('Recap reads the exact owner history entry and recognizes a JPEG with generic storage metadata', async () => {
  const f = fixture(document(), () => new Response(jpeg, { headers: { 'Content-Type': 'application/octet-stream' } }));
  const { moments } = await f.request(memories + '&recap=1');
  assert.deepEqual(moments, [{ id: 'post-1', entryId: 'entry-1', imageUrl, directImageUrl: thumbnail, createdAt }]);
  const [item] = moments;
  assert.deepEqual(await f.request(item.imageUrl + '&entryId=' + item.entryId), { bytes: jpeg, type: 'image/jpeg' });
  assert.deepEqual(f.reads.map(r => [r.method, r.url]), [
    ['POST', firestore + history + ':runQuery'], ['GET', firestore + entry],
  ]);
  assert.deepEqual(f.reads[0].filter, { field: { fieldPath: 'user' }, op: 'EQUAL', value: string('owner') });
  assert.deepEqual(f.downloads.map(d => d.url), [thumbnail]);
  assert.equal(f.downloads[0].opts.redirect, 'error');
  assert.equal(new Headers(f.downloads[0].opts.headers).has('Authorization'), false);
});

test('Recap resolves legacy entries with absent or empty canonical IDs only by matching document ID', async () => {
  for (const canonical_uid of [undefined, string('')]) {
    const f = fixture(document({ canonical_uid }));
    const { moments: [item] } = await f.request(memories + '&recap=1');
    assert.equal(item.id, 'entry-1');
    assert.equal(item.entryId, 'entry-1');
    assert.deepEqual(await f.request(item.imageUrl + '&entryId=' + item.entryId), { bytes: jpeg, type: 'image/jpeg' });
    await assert.rejects(f.request(proxy), error => error.status >= 400);
    assert.equal(f.downloads.length, 1);
  }
});

test('Recap retains a usable owner thumbnail when image_url is stale or unsupported', async () => {
  const stale = 'https://cdn.locketcamera.com/expired.jpg';
  for (const source of [stale, 'https://unlisted.example/ignored.jpg']) {
    const f = fixture(document({ image_url: string(source) }), url => url === thumbnail ? photo() : new Response(null, { status: 404 }));
    const { moments: [item] } = await f.request(memories + '&recap=1');
    assert.equal(item.directImageUrl, thumbnail);
    assert.deepEqual(await f.request(proxy), { bytes: jpeg, type: 'image/jpeg' });
    assert.equal(f.downloads.at(-1).url, thumbnail);
    assert.ok(f.downloads.length <= 2);
    assert.ok(f.downloads.every(d => d.url === thumbnail || d.url === stale));
  }
});

test('Recap rejects mismatched document paths, authors and moment IDs before any media request', async () => {
  for (const doc of [document({}, entry.replace('/owner/', '/friend/')), document({}, entry + '-other'),
    document({ user: string('friend') }), document({ canonical_uid: string('another-post') })]) {
    const f = fixture(doc);
    await assert.rejects(f.request(proxy), error => error.status >= 400);
    assert.deepEqual(f.reads.map(r => [r.method, r.url]), [['GET', firestore + entry]]);
    assert.equal(f.downloads.length, 0);
  }
  const f = fixture(document());
  await assert.rejects(f.request(imageUrl + '&entryId=bad%2Fpath'), { status: 400 });
  await assert.rejects(f.request(proxy, 'free'), { code: 'GOLD_REQUIRED' });
  assert.equal(f.reads.length, 0);
  assert.equal(f.downloads.length, 0);
});

test('Recap rejects non-image bytes with generic storage metadata', async () => {
  const f = fixture(document(), () => new Response('<html>Expired</html>', { headers: { 'Content-Type': 'application/octet-stream' } }));
  await assert.rejects(f.request(proxy), error => error.status >= 400);
  assert.equal(f.downloads.length, 1);
});

test('ZIP preserves its caption and canonical lookup without exposing Recap fields', async () => {
  const f = fixture(document());
  const { moments } = await f.request(memories);
  assert.deepEqual(moments, [{ id: 'post-1', imageUrl, createdAt, caption: 'For ZIP only' }]);
  assert.deepEqual(await f.request(moments[0].imageUrl), { bytes: jpeg, type: 'image/jpeg' });
  assert.deepEqual(f.reads.map(r => r.filter.field.fieldPath), ['user', 'canonical_uid']);
  assert.deepEqual(f.downloads.map(d => d.url), [thumbnail]);
});

test('mobile ZIP and Recap seek to the selected Vietnam period, excluding the next midnight', async () => {
  for (const [query, start, end] of [
    ['year=2026&recap=1', '2025-12-31T17:00:00.000Z', '2026-12-31T17:00:00.000Z'],
    ['year=2026&month=12&direct=1', '2026-11-30T17:00:00.000Z', '2026-12-31T17:00:00.000Z'],
    ['year=2024&month=02&recap=1', '2024-01-31T17:00:00.000Z', '2024-02-29T17:00:00.000Z'],
  ]) {
    const f = fixture(document({ date: { timestampValue: start } }));
    const result = await f.request('/api/memories?' + query);
    assert.equal(result.moments.length, 1);
    assert.equal(f.reads.length, 1);
    const read = f.reads[0].query;
    assert.equal(read.limit, 101);
    assert.deepEqual(read.startAt, { values: [{ timestampValue: end }], before: false });
    assert.deepEqual(read.endAt, { values: [{ timestampValue: start }], before: false });
    assert.equal(read.orderBy[0].direction, 'DESCENDING');
    assert.equal(read.where.fieldFilter.value.stringValue, 'owner');
  }
});

test('direct ZIP requires Gold and only advertises the original owner photo, preserving the fallback', async () => {
  const path = memories + '&direct=1';
  const f = fixture(document());
  await assert.rejects(f.request(path, 'free'), { code: 'GOLD_REQUIRED' });
  assert.equal(f.reads.length, 0);
  const result = await f.request(path);
  assert.deepEqual(result.moments, [{ id: 'post-1', imageUrl, directImageUrl: thumbnail, createdAt, caption: 'For ZIP only' }]);
  for (const other of ['https://cdn.locketcamera.com/full.jpg', thumbnail.replace('2Fowner%', '2Fother%')]) {
    const source = fixture(document({ image_url: string(other) }));
    const { moments: [item] } = await source.request(path);
    assert.equal(item.directImageUrl, undefined);
    assert.equal(item.imageUrl, imageUrl);
  }
});
