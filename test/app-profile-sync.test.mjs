import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const sync = source.split('// PROFILE_SYNC_BEGIN')[1].split('// PROFILE_SYNC_END')[0];
function harness() {
  const state = { session: { authenticated: true, csrfToken: 'same-session', user: { id: 'owner', name: 'Owner', avatar: 'old' } },
    moments: [{ id: 'one', userId: 'owner', avatar: 'old' }, { id: 'friend', userId: 'friend', avatar: 'friend-original' }],
    feedBuffer: [{ id: 'buffer', userId: 'owner', avatar: 'old' }], publishedMoments: [{ id: 'published', userId: 'owner', avatar: 'old' }] };
  const card = {}, feedCards = new Map([['one', card]]), changes = [];
  const context = vm.createContext({ state, feedCards, feedMomentKey: moment => moment.id,
    updateMomentAuthor: (node, moment) => changes.push([node, moment.avatar]), renderAccount: () => changes.push('account'), renderStoryFriends: () => changes.push('stories') });
  vm.runInContext(`${sync}\nthis.sync = syncOwnProfile;`, context);
  return { state, card, feedCards, changes, sync: context.sync };
}
test('confirmed own avatar updates cached moments and existing cards without recreating the feed', () => {
  const h = harness();
  h.sync({ detail: { user: { id: 'owner', avatar: 'https://example.test/new.jpg' }, avatarChanged: true } });
  assert.equal(h.state.session.csrfToken, 'same-session');
  assert.equal(h.state.session.user.name, 'Owner');
  for (const moment of [h.state.moments[0], ...h.state.feedBuffer, ...h.state.publishedMoments]) assert.equal(moment.avatar, 'https://example.test/new.jpg');
  assert.equal(h.state.moments[1].avatar, 'friend-original');
  assert.equal(h.feedCards.get('one'), h.card);
  assert.deepEqual(h.changes, [[h.card, 'https://example.test/new.jpg'], 'account', 'stories']);
});
test('a profile event from another or signed-out account cannot change the current avatar', () => {
  const h = harness();
  h.sync({ detail: { user: { id: 'other', avatar: 'wrong' } } });
  h.state.session.authenticated = false;
  h.sync({ detail: { user: { id: 'owner', avatar: 'late' } } });
  assert.equal(h.state.session.user.avatar, 'old');
  assert.deepEqual(h.changes, []);
});
