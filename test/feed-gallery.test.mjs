import test from 'node:test';
import assert from 'node:assert/strict';
import { filterMoments, searchText } from '../public/feed-gallery.js';

const now = new Date(2026, 0, 3, 9, 30);
const authors = {
  me: { name: 'Hà My', username: 'myphoto' },
  friend: { name: 'Đặng Minh Anh', username: 'minhanh' },
};
const moments = Object.freeze([
  { id: 'new', userId: 'friend', caption: 'Buổi sáng bên biển', createdAt: now.toISOString() },
  { id: 'mine', userId: 'me', caption: 'Biển xanh', videoUrl: 'https://example.org/me.mp4', createdAt: +now },
  { id: 'old', userId: 'friend', caption: 'Hoàng hôn', videoUrl: 'https://example.org/friend.mp4' },
].map(Object.freeze));

function find(options) {
  const state = Object.freeze({ session: { user: { id: 'me' } }, moments, ...options });
  return filterMoments(state, moment => authors[moment.userId], now);
}

test('Vietnamese names and captions support accented, unaccented and decomposed input', () => {
  assert.equal(searchText('  ĐẶNG  Minh	Anh  '.normalize('NFD')), 'dang minh anh');
  assert.deepEqual(find({ feedQuery: 'dang minh' }), [moments[0], moments[2]]);
  assert.deepEqual(find({ feedQuery: 'MINHANH' }), [moments[0], moments[2]]);
  assert.deepEqual(find({ feedQuery: '  BIEN  ' }), [moments[0], moments[1]]);
  assert.deepEqual(find({ feedQuery: 'Biển xanh'.normalize('NFD') }), [moments[1]]);
  assert.deepEqual(find({ feedQuery: 'không có' }), []);
  assert.deepEqual(find({ feedQuery: 'bạn' }), [moments[1]]);
  assert.deepEqual(find({ feedQuery: 'minh bien' }), [], 'a phrase cannot span a name and a caption');
  assert.deepEqual(find({ feedQuery: 'minh dang' }), [], 'do not reorder a name');
});

test('search keeps the loaded order and original objects, without pulling in buffered rows', () => {
  const results = find({ feedQuery: 'bien', feedBuffer: [{ id: 'unloaded', caption: 'Biển' }] });
  assert.equal(results.length, 2);
  assert.equal(results[0], moments[0]);
  assert.equal(results[1], moments[1]);
  assert.deepEqual(find({ feedQuery: '  ' }), moments);
});

test('today and seven days use local midnight boundaries across the new year', () => {
  const midnight = +new Date(2026, 0, 3);
  const tomorrow = +new Date(2026, 0, 4);
  const firstDay = +new Date(2025, 11, 28);
  const rows = [
    { id: 'tomorrow', createdAt: tomorrow },
    { id: 'today-end', createdAt: new Date(tomorrow - 1).toISOString() },
    { id: 'today-start', createdAt: midnight / 1000 },
    { id: 'yesterday', createdAt: midnight - 1 },
    { id: 'first-day', createdAt: firstDay },
    { id: 'too-old', createdAt: firstDay - 1 },
    { id: 'missing' },
    { id: 'invalid', createdAt: 'unknown' },
  ];
  const select = feedDays => find({ feedDays, moments: rows }).map(row => row.id);
  assert.deepEqual(select(1), ['today-end', 'today-start']);
  assert.deepEqual(select(7), ['today-end', 'today-start', 'yesterday', 'first-day']);
  assert.deepEqual(select(0), rows.map(row => row.id));
});

test('video and ownership filters intersect with selected author, caption and date', () => {
  assert.deepEqual(find({ feedVideos: true }), [moments[1], moments[2]]);
  assert.deepEqual(find({ feedMine: true }), [moments[1]]);
  assert.deepEqual(find({ feedMine: true, feedPerson: 'friend' }), []);
  assert.deepEqual(find({ feedVideos: true, feedPerson: 'friend' }), [moments[2]]);
  assert.deepEqual(find({ feedVideos: true, feedPerson: 'friend', feedDays: 7 }), []);
  assert.deepEqual(find({ feedVideos: true, feedDays: 1, feedMine: true, feedQuery: 'bien' }), [moments[1]]);
  assert.deepEqual(find({ feedVideos: true, feedQuery: 'buoi sang' }), []);
});
