import test from 'node:test';
import assert from 'node:assert/strict';
import { sessionMembershipTier, effectiveMembershipTier, mountMembership, mountSystemBanner } from '../public/membership.js';

const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const tick = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };
class Element {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.dataset = {}; this.className = ''; this.textContent = ''; this.value = ''; this.hidden = false; this.classList = { toggle: (name, on) => { const set = new Set(this.className.split(' ').filter(Boolean)); on ? set.add(name) : set.delete(name); this.className = [...set].join(' '); } }; }
  append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
  async emit(name) { await Promise.all((this.listeners[name] || []).map(fn => fn({ preventDefault() {} }))); }
  querySelector(selector) { return walk(this).find(node => selector.startsWith('.') ? node.className.split(' ').includes(selector.slice(1)) : node.tagName === selector); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  focus() {}
}
const walk = root => root.children.flatMap(child => [child, ...walk(child)]);
const copy = root => root.textContent + root.children.map(copy).join('');
function harness(api, options = {}) {
  globalThis.HTMLElement = Element;
  globalThis.document = { createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag) };
  const events = []; globalThis.window = { dispatchEvent: event => events.push(event) };
  document.body = new Element('body');
  const session = { authenticated: true, csrfToken: 'csrf', user: { id: 'me' } }, calls = [];
  const container = new Element('div');
  const membership = mountMembership({ container, api: async (path, body) => { calls.push({ path, body }); return api(path, body); }, getSession: () => session, ...options });
  return { membership, container, session, calls, events };
}

test('session tier requires login, respects a verified downgrade, and maps legacy membership to Gold', () => {
  const session = { authenticated: true, membershipTier: 'diamond' };
  assert.equal(sessionMembershipTier(session), 'gold');
  assert.equal(sessionMembershipTier({ ...session, authenticated: false }), 'free');
  assert.equal(sessionMembershipTier({ ...session, verifiedMembershipTier: 'free' }), 'free');
  assert.equal(sessionMembershipTier({ ...session, verifiedTierExpiresAt: 'invalid' }), 'free');
  assert.equal(sessionMembershipTier({ ...session, verifiedTierExpiresAt: '2020-01-01T00:00:00Z' }), 'free');
});

test('membership status accepts only active server tiers and fails closed for expired or malformed expiry', () => {
  assert.equal(effectiveMembershipTier({ tier: 'diamond', tierExpiresAt: null }), 'gold');
  assert.equal(effectiveMembershipTier({ tier: 'gold', tier_expires_at: '2020-01-01T00:00:00Z' }), 'free');
  assert.equal(effectiveMembershipTier({ tier: 'diamond', tierExpiresAt: 'invalid' }), 'free');
  assert.equal(effectiveMembershipTier({ tier: 'free', isGold: true }), 'free');
  assert.equal(effectiveMembershipTier({ isGold: true }), 'gold');
});

test('membership card links to the Gold guide at its original URL', async () => {
  const h = harness(async () => ({ tier: 'free' }));
  const guide = walk(h.container).find(node => node.tagName === 'a' && node.className === 'membership-guide-link');
  assert.ok(guide); assert.match(guide.textContent, /Gold/);
  assert.equal(guide.href, '/diamond.html');
  h.membership.destroy();
});

test('announcement preserves pause and text position on refresh, ignores stale data and hides when disabled', async t => {
  class BannerElement extends Element {
    style = { setProperty(name, value) { this[name] = value; } };
    get textContent() { return this.children.length ? this.children.map(child => child.textContent).join('') : this.text; }
    set textContent(value) { this.text = value; }
  }
  const container = new BannerElement('div'), body = new BannerElement('body');
  body.classList.remove = name => body.classList.toggle(name, false);
  const previous = { HTMLElement: globalThis.HTMLElement, window: globalThis.window, document: globalThis.document };
  const element = tag => new BannerElement(tag);
  Object.assign(globalThis, {
    HTMLElement: BannerElement, window: new EventTarget(),
    document: Object.assign(new EventTarget(), { body, createElement: element, createElementNS: (_, tag) => element(tag) }),
  });
  t.after(() => Object.assign(globalThis, previous));
  const pending = deferred(), calls = [];
  const control = mountSystemBanner({container, initial:{enabled:true,message:'alo'}, api: path => { calls.push(path); return pending.promise; }});
  try {
    const banner = container.querySelector('aside'), text = banner.querySelector('.system-banner-text'), toggle = banner.querySelector('button');
    assert.equal(text.textContent, 'alo');
    assert.equal(calls.length, 0);
    assert.equal(banner.hidden, false);
    await toggle.emit('click');
    assert.equal(banner.dataset.paused, 'true');
    assert.match(toggle.attrs['aria-label'], /Tiếp tục/);
    await control.refresh({enabled:true, message:'alo'});
    assert.equal(banner.querySelector('.system-banner-text'), text);
    assert.equal(banner.dataset.paused, 'true');
    const late = control.refresh();
    assert.deepEqual(calls, ['/api/system-banner']);
    await control.refresh({enabled:true, message:'<b>Chào bạn</b>'});
    pending.resolve({enabled:true,message:'alo'});
    await late;
    assert.equal(banner.querySelector('.system-banner-text').textContent, '<b>Chào bạn</b>');
    assert.equal(banner.querySelector('b'), undefined);
    await toggle.emit('click');
    assert.equal(banner.dataset.paused, 'false');
    await control.refresh({enabled:false, message:'test'});
    assert.equal(banner.hidden, true);
    assert.equal(banner.textContent, '');
    assert.equal(body.className, '');
  } finally { control.destroy(); }
  assert.equal(container.children.length, 0);
});

test('system announcements have no background poll and refresh once after returning to the app', async t => {
  class BannerElement extends Element {
    style = { setProperty(name, value) { this[name] = value; } };
    get textContent() { return this.children.length ? this.children.map(child => child.textContent).join('') : this.text; }
    set textContent(value) { this.text = value; }
  }
  const container = new BannerElement('div'), body = new BannerElement('body');
  body.classList.remove = name => body.classList.toggle(name, false);
  const previous = { HTMLElement: globalThis.HTMLElement, window: globalThis.window, document: globalThis.document,
    setInterval: globalThis.setInterval, now: Date.now };
  const element = tag => new BannerElement(tag);
  const doc = Object.assign(new EventTarget(), { body, visibilityState: 'visible', createElement: element,
    createElementNS: (_, tag) => element(tag) });
  Object.assign(globalThis, { HTMLElement: BannerElement, window: new EventTarget(), document: doc });
  let scheduledIntervals = 0, now = 1_000_000;
  globalThis.setInterval = () => { scheduledIntervals++; return 1; };
  Date.now = () => now;
  t.after(() => { Object.assign(globalThis, previous); Date.now = previous.now; });
  const calls = [];
  const control = mountSystemBanner({ container, initial: { enabled: false, message: '' },
    api: async path => { calls.push(path); return { enabled: true, message: 'Mới' }; } });
  try {
    assert.equal(scheduledIntervals, 0);
    now += 4 * 60_000; window.dispatchEvent(new Event('focus'));
    assert.equal(calls.length, 0);
    now += 60_000; window.dispatchEvent(new Event('focus')); doc.dispatchEvent(new Event('visibilitychange'));
    await tick();
    assert.deepEqual(calls, ['/api/system-banner']);
    now += 5 * 60_000; window.dispatchEvent(new Event('focus'));
    await tick();
    assert.deepEqual(calls, ['/api/system-banner', '/api/system-banner']);
  } finally { control.destroy(); }
});

test('gift redemption uses the existing API once and shows Gold for a legacy code', async () => {
  const pending = deferred(); let redeemed = 0;
  const h = harness((path, body) => body ? pending.promise : { tier: 'free' }, { onRedeemed: () => { redeemed++; } }); await tick();
  const form = h.container.querySelector('form'), input = h.container.querySelector('input'); input.value = 'qmst-diamond-test';
  const first = form.emit('submit'), second = form.emit('submit'); await tick();
  assert.deepEqual(h.calls.filter(call => call.body), [{ path: '/api/gold/redeem', body: { code: 'QMST-DIAMOND-TEST' } }]);
  pending.resolve({ profile: { tier: 'diamond', tierExpiresAt: null } }); await Promise.all([first, second]);
  assert.ok(copy(h.container).includes('Đã kích hoạt Gold thành công!')); assert.equal(redeemed, 1); assert.equal(input.value, '');
  assert.equal(h.events[0].type, 'luma:goldchanged'); h.membership.destroy();
});

test('late redemption response cannot reveal previous session membership or run optional callbacks', async () => {
  const pending = deferred(); let redeemed = 0;
  const h = harness((_path, body) => body ? pending.promise : { tier: 'free' }, { onRedeemed: () => { redeemed++; } }); await tick();
  h.container.querySelector('input').value = 'QMST-GOLD-TEST'; const write = h.container.querySelector('form').emit('submit'); await tick();
  h.session.authenticated = false; await h.membership.refresh();
  pending.resolve({ profile: { tier: 'diamond' } }); await write;
  assert.equal(copy(h.container).includes('Locket Gold'), false); assert.equal(redeemed, 0); assert.equal(h.events.length, 0); h.membership.destroy();
});

test('compact profile membership links to settings and distinct instances have unique form labels', async () => {
  const navigation = []; const h = harness(() => ({ tier: 'gold', tierExpiresAt: null }), { compact: true, navigate: page => navigation.push(page) }); await tick();
  assert.equal(h.container.querySelector('form').hidden, true); await h.container.querySelector('.membership-manage').emit('click'); assert.deepEqual(navigation, ['settings']);
  const firstId = h.container.querySelector('input').id;
  const second = harness(() => ({ tier: 'free' })); await tick(); assert.notEqual(second.container.querySelector('input').id, firstId);
  h.membership.destroy(); second.membership.destroy();
});

test('failed or unconfirmed redemption retains the code without inventing a successful membership', async () => {
  for (const result of [() => Promise.reject(new Error('Mã không hợp lệ.')), () => ({ profile: { tier: 'free' } })]) {
    const h = harness((_path, body) => body ? result() : { tier: 'free' }); await tick();
    const input = h.container.querySelector('input'); input.value = 'QMST-CODE-TEST'; await h.container.querySelector('form').emit('submit');
    assert.equal(input.value, 'QMST-CODE-TEST'); assert.equal(h.container.querySelector('.membership-status').attrs.role, 'alert'); assert.equal(h.events.length, 0);
    h.membership.destroy();
  }
});


test('gift invitation survives login and only redeems after an explicit authenticated click', async () => {
  globalThis.location = { href: 'https://locketqmst.vercel.app/?gift=qmstvip' };
  const historyWrites = []; globalThis.history = { state: null, replaceState: (...args) => historyWrites.push(args) };
  let logins = 0;
  try {
    const h = harness((_path, body) => body ? { profile: { tier: 'gold', tierExpiresAt: new Date(Date.now() + 3 * 86400000).toISOString() } } : { tier: 'free' }, { openLogin: () => { logins++; } }); await tick();
    const banner = document.body.querySelector('.membership-invite'), action = banner.querySelector('.membership-submit');
    h.session.authenticated = false; await h.membership.refresh();
    assert.equal(h.calls.filter(call => call.body).length, 0);
    await action.emit('click'); assert.equal(logins, 1); assert.equal(h.calls.filter(call => call.body).length, 0);
    h.session.authenticated = true; await h.membership.refresh();
    assert.equal(h.calls.filter(call => call.body).length, 0); assert.equal(h.container.querySelector('input').value, 'QMSTVIP');
    await action.emit('click'); await tick();
    assert.deepEqual(h.calls.filter(call => call.body), [{ path: '/api/gold/redeem', body: { code: 'QMSTVIP' } }]);
    assert.match(copy(banner), /có hiệu lực đến/); assert.equal(action.hidden, true); assert.equal(historyWrites[0][2], '/');
    h.membership.destroy(); assert.equal(document.body.children.length, 0);
  } finally { delete globalThis.location; delete globalThis.history; }
});
