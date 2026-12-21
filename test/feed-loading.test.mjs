import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const helpers = source.split('// FEED_HELPERS_BEGIN')[1]?.split('// FEED_HELPERS_END')[0];
const loading = source.split('// FEED_LOADING_BEGIN')[1]?.split('// FEED_LOADING_END')[0];
assert.ok(helpers && loading);

function harness(api) {
  const state = { session: { authenticated: true, csrfToken: 'account-a' }, moments: [], feedBuffer: [], feedLoaded: false, feedLoading: false,
    feedError: '', cursor: null, hasMore: false, feedPhase: 'latest', feedScope: 'latest', feedPerson: '', feedPagingBlocked: false };
  const nodes = new Map(), renders = [];
  state.page = 'feed';
  const context = vm.createContext({ state, AbortController, URLSearchParams, api, badges: { load() {} },
    document: { visibilityState: 'visible' }, window: { scrollY: 0 }, loadFriends() {},
    feedCards: new Map(), loadedFeedPages: new Set(), deletedMomentIds: new Set(), message: error => error.message,
    renderFeed: () => renders.push([...state.moments]), renderFeedProgress() {}, loadingState() {}, updateFeedPeople() {}, scheduleFeedScroll() {},
    $: selector => { if (!nodes.has(selector)) nodes.set(selector, {}); return nodes.get(selector); },
    navigate: () => context.loadFeed(),
  });
  vm.runInContext(`let feedController, feedRequestId = 0;\n${helpers}\n${loading}\nthis.loadFeed = loadFeed; this.selectFeedPerson = selectFeedPerson; this.resetFeedPaging = resetFeedPaging;`, context);
  return { state, deletedMomentIds: context.deletedMomentIds, load: context.loadFeed, select: context.selectFeedPerson, reset: context.resetFeedPaging, renders };
}
const moments = (prefix, count = 18, userId = 'friend') => Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index}`, userId }));

test('author selection requests only 18 newest author moments and waits for explicit next-page calls', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(new URL(path, 'http://local.test'));
    return calls.length === 1 ? { moments: moments('new'), cursor: 'next', hasMore: true } : { moments: moments('old'), cursor: null, hasMore: false };
  });
  h.state.feedPerson = 'friend'; await h.load();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].pathname, '/api/history');
  assert.equal(calls[0].searchParams.get('userId'), 'friend');
  assert.equal(calls[0].searchParams.get('limit'), '18');
  assert.equal(h.state.moments.length, 18);
  await Promise.resolve(); await h.load();
  assert.equal(calls.length, 1, 'Rendering an already loaded page cannot fetch in the background.');
  await h.load(false, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].searchParams.get('cursor'), 'next');
  assert.equal(h.state.moments.length, 36);
  await h.load(false, true);
  assert.equal(calls.length, 2, 'The end cursor stops further requests.');
});

test('refreshing the home feed requests a fresh first page and replaces cached moments', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(new URL(path, 'http://local.test'));
    return calls.length === 1
      ? { moments: moments('cached'), cursor: 'old-cursor', hasMore: true }
      : { moments: moments('fresh'), cursor: 'new-cursor', hasMore: true };
  });
  await h.load();
  assert.deepEqual(Array.from(h.state.moments, item => item.id), moments('cached').map(item => item.id));
  await h.load(true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].pathname, '/api/feed');
  assert.equal(calls[1].searchParams.get('limit'), '18');
  assert.equal(calls[1].searchParams.has('cursor'), false);
  assert.deepEqual(Array.from(h.state.moments, item => item.id), moments('fresh').map(item => item.id));
  assert.equal(h.state.cursor, 'new-cursor');
});

test('empty author pages do not trigger draining and excess rows require another explicit click', async () => {
  let calls = 0;
  const h = harness(async () => ++calls === 1 ? { moments: [], cursor: 'after-empty', hasMore: true } : { moments: moments('many', 40), cursor: null, hasMore: false });
  h.state.feedPerson = 'friend'; await h.load();
  assert.equal(h.state.feedLoaded, true);
  assert.equal(h.state.moments.length, 0);
  assert.equal(calls, 1);
  await h.load(false, true);
  assert.equal(calls, 2);
  assert.equal(h.state.moments.length, 18);
  assert.equal(h.state.feedBuffer.length, 22);
  await h.load(false, true);
  assert.equal(h.state.moments.length, 36);
  assert.equal(calls, 2);
});

test('changing author resets rows/cursor, aborts the old request and ignores its late response', async () => {
  const pending = [];
  const h = harness((path, _, options) => new Promise(resolve => pending.push({ path, signal: options.signal, resolve })));
  h.state.feedPerson = 'first'; const first = h.load();
  h.state.feedPerson = 'second'; const second = h.load(true);
  assert.equal(pending[0].signal.aborted, true);
  assert.equal(h.state.moments.length, 0);
  pending[1].resolve({ moments: moments('second', 18, 'second'), cursor: 'second-next', hasMore: true }); await second;
  pending[0].resolve({ moments: moments('first', 18, 'first'), cursor: 'stale', hasMore: true }); await first;
  assert.equal(h.state.moments.length, 18);
  assert.ok(h.state.moments.every(item => item.userId === 'second'));
  assert.equal(h.state.cursor, 'second-next');
});

test('a changed session cannot receive private rows from an earlier response', async () => {
  let resolve;
  const h = harness(() => new Promise(done => { resolve = done; }));
  const loading = h.load();
  h.state.session = { authenticated: true, csrfToken: 'account-b' }; h.reset();
  resolve({ moments: moments('private'), cursor: 'old', hasMore: true }); await loading;
  assert.equal(h.state.moments.length, 0);
  assert.equal(h.state.cursor, null);
  assert.equal(h.state.feedLoaded, false);
});

test('confirmed deletion during pagination cannot return through captured rows or a stale API response', async () => {
  let finish;
  let calls = 0;
  const h = harness(async () => ++calls === 1
    ? { moments: moments('own', 18, 'me'), cursor: 'next', hasMore: true }
    : new Promise(resolve => { finish = resolve; }));
  h.state.feedScope = 'history';
  await h.load();
  const pending = h.load(false, true);
  h.deletedMomentIds.add('own-0');
  h.state.moments = h.state.moments.filter(moment => moment.id !== 'own-0');
  finish({ moments: [...moments('own', 1, 'me'), ...moments('older', 18)], cursor: null, hasMore: false });
  await pending;
  assert.equal(h.state.moments.some(moment => moment.id === 'own-0'), false);
  assert.equal(h.state.feedBuffer.some(moment => moment.id === 'own-0'), false);
  assert.equal(h.state.feedError, '');
});

test('changing scope starts a fresh cursor and ignores a delayed prior request error', async () => {
  let rejectFirst;
  const calls = [];
  const h = harness(path => {
    calls.push(new URL(path, 'http://local.test'));
    if (calls.length === 1) return new Promise((_, reject) => { rejectFirst = reject; });
    return Promise.resolve({ moments: moments('history'), cursor: null, hasMore: false });
  });
  const first = h.load();
  h.state.feedScope = 'history'; await h.load(true);
  rejectFirst(new Error('old feed error')); await first;
  assert.equal(calls[0].pathname, '/api/feed');
  assert.equal(calls[1].pathname, '/api/history');
  assert.equal(calls[1].searchParams.has('cursor'), false);
  assert.equal(h.state.feedError, '');
  assert.equal(h.state.moments.length, 18);
  assert.ok(h.state.moments.every(item => item.id.startsWith('history-')));
});

test('repeated cursors stop pagination and network retries preserve existing rows', async () => {
  let calls = 0;
  const h = harness(async () => {
    calls++;
    if (calls === 1) return { moments: moments('first'), cursor: 'same', hasMore: true };
    if (calls === 2) throw new Error('offline');
    return { moments: moments('second'), cursor: 'same', hasMore: true };
  });
  h.state.feedPerson = 'friend'; await h.load(); await h.load(false, true);
  assert.equal(h.state.moments.length, 18);
  assert.equal(h.state.feedError, 'offline');
  await h.load(false, true);
  assert.equal(calls, 3);
  assert.equal(h.state.moments.length, 36);
  assert.equal(h.state.feedPagingBlocked, true);
  assert.equal(h.state.cursor, null);
  assert.match(h.state.feedError, /mốc ảnh tiếp theo/);
  await h.load(false, true);
  assert.equal(calls, 3);
});

test('load more passes overlapping latest/history rows and adds 18 new photos in one click', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(new URL(path, 'http://local.test'));
    if (calls.length === 1) return { moments: moments('latest'), cursor: null, hasMore: false };
    if (calls.length === 2) return { moments: moments('latest'), cursor: 'older', hasMore: true };
    return { moments: moments('older'), cursor: null, hasMore: false };
  });
  await h.load();
  assert.equal(calls.length, 1);
  await h.load(false, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].pathname, '/api/history');
  assert.equal(calls[1].searchParams.has('cursor'), false);
  assert.equal(calls[2].searchParams.get('cursor'), 'older');
  assert.equal(h.state.moments.length, 36);
  assert.equal(new Set(h.state.moments.map(item => item.id)).size, 36);
  assert.equal(h.state.feedError, '');
  assert.equal(h.state.hasMore, false);
});

test('one click fills 18 unique rows across partial pages and buffers the excess', async () => {
  let calls = 0;
  const h = harness(async () => {
    if (++calls === 1) return { moments: moments('first'), cursor: 'part-a', hasMore: true };
    if (calls === 2) return { moments: [...moments('first'), ...moments('a', 4)], cursor: 'part-b', hasMore: true };
    return { moments: [...moments('a', 4), ...moments('b', 16)], cursor: null, hasMore: false };
  });
  await h.load(); await h.load(false, true);
  assert.equal(calls, 3);
  assert.equal(h.state.moments.length, 36);
  assert.equal(h.state.feedBuffer.length, 2);
  assert.deepEqual(Array.from(h.state.feedBuffer, item => item.id), ['b-14', 'b-15']);
  await h.load(false, true);
  assert.equal(calls, 3);
  assert.equal(h.state.moments.length, 38);
});

test('duplicate-only continuation is bounded and keeps the next valid cursor for another click', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(new URL(path, 'http://local.test'));
    return { moments: moments('same'), cursor: `page-${calls.length}`, hasMore: true };
  });
  await h.load(); await h.load(false, true);
  assert.equal(calls.length, 5, 'A click fetches at most four pages, even if all are duplicates.');
  assert.equal(h.state.moments.length, 18);
  assert.equal(h.state.cursor, 'page-5');
  assert.equal(h.state.feedPagingBlocked, false);
  await h.load(false, true);
  assert.equal(calls[5].searchParams.get('cursor'), 'page-5');
  assert.equal(calls.length, 9);
});

test('continuation failure keeps partial photos and retries only the failed page', async () => {
  const calls = [];
  const h = harness(async path => {
    calls.push(new URL(path, 'http://local.test'));
    if (calls.length === 1) return { moments: moments('first'), cursor: 'partial', hasMore: true };
    if (calls.length === 2) return { moments: moments('partial', 3), cursor: 'failed-page', hasMore: true };
    if (calls.length === 3) throw new Error('temporary history error');
    return { moments: moments('after-retry', 5), cursor: null, hasMore: false };
  });
  await h.load(); await h.load(false, true);
  assert.equal(h.state.moments.length, 21);
  assert.equal(h.state.feedError, 'temporary history error');
  assert.equal(h.state.cursor, 'failed-page');
  await h.load(false, true);
  assert.equal(calls[3].searchParams.get('cursor'), 'failed-page');
  assert.equal(h.state.moments.length, 26);
  assert.equal(h.state.feedError, '');
});

test('opening an already loaded feed stays cached until the user asks to refresh', async () => {
  let calls = 0;
  const h = harness(async () => ({ moments: moments(`page${++calls}`), cursor: null, hasMore: false }));
  await h.load(); await h.load();
  assert.equal(calls, 1);
  await h.load(true);
  assert.equal(calls, 2, 'A forced reload remains available for the explicit refresh control.');
});

test('feed refresh has no background timer and stays available through the explicit refresh control', () => {
  assert.doesNotMatch(source, /setInterval\(\s*(?:refreshVisibleHome|loadFeed)/);
  assert.match(source, /#refresh-feed'\)\.addEventListener\('click', \(\) => loadFeed\(true\)\)/);
});


test('refresh keeps cached rows visible until replacement arrives and preserves them on failure', async () => {
  let rejectRefresh;
  let calls = 0;
  const h = harness(() => ++calls === 1 ? Promise.resolve({ moments: moments('cached'), hasMore: false })
    : new Promise((_, reject) => { rejectRefresh = reject; }));
  await h.load();
  const refresh = h.load(true);
  assert.equal(h.state.moments[0].id, 'cached-0');
  rejectRefresh(new Error('offline')); await refresh;
  assert.equal(h.state.moments.length, 18);
  assert.equal(h.state.moments[0].id, 'cached-0');
  assert.equal(h.state.feedError, 'offline');
});

test('a read started before publication retains the new post and deduplicates its later server copy', async () => {
  let resolve;
  let calls = 0;
  const h = harness(() => ++calls === 1 ? new Promise(done => { resolve = done; })
    : Promise.resolve({ moments: [{ id: 'published', userId: 'self', imageUrl: 'https://cdn.example/final.jpg' }, ...moments('old')], hasMore: false }));
  const pending = h.load();
  const post = { id: 'published', userId: 'self', imageUrl: 'data:image/jpeg;base64,local' };
  h.state.publishedMoments = [post]; h.state.moments = [post];
  resolve({ moments: moments('old'), hasMore: false }); await pending;
  assert.equal(h.state.moments[0].id, 'published');
  assert.equal(h.state.publishedMoments.length, 1);
  await h.load(true);
  assert.equal(h.state.moments[0].imageUrl, 'https://cdn.example/final.jpg');
  assert.equal(h.state.publishedMoments.length, 0);
  assert.equal(h.state.moments.filter(item => item.id === 'published').length, 1);
});
