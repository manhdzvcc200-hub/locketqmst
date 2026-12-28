import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { filterMoments } from '../public/feed-gallery.js';

// Exercise the actual browser paging helpers without account/network access.
const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const helpers = source.split('// FEED_HELPERS_BEGIN')[1]?.split('// FEED_HELPERS_END')[0];
assert.ok(helpers, 'Browser paging helpers must remain testable.');
const context = vm.createContext({});
vm.runInContext(`${helpers}\nthis.helpers = { feedMomentKey, mergeFeedMoments, takeFeedBatch, nextFeedPage };`, context);
const { feedMomentKey, mergeFeedMoments, takeFeedBatch, nextFeedPage } = context.helpers;
const plain = value => JSON.parse(JSON.stringify(value));

test('the first two Feed photos are high priority even with videos and cached cards after a prepend', () => {
  const render = source.slice(source.indexOf('function renderFeed()'), source.indexOf('// MOMENT_DELETE_SYNC_BEGIN'));
  const photo = id => ({ id, userId: 'friend', imageUrl: 'https://example.org/' + id + '.jpg' });
  const state = { session: { authenticated: true, user: { id: 'me' } }, friends: [], feedBuffer: [], feedQuery: '',
    moments: [{ ...photo('video'), videoUrl: 'https://example.org/video.mp4' }, photo('a'), photo('b'), photo('c')] };
  const priorities = [], feedCards = new Map(), released = [];
  const element = tag => ({ tag, dataset: {}, append() {}, prepend() {}, addEventListener() {}, classList: { toggle() {} }, setAttribute() {},
    set src(value) { if (tag === 'img') priorities.push([this.loading, this.decoding, this.fetchPriority]); } });
  const browser = vm.createContext({ state, feedCards, filterMoments, gallery: { sync() {}, update() {} }, element, $: () => element('section'), document: { createElement: element },
    safeUrl: value => value, dateLabel() {}, streak: { sync() {} }, renderFeedProgress() {}, reconcileFeedNodes() {},
    social: { enhanceMoment() {}, releaseMoment: card => released.push(card) }, dailyFeatures: null, avatar() {}, badges: { decorateName() {} }, momentAuthor: m => ({ id:m.userId }), updateMomentAuthor() {} });
  vm.runInContext(helpers + render, browser);
  browser.renderFeed();
  assert.deepEqual(priorities, [['eager', 'async', 'high'], ['eager', 'async', 'high'], ['lazy', 'async', 'auto']]);
  const previous = feedCards.get('b').feedImage;
  state.moments.unshift(photo('new'));
  browser.renderFeed();
  assert.equal(priorities.length, 4);
  assert.equal(feedCards.get('b').feedImage, previous);
  assert.equal(previous.fetchPriority, 'auto');
  assert.equal(previous.loading, 'lazy');
  assert.equal(feedCards.get('a').feedImage.fetchPriority, 'high');
  const cached = feedCards.get('a'), removed = feedCards.get('c');
  state.moments[0].caption = 'visible';
  state.feedQuery = 'visible';
  browser.renderFeed();
  assert.equal(feedCards.get('a'), cached, 'a search hides the card without dropping its controls');
  assert.equal(released.includes(cached), false);
  state.feedQuery = '';
  state.moments.find(item => item.id === 'a').caption = 'new caption';
  state.moments.pop();
  browser.renderFeed();
  assert.ok(released.includes(cached), 'replacing the same ID releases its original controls');
  assert.ok(released.includes(removed), 'removed moments release their controls');
  assert.notEqual(feedCards.get('a'), cached);
  assert.equal(feedCards.has('c'), false);
});

test('timeline hands latest completion to history with a fresh independent cursor', () => {
  const next = nextFeedPage({ scope: 'latest', phase: 'latest', hasMore: false, cursor: 'latest-sync-token' }, true);
  assert.deepEqual(plain(next), { phase: 'history', cursor: null });
  assert.deepEqual(plain(nextFeedPage({ scope: 'latest', phase: 'latest', hasMore: true, cursor: 'latest-next' }, true)),
    { phase: 'latest', cursor: 'latest-next' });
});

test('history continues by its real cursor and only stops when history ends', () => {
  const state = { scope: 'latest', phase: 'history', hasMore: true, cursor: 'older-page' };
  assert.deepEqual(plain(nextFeedPage(state, true)), { phase: 'history', cursor: 'older-page' });
  assert.equal(nextFeedPage({ ...state, hasMore: false, cursor: null }, true), null);
  assert.deepEqual(plain(nextFeedPage({ ...state, scope: 'history' }, false)), { phase: 'history', cursor: null });
});

test('selecting an author starts directly in author history and never transitions through the global latest feed', () => {
  const selected = { scope: 'latest', person: 'friend', phase: 'latest', hasMore: false, cursor: 'global-sync' };
  assert.deepEqual(plain(nextFeedPage(selected, false)), { phase: 'history', cursor: null });
  assert.equal(nextFeedPage(selected, true), null);
  assert.deepEqual(plain(nextFeedPage({ ...selected, phase: 'history', hasMore: true, cursor: 'friend-next' }, true)), { phase: 'history', cursor: 'friend-next' });
});

test('each visible batch adds at most 18 unique selected-author moments and keeps excess only in memory', () => {
  const incoming = Array.from({ length: 41 }, (_, index) => ({ id: `m${index}`, userId: 'friend' }));
  const first = takeFeedBatch([], [], [{ id: 'other', userId: 'elsewhere' }, ...incoming], 'friend');
  assert.equal(first.moments.length, 18);
  assert.equal(first.buffer.length, 23);
  assert.deepEqual(plain(first.moments.map(item => item.id)), incoming.slice(0, 18).map(item => item.id));
  const second = takeFeedBatch(first.moments, first.buffer, [incoming[0]], 'friend');
  assert.equal(second.moments.length, 36);
  assert.equal(second.buffer.length, 5);
  const last = takeFeedBatch(second.moments, second.buffer, [], 'friend');
  assert.equal(last.moments.length, 41);
  assert.equal(last.buffer.length, 0);
  assert.equal(last.moments[0], first.moments[0]);
});

test('overlapping and empty history pages preserve existing items without dropping distinct missing-ID media', () => {
  const a = { id: 'a', imageUrl: 'https://example.test/a.jpg' };
  const b = { id: 'b', imageUrl: 'https://example.test/b.jpg' };
  const c = { userId: 'friend', createdAt: '2026-12-07', imageUrl: 'https://example.test/c.jpg' };
  const d = { ...c, imageUrl: 'https://example.test/d.jpg' };
  assert.deepEqual(plain(mergeFeedMoments([a], [a, b, b, c, d])), [a, b, c, d]);
  const result = mergeFeedMoments([a, b], []);
  assert.deepEqual(plain(result), [a, b]);
  assert.equal(result[0], a, 'Keep existing object identity for retained DOM cards.');
  assert.notEqual(feedMomentKey(c), feedMomentKey(d));
});
