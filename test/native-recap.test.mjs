import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const bridge = await readFile(new URL('../native/shared/native-bridge.js', import.meta.url), 'utf8');
const origin = 'https://locketqmst.vercel.app';

// The profile can render twice as membership settles. Use a controllable task
// queue to cover both WebView injection times without depending on wall time.
function profile(ios, path = '/?tool=recap#profile') {
  const location = new URL(path, origin);
  const dialog = {open:false};
  const clicks = [], messages = [], tasks = new Map(), listeners = new Map();
  let change, serial = 0, button, busy = true;
  const receiver = {postMessage: data => messages.push(data)};
  const context = vm.createContext({
    location, URL, URLSearchParams,
    HTMLAnchorElement: class { click() {} },
    document: {
      addEventListener() {},
      getElementById: id => id === 'clip-dialog' ? dialog : id === 'open-recap' ? button : null,
      querySelector: selector => selector === '#membership-root [aria-busy="true"]' && busy ? {} : null,
    },
    MutationObserver: class {
      constructor(callback) { this.callback = callback; }
      observe() { change = this.callback; }
      disconnect() { change = undefined; }
    },
    setTimeout(fn, ms) { tasks.set(++serial, {fn,ms}); return serial; },
    clearTimeout(id) { tasks.delete(id); },
    addEventListener: (type, fn) => listeners.set(type,fn),
    removeEventListener: type => listeners.delete(type),
    ...(ios ? {webkit:{messageHandlers:{locketNative:receiver}}} : {LocketNative:receiver}),
  });
  context.window = context.top = context;
  const inject = () => vm.runInContext(bridge, context);
  function mount(name, visible = true) {
    button = {getClientRects: () => visible ? [{}] : [], click: () => clicks.push(name)};
    change?.();
  }
  function flush(expire = false) {
    for (const [id,{fn,ms}] of [...tasks]) {
      if ((ms === 0 || expire) && tasks.delete(id)) fn();
    }
  }
  return {inject, mount, flush, clicks, messages, location, dialog,
    settle() { busy = false; change?.(); },
    leave() { listeners.get('pagehide')?.(); },
    stopped() { assert.equal(tasks.size,0); assert.equal(change,undefined); assert.equal(listeners.size,0); },
  };
}

for (const ios of [false,true]) {
  const platform = ios ? 'iOS' : 'Android';
  test(platform + ' waits for membership, then opens only the current Recap editor once', () => {
    const p = profile(ios);
    p.inject(); p.mount('initial'); p.flush();
    assert.deepEqual(p.clicks,[]);
    p.settle(); p.mount('verified');
    assert.deepEqual(p.clicks,[]);
    p.flush(); p.inject(); p.mount('rerender'); p.flush();
    assert.deepEqual(p.clicks,['verified']);
    assert.deepEqual(p.messages,[]);
    p.stopped();
  });

  test(platform + ' accepts a late bridge injection and a visible Free profile without creating media', () => {
    const p = profile(ios);
    p.settle(); p.mount('hidden',false); p.inject(); p.flush();
    assert.deepEqual(p.clicks,[]);
    p.mount('free'); p.flush();
    assert.deepEqual(p.clicks,['free']);
    assert.deepEqual(p.messages,[]);
    p.stopped();
  });
}

test('normal profile, other pages and other tools do not launch Recap', () => {
  for (const path of ['/#profile','/?tool=recap#feed','/?tool=camera#profile']) {
    const p = profile(false,path);
    p.inject(); p.settle(); p.mount('unused'); p.flush();
    assert.deepEqual(p.clicks,[]);
    p.stopped();
  }
});

test('navigation, manual opening, page dismissal and timeout cancel a queued shortcut', () => {
  for (const cancel of [p => { p.location.hash = '#camera'; }, p => { p.dialog.open = true; },
    p => p.leave(), p => p.flush(true)]) {
    const p = profile(true);
    p.inject(); p.mount('initial'); cancel(p); p.settle(); p.flush();
    p.location.hash = '#profile'; p.dialog.open = false; p.mount('late'); p.flush();
    assert.deepEqual(p.clicks,[]);
    p.stopped();
  }
});
