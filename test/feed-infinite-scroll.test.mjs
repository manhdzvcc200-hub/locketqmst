import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const section = (name, next) => source.split(`// ${name}_BEGIN`)[1]?.split(`// ${name}_END`)[0];
const helpers = section('FEED_HELPERS');
const canLoadMore = source.slice(source.indexOf('function canLoadMoreFeed()'), source.indexOf('\nfunction renderFeedProgress'));
const loading = section('FEED_LOADING');
const infiniteScroll = section('FEED_INFINITE_SCROLL');
assert.ok(helpers && canLoadMore && loading && infiniteScroll);

class Sentinel {
  top = 20_000;
  getBoundingClientRect() { return { top: this.top }; }
}

function harness({ observer = true, api } = {}) {
  const state = {
    session: { authenticated: true, csrfToken: 'account-a' }, page: 'feed', moments: [], feedBuffer: [],
    feedLoaded: false, feedLoading: false, feedError: '', cursor: null, hasMore: false,
    feedPhase: 'latest', feedScope: 'latest', feedPerson: '', feedPagingBlocked: false,
    feedQuery: '', feedGrid: false, feedVideos: false, feedMine: false, feedDays: 0,
    status: { capabilities: { history: true } },
  };
  const sentinel = new Sentinel();
  const nodes = new Map();
  const events = new Map();
  const frames = [];
  const requests = [];
  const document = { visibilityState: 'visible', addEventListener() {} };
  let intersectionCallback;
  class FakeIntersectionObserver {
    constructor(callback, options) { intersectionCallback = callback; this.options = options; }
    observe(node) { this.node = node; }
  }
  const window = {
    innerHeight: 800,
    addEventListener(name, callback) { const list = events.get(name) || []; list.push(callback); events.set(name, list); },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
  };
  const context = vm.createContext({
    state, AbortController, URLSearchParams, window, badges: { load() {} },
    document,
    ...(observer ? { IntersectionObserver: FakeIntersectionObserver } : {}),
    api: async (path, body, options) => { requests.push({ path, body, options }); return api(path, body, options, requests.length); },
    feedCards: new Map(), loadedFeedPages: new Set(), deletedMomentIds: new Set(), message: error => error.message,
    loadFriends() {}, updateFeedPeople() {}, renderFeed() {}, renderFeedProgress() {}, loadingState() {},
    $: selector => {
      if (!nodes.has(selector)) nodes.set(selector, selector === '#feed-sentinel' ? sentinel : {
        addEventListener(name, callback) { events.set(`main:${name}`, [callback]); }, hidden: false, disabled: false, textContent: '', classList: { toggle() {} }, setAttribute() {},
      });
      return nodes.get(selector);
    },
  });
  vm.runInContext(`let feedController, feedRequestId = 0;\n${helpers}\n${canLoadMore}\n${loading}\n${infiniteScroll}\nthis.feed = { loadFeed, resetFeedPaging, scheduleFeedScroll, watchFeedScroll };`, context);
  const feed = context.feed;
  feed.watchFeedScroll();
  async function flushFrame() {
    const frame = frames.shift();
    if (frame) frame(0);
    await new Promise(resolve => setImmediate(resolve));
  }
  function nearEnd() {
    sentinel.top = 500;
    if (intersectionCallback) intersectionCallback([{ isIntersecting: true }]);
    else for (const callback of events.get('scroll') || []) callback();
  }
  function scroll() { for (const callback of events.get('scroll') || []) callback(); }
  return { state, feed, requests, frames, events, sentinel, document, nearEnd, scroll, flushFrame, observerCallback: () => intersectionCallback };
}

const moments = (prefix, count = 18) => Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index}`, userId: 'friend' }));
const initialPage = { moments: moments('latest'), cursor: 'older-1', hasMore: true };

test('a near-end sentinel automatically requests and appends the next page', async () => {
  const h = harness({ api: async (_path, _body, _options, call) => call === 1 ? initialPage : { moments: moments('older'), cursor: null, hasMore: false } });
  await h.feed.loadFeed();
  assert.equal(h.requests.length, 1);
  h.nearEnd(); await h.flushFrame();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].path, '/api/feed?limit=18&cursor=older-1');
  assert.equal(h.state.moments.length, 36);
  assert.equal(new Set(h.state.moments.map(row => row.id)).size, 36);
});

test('scroll events coalesce into one frame and busy requests cannot overlap', async () => {
  let finish;
  const h = harness({ observer: false, api: (_path, _body, _options, call) => call === 1
    ? Promise.resolve(initialPage)
    : new Promise(resolve => { finish = resolve; }) });
  h.state.feedScope = 'history';
  await h.feed.loadFeed();
  h.sentinel.top = 500;
  h.scroll(); h.scroll(); h.scroll();
  assert.equal(h.frames.length, 1);
  await h.flushFrame();
  assert.equal(h.requests.length, 2);
  h.scroll(); h.scroll(); await h.flushFrame();
  assert.equal(h.requests.length, 2, 'A visible sentinel while loading does not start another request.');
  finish({ moments: moments('older'), cursor: null, hasMore: false });
  await new Promise(resolve => setImmediate(resolve));
  h.scroll(); await h.flushFrame();
  assert.equal(h.requests.length, 2);
});

const browseModes = { feedGrid: true, feedQuery: 'private search', feedVideos: true, feedMine: true, feedDays: 7 };

test('error, exhausted history, hidden document, other page, guest, gallery and filters stop automatic loading', async () => {
  const blockers = [
    ['error', state => { state.feedError = 'offline'; }],
    ['end', state => { state.hasMore = false; state.cursor = null; state.feedPhase = 'history'; state.status.capabilities.history = false; }],
    ['hidden document', (_state, h) => { h.document.visibilityState = 'hidden'; }],
    ['other page', state => { state.page = 'friends'; }],
    ['guest', state => { state.session.authenticated = false; }],
    ...Object.entries(browseModes).map(([key, value]) => [key, state => { state[key] = value; }]),
    ['blocked cursor', state => { state.feedPagingBlocked = true; }],
  ];
  for (const [label, block] of blockers) {
    const h = harness({ api: async () => initialPage });
    await h.feed.loadFeed();
    block(h.state, h);
    h.nearEnd(); await h.flushFrame();
    assert.equal(h.requests.length, 1, `${label} must suppress a new automatic request.`);
  }
});

test('manual loading in gallery or filters reads one page per click, even with duplicates or a short page', async () => {
  for (const [key, value] of Object.entries(browseModes)) {
    const h = harness({ api: async (_path, _body, _options, call) => {
      if (call === 1) return { moments: moments('latest'), hasMore: false };
      if (call === 2) return { moments: moments('latest'), cursor: 'older-1', hasMore: true };
      return { moments: moments('older', 1), cursor: 'older-2', hasMore: true };
    } });
    await h.feed.loadFeed();
    h.state[key] = value;
    h.nearEnd(); await h.flushFrame();
    await h.feed.loadFeed(false, true);
    assert.equal(h.requests.length, 2, key);
    assert.equal(h.requests[1].path, '/api/history?limit=18');
    assert.equal(h.requests[1].body, undefined);
    assert.equal(h.state.moments.length, 18);
    await h.feed.loadFeed(false, true);
    await h.flushFrame();
    assert.equal(h.requests.length, 3, key);
    assert.equal(h.requests[2].path, '/api/history?limit=18&cursor=older-1');
    assert.equal(h.state.moments.length, 19);
    assert.equal(h.state.cursor, 'older-2');
  }
});

test('leaving, hiding or filtering the feed while a page is in flight stops the automatic batch', async () => {
  for (const [key, value] of Object.entries({ ...browseModes, page: 'friends', visibilityState: 'hidden' })) {
    let finish;
    const h = harness({ api: async (_path, _body, _options, call) => {
      if (call === 1) return initialPage;
      if (call === 2) return new Promise(resolve => { finish = resolve; });
      return { moments: [], hasMore: false };
    } });
    await h.feed.loadFeed();
    h.nearEnd(); await h.flushFrame();
    if (key === 'visibilityState') h.document.visibilityState = value;
    else h.state[key] = value;
    finish({ moments: moments('older', 1), cursor: 'older-2', hasMore: true });
    await new Promise(resolve => setImmediate(resolve));
    await h.flushFrame();
    assert.equal(h.requests.length, 2, key);
    assert.equal(h.state.cursor, 'older-2');
    assert.equal(h.state.moments.length, 19);
  }
});

test('the scroll fallback works when IntersectionObserver is unavailable', async () => {
  const h = harness({ observer: false, api: async (_path, _body, _options, call) => call === 1 ? initialPage : { moments: moments('older'), cursor: null, hasMore: false } });
  await h.feed.loadFeed();
  h.nearEnd(); await h.flushFrame();
  assert.equal(h.requests.length, 2);
  assert.equal(h.state.moments.length, 36);
});

test('an account change while a page is pending ignores its private response', async () => {
  let finish;
  const h = harness({ api: (_path, _body, _options, call) => call === 1
    ? Promise.resolve(initialPage)
    : new Promise(resolve => { finish = resolve; }) });
  await h.feed.loadFeed();
  h.nearEnd(); await h.flushFrame();
  assert.equal(h.requests.length, 2);
  h.state.session = { authenticated: false, csrfToken: 'account-b' };
  h.feed.resetFeedPaging();
  finish({ moments: moments('private'), cursor: null, hasMore: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.moments.length, 0);
  assert.equal(h.state.feedLoaded, false);
});

test('empty and duplicate continuations do not schedule repeated automatic draining', async () => {
  for (const kind of ['empty', 'duplicate']) {
    const h = harness({ api: async (_path, _body, _options, call) => {
      if (call === 1) return { moments: moments('latest'), cursor: null, hasMore: false };
      return { moments: kind === 'empty' ? [] : moments('latest'), cursor: `history-${call}`, hasMore: true };
    } });
    await h.feed.loadFeed();
    assert.equal(h.frames.length, 1, 'Initial content schedules one viewport fill check.');
    h.nearEnd();
    await h.flushFrame();
    assert.equal(h.requests.length, 5, 'One automatic continuation is bounded to the loader’s four history-page cap.');
    assert.equal(h.state.moments.length, 18, `${kind} history rows do not enlarge the feed.`);
    assert.equal(h.frames.length, 0, 'A continuation with no new rows schedules no automatic follow-up.');
  }
});

