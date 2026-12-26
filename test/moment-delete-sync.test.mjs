import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const deletion = source.split('// MOMENT_DELETE_SYNC_BEGIN')[1].split('// MOMENT_DELETE_SYNC_END')[0];
test('confirmed deletion synchronizes visible, buffered and published feed moments and profile', () => {
  const removed = [], profile = [], streak = [], redraws = [], tombstones = new Set();
  const target = { id: 'own', userId: 'me' }, other = { id: 'friend', userId: 'friend' };
  const state = { session: { authenticated: true }, moments: [target, other], feedBuffer: [target], publishedMoments: [target] };
  const feedCards = new Map([['own', { remove: () => removed.push('own') }], ['friend', {}]]);
  const context = vm.createContext({ state, feedCards, deletedMomentIds: tombstones,
    streak: { removeOwnMoment: id => streak.push(id) },
    account: { removeOwnMoment: id => profile.push(id) }, renderFeed: () => redraws.push(true) });
  vm.runInContext(`${deletion}\nthis.removeMoment = removeOwnMoment;`, context);
  context.removeMoment('own');
  assert.deepEqual(state.moments, [other]);
  assert.equal(state.feedBuffer.length + state.publishedMoments.length, 0);
  assert.equal(feedCards.has('own'), false); assert.equal(feedCards.has('friend'), true);
  assert.deepEqual(removed, ['own']); assert.deepEqual(profile, ['own']);
  assert.deepEqual(streak, ['own']);
  assert.equal(tombstones.has('own'), true); assert.equal(redraws.length, 1);
  state.session.authenticated = false; context.removeMoment('friend');
  assert.equal(tombstones.has('friend'), false); assert.deepEqual(state.moments, [other]);
});
