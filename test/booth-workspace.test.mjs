import test from 'node:test';
import assert from 'node:assert/strict';
import { mountBoothWorkspace } from '../public/booth-workspace.js';

class Node {
  constructor(tag = 'div') {
    this.tagName = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.attributes = {};
    this.className = ''; this.disabled = false; this.hidden = false;
    this.classList = { toggle: (value, active) => { const names = new Set(this.className.split(' ').filter(Boolean)); active ? names.add(value) : names.delete(value); this.className = [...names].join(' '); } };
  }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  replaceWith(node) { const index = this.parent.children.indexOf(this); node.parent = this.parent; this.parent.children[index] = node; }
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(type, action) { this.listeners[type] = action; }
  click() { return this.listeners.click?.(); }
  getContext() {
    this.drawingCalls ||= [];
    return { save: () => this.drawingCalls.push(['save']), restore: () => this.drawingCalls.push(['restore']),
      translate: (...values) => this.drawingCalls.push(['translate', ...values]), scale: (...values) => this.drawingCalls.push(['scale', ...values]),
      drawImage: (...values) => this.drawingCalls.push(['drawImage', ...values]) };
  }
  toDataURL() { return JSON.stringify(this.drawingCalls || []); }
}
function harness(overrides = {}) {
  const selectors = ['#booth-live', '#booth-duplicate', '#booth-review', '#booth-cells', '#booth-manual', '#booth-auto', '#booth-reset', '#booth-upload', '#booth-layout-select', '#booth-workspace-count', '#booth-slot-input', '#image-input', '#cancel-booth-capture', '.booth-capture-actions', '.booth-look-controls'];
  const nodes = new Map(selectors.map(selector => [selector, new Node()]));
  const preset = new Node('button'); preset.dataset.boothPreset = 'retro';
  const effect = new Node('button'); effect.dataset.boothEffect = 'grain';
  const root = { createElement: tag => new Node(tag), querySelector: selector => nodes.get(selector),
    querySelectorAll: selector => selector === '[data-booth-preset]' ? [preset] : selector === '[data-booth-effect]' ? [effect] : [] };
  const state = { session: { authenticated: true, csrfToken: 'session-a' }, mode: 'booth', page: 'camera',
    stream: {}, processing: false, cameraOpening: false, original: null, boothFrames: [], boothLayout: 'grid', boothDelay: 3, selectedBoothCell: 0 };
  let revision = 1, completed = 0, resets = 0, captures = 0;
  const timers = [], messages = [], settings = { preset: 'none', boothEffects: [] };
  const studio = { getSettings: () => settings, setBoothEffect: id => { settings.boothEffects = settings.boothEffects.includes(id) ? [] : [id]; } };
  const api = mountBoothWorkspace({ root, state, studio, getShotCount: () => 4, getRevision: () => revision,
    requireAuthenticated: () => state.session.authenticated, openCamera: async () => { state.stream = {}; revision++; return true; },
    ready: async () => {}, countdown: async (...args) => timers.push(args), flash: async () => {},
    captureFrame: () => ({ id: ++captures }), loadFrame: async file => ({ file }),
    complete: () => { completed++; state.original = { complete: true }; },
    resetPreview: () => { resets++; state.original = null; }, setProcessing() {},
    setLayout: value => { state.boothLayout = value; }, setPreset: value => { settings.preset = value; }, auto: async () => {},
    message: text => messages.push(text), ...overrides });
  return { api, state, nodes, timers, messages, preset, effect, settings, completed: () => completed, resets: () => resets,
    revise: () => revision++, captures: () => captures };
}

test('Photobooth starts with four persistent empty upload slots', () => {
  const h = harness();
  assert.equal(h.nodes.get('#booth-review').hidden, false);
  assert.equal(h.nodes.get('#booth-cells').children.length, 4);
  assert.ok(h.nodes.get('#booth-cells').children.every(node => node.className.includes('is-empty')));
  assert.equal(h.nodes.get('#booth-workspace-count').textContent, '0/4 ảnh');
  assert.equal(h.api.isReady(), false);
});

test('Photobooth controls disappear again when returning to single photo', () => {
  const h = harness();
  assert.equal(h.nodes.get('.booth-capture-actions').hidden, false);
  h.state.mode = 'photo'; h.api.render();
  assert.equal(h.nodes.get('.booth-capture-actions').hidden, true);
  assert.equal(h.nodes.get('.booth-look-controls').hidden, true);
  assert.equal(h.nodes.get('#booth-review').hidden, true);
});

test('manual capture fills one slot per click and completes only after all four', async () => {
  const h = harness();
  for (let i = 0; i < 4; i++) {
    await h.api.manual();
    assert.equal(h.state.boothFrames.filter(Boolean).length, i + 1);
    assert.equal(h.completed(), i === 3 ? 1 : 0);
    assert.equal(h.state.processing, false);
  }
  assert.deepEqual(h.timers, [[3, 1, 4], [3, 2, 4], [3, 3, 4], [3, 4, 4]]);
  assert.equal(h.api.isReady(), true);
});

test('per-slot uploads keep earlier slots and replace only the chosen image', async () => {
  const h = harness();
  await h.api.upload({ name: 'last.jpg', size: 10 }, 3);
  assert.equal(h.state.boothFrames[3].file.name, 'last.jpg');
  assert.equal(h.api.isReady(), false);
  for (let i = 0; i < 3; i++) await h.api.upload({ name: `${i}.jpg`, size: 10 }, i);
  const first = h.state.boothFrames[0];
  assert.equal(h.completed(), 1);
  await h.api.upload({ name: 'replacement.jpg', size: 10 }, 3);
  assert.equal(h.state.boothFrames[0], first);
  assert.equal(h.state.boothFrames[3].file.name, 'replacement.jpg');
  assert.equal(h.completed(), 2);
});

test('a Photobooth slot picker discards a result from the previous session before decoding', async () => {
  let reads = 0;
  const h = harness({ loadFrame: async file => { reads++; return { file }; } });
  const picker = h.nodes.get('#booth-slot-input');
  const choose = () => h.nodes.get('#booth-cells').children[2].children[1].children[0].click();
  choose();
  h.state.session = { authenticated: true, csrfToken: 'session-b' };
  picker.files = [{ name: 'old.jpg' }]; picker.value = 'old.jpg';
  await picker.listeners.change({ target: picker });
  assert.equal(picker.value, '');
  assert.equal(reads, 0);
  assert.equal(h.state.boothFrames.length, 0);
  choose();
  picker.files = [{ name: 'new.jpg' }];
  await picker.listeners.change({ target: picker });
  assert.equal(reads, 1);
  assert.equal(h.state.boothFrames[2].file.name, 'new.jpg');
});

test('cancelled flash and stale upload cannot commit pixels', async () => {
  let finishFlash;
  const h = harness({ flash: () => new Promise(resolve => { finishFlash = resolve; }) });
  const pending = h.api.manual();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  h.state.captureCancelled = true; finishFlash(); await pending;
  assert.equal(h.state.boothFrames.length, 0); assert.equal(h.state.processing, false);
  let finishUpload;
  const upload = harness({ loadFrame: () => new Promise(resolve => { finishUpload = resolve; }) });
  const importing = upload.api.upload({ size: 10 }, 1);
  upload.state.session.csrfToken = 'session-b'; finishUpload({ private: true }); await importing;
  assert.equal(upload.state.boothFrames.length, 0); assert.equal(upload.completed(), 0);
});

test('manual capture opens a camera and uses its new revision', async () => {
  const h = harness(); h.state.stream = null;
  await h.api.manual();
  assert.equal(h.state.boothFrames.length, 1);
  assert.equal(h.captures(), 1);
});

test('front-camera Photobooth cells keep their captured orientation, like imported cells', async () => {
  const h = harness({ captureFrame: () => ({ selfie: true }) });
  await h.api.manual();
  const preview = h.nodes.get('#booth-cells').children[0].children[0].children[0];
  const calls = JSON.parse(preview.src);
  assert.deepEqual(calls, [['drawImage', { selfie: true }, 0, 0, 192, 192]]);

  const imported = harness({ loadFrame: async file => ({ file }) });
  await imported.api.upload({ name: 'gallery.jpg', size: 10 }, 0);
  const importedPreview = imported.nodes.get('#booth-cells').children[0].children[0].children[0];
  assert.deepEqual(JSON.parse(importedPreview.src), [['drawImage', { file: { name: 'gallery.jpg', size: 10 } }, 0, 0, 192, 192]]);
});

test('leaving camera during an upload discards the image and releases the busy state', async () => {
  let finish;
  const h = harness({ loadFrame: () => new Promise(resolve => { finish = resolve; }) });
  const importing = h.api.upload({ size: 10 }, 0);
  h.state.page = 'feed'; h.revise(); finish({ private: true }); await importing;
  assert.equal(h.state.boothFrames.length, 0);
  assert.equal(h.state.processing, false);
});

test('retaking one shot keeps the other three, while reset clears the full set', async () => {
  const h = harness();
  for (let i = 0; i < 4; i++) await h.api.manual();
  const before = [...h.state.boothFrames];
  await h.api.manual(1);
  assert.equal(h.state.boothFrames[0], before[0]); assert.notEqual(h.state.boothFrames[1], before[1]);
  assert.equal(h.state.boothFrames[2], before[2]); assert.equal(h.state.boothFrames[3], before[3]);
  h.api.reset();
  assert.deepEqual(h.state.boothFrames, []); assert.equal(h.state.original, null); assert.equal(h.api.isReady(), false);
  assert.equal(h.nodes.get('#booth-cells').children.length, 4);
});

test('cancelling a retake after opening the camera restores the imported four-photo preview', async () => {
  const original = { edited: true };
  let restored;
  const h = harness({
    openCamera: async () => { h.state.stream = {}; h.state.original = null; h.revise(); return true; },
    countdown: async () => { h.state.captureCancelled = true; throw new Error('Cancelled'); },
    complete: options => { restored = options; h.state.original = options ? options.original : original; },
  });
  for (let i = 0; i < 4; i++) await h.api.upload({ name: `${i}.jpg`, size: 10 }, i);
  const frames = [...h.state.boothFrames];
  h.state.stream = null;
  await h.api.manual(2);
  assert.equal(h.state.original, original);
  assert.equal(restored.keepCamera, false);
  assert.deepEqual(h.state.boothFrames, frames);
  assert.equal(h.state.processing, false);
  assert.equal(h.nodes.get('#cancel-booth-capture').hidden, true);
  assert.equal(h.captures(), 0);
});

test('cancelling an automatic retake restores only a set that has not been replaced', async () => {
  const h = harness({ auto: async () => { h.state.captureCancelled = true; } });
  for (let i = 0; i < 4; i++) await h.api.manual();
  await h.nodes.get('#booth-auto').click();
  assert.ok(h.state.original);
  assert.equal(h.completed(), 2);
  const partial = harness({ auto: async () => {
    partial.state.boothFrames = [{ id: 'new' }, null, null, null];
    partial.state.captureCancelled = true;
  } });
  for (let i = 0; i < 4; i++) await partial.api.manual();
  await partial.nodes.get('#booth-auto').click();
  assert.equal(partial.state.original, null);
  assert.equal(partial.state.boothFrames[0].id, 'new');
  assert.equal(partial.completed(), 1);
});

test('leaving the camera during a retake does not restore a stale preview', async () => {
  const h = harness({ countdown: async () => { h.state.page = 'feed'; h.revise(); } });
  for (let i = 0; i < 4; i++) await h.api.upload({ name: `${i}.jpg`, size: 10 }, i);
  await h.api.manual(1);
  assert.equal(h.state.original, null);
  assert.equal(h.completed(), 1);
  assert.equal(h.state.processing, false);
});

test('cancelling while filling an empty slot keeps a partial set uncomposed', async () => {
  const h = harness({ countdown: async () => { h.state.captureCancelled = true; throw new Error('Cancelled'); } });
  await h.api.upload({ name: 'first.jpg', size: 10 }, 0);
  const first = h.state.boothFrames[0];
  await h.api.manual(1);
  assert.deepEqual(h.state.boothFrames, [first]);
  assert.equal(h.state.original, null);
  assert.equal(h.completed(), 0);
  assert.equal(h.state.processing, false);
});

test('look buttons apply actual studio settings and reflect their selected state', () => {
  const h = harness();
  h.preset.click(); h.effect.click();
  assert.equal(h.settings.preset, 'retro'); assert.deepEqual(h.settings.boothEffects, ['grain']);
  assert.equal(h.preset.attributes['aria-pressed'], 'true'); assert.equal(h.effect.attributes['aria-pressed'], 'true');
  h.effect.click(); assert.deepEqual(h.settings.boothEffects, []); assert.equal(h.effect.attributes['aria-pressed'], 'false');
});

test('duplicate fills the active layout and leaves each copy independently replaceable', async () => {
  const h = harness();
  const duplicate = h.nodes.get('#booth-duplicate');
  assert.equal(duplicate.disabled, true);
  await h.api.upload({ name: 'one.jpg', size: 10 }, 2);
  const original = h.state.boothFrames[2];
  assert.equal(duplicate.disabled, false);
  duplicate.click();
  assert.equal(h.completed(), 1);
  assert.equal(h.api.isReady(), true);
  assert.ok(h.state.boothFrames.every(frame => frame === original));
  await h.api.upload({ name: 'another.jpg', size: 10 }, 0);
  assert.notEqual(h.state.boothFrames[0], original);
  assert.ok(h.state.boothFrames.slice(1).every(frame => frame === original));
  duplicate.click();
  assert.notEqual(h.state.boothFrames[0], original, 'replacing distinct photos requires confirmation');
  h.api.reset();
  assert.equal(duplicate.disabled, true);
});

test('manual capture targets the selected empty slot and keeps other shots intact', async () => {
  const h = harness();
  h.nodes.get('#booth-cells').children[3].children[0].click();
  await h.api.manual();
  assert.deepEqual(h.timers, [[3, 4, 4]]);
  assert.equal(h.state.boothFrames[3].id, 1);
  assert.equal(h.state.selectedBoothCell, 0);
});

test('Photobooth Live requires every shot and is unavailable while replacing one or after reset', async () => {
  const h = harness(), live = h.nodes.get('#booth-live');
  h.api.render();
  assert.equal(live.disabled, true);
  for (const i of [0, 1, 3, 2]) {
    await h.api.upload('image-' + i, i);
    assert.equal(live.disabled, i !== 2);
  }
  h.state.processing = true;
  h.api.sync();
  assert.equal(live.disabled, true);
  h.state.processing = false;
  h.api.reset();
  assert.equal(live.disabled, true);
});
