import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createFrameFavorites, createFrameFavoriteButton } from '../public/frame-favorites.js';
import { mountBoothWorkspace } from '../public/booth-workspace.js';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const rendering = source.split('// BOOTH_RENDERING_BEGIN')[1]?.split('// BOOTH_RENDERING_END')[0];
assert.ok(rendering);

class Element {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.attributes = {}; this.listeners = {}; this.hidden = false;
    this.className = ''; this.textContent = ''; this.replacements = 0;
    this.classList = { toggle: (name, on) => { const names = new Set(this.className.split(' ').filter(Boolean)); on ? names.add(name) : names.delete(name); this.className = [...names].join(' '); } };
  }
  append(...nodes) { for (const child of nodes) { child.parent = this; this.children.push(child); } }
  prepend(node) { node.parent = this; this.children.unshift(node); }
  replaceChildren(...nodes) { this.replacements++; this.children = []; this.append(...nodes); }
  replaceWith(node) { const index = this.parent.children.indexOf(this); node.parent = this.parent; this.parent.children[index] = node; }
  setAttribute(name, value) { this.attributes[name] = value; }
  close() { this.open = false; }
  getAttribute(name) { return this.attributes[name]; }
  removeAttribute(name) { delete this.attributes[name]; }
  contains(node) { return node === this || this.children.some(child => child.contains?.(node)); }
  addEventListener(name, callback) { this.listeners[name] = callback; }
  querySelectorAll(selector) {
    const nodes = this.children.flatMap(child => [child, ...child.querySelectorAll(selector)]);
    return nodes.filter(node => selector === 'button' ? node.tagName === 'button' : node.className.split(' ').includes(selector.slice(1)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0]; }
}
function harness() {
  const elements = new Map();
  for (const id of ['booth-theme-library', 'booth-theme-grid', 'booth-theme-selected', 'booth-label', 'booth-review', 'booth-cells', 'download-photo', 'publish-photo', 'publish-progress', 'recipients-dialog', 'caption', 'import-booth-photos', 'tool-frame-value', 'clear-booth-import', 'image-input']) elements.set(`#${id}`, new Element());
  elements.get('#caption').value = '';
  elements.get('#booth-theme-library').hidden = true;
  elements.get('#publish-photo').firstChild = { textContent: 'Gửi ảnh' };
  elements.get('#import-booth-photos').lastChild = { textContent: '' };
  const layouts = ['grid', 'strip'].map(value => { const node = new Element('button'); node.dataset.boothLayout = value; return node; });
  const events = { encoded: [], composed: [], snapshots: [], downloads: [], prepared: [], published: [] };
  const timers = new Map(); let timerId = 0, nextDataUrl = 0;
  const state = { boothFrames: [], boothLayout: 'grid', boothTheme: 'scrapbook', boothLabel: '', selectedBoothCell: 0, mode: 'booth', original: null, processing: false, session: { authenticated: true, csrfToken: 'account', features: { photoboothFrames: true } }, selectedRecipients: new Set(['friend']), recipientMode: 'custom', feedScope: 'latest', feedPerson: '' };
  const studio = { getSettings: () => ({ preset: 'none', boothEffects: [] }), getNativeCaption: () => null, source: null, setSource(photo) { this.source = photo; events.snapshots.push(photo); }, getBlob: async options => { const blob = { ...studio.source }; if (options.type === 'image/jpeg') events.prepared.push(blob); return blob; } };
  let favoriteData = null;
  const favorites = createFrameFavorites({ storage: { getItem: () => favoriteData, setItem(_key, value) { favoriteData = value; } } });
  const element = (tag, className, textContent) => Object.assign(new Element(tag), { className: className || '', textContent: textContent || '' });
  const context = vm.createContext({ dailyFeatures: { composeCaption: value => String(value || '').trim(), refresh() {} }, state, studio, recordingBusy: false, selectedBoothAsset: null, selectedBoothImage: null, PHOTOBOOTH_THEMES: [{ id: 'scrapbook', name: 'Sổ' }, { id: 'cloud', name: 'Mây' }],
    element, icon: () => new Element('svg'), frameFavorites: favorites, createFrameFavoriteButton, boothPendingFiles: [],
    $: (selector, parent) => parent ? parent.querySelector(selector) : elements.get(selector), $$: () => layouts,
    document: { createElement(tag) { const node = new Element(tag); if (tag === 'canvas') {
      node.getContext = () => ({ fillRect() {}, beginPath() {}, arc() {}, fill() {}, moveTo() {}, lineTo() {}, closePath() {}, drawImage(frame) { node.frame = frame; } });
      node.toDataURL = () => { events.encoded.push({ width: node.width, height: node.height, frame: node.frame }); return `thumb:${++nextDataUrl}`; };
    } return node; } },
    composePhotobooth(frames, options) { const photo = { frames: [...frames], ...options }; events.composed.push(photo); return Object.assign(new Element('canvas'), photo); },
    composePhotoboothAsset(frames, options) { const photo = { frames: [...frames], ...options, asset: true }; events.composed.push(photo); return Object.assign(new Element('canvas'), photo); },
    movePhotoboothFrame(frames, from, offset) { const next = [...frames]; [next[from], next[from + offset]] = [next[from + offset], next[from]]; return next; },
    updatePublish() {}, updateRecipients() {}, clearTimeout: id => timers.delete(id), setTimeout: callback => { timers.set(++timerId, callback); return timerId; },
    verifySessionAfterUnauthorized: async () => state.session,
    streak: { sync() {} }, notify() {}, downloadBlob: (blob, name) => events.downloads.push({ blob, name }), blobDataUrl: async blob => blob,
    apiWithUploadProgress: async (path, body, progress) => { events.published.push({ path, body }); progress.onProgress(1); progress.onUploadComplete(); progress.onResponse(200); return { published: true, id: 'confirmed-post' }; },
    setPublishProgress() {}, resetCameraAfterPublish() {}, insertPublishedMoment() {}, loadFeed: async () => {}, publishProgressTimer: undefined,
    window: { confirm: () => true }, setProcessing() {}, studioMessage() {}, message: error => String(error),
  });
  // The app shares one store with all pickers; inject this fixture's store into buttons.
  context.createFrameFavoriteButton = options => {
    const previousDocument = globalThis.document;
    globalThis.document = context.document;
    try { return createFrameFavoriteButton({ ...options, favorites }); }
    finally { globalThis.document = previousDocument; }
  };
  vm.runInContext(`${rendering}\nthis.booth = { renderBoothThemes, renderBoothReview, updatePhotoboothPreview, scheduleBoothLabelPreview, flushBoothPreview };`, context);
  const workspaceRoot = { createElement: context.document.createElement,
    querySelector: selector => elements.get(selector), querySelectorAll: () => [] };
  elements.set('#booth-reset', new Element('button'));
  context.boothWorkspace = mountBoothWorkspace({ root: workspaceRoot, state, studio,
    getShotCount: () => context.selectedBoothAsset?.windows.length || 4, getRevision: () => 1,
    requireAuthenticated: () => true, complete: () => context.booth.updatePhotoboothPreview(),
    clearPendingImport: context.clearPendingImport, loadFrame: async file => file,
    resetPreview() {}, setProcessing() {}, setLayout() {}, setPreset() {}, auto() {}, message() {},
  });
  const clearImport = source.split('\n').find(line => line.startsWith("$('#clear-booth-import').addEventListener"));
  assert.ok(clearImport); vm.runInContext(clearImport, context);
  const download = source.split("$('#download-photo').addEventListener('click', async () => {")[1]?.split("$('#recipients-button')")[0];
  assert.ok(download);
  vm.runInContext(`$('#download-photo').addEventListener('click', async () => {${download}`, context);
  const publish = source.slice(source.indexOf('async function publish() {'), source.indexOf('async function openRecipients()'));
  vm.runInContext(`${publish}\nthis.publish = publish;`, context);
  return { context, state, events, elements, timers, favorites, booth: context.booth, layouts };
}
const rawFrames = (count = 4) => Array.from({ length: count }, (_, id) => ({ id, width: 1024, height: 1024, toDataURL() { throw new Error('Raw full-size frame must not be encoded for a review thumbnail.'); } }));

test('PTB themes are lazy, keep focused button identity and reuse label-independent previews', () => {
  const h = harness(); h.booth.renderBoothThemes(); assert.equal(h.events.composed.length, 0);
  h.elements.get('#booth-theme-library').hidden = false; h.booth.renderBoothThemes();
  const buttons = [...h.elements.get('#booth-theme-grid').children];
  assert.equal(h.events.composed.length, 2);
  h.state.boothLabel = 'typing a new label'; h.booth.renderBoothThemes();
  assert.equal(h.events.composed.length, 2);
  assert.equal(h.elements.get('#booth-theme-grid').children[0], buttons[0]);
  h.state.boothLayout = 'strip'; h.booth.renderBoothThemes();
  assert.equal(h.events.composed.length, 4);
  assert.equal(h.elements.get('#booth-theme-grid').children[1], buttons[1]);
  assert.ok(h.events.composed.every(photo => photo.label === 'four little moments'));
});

test('starring a PTB theme pins it without selecting it or regenerating cached previews', () => {
  const h = harness(); h.elements.get('#booth-theme-library').hidden = false;
  h.booth.renderBoothThemes();
  const grid = h.elements.get('#booth-theme-grid');
  const [scrapbook, cloud] = grid.children;
  const chooseCloud = cloud.querySelector('.booth-theme-card');
  const cloudPreview = cloud.querySelector('.booth-theme-preview');
  const star = cloud.querySelector('.frame-favorite');
  star.listeners.click();
  assert.equal(h.state.boothTheme, 'scrapbook', 'A favorite must not change the chosen theme.');
  assert.equal(grid.children[0], cloud);
  assert.equal(grid.children[1], scrapbook);
  assert.equal(star.getAttribute('aria-pressed'), 'true');
  assert.equal(cloud.querySelector('.booth-theme-card'), chooseCloud);
  assert.equal(cloud.querySelector('.booth-theme-preview'), cloudPreview);
  assert.equal(h.events.composed.length, 2);
  chooseCloud.listeners.click();
  assert.equal(h.state.boothTheme, 'cloud');
  assert.equal(star.getAttribute('aria-pressed'), 'true', 'Selection cannot overwrite favorite state.');
  star.listeners.click();
  assert.deepEqual(grid.children, [scrapbook, cloud]);
  assert.equal(h.state.boothTheme, 'cloud');
  assert.equal(h.events.composed.length, 2);
});

test('review selection preserves DOM and uses one small cached thumbnail per raw frame', () => {
  const h = harness(); h.state.boothFrames = rawFrames(); h.state.original = {};
  h.booth.renderBoothReview(); const cells = h.elements.get('#booth-cells'); const cards = [...cells.children];
  assert.equal(h.events.encoded.length, 4); assert.ok(h.events.encoded.every(image => image.width === 192 && image.height === 192));
  cards[2].querySelector('.booth-cell-preview').listeners.click();
  assert.equal(h.state.selectedBoothCell, 2); assert.equal(cells.children[0], cards[0]); assert.equal(h.events.encoded.length, 4);
  assert.equal(cards[2].querySelector('.booth-cell-preview').attributes['aria-pressed'], 'true');
  h.booth.updatePhotoboothPreview(); assert.equal(cells.children[0], cards[0]);
  h.state.boothLayout = 'strip'; h.booth.updatePhotoboothPreview({ review: true });
  assert.equal(cells.children[0], cards[0]); assert.equal(h.events.encoded.length, 4);
  cards[0].querySelectorAll('.booth-cell-action')[1].listeners.click();
  assert.equal(h.state.boothFrames[0].id, 1); assert.equal(h.events.encoded.length, 4);
  h.state.boothFrames[1] = { id: 'retake', width: 1024, height: 1024 }; h.booth.renderBoothReview();
  assert.equal(h.events.encoded.length, 5);
});

test('review controls identify each actual photo and retain accessible reorder boundaries', () => {
  const h = harness(); h.state.boothFrames = rawFrames(); h.state.original = {};
  h.booth.renderBoothReview();
  const cards = h.elements.get('#booth-cells').children;
  assert.equal(cards.length, 4);
  assert.equal(cards[0].querySelector('.booth-cell-number').textContent, 'Ảnh 1');
  assert.equal(cards[0].querySelector('.booth-cell-retake').getAttribute('aria-label'), 'Chụp lại ảnh 1');
  assert.equal(cards[0].querySelectorAll('.booth-cell-action')[0].disabled, true);
  assert.equal(cards[3].querySelectorAll('.booth-cell-action')[1].disabled, true);
  assert.equal(cards[1].querySelectorAll('.booth-cell-action')[0].disabled, false);
});

test('a pending replacement import preserves existing slots and never encodes pending files as photos', () => {
  const h = harness(); h.state.boothFrames = rawFrames(); h.state.original = {};
  h.booth.renderBoothReview();
  const cards = [...h.elements.get('#booth-cells').children];
  h.context.boothPendingFiles = [{ name: 'new-photo.jpg' }];
  h.booth.renderBoothReview();
  assert.equal(h.elements.get('#booth-review').hidden, false);
  assert.deepEqual(h.elements.get('#booth-cells').children, cards);
  assert.match(h.elements.get('#booth-theme-selected').textContent, /Đang chọn bộ ảnh mới/);
  assert.equal(h.events.encoded.length, 4, 'pending slots are never encoded as black photo previews');
  h.elements.get('#clear-booth-import').listeners.click();
  assert.equal(h.context.boothPendingFiles.length, 0);
  assert.equal(h.elements.get('#booth-review').hidden, false);
  assert.equal(h.elements.get('#booth-cells').children.length, 4);
  assert.equal(h.events.encoded.length, 4, 'cancel keeps cached previews from the existing completed set');
});

test('reset discards the pending replacement so the next three photos stay a partial set', async () => {
  const { context, state, elements } = harness();
  state.page = 'camera'; state.boothFrames = rawFrames(); state.original = {};
  context.cameraRequestVersion = 1;
  const importer = source.slice(source.indexOf('async function importBoothPhotos('), source.indexOf('function syncCaption('));
  vm.runInContext(importer, context);
  await context.importBoothPhotos([{ name: 'discard.jpg', size: 10 }]);
  assert.equal(context.boothPendingFiles.length, 1);
  assert.equal(elements.get('#clear-booth-import').hidden, false);
  elements.get('#booth-reset').listeners.click();
  assert.equal(context.boothPendingFiles.length, 0);
  assert.equal(elements.get('#clear-booth-import').hidden, true);
  assert.equal(state.boothFrames.length, 0);
  const next = rawFrames(3);
  await context.importBoothPhotos(next);
  assert.deepEqual(state.boothFrames, next);
  assert.equal(state.original, null);
});

test('rapid label edits defer compose and actual download/publish handlers flush the latest label', async () => {
  const h = harness(); h.state.boothFrames = rawFrames(); h.state.original = {};
  for (const label of ['M', 'Mới', 'Mới nhất']) { h.state.boothLabel = label; h.booth.scheduleBoothLabelPreview(); }
  assert.equal(h.timers.size, 1); assert.equal(h.events.composed.length, 0);
  await h.elements.get('#download-photo').listeners.click();
  assert.equal(h.timers.size, 0); assert.equal(h.events.composed.length, 1);
  assert.equal(h.events.downloads[0].blob.label, 'Mới nhất');
  h.state.boothLabel = 'Gửi bạn'; h.booth.scheduleBoothLabelPreview(); await h.context.publish();
  assert.equal(h.timers.size, 1, 'only the completed progress timeout remains'); assert.equal(h.events.published[0].body.image.label, 'Gửi bạn');
  assert.equal(h.events.prepared.length, 1);
  assert.equal(h.events.published[0].body.image, h.events.prepared[0], 'publish sends the prepared finished composition');
  assert.equal(h.events.composed.length, 2);
});

test('three-shot asset frames keep review identity and publish the matching PNG composition', async () => {
  const h = harness(); h.context.selectedBoothAsset = { name: 'Ba khoảnh khắc', windows: [{}, {}, {}] };
  h.context.selectedBoothImage = { id: 'public-png' }; h.state.boothLayout = 'strip'; h.state.boothFrames = rawFrames(3); h.state.original = {};
  h.booth.renderBoothReview();
  const cells = h.elements.get('#booth-cells'), cards = [...cells.children];
  assert.equal(cards.length, 3); assert.equal(h.events.encoded.length, 3);
  assert.equal(h.elements.get('#import-booth-photos').lastChild.textContent, 'Chọn 3 ảnh để ghép');
  assert.equal(h.elements.get('#tool-frame-value').textContent, 'Ba khoảnh khắc');
  h.booth.updatePhotoboothPreview({ review: true });
  assert.equal(cells.children[0], cards[0], 'recomposing the same three frames preserves focusable review nodes');
  assert.equal(h.events.encoded.length, 3);
  h.state.boothLabel = 'Gửi cả ba'; h.booth.scheduleBoothLabelPreview(); await h.context.publish();
  const published = h.events.published[0].body.image;
  assert.equal(h.events.prepared.length, 1);
  assert.equal(published, h.events.prepared[0]);
  assert.equal(published.asset, true); assert.equal(published.frames.length, 3); assert.equal(published.image.id, 'public-png');
  h.context.selectedBoothAsset = { name: 'Sáu khoảnh khắc', windows: Array.from({ length: 6 }, () => ({})) };
  h.booth.renderBoothReview();
  assert.equal(h.elements.get('#booth-review').hidden, false); assert.equal(cells.children.length, 6);
  assert.ok(cells.children.slice(3).every(card => card.className.includes('is-empty')));
  assert.equal(h.events.encoded.length, 3, 'new empty slots never encode fake photo thumbnails');
});
