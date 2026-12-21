import test from 'node:test';
import assert from 'node:assert/strict';
import { createFrameFavorites, createFrameFavoriteButton } from '../public/frame-favorites.js';

const KEY = 'luma.favorite-frames.v1';
function memoryStorage(initial) {
  const data = new Map(initial === undefined ? [] : [[KEY, initial]]);
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
}

test('favorites survive a reload independently for single frames, PTB assets and themes', () => {
  const storage = memoryStorage(), first = createFrameFavorites({ storage });
  for (const kind of ['single', 'booth', 'theme']) {
    assert.deepEqual(first.toggle(kind, `${kind}-one`), { favorite: true, persisted: true });
  }
  const reopened = createFrameFavorites({ storage });
  for (const kind of ['single', 'booth', 'theme']) {
    assert.equal(reopened.has(kind, `${kind}-one`), true);
    assert.equal(reopened.has(kind, 'unselected'), false);
    assert.equal(reopened.has(kind, 'single-one'), kind === 'single');
  }
  assert.deepEqual(reopened.toggle('booth', 'booth-one'), { favorite: false, persisted: true });
  assert.equal(createFrameFavorites({ storage }).has('booth', 'booth-one'), false);
  assert.equal(createFrameFavorites({ storage }).has('single', 'single-one'), true);
});

test('favorites move first in catalog order without mutating items or the original array', () => {
  const favorites = createFrameFavorites({ storage: memoryStorage() });
  const items = Object.freeze(['one', 'two', 'three', 'four'].map(id => Object.freeze({ id })));
  favorites.toggle('single', 'four'); favorites.toggle('single', 'two');
  const ordered = favorites.order('single', items);
  assert.deepEqual(ordered.map(item => item.id), ['two', 'four', 'one', 'three']);
  assert.equal(ordered[0], items[1]);
  assert.deepEqual(items.map(item => item.id), ['one', 'two', 'three', 'four']);
  assert.deepEqual(favorites.order('booth', items), items);
  favorites.toggle('single', 'two'); favorites.toggle('single', 'four');
  assert.deepEqual(favorites.order('single', items), items);
});

test('a second open tab preserves newer favorites when saving its own change', () => {
  const storage = memoryStorage(), web = createFrameFavorites({ storage }), pwa = createFrameFavorites({ storage });
  web.has('single', 'one'); pwa.has('single', 'one');
  web.toggle('single', 'one'); pwa.toggle('booth', 'two');
  web.toggle('single', 'three'); pwa.toggle('single', 'one');
  const reopened = createFrameFavorites({ storage });
  assert.equal(reopened.has('single', 'one'), false);
  assert.equal(reopened.has('single', 'three'), true);
  assert.equal(reopened.has('booth', 'two'), true);
});

test('a temporary write failure retains pending choices when storage becomes writable again', () => {
  const storage = memoryStorage(), write = storage.setItem;
  storage.setItem = () => { throw new Error('quota'); };
  const favorites = createFrameFavorites({ storage });
  assert.equal(favorites.toggle('single', 'one').persisted, false);
  storage.setItem = write;
  assert.equal(favorites.toggle('single', 'two').persisted, true);
  const reopened = createFrameFavorites({ storage });
  assert.equal(reopened.has('single', 'one'), true);
  assert.equal(reopened.has('single', 'two'), true);
});

test('corrupt or unsupported storage starts empty and the next toggle saves a valid document', () => {
  for (const raw of ['{', 'null', '[]', JSON.stringify({ version: 2, single: ['old'], booth: [], theme: [] }),
    JSON.stringify({ version: 1, single: 'old', booth: [], theme: [] }), 'x'.repeat(256 * 1024 + 1)]) {
    const storage = memoryStorage(raw), favorites = createFrameFavorites({ storage });
    assert.equal(favorites.has('single', 'old'), false);
    assert.deepEqual(favorites.toggle('single', 'new'), { favorite: true, persisted: true });
    assert.deepEqual(JSON.parse(storage.data.get(KEY)), { version: 1, single: ['new'], booth: [], theme: [] });
  }
});

test('saved identifiers are validated, deduplicated and bounded before entering the picker', () => {
  const raw = JSON.stringify({ version: 1, single: ['okay', 'okay', null, {}, '../bad', '<script>', '', 'x'.repeat(129)],
    booth: Array.from({ length: 510 }, (_, index) => `frame-${index}`), theme: ['cloud'] });
  const favorites = createFrameFavorites({ storage: memoryStorage(raw) });
  assert.equal(favorites.has('single', 'okay'), true);
  for (const id of ['../bad', '<script>', '', 'x'.repeat(129)]) assert.equal(favorites.has('single', id), false);
  assert.equal(favorites.has('booth', 'frame-499'), true);
  assert.equal(favorites.has('booth', 'frame-500'), false);
  assert.throws(() => favorites.toggle('unknown', 'okay'), TypeError);
  assert.throws(() => favorites.toggle('single', '<script>'), TypeError);
});

test('unavailable reads or writes preserve in-memory choices and explicitly report no persistence', () => {
  for (const storage of [null, { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } },
    { getItem() { return null; }, setItem() { throw new Error('quota'); } }]) {
    const favorites = createFrameFavorites({ storage });
    assert.deepEqual(favorites.toggle('single', 'kept'), { favorite: true, persisted: false });
    assert.equal(favorites.has('single', 'kept'), true);
    assert.deepEqual(favorites.toggle('single', 'kept'), { favorite: false, persisted: false });
  }
});

test('the favorite button uses separate accessible state and never interpolates the frame name into SVG markup', () => {
  const originalDocument = globalThis.document;
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.attributes = {}; this.listeners = {}; }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    append(child) { this.children.push(child); }
    addEventListener(type, callback) { this.listeners[type] = callback; }
  }
  globalThis.document = { createElement: tag => new Element(tag) };
  try {
    const events = [], notices = [], favorites = createFrameFavorites({ storage: null });
    const control = createFrameFavoriteButton({ kind: 'single', id: 'frame', name: '<img onerror=alert(1)>', favorites,
      onChange: result => events.push(result), notify: (...args) => notices.push(args) });
    assert.equal(control.button.type, 'button');
    assert.equal(control.button.className, 'frame-favorite');
    assert.equal(control.button.attributes['aria-pressed'], 'false');
    assert.equal(control.button.children[0].textContent, 'Yêu thích');
    assert.match(control.button.innerHTML, /aria-hidden="true"/);
    assert.doesNotMatch(control.button.innerHTML, /onerror|<img/);
    control.button.listeners.click();
    assert.equal(control.button.attributes['aria-pressed'], 'true');
    assert.equal(control.button.children[0].textContent, 'Đã lưu');
    assert.deepEqual(events, [{ favorite: true, persisted: false }]);
    assert.equal(notices.length, 1); assert.equal(notices[0][1], true);
    favorites.toggle('single', 'frame'); control.sync();
    assert.equal(control.button.attributes['aria-pressed'], 'false');
    assert.equal(events.length, 1, 'sync does not fire the selection or change callback');
  } finally { globalThis.document = originalDocument; }
});
