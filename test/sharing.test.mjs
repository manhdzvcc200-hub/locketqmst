import test from 'node:test';
import assert from 'node:assert/strict';
import { communityImageBlob } from '../public/sharing.js';
import { buildStoredZip, crc32, exportMemories } from '../public/memory-zip.js';
test('stored ZIP has interoperable local headers, CRC, UTF-8 filenames and central directory offsets', async () => {
  const source = new TextEncoder().encode('123456789'); assert.equal(crc32(source), 0xcbf43926);
  const archive = new Uint8Array(await buildStoredZip([{ name: 'kỷ niệm.jpg', bytes: source }, { name: 'captions.json', bytes: new TextEncoder().encode('[]') }]).arrayBuffer());
  const view = new DataView(archive.buffer); assert.equal(view.getUint32(0, true), 0x04034b50); assert.equal(view.getUint16(6, true), 0x800);
  const nameSize = view.getUint16(26, true), size = view.getUint32(18, true); assert.equal(size, 9); assert.equal(view.getUint32(14, true), 0xcbf43926);
  assert.equal(new TextDecoder().decode(archive.slice(30, 30 + nameSize)), 'kỷ niệm.jpg'); assert.deepEqual(archive.slice(30 + nameSize, 30 + nameSize + size), source);
  const endAt = archive.length - 22; assert.equal(view.getUint32(endAt, true), 0x06054b50); assert.equal(view.getUint16(endAt + 10, true), 2);
  const directoryAt = view.getUint32(endAt + 16, true); assert.equal(view.getUint32(directoryAt, true), 0x02014b50); assert.equal(view.getUint32(directoryAt + 42, true), 0);
});

test('ZIP refuses ambiguous and escaping filenames', () => {
  for (const name of ['../private', '/absolute', 'folder/../../private', 'a\\b', 'a//b', 'a\u0000b']) assert.throws(() => buildStoredZip([{ name, bytes: new Uint8Array() }]));
  assert.throws(() => buildStoredZip([{ name: 'same', bytes: new Uint8Array() }, { name: 'same', bytes: new Uint8Array() }]));
});

const moment = id => ({ id, caption: `caption ${id}`, createdAt: '2026-12-13T10:30:00Z', imageUrl: `/api/memory-image?momentId=${id}` });
const imageResponse = () => new Response(new Uint8Array([255, 216, 255, 217]), { headers: { 'Content-Type': 'image/jpeg' } });
test('memory export follows empty pages and deduplicates overlap, fetching only authorized same-origin images', async () => {
  const calls = [], downloads = []; let page = 0;
  const api = async url => { calls.push(url); return [ { moments: [], cursor: 'page-2', hasMore: true }, { moments: [moment('one')], cursor: 'page-3', hasMore: true }, { moments: [moment('one'), moment('two')], hasMore: false, complete: true } ][page++]; };
  const result = await exportMemories({ api, tier: 'gold', year: 2026, month: 12, fetchImpl: async (url, options) => { downloads.push(url); assert.equal(options.credentials, 'same-origin'); assert.equal(options.redirect, 'error'); return imageResponse(); } });
  assert.equal(result.count, 2); assert.equal(result.filename, 'LocketQMST_2026-12.zip'); assert.equal(result.blob.type, 'application/zip'); assert.equal(calls.length, 3); assert.match(calls[2], /cursor=page-3/); assert.equal(downloads.length, 2);
});

test('partial, looping or inaccessible history fails without delivering a misleading partial ZIP', async () => {
  const base = { tier: 'gold', year: 2026, fetchImpl: async () => imageResponse() };
  await assert.rejects(exportMemories({ ...base, api: async () => ({ moments: [moment('one')], hasMore: false, complete: false }) }), /đầy đủ/);
  await assert.rejects(exportMemories({ ...base, api: async () => ({ moments: [moment('one')], hasMore: true, cursor: 'repeat' }) }), /lặp mốc/);
  await assert.rejects(exportMemories({ ...base, api: async () => ({ moments: [{ ...moment('one'), imageUrl: 'https://remote.test/photo.jpg' }], hasMore: false }) }), /Đường dẫn/);
  await assert.rejects(exportMemories({ ...base, api: async () => ({ moments: [moment('one')], hasMore: false }), fetchImpl: async () => new Response('denied', { status: 403 }) }), /Chưa tải được ảnh/);
});

test('export cancellation stops pagination before fetching private images', async () => {
  const controller = new AbortController(); controller.abort(); let called = false;
  await assert.rejects(exportMemories({ tier: 'gold', year: 2026, api: async () => { called = true; }, signal: controller.signal }), { name: 'AbortError' }); assert.equal(called, false);
});

test('co-op canvas fetches the authorized same-origin source by moment id', async () => {
  const id = 'eecffb6c-98ab-4775-b64e-89becab3cd76';
  const blob = await communityImageBlob(id, async (url, options) => {
    assert.equal(url, `/api/community/moments/${id}/source`);
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'error');
    return imageResponse();
  });
  assert.equal(blob.type, 'image/jpeg');
  await assert.rejects(communityImageBlob('https://example.org/private.jpg'));
});

test('ZIP verifies tier, period and photo count before downloading any image', async () => {
  const options = { year: 2026, month: 12, fetchImpl: () => assert.fail('No image should be downloaded') };
  for (const tier of ['free', 'unknown', undefined]) {
    await assert.rejects(exportMemories({ ...options, tier }), /Gold/);
  }
  await assert.rejects(exportMemories({ ...options, tier: 'gold', month: 13 }), /hợp lệ/);
  const api = async () => ({ moments: Array.from({ length: 1001 }, (_, i) => moment('item' + i)) });
  for (const tier of ['gold', 'diamond']) {
    await assert.rejects(exportMemories({ ...options, tier, api }), /1.000 ảnh/);
  }
});

test('Gold can export more than 300 photos across an entire year', async () => {
  const api = async path => {
    assert.equal(path, '/api/memories?year=2026');
    return { moments: Array.from({ length: 301 }, (_, i) => moment('item' + i)), hasMore: false, complete: true };
  };
  const result = await exportMemories({ api, tier: 'gold', year: 2026, fetchImpl: async () => imageResponse() });
  assert.equal(result.count, 301);
  assert.equal(result.filename, 'LocketQMST_2026.zip');
});
