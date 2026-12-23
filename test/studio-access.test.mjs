import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudio, CAPTION_LIBRARY } from '../public/studio.js';

class Element {
  constructor(tag, document) {
    this.tagName = tag; this.ownerDocument = document; this.children = []; this.parentElement = null;
    this.className = ''; this.attributes = new Map(); this.listeners = new Map(); this.dataset = {}; this.style = {}; this.value = ''; this.hidden = false;
    this.classList = {
      contains: name => this.className.split(' ').includes(name),
      toggle: (name, on) => { const names = new Set(this.className.split(' ').filter(Boolean)); on ? names.add(name) : names.delete(name); this.className = [...names].join(' '); },
      add: name => this.classList.toggle(name, true), remove: (...names) => names.forEach(name => this.classList.toggle(name, false)),
    };
  }
  append(...items) { for (const item of items) { item.parentElement = this; this.children.push(item); } }
  insertBefore(item, next) { item.parentElement = this; this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, item); }
  get lastElementChild() { return this.children.at(-1) || null; }
  prepend(item) { item.parentElement = this; this.children.unshift(item); }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(item => item !== this); }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  removeAttribute(key) { this.attributes.delete(key); }
  addEventListener(name, callback) { this.listeners.set(name, [...this.listeners.get(name) || [], callback]); }
  removeEventListener(name, callback) { this.listeners.set(name, (this.listeners.get(name) || []).filter(item => item !== callback)); }
  fire(name) { for (const callback of this.listeners.get(name) || []) callback({ target: this, preventDefault() {} }); }
  querySelectorAll(selector) {
    const parts = selector.split(' '), leaf = parts.at(-1);
    const matches = (node, value) => value.startsWith('.') ? node.classList.contains(value.slice(1)) : node.tagName === value;
    const children = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
    if (selector === '*') return children;
    return children.filter(child => matches(child, leaf) && (parts.length === 1 || (() => {
      for (let parent = child.parentElement; parent; parent = parent.parentElement) if (matches(parent, parts[0])) return true;
      return false;
    })()));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getContext() {
    return this.context ||= new Proxy({ measureText: text => ({ width: text.length * 24 }),
      filter: 'none', direction: 1, save() { this.before = this.direction; }, restore() { this.direction = this.before; },
      scale(x) { this.direction *= Math.sign(x); },
      drawImage: source => { this.pixels = this.context.direction * (source.pixels || 1); },
      createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }) },
    { get: (value, key) => value[key] ?? (() => {}) });
  }
  toBlob(callback, type) { callback(new Blob([String(this.pixels)], { type })); }
}

function harness(t, options = {}) {
  const previous = globalThis.document, previousImage = globalThis.Image;
  const document = { createElement: tag => new Element(tag, document) };
  globalThis.document = document;
  globalThis.Image = class {};
  const mount = document.createElement('div'), canvas = document.createElement('canvas'), notices = [];
  const studio = createStudio({ canvas, mount, notify: text => notices.push(text), ...options });
  t.after(() => { studio.destroy(); globalThis.document = previous; globalThis.Image = previousImage; });
  return { canvas, studio, mount, notices, library: () => mount.querySelector('.studio-caption-library'),
    pill: () => mount.querySelectorAll('.studio-caption-pill-button').find(button => button.dataset.value === CAPTION_LIBRARY.find(caption => !caption.tool).id),
    advanced: () => mount.querySelector('.studio-caption-advanced') };
}

test('deferred editor accepts edits before opening, builds once and only syncs changed groups', t => {
  const tabs = [];
  const h = harness(t, { deferControls: true, onTabChange: name => tabs.push(name) });
  h.studio.setFeatures({ fancyCaptions: true, photoboothFrames: true });
  h.studio.setSource({ width: 1024, height: 1024 });
  h.studio.setText('Chào buổi sáng');
  h.studio.setPublicFrames([{ id: 'first', imageUrl: '/assets/optimized/test.webp' }]);
  assert.equal(h.studio.openTab('unknown'), false);
  assert.equal(h.mount.children.length, 0);
  h.studio.openTab('decorate');
  assert.deepEqual(tabs, ['decorate']);
  assert.equal(h.mount.querySelector('textarea').value, 'Chào buổi sáng');
  assert.equal(h.mount.querySelector('.studio-public-frame'), null);
  const first = h.library().querySelectorAll('.studio-caption-pill-button');
  assert.equal(first.length, CAPTION_LIBRARY.filter(item => item.group === 'General').length);
  let writes = 0;
  for (const button of first) {
    const set = button.setAttribute.bind(button);
    button.setAttribute = (key, value) => { if (key === 'aria-pressed') writes++; set(key, value); };
  }
  h.studio.setText('Đang gõ');
  assert.equal(writes, 0);
  h.studio.openTab('frames');
  assert.equal(h.mount.querySelector('.studio-public-frame').dataset.value, 'first');
  h.studio.openTab('decorate');
  assert.equal(h.mount.children.length, 1);
  assert.equal(h.library().querySelector('.studio-caption-pill-button'), first[0]);
  const search = h.library().querySelector('.studio-frame-search');
  search.value = 'dang ban tuong tu'; search.fire('input');
  const match = h.library().querySelectorAll('.studio-caption-pill-button').find(button => button.getAttribute('aria-label').includes('Đang bận tương tư'));
  assert.ok(match && !match.hidden && !match.parentElement.parentElement.hidden);
  assert.equal(h.library().querySelectorAll('.studio-caption-pill-button').length, first.length + 1);
  match.fire('click');
  assert.equal(h.studio.getSettings().textTemplate, match.dataset.value);
  h.studio.setFeatures({ basicCaptions: true });
  assert.equal(match.parentElement.parentElement.hidden, true);
  assert.equal(h.studio.getNativeCaption(), null);
  h.studio.destroy();
  assert.equal(h.studio.openTab('decorate'), false);
});

function trackObserver(t) {
  const previous = globalThis.IntersectionObserver;
  let observer;
  globalThis.IntersectionObserver = class {
    constructor(fn) { this.fire = target => fn([{ target, isIntersecting: true }]); observer = this; }
    observe(node) { this.target = node; }
    disconnect() { this.target = null; }
  };
  t.after(() => { if (previous) globalThis.IntersectionObserver = previous; else delete globalThis.IntersectionObserver; });
  return () => observer;
}

test('caption search pages broad results in library order and reuses previously selected matches', t => {
  const getObserver = trackObserver(t);
  const h = harness(t, { deferControls: true });
  h.studio.setFeatures({ fancyCaptions: true });
  h.studio.openTab('decorate');
  const library = h.library();
  const search = library.querySelector('.studio-frame-search');
  const find = text => { search.value = text; search.fire('input'); };
  const pills = () => library.querySelectorAll('.studio-caption-pill-button');
  const visible = () => pills().filter(button => !button.hidden && !button.parentElement.parentElement.hidden);
  const general = pills();
  find('a');
  assert.equal(visible().length, 24);
  assert.ok(pills().length <= general.length + 24);
  const observer = getObserver();
  observer.fire(observer.target);
  assert.equal(visible().length, 48);
  const old = observer.target;
  find('ĐANG BẬN TƯƠNG TƯ');
  observer.fire(old);
  assert.equal(visible().length, 1);
  const [match] = visible();
  match.fire('click');
  find('dang');
  assert.ok(visible().includes(match));
  assert.equal(match.getAttribute('aria-pressed'), 'true');
  library.querySelectorAll('.studio-library-category').find(item => item.dataset.category === match.dataset.category).fire('click');
  assert.deepEqual(visible().map(button => button.dataset.value), CAPTION_LIBRARY.filter(c => c.group === match.dataset.category).map(c => c.id));
  assert.equal(search.value, '');
  h.studio.setFeatures({ basicCaptions: true });
  find('dang ban tuong tu');
  assert.equal(visible().length, 0);
  find('');
  assert.deepEqual(visible(), general);
  assert.equal(observer.target, null);
});

test('frame search covers unmounted entries, scrolling appends, clearing invalidates the old batch', t => {
  const getObserver = trackObserver(t);
  const h = harness(t, { deferControls: true });
  h.studio.setFeatures({ photoboothFrames: true });
  h.studio.setPublicFrames(Array.from({ length: 60 }, (_, i) => ({
    name: 'Mẫu ' + i, id: 'f' + i, imageUrl: '/assets/optimized/test' + i + '.webp',
  })));
  h.studio.openTab('frames');
  const observer = getObserver();
  const grid = h.mount.querySelector('.studio-public-frame-grid');
  const first = grid.children[0];
  assert.equal(grid.children.length, 24);
  observer.fire(observer.target);
  assert.equal(grid.children.length, 48);
  assert.equal(grid.children[0], first);
  const old = observer.target;
  const search = h.mount.querySelector('.studio-frame-library').querySelector('.studio-frame-search');
  search.value = 'mau 59'; search.fire('input');
  assert.equal(grid.children.length, 1);
  assert.equal(grid.children[0].dataset.value, 'f59');
  observer.fire(old);
  assert.equal(grid.children.length, 1);
  search.value = ''; search.fire('input');
  assert.equal(grid.children[0], first);
  const last = observer.target;
  h.studio.setPublicFrames([]);
  observer.fire(last);
  assert.equal(observer.target, null);
  assert.equal(h.mount.querySelector('.studio-public-frame'), null);
});

test('Lật ngang is opt-in and applies the same orientation to review, download and upload', async t => {
  const { canvas, studio, mount } = harness(t);
  const flip = mount.querySelectorAll('button').find(button => button.textContent === 'Lật ngang');
  studio.setSource({ width: 1024, height: 1024 });
  for (const direction of [1, -1, 1]) {
    assert.equal(canvas.pixels, direction);
    assert.equal(flip.getAttribute('aria-pressed'), String(direction === -1));
    for (const type of ['image/png', 'image/jpeg']) {
      const blob = await studio.getBlob({ type });
      assert.equal(await blob.text(), String(direction));
      assert.equal(canvas.pixels, direction);
    }
    flip.fire('click');
  }
});

test('before sign-in plain text is available while all preset caption paths stay locked', t => {
  const h = harness(t);
  h.studio.setText('Caption thường của tôi');
  assert.equal(h.library().hidden, true);
  assert.equal(h.advanced().hidden, true);
  h.pill().fire('click');
  assert.equal(h.studio.getSettings().text, 'Caption thường của tôi', 'A forced click cannot apply a hidden Gold caption.');
  assert.equal(h.studio.getNativeCaption(), null);
  assert.match(h.notices.at(-1), /dành cho Gold\./);
});

test('custom PTB frames require paid access and disappear from the photo on downgrade', t => {
  const h = harness(t);
  h.studio.setCreativeContent({ frames: [{ id: 'custom-ptb', name: 'Khung PTB riêng', layout: 'grid',
    background: '#ffffff', border: '#ffffff', textColor: '#111111', label: '', decoration: 'none', enabled: true }] });
  let frameButton = h.mount.querySelector('.studio-community-frame');
  frameButton.fire('click');
  assert.equal(h.studio.getSettings().frame, 'none');
  h.studio.setFeatures({ fancyCaptions: true, photoboothFrames: true });
  frameButton = h.mount.querySelector('.studio-community-frame');
  frameButton.fire('click');
  assert.equal(h.studio.getSettings().frame, 'custom');
  h.studio.setFeatures({});
  assert.equal(h.studio.getSettings().frame, 'none');
  assert.equal(h.studio.getSettings().customFrame, null);
  frameButton.fire('click');
  assert.equal(h.studio.getSettings().frame, 'none', 'A stale custom frame button cannot restore the revoked overlay.');
});

test('Gold captions unlock and downgrading removes styling while retaining the user text', t => {
  const h = harness(t);
  h.studio.setFeatures({ fancyCaptions: true, photoboothFrames: true });
  assert.equal(h.library().hidden, false);
  assert.equal(h.advanced().hidden, false);
  h.pill().fire('click');
  const text = h.studio.getSettings().text;
  assert.ok(text);
  assert.equal(h.studio.getSettings().textStyle, 'pill');
  assert.ok(h.studio.getNativeCaption());
  h.studio.setFeatures({ fancyCaptions: false, photoboothFrames: false });
  assert.equal(h.library().hidden, true);
  assert.equal(h.studio.getSettings().text, text);
  assert.equal(h.studio.getSettings().textStyle, 'shadow');
  assert.equal(h.studio.getSettings().textTemplate, 'custom');
  assert.equal(h.studio.getNativeCaption(), null);
  h.pill().fire('click');
  assert.equal(h.studio.getSettings().textStyle, 'shadow');
});

test('signed-in Free can choose basic captions while premium groups remain locked', t => {
  const h = harness(t);
  h.studio.setFeatures({ basicCaptions:true });
  assert.equal(h.library().hidden, false);
  assert.equal(h.advanced().hidden, true);
  const groups = h.library().querySelectorAll('.studio-library-category').filter(button => !button.hidden);
  assert.deepEqual(groups.map(button => button.dataset.category), ['General', 'Tâm trạng & Bất ổn', 'Daily & Đời thường', 'Tâm trạng']);
  const pills = h.library().querySelectorAll('.studio-caption-pill-button');
  const daily = pills.find(button => button.dataset.category === 'Daily & Đời thường');
  daily.fire('click');
  assert.equal(h.studio.getSettings().textTemplate, daily.dataset.value);
  assert.equal(h.studio.getNativeCaption(), null);
  pills.find(button => button.dataset.category === 'Chứng nhận của Locket').fire('click');
  assert.equal(h.studio.getSettings().textTemplate, daily.dataset.value);
  assert.equal(h.mount.querySelector('.studio-frame-library').hidden, true);
});

test('Gold finishes use their respective frame and caption permissions and are removed on downgrade', t => {
  const h = harness(t);
  const gold = { fancyCaptions:true, photoboothFrames:true, basicCaptions:true };
  const buttons = h.mount.querySelectorAll('.studio-choice');
  const press = value => buttons.find(button => button.dataset.value === value).fire('click');
  const controls = value => buttons.find(button => button.dataset.value === value).parentElement.parentElement;
  const frames = controls('holo'), captions = controls('neon');
  h.studio.setFeatures(gold);
  assert.equal(frames.hidden, false);
  assert.equal(captions.hidden, false);
  h.studio.setSource({ width:1024, height:1024 });
  h.studio.setText('Hôm nay');
  assert.equal(h.mount.querySelector('.studio-frame-library').hidden, false);
  assert.equal(h.studio.openTab('stickers'), true);
  for (const [frame, text] of [['holo','neon'], ['glitter','gradient']]) {
    press(frame); press(text);
    assert.equal(h.studio.getSettings().frameFinish, frame);
    assert.equal(h.studio.getSettings().textFinish, text);
    assert.equal(h.studio.getNativeCaption(), null);
  }
  h.studio.setFeatures({ fancyCaptions: true });
  assert.equal(frames.hidden, true);
  assert.equal(captions.hidden, false);
  press('holo');
  assert.equal(h.studio.getSettings().frameFinish, 'none');
  assert.equal(h.studio.getSettings().textFinish, 'gradient');
  h.studio.setFeatures({ photoboothFrames: true });
  assert.equal(frames.hidden, false);
  assert.equal(captions.hidden, true);
  press('glitter'); press('neon');
  assert.equal(h.studio.getSettings().frameFinish, 'glitter');
  assert.equal(h.studio.getSettings().textFinish, 'none');
  h.studio.setFeatures({ basicCaptions: true, diamond: true });
  assert.equal(frames.hidden, true);
  assert.equal(captions.hidden, true);
  press('glitter'); press('neon');
  assert.equal(h.studio.getSettings().frameFinish, 'none');
  assert.equal(h.studio.getSettings().textFinish, 'none');
  assert.equal(h.studio.getSettings().text, 'Hôm nay');
});
