import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const recovery = source.split('// SESSION_RECOVERY_BEGIN')[1]?.split('// SESSION_RECOVERY_END')[0];
assert.ok(recovery);
function harness(fetchImpl) {
  const events = [];
  const state = { session: { authenticated: true, csrfToken: 'original', user: { id: 'owner' } } };
  const document = { visibilityState: 'hidden' };
  const context = vm.createContext({ state, document, fetch: fetchImpl,
    membershipAccess: { refresh: async () => {} },
    clearPrivateAccountData: () => events.push('clear-private-data'),
    renderAccount: () => events.push('account'), renderFriends: () => events.push('friends'),
    renderFeed: () => events.push('feed'), updateRecipients: () => events.push('recipients'),
  });
  vm.runInContext(`${recovery}\nthis.verify = verifySessionAfterUnauthorized; this.resume = refreshSessionOnResume;`, context);
  return { state, document, events, verify: context.verify, resume: context.resume };
}
const response = data => ({ ok: true, json: async () => data });

test('guest view clears the 68-friend count from all navigation badges and the side panel', () => {
  const badges = [{ textContent: '68' }, { textContent: '68' }], rail = { textContent: '(68)' };
  const context = vm.createContext({
    state: { session: { authenticated: false }, friends: Array(68) },
    $: selector => selector === '#friend-count' ? rail : {},
    $$: selector => selector === '[data-friends-count]' ? badges : [],
    sharing: null, renderStoryFriends() {}, emptyState() {}, openLogin() {},
  });
  vm.runInContext(source.slice(source.indexOf('function renderFriends()'), source.indexOf('async function loadFriends(')), context);
  context.renderFriends();
  assert.ok(badges.every(node => node.hidden && node.textContent === ''));
  assert.equal(rail.textContent, '—');
});

test('an upstream 401 does not sign out a locally valid Locket session', async () => {
  const h = harness(async () => response({ authenticated: true, csrfToken: 'original', user: { id: 'owner' } }));
  await h.verify();
  assert.equal(h.state.session.authenticated, true);
  assert.deepEqual(h.events, ['account']);
});
test('confirmed expired sessions clear all private views before showing disconnected state', async () => {
  const h = harness(async () => response({ authenticated: false, csrfToken: 'guest' }));
  await h.verify();
  assert.equal(h.state.session.authenticated, false);
  assert.deepEqual(h.events, ['clear-private-data', 'account', 'friends', 'feed', 'recipients']);
});
test('parallel failures share one check and delayed checks cannot overwrite a new login', async () => {
  let done, requests = 0;
  const h = harness(() => { requests++; return new Promise(resolve => { done = resolve; }); });
  const first = h.verify(), second = h.verify();
  h.state.session = { authenticated: true, csrfToken: 'new-login', user: { id: 'new-owner' } };
  done(response({ authenticated: false, csrfToken: 'guest' }));
  await Promise.all([first, second]);
  assert.equal(requests, 1);
  assert.equal(h.state.session.csrfToken, 'new-login');
  assert.deepEqual(h.events, []);
});
test('network failure during session confirmation does not manufacture a logout', async () => {
  const h = harness(async () => { throw new Error('offline'); });
  await h.verify();
  assert.equal(h.state.session.authenticated, true);
  assert.deepEqual(h.events, []);
});

test('visible Android resume shares a required upload check and uses the persisted cookie without cache', async () => {
  let finish, reads = 0;
  const h = harness((_path, options) => {
    reads++; assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store');
    return new Promise(resolve => { finish = resolve; });
  });
  h.resume(); assert.equal(reads, 0);
  h.document.visibilityState = 'visible'; h.resume(); h.resume();
  const upload = h.verify({ required: true });
  assert.equal(reads, 1);
  finish(response({ authenticated: true, csrfToken: 'restored-csrf', user: { id: 'owner' } }));
  const restored = await upload;
  assert.equal(restored.csrfToken, 'restored-csrf'); assert.equal(h.state.session.csrfToken, 'restored-csrf');
});

test('a required upload check stops on server failure without losing the current session', async () => {
  const h = harness(async () => ({ ok: false, status: 503 }));
  await assert.rejects(h.verify({ required: true }), /HTTP 503/);
  assert.equal(h.state.session.authenticated, true); assert.deepEqual(h.events, []);
});

test('a different account restored from the cookie clears the previous private views', async () => {
  const h = harness(async () => response({ authenticated: true, csrfToken: 'other-account', user: { id: 'another' } }));
  await h.verify({ required: true });
  assert.equal(h.state.session.user.id, 'another');
  assert.deepEqual(h.events, ['clear-private-data', 'friends', 'feed', 'recipients', 'account']);
});


test('returning to the camera defers session refresh while processing a post', async () => {
  let reads = 0;
  const h = harness(async () => { reads++; return response({ authenticated: true, csrfToken: 'original', user: { id: 'owner' } }); });
  h.document.visibilityState = 'visible'; h.state.processing = true;
  h.resume();
  assert.equal(reads, 0);
  h.state.processing = false; h.resume();
  await h.verify({ required: true });
  assert.equal(reads, 1);
  assert.equal(h.state.session.csrfToken, 'original');
});

test('only an authenticated owner sees the three direct Admin links after account changes', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const links = [...html.matchAll(/<a [^>]*href="\/admin"[^>]*data-admin-link hidden>/g)].map(() => ({ hidden: true }));
  assert.equal(links.length, 3);
  const state = {};
  const context = vm.createContext({ state, $$: selector => selector === '[data-admin-link]' ? links : [] });
  vm.runInContext(source.slice(source.indexOf('function syncAdminLinks()'), source.indexOf('function renderAccount()')), context);
  for (const [authenticated, isAdmin, hidden] of [[false, true, true], [true, true, false], [true, false, true], [true, 'true', true]]) {
    state.session = { authenticated, isAdmin, membershipTier: 'gold', user: { username: 'qmau' } };
    context.syncAdminLinks();
    assert.ok(links.every(link => link.hidden === hidden));
  }
});
