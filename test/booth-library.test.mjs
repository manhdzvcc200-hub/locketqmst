import test from 'node:test';
import assert from 'node:assert/strict';
import { mountBoothLibrary } from '../public/booth-library.js';
import { createFrameFavorites } from '../public/frame-favorites.js';

class Element {
  constructor(tag) {
    this.tagName = tag; this.children = []; this.parent = null; this.attributes = {}; this.listeners = new Map();
    this.className = ''; this.textContent = ''; this.value = ''; this.hidden = false; this.disabled = false; this.scrollTop = 0; this.style = {}; this.dataset = {};
    this.classList = { add: name => { this.className = `${this.className} ${name}`.trim(); } };
  }
  get childNodes() { return this.children; }
  get isConnected() { return !!this.parent; }
  append(...items) { for (const item of items) { item.parent = this; this.children.push(item); } }
  replaceChildren(...items) {
    if (this.contains(document.activeElement)) document.activeElement = null;
    for (const child of this.children) child.parent = null;
    this.children = []; this.append(...items);
  }
  contains(element) { return this === element || this.children.some(child => child.contains(element)); }
  focus(options) { document.activeElement = this; this.focusOptions = options; }
  remove() {
    if (this.contains(document.activeElement)) document.activeElement = null;
    if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = null;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, callback) { const listeners = this.listeners.get(type) || []; listeners.push(callback); this.listeners.set(type, listeners); }
  removeEventListener(type, callback) { this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== callback)); }
  closest(selector) { return selector === '.sheet-editor-scroll' ? this.scroller || null : null; }
  getBoundingClientRect() { return { top: this === this.scroller ? 10 : 300 }; }
  async fire(type) { for (const callback of this.listeners.get(type) || []) await callback({ target: this }); }
}

globalThis.document = { createElement: tag => new Element(tag), activeElement: null };
function descendants(root) { return root.children.flatMap(child => [child, ...descendants(child)]); }
function byClass(root, name) { return descendants(root).filter(element => element.className.split(' ').includes(name)); }
function memoryStorage() {
  const saved = new Map();
  return { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
}
const frame = (id, count, category = 'Khung Basic', extras = {}) => ({
  id, name: `Mẫu ${id}`, imageUrl: `/assets/optimized/${id}.webp`, thumbnailUrl: `/assets/thumbnails/${id}.webp`,
  photoCount: count, windows: Array.from({ length: count }, () => ({})), category, photoboothCompatible: true, ...extras,
});
function setup(onSelect = async () => true, storage = null, allowed = true) {
  document.activeElement = null;
  const mount = new Element('div');
  const scroller = new Element('div');
  scroller.getBoundingClientRect = () => ({ top: 10 });
  const picker = mountBoothLibrary({ mount, onSelect, favorites: createFrameFavorites({ storage }) });
  picker.setAccess(allowed);
  const root = mount.children[0]; root.scroller = scroller;
  return { mount, root, scroller, picker, tabs: () => byClass(root, 'booth-frame-count-tab'),
    theme: () => byClass(root, 'booth-frame-theme')[0], selection: () => byClass(root, 'booth-frame-selection')[0],
    status: () => byClass(root, 'booth-frame-results')[0], grid: () => byClass(root, 'booth-frame-grid')[0],
    more: () => byClass(root, 'booth-frame-more')[0], search: () => byClass(root, 'booth-frame-search')[0],
    frameButtons: () => byClass(root, 'booth-frame-card'), favorites: () => byClass(root, 'frame-favorite') };

}

test('Free keeps PTB frames locked and revocation cancels a pending Gold selection', async () => {
  let accepted, selections = 0;
  const h = setup(() => { selections++; return new Promise(resolve => { accepted = resolve; }); }, null, false);
  h.picker.setFrames([frame('gold-frame', 4, 'Basic', { imageUrl: '/api/photobooth-library/image/gold-frame.webp' })]);
  assert.equal(h.frameButtons().length, 0);
  assert.match(h.status().textContent, /Đăng nhập.*khung Photobooth/);
  h.picker.setAccess(true);
  assert.equal(h.frameButtons().length, 1);
  const button = h.frameButtons()[0], pending = button.fire('click');
  assert.equal(selections, 1);
  h.picker.setAccess(false);
  accepted(true); await pending;
  assert.equal(h.picker.getSelected(), null);
  assert.equal(h.frameButtons().length, 0);
  await button.fire('click');
  assert.equal(selections, 1, 'Even an old detached button cannot apply a frame after downgrade.');
});

test('the picker groups two, three, four, and larger frames and defaults to four photos', () => {
  const h = setup();
  h.picker.setFrames([frame('two', 2), frame('three', 3), frame('four', 4), frame('five', 5), frame('six', 6),
    frame('single-person', 1), frame('bad', 4, 'Basic', { imageUrl: 'javascript:alert(1)' })]);
  assert.deepEqual(h.tabs().map(tab => tab.textContent), ['2 ảnh · 1', '3 ảnh · 1', '4 ảnh · 1', 'Khác · 2']);
  assert.equal(h.tabs()[2].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(h.frameButtons().map(button => button.dataset.value), ['four']);
  assert.equal(h.selection().textContent, 'Chưa chọn khung');
});

test('count tabs, theme filter, and search combine without mixing frame counts', async () => {
  const h = setup(); h.picker.setFrames([
    frame('four-event', 4, 'Sự kiện'), frame('four-basic', 4, 'Basic'), frame('three-event', 3, 'Sự kiện'),
  ]);
  h.tabs()[1].fire('click');
  assert.deepEqual(h.frameButtons().map(button => button.dataset.value), ['three-event']);
  assert.equal(h.scroller.scrollTop, 0, 'Switching a primary tab resets the picker scroll to its top.');
  h.tabs()[2].fire('click');
  const theme = h.theme(); theme.value = 'Sự kiện'; await theme.fire('change');
  assert.deepEqual(h.frameButtons().map(button => button.dataset.value), ['four-event']);
  const search = h.search(); search.value = 'khong-co'; await search.fire('input');
  assert.equal(h.grid().children.length, 0);
  assert.match(h.status().textContent, /Không thấy khung/);
});

test('the first batch is limited to 24 cards and images load only as cards enter the grid', async () => {
  const h = setup(); h.picker.setFrames(Array.from({ length: 31 }, (_, index) => frame(`four-${index}`, 4)));
  assert.equal(h.grid().children.length, 24);
  assert.equal(descendants(h.grid()).filter(child => child.tagName === 'img' && child.src).length, 24);
  assert.equal(h.more().hidden, false);
  assert.equal(h.more().textContent, 'Xem thêm 7 khung');
  await h.more().fire('click');
  assert.equal(h.grid().children.length, 31);
  assert.equal(h.more().hidden, true);
});

test('selection feedback respects rejected and stale asynchronous selections', async () => {
  const pending = new Map();
  const h = setup(item => new Promise(resolve => pending.set(item.id, resolve)));
  h.picker.setFrames([frame('first', 4), frame('second', 4)]);
  h.frameButtons()[0].fire('click');
  assert.match(h.selection().textContent, /Đang mở Mẫu first/);
  h.frameButtons()[1].fire('click');
  pending.get('second')(true); await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.picker.getSelected().id, 'second');
  assert.match(h.selection().textContent, /Mẫu second · 4 ảnh/);
  pending.get('first')(true); await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.picker.getSelected().id, 'second');
  h.picker.setSelected('');
  assert.equal(h.picker.getSelected(), null);
  assert.equal(h.selection().textContent, 'Chưa chọn khung');
});

test('a false result from the editor leaves the current frame unselected', async () => {
  const h = setup(async () => false); h.picker.setFrames([frame('four', 4)]);
  await h.frameButtons()[0].fire('click');
  assert.equal(h.picker.getSelected(), null);
  assert.equal(h.frameButtons()[0].getAttribute('aria-pressed'), 'false');
});

test('starring a PTB frame preserves filters, pagination, focus and selection, and pins it after reopening', async () => {
  const storage = memoryStorage(), selections = [];
  const h = setup(async item => { selections.push(item.id); return true; }, storage);
  const catalog = [frame('four', 4, 'Sự kiện'), frame('three-other', 3, 'Basic'),
    ...Array.from({ length: 31 }, (_, index) => frame(`three-event-${index}`, 3, 'Sự kiện'))];
  h.picker.setFrames(catalog);
  await h.tabs()[1].fire('click');
  h.theme().value = 'Sự kiện'; await h.theme().fire('change');
  h.search().value = 'three-event'; await h.search().fire('input');
  await h.more().fire('click');
  await h.frameButtons()[0].fire('click');
  assert.equal(h.picker.getSelected().id, 'three-event-0');
  const favorite = h.favorites()[30]; favorite.focus();
  await favorite.fire('click');
  assert.equal(h.frameButtons()[0].dataset.value, 'three-event-30');
  assert.equal(h.favorites()[0], favorite, 'Reordering reuses the favorite control.');
  assert.equal(favorite.getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, favorite);
  assert.deepEqual(favorite.focusOptions, { preventScroll: true });
  assert.equal(h.tabs()[1].getAttribute('aria-pressed'), 'true');
  assert.equal(h.theme().value, 'Sự kiện');
  assert.equal(h.search().value, 'three-event');
  assert.equal(h.frameButtons().length, 31, 'Starring does not reset the expanded page.');
  assert.equal(h.more().hidden, true);
  assert.deepEqual(selections, ['three-event-0'], 'Starring does not invoke frame selection.');
  assert.equal(h.picker.getSelected().id, 'three-event-0');
  assert.equal(h.frameButtons().find(button => button.dataset.value === 'three-event-0').getAttribute('aria-pressed'), 'true');
  h.picker.destroy();
  const reopened = setup(undefined, storage); reopened.picker.setFrames(catalog);
  await reopened.tabs()[1].fire('click');
  assert.equal(reopened.frameButtons()[0].dataset.value, 'three-event-30');
  assert.equal(reopened.favorites()[0].getAttribute('aria-pressed'), 'true');
  assert.equal(reopened.frameButtons().length, 24, 'A persisted favorite beyond the first page is visible immediately.');
  assert.equal(reopened.picker.getSelected(), null);
  await reopened.favorites()[0].fire('click');
  assert.equal(reopened.frameButtons()[0].dataset.value, 'three-other', 'Unstarring restores catalog order.');
});

test('unstarring a promoted frame outside the first page retains focus within the visible picker', async () => {
  const storage = memoryStorage(), saved = createFrameFavorites({ storage });
  saved.toggle('booth', 'four-30');
  const h = setup(undefined, storage);
  h.picker.setFrames(Array.from({ length: 31 }, (_, index) => frame(`four-${index}`, 4)));
  assert.equal(h.frameButtons()[0].dataset.value, 'four-30');
  const favorite = h.favorites()[0]; favorite.focus();
  await favorite.fire('click');
  assert.equal(h.frameButtons().length, 24);
  assert.equal(h.frameButtons()[0].dataset.value, 'four-0');
  assert.equal(h.frameButtons().some(button => button.dataset.value === 'four-30'), false);
  assert.equal(document.activeElement === h.favorites()[0], true, 'Focus moves to the nearest remaining star.');
  assert.deepEqual(document.activeElement.focusOptions, { preventScroll: true });
  assert.equal(h.picker.getSelected(), null);
});
