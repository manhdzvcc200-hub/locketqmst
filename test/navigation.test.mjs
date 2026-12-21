import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const listener = source.slice(source.indexOf("document.addEventListener('click', event => {"),
  source.indexOf("window.addEventListener('luma:navigate'"));
assert.ok(listener.includes('navigateHome'), 'Exercise the app document click listener.');

class Element {
  constructor(tag, { page, className = '', parent = null } = {}) {
    this.tagName = tag; this.dataset = page ? { page } : {}; this.className = className; this.parent = parent;
    this.closed = false;
  }
  closest(selector) {
    for (let node = this; node; node = node.parent) {
      if (selector.split(',').some(part => {
        if (part.startsWith('.')) return node.className.split(' ').includes(part.slice(1));
        if (part === 'dialog') return node.tagName === 'dialog';
        if (part === '[data-page]') return Boolean(node.dataset.page);
        if (part === 'button[data-page]') return node.tagName === 'button' && Boolean(node.dataset.page);
        return false;
      })) return node;
    }
    return null;
  }
  close() { this.closed = true; }
}
function harness(page = 'feed') {
  const events = [], body = new Element('body', { page });
  let click;
  vm.runInNewContext(listener, {
    document: { addEventListener(name, callback) { assert.equal(name, 'click'); click = callback; } },
    navigate: page => events.push(['navigate', page]), navigateHome: () => events.push(['home']),
    account: { showOwnProfile: () => events.push(['own-profile']) },
  });
  return { body, events, click: target => click({ target, preventDefault: () => events.push(['prevent-default']) }) };
}

test('load-more and camera tools do not inherit the body page as a navigation target', () => {
  for (const page of ['feed', 'camera']) {
    const h = harness(page);
    for (const className of ['load-more', 'creative-tool', 'social-quick-reaction', 'social-quick-reply-send']) {
      const button = new Element('button', { className, parent: h.body });
      h.click(new Element('svg', { parent: button }));
    }
    assert.deepEqual(h.events, [], 'Local actions must finish without a document navigation resetting their state.');
  }
});

test('friend avatar keeps its direct profile action without document navigation overriding it', () => {
  const h = harness();
  const friend = new Element('button', { className: 'friend-story', parent: h.body });
  const avatar = new Element('img', { parent: friend });
  h.events.push(['friend-profile', 'friend-id']); // The button listener runs before document bubbling.
  h.body.dataset.page = 'profile'; // Opening a friend's profile updates the active page synchronously.
  h.click(avatar);
  assert.deepEqual(h.events, [['friend-profile', 'friend-id']]);
});

test('actual navigation buttons still work from nested icons and close their containing dialog', () => {
  const h = harness();
  const dialog = new Element('dialog', { parent: h.body });
  const chat = new Element('button', { page: 'chat', parent: dialog });
  h.click(new Element('svg', { parent: chat }));
  assert.deepEqual(h.events, [['navigate', 'chat']]); assert.equal(dialog.closed, true);
  h.click(new Element('button', { page: 'feed', parent: h.body }));
  h.click(new Element('button', { page: 'profile', parent: h.body }));
  assert.deepEqual(h.events, [['navigate', 'chat'], ['home'], ['own-profile'], ['navigate', 'profile']]);
});

test('brand links continue to navigate home and prevent their default link navigation', () => {
  const h = harness();
  const brand = new Element('a', { className: 'topbar-brand', parent: h.body });
  h.click(new Element('span', { parent: brand }));
  assert.deepEqual(h.events, [['prevent-default'], ['home']]);
});


test('Home resets author/history paging while retaining an already cached default feed', () => {
  const home = source.slice(source.indexOf('function navigateHome() {'), source.indexOf('function syncMobileAuthGate()'));
  assert.ok(home.includes("navigate('feed')"));
  for (const previous of [{ feedPerson: 'author', feedScope: 'latest' }, { feedPerson: '', feedScope: 'history' }, { feedPerson: '', feedScope: 'latest' }]) {
    const state = { ...previous, feedQuery: 'old search', moments: [{ id: 'cached' }], feedLoaded: true }, nodes = new Map(), calls = [];
    const context = { state,
      $: selector => { if (!nodes.has(selector)) nodes.set(selector, { value: 'old', open: true }); return nodes.get(selector); },
      resetFeedPaging: () => { calls.push('reset'); state.moments = []; state.feedLoaded = false; },
      navigate: page => calls.push(page),
    };
    vm.runInNewContext(`${home}\nnavigateHome();`, context);
    const changed = !!previous.feedPerson || previous.feedScope !== 'latest';
    assert.deepEqual(calls, changed ? ['reset', 'feed'] : ['feed']);
    assert.equal(state.feedPerson, ''); assert.equal(state.feedScope, 'latest'); assert.equal(state.feedQuery, '');
    assert.equal(state.feedLoaded, !changed);
    assert.equal(nodes.get('#feed-person').value, '');
    assert.equal(nodes.get('.feed-options').open, false);
  }
});
