import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createGoldBadges } from '../public/gold-badges.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = async () => { for (let index = 0; index < 8; index++) await Promise.resolve(); };
class Element {
  constructor(tag, doc) {
    this.tagName = tag; this.ownerDocument = doc; this.children = []; this.dataset = {}; this.attrs = {}; this.listeners = {};
    this.className = ''; this.textContent = ''; this.disabled = false; this.checked = false; this.isConnected = false;
    const names = () => new Set(this.className.split(' ').filter(Boolean));
    const change = (name, on) => { const value = names(); on ? value.add(name) : value.delete(name); this.className = [...value].join(' '); };
    this.classList = { add: name => change(name, true), contains: name => names().has(name), toggle: (name, on) => change(name, on ?? !names().has(name)) };
  }
  append(...items) { for (const node of items) { node.parent = this; this.children.push(node); } }
  setAttribute(name, value) { this.attrs[name] = String(value); if (name === 'class') this.className = value; }
  addEventListener(type, callback) { (this.listeners[type] ||= []).push(callback); }
  async emit(type) { await Promise.all((this.listeners[type] || []).map(callback => callback({ target: this }))); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
  querySelectorAll() { return this.children.flatMap(child => [child, ...child.querySelectorAll()]).filter(node => node.dataset.goldUserId !== undefined); }
}
function harness(api) {
  const doc = { createElement: tag => new Element(tag, doc), createElementNS: (_, tag) => new Element(tag, doc) };
  const root = new Element('body', doc); doc.querySelectorAll = () => root.querySelectorAll(); globalThis.document = doc;
  const session = { authenticated: true, csrfToken: 'first', user: { id: 'owner' } }, calls = [], notices = [];
  const badges = createGoldBadges({ getSession: () => session, api: async (...args) => { calls.push(args); return api(...args); }, notify: text => notices.push(text) });
  return { badges, calls, session, doc, root, notices };
}
const ownRow = (show_gold_badge, tier = 'gold', tier_expires_at = null) => ({ user_id: 'owner', show_gold_badge, tier, tier_expires_at });
const toggleParts = section => ({ input: section.children[0].children[1], status: section.children[1] });

test('badge reads deduplicate pending and cached IDs, chunk at 100 and default missing profiles to false', async () => {
  const pending = deferred();
  const h = harness(path => h.calls.length === 1 ? pending.promise : { profiles: [] });
  const first = h.badges.load(['owner', 'missing', 'owner']);
  const second = h.badges.load(['owner']);
  await tick(); assert.equal(h.calls.length, 1);
  pending.resolve({ profiles: [ownRow(true)] });
  await Promise.all([first, second]);
  assert.equal(h.badges.get('owner'), true); assert.equal(h.badges.get('missing'), false);
  await h.badges.load(['owner', 'missing']); assert.equal(h.calls.length, 1);
  await h.badges.load(Array.from({ length: 205 }, (_, index) => `friend-${index}`));
  assert.deepEqual(h.calls.slice(1).map(([path]) => new URL(path, 'https://local').searchParams.get('ids').split(',').length), [100, 100, 5]);
  await h.badges.load(['owner'], { force: true }); assert.equal(h.calls.length, 5);
  assert.equal(h.badges.get('owner'), false, 'successful missing-row response replaces the old opt-in');
});

test('badge failures do not reject core profile loads or turn unknown profiles into gold users', async () => {
  const h = harness(() => { throw new Error('Storage unavailable'); });
  await assert.doesNotReject(h.badges.load(['owner', 'friend']));
  assert.equal(h.badges.get('owner'), false); assert.equal(h.badges.get('friend'), false);
  h.session.authenticated = false;
  await h.badges.load(['owner']); assert.equal(h.calls.length, 1, 'anonymous loads make no request');
});

test('responses from a previous account or reset cannot restore private badge state', async () => {
  const pending = deferred(), h = harness(() => pending.promise);
  const load = h.badges.load(['owner']); await tick();
  h.session.user = { id: 'second' }; h.session.csrfToken = 'second';
  h.badges.reset(); pending.resolve({ profiles: [ownRow(true)] }); await load;
  assert.equal(h.badges.get('owner'), false); assert.equal(h.badges.get('second'), false);
});

test('one verified write updates every decoration and toggle, while duplicate writes share a request', async () => {
  const pending = deferred();
  const h = harness((path, body) => body ? pending.promise : { profiles: [ownRow(false)] });
  await h.badges.load(['owner']);
  const avatar = h.doc.createElement('span'), image = h.doc.createElement('img'); avatar.append(image);
  const name = h.doc.createElement('strong'); name.textContent = 'Tên của tôi';
  h.root.append(h.badges.decorateAvatar(avatar, { id: 'owner' }), h.badges.decorateName(name, { uid: 'owner' }));
  const first = h.badges.createToggle(), second = h.badges.createToggle(); h.root.append(first, second);
  const write = h.badges.updateOwn(true), duplicate = h.badges.updateOwn(true);
  assert.equal(write, duplicate); await tick();
  assert.equal(h.calls.filter(([, body]) => body).length, 1);
  assert.equal(h.badges.get('owner'), false, 'cache stays at confirmed state until server succeeds');
  assert.equal(toggleParts(first).input.disabled, true);
  pending.resolve(ownRow(true)); await write;
  assert.equal(h.badges.get('owner'), true);
  assert.equal(avatar.children[0], image, 'avatar content survives decoration');
  assert.equal(avatar.classList.contains('has-gold-badge'), true);
  assert.equal(name.textContent, 'Tên của tôi'); assert.equal(name.children.length, 1);
  assert.equal(name.children[0].attrs['aria-label'], 'Huy hiệu Locket Gold');
  for (const control of [first, second]) { assert.equal(toggleParts(control).input.checked, true); assert.equal(toggleParts(control).input.disabled, false); }
  await h.badges.updateOwn(true); assert.equal(h.calls.filter(([, body]) => body).length, 1, 'unchanged preferences do not write again');
});

test('failed or unconfirmed toggle writes restore saved state and retain visible inline errors', async () => {
  let failure = true;
  const h = harness((_path, body) => body ? failure ? Promise.reject(new Error('Chưa lưu được lựa chọn.')) : ownRow(false) : { profiles: [ownRow(true)] });
  await h.badges.load(['owner']);
  const first = h.badges.createToggle(), second = h.badges.createToggle(); h.root.append(first, second);
  const { input } = toggleParts(first); input.checked = false; await input.emit('change');
  for (const section of [first, second]) {
    const parts = toggleParts(section);
    assert.equal(parts.input.checked, true); assert.equal(parts.input.disabled, false);
    assert.equal(parts.status.attrs.role, 'alert'); assert.match(parts.status.textContent, /Chưa lưu/);
  }
  failure = false; input.checked = false; await input.emit('change');
  assert.equal(h.badges.get('owner'), false); assert.equal(toggleParts(second).input.checked, false);
});

test('late reads cannot overwrite a successful newer preference write', async () => {
  const pending = deferred();
  const h = harness((_path, body) => body ? ownRow(true) : pending.promise);
  const read = h.badges.load(['owner']); await tick();
  await h.badges.updateOwn(true); pending.resolve({ profiles: [ownRow(false)] }); await read;
  assert.equal(h.badges.get('owner'), true);
});

test('late writes cannot decorate or notify a different account, and hidden badges are removed without changing names', async () => {
  const pending = deferred();
  const h = harness((_path, body) => body ? pending.promise : { profiles: [ownRow(true)] });
  await h.badges.load(['owner']);
  const name = h.doc.createElement('strong'); name.textContent = 'Tôi'; h.badges.decorateName(name, 'owner'); h.root.append(name);
  assert.equal(name.children.length, 1);
  const write = h.badges.updateOwn(false); await tick();
  h.session.csrfToken = 'rotated'; h.badges.reset();
  assert.equal(name.children.length, 0); assert.equal(name.textContent, 'Tôi');
  pending.resolve(ownRow(false)); await write;
  assert.equal(h.notices.length, 0); assert.equal(h.badges.get('owner'), false);
  await assert.rejects(h.badges.updateOwn('true'), /không hợp lệ/);
});

test('legacy Diamond shows a Gold badge on the shared name, avatar and membership label and can be hidden', async () => {
  let show = true;
  const h = harness((_path, body) => body ? ownRow(show = body.show_gold_badge, 'diamond') : { profiles: [ownRow(show, 'diamond')] });
  await h.badges.load(['owner']);
  assert.equal(h.badges.getTier('owner'), 'gold'); assert.equal(h.badges.get('owner'), true);
  const avatar = h.badges.decorateAvatar(h.doc.createElement('span'), 'owner');
  const name = h.badges.decorateName(h.doc.createElement('strong'), 'owner');
  const member = h.badges.createBadge('owner', { label: true, size: 'md' }); h.root.append(avatar, name, member);
  assert.equal(avatar.dataset.membershipTier, 'gold'); assert.equal(avatar.classList.contains('has-gold-badge'), true);
  assert.equal(avatar.classList.contains('has-diamond-badge'), false);
  assert.equal(name.children[0].attrs['aria-label'], 'Huy hiệu Locket Gold');
  assert.equal(member.children[1].textContent, 'Locket Gold Member');
  const toggle = h.badges.createToggle(); h.root.append(toggle);
  assert.equal(toggle.children[0].children[0].children[0].textContent, 'Huy hiệu Locket Gold');
  assert.equal((await h.badges.updateOwn(false)).tier, 'gold');
  assert.equal(h.badges.getTier('owner'), 'gold', 'hiding a badge does not remove entitlement');
  assert.equal(h.badges.get('owner'), false); assert.equal(name.children.length, 0); assert.equal(member.hidden, true);
  assert.equal(avatar.classList.contains('has-diamond-badge'), false);
});

test('Free, expired, malformed expiry and unverified raw profile values never create membership', async () => {
  for (const row of [ownRow(true, 'free'), ownRow(true, 'diamond', '2020-01-01T00:00:00Z'), ownRow(true, 'gold', 'invalid'),
    ownRow(true, 'gold', ['2099-01-01']), { ...ownRow(true), is_gold: false }, { ...ownRow(true), is_blocked: true },
    { ...ownRow(true), gold_expires_at: '2020-01-01T00:00:00Z' },
    { ...ownRow(true, 'gold', '2099-01-01T00:00:00Z'), gold_expires_at: 'invalid' }, { user_id: 'owner', show_gold_badge: true }]) {
    const h = harness(() => ({ profiles: [row] })); await h.badges.load(['owner']);
    assert.equal(h.badges.getTier('owner'), 'free'); assert.equal(h.badges.get('owner'), false); assert.equal(h.badges.createBadge('owner'), null);
    const toggle = h.badges.createToggle(); assert.equal(toggleParts(toggle).input.disabled, true);
    await assert.rejects(h.badges.updateOwn(true), /cần Gold để bật huy hiệu/);
  }
  const h = harness(() => ({ profiles: [] }));
  assert.equal(h.badges.getTier({ id: 'owner', tier: 'diamond', is_gold: true, show_gold_badge: true }), 'free');
  assert.equal(h.badges.decorateName(h.doc.createElement('strong'), { id: 'owner', tier: 'diamond' }).children.length, 0);
});

test('a membership expiring after a verified read is hidden independently of cache TTL', async () => {
  const originalNow = Date.now; let now = originalNow();
  Date.now = () => now;
  try {
    const h = harness(() => ({ profiles: [ownRow(true, 'diamond', new Date(now + 60_000).toISOString())] }));
    await h.badges.load(['owner']); assert.equal(h.badges.getTier('owner'), 'gold');
    const name = h.badges.decorateName(h.doc.createElement('strong'), 'owner'); h.root.append(name);
    now += 60_001; h.badges.refreshDecorations();
    assert.equal(h.badges.getTier('owner'), 'free'); assert.equal(name.children.length, 0);
    h.badges.reset();
  } finally { Date.now = originalNow; }
});


test('tab visits reuse badge profiles for sixty seconds before revalidating', async t => {
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  const h = harness(() => ({ profiles: [ownRow(true)] }));
  await h.badges.load(['owner']); now += 59_999;
  await h.badges.load(['owner']);
  assert.equal(h.calls.length, 1); assert.equal(h.badges.get('owner'), true);
  now++; await h.badges.load(['owner']);
  assert.equal(h.calls.length, 2);
});

test('malformed and conflicting profile reads remove a previous badge until verification succeeds', async () => {
  let profiles = [ownRow(true)];
  const h = harness(() => ({ profiles }));
  const reload = () => h.badges.load(['owner'], { force: true });
  for (const invalid of [null, [ownRow(true), ownRow(false)], [ownRow('yes')]]) {
    profiles = [ownRow(true)];
    await reload();
    assert.equal(h.badges.get('owner'), true);
    profiles = invalid;
    await reload();
    assert.equal(h.badges.getTier('owner'), 'free');
    assert.equal(h.badges.get('owner'), false);
  }
});


test('opted-in Gold avatars use a scaled gold ring and the same heart as inline badges', async () => {
  const h = harness(() => ({ profiles: [ownRow(true)] }));
  await h.badges.load(['owner']);
  const avatar = h.doc.createElement('span'), photo = h.doc.createElement('img');
  avatar.append(photo);
  h.badges.decorateAvatar(avatar, 'owner');
  assert.equal(avatar.dataset.membershipTier, 'gold');
  assert.deepEqual(avatar.children, [photo]);
  const css = await readFile(new URL('../public/gold-badges.css', import.meta.url), 'utf8');
  assert.match(css, /inset:6.5%;width:87%;height:87%/);
  assert.match(css, /right:\.5%;bottom:\.5%;width:31%;height:31%/);
  assert.match(css, /background:#000 url/);
  for (const size of ['sm', 'md']) {
    const badge = h.badges.createBadge('owner', { size }).children[0];
    const [disc, heart] = badge.children;
    assert.equal(badge.attrs['aria-label'], 'Huy hiệu Locket Gold');
    assert.equal(disc.tagName, 'circle');
    assert.equal(disc.attrs.fill, '#ffce58');
    assert.equal(disc.attrs.stroke, '#000');
    assert.equal(heart.tagName, 'path');
    assert.equal(heart.attrs.fill, '#000');
    assert.ok(css.includes("fill='%23000' d='" + heart.attrs.d + "'"));
  }
});
