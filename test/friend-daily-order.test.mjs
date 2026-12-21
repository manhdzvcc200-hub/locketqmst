import test from 'node:test';
import assert from 'node:assert/strict';
import { orderFriendsForDay, vietnamDayKey } from '../public/social.js';

const friends = Object.freeze(Array.from({ length: 24 }, (_, index) => Object.freeze({ id: `friend-${index}`, name: `Bạn ${index}` })));
const ids = rows => rows.map(row => row.id);
const account = 'my-locket-account';

test('Vietnam day switches exactly at midnight UTC+7, independent of host timezone', () => {
  assert.equal(vietnamDayKey(new Date('2026-12-07T16:59:59.999Z')), '2026-12-07');
  assert.equal(vietnamDayKey(new Date('2026-12-07T17:00:00.000Z')), '2026-12-08');
  assert.equal(vietnamDayKey(new Date('2026-12-31T17:00:00.000Z')), '2027-01-01');
});
test('story order is stable all day and across reordered upstream friend responses', () => {
  const early = orderFriendsForDay(friends, { accountId: account, date: new Date('2026-12-07T17:01:00Z') });
  const late = orderFriendsForDay([...friends].reverse(), { accountId: account, date: new Date('2026-12-08T16:59:59Z') });
  assert.deepEqual(ids(early), ids(late));
  assert.equal(early.length, friends.length); assert.notEqual(early, friends);
  assert.deepEqual(new Set(early), new Set(friends));
  assert.deepEqual(ids(friends), Array.from({ length: 24 }, (_, index) => `friend-${index}`));
});
test('daily and account seeds change presentation order while preserving the full master set', () => {
  const order = (accountId, date) => orderFriendsForDay(friends, { accountId, date: new Date(date) });
  const first = order(account, '2026-12-07T16:59:59Z');
  const tomorrow = order(account, '2026-12-07T17:00:00Z');
  const anotherAccount = order('another-locket-account', '2026-12-07T16:59:59Z');
  assert.notDeepEqual(ids(first), ids(tomorrow)); assert.notDeepEqual(ids(first), ids(anotherAccount));
  for (const result of [first, tomorrow, anotherAccount]) assert.deepEqual(new Set(result), new Set(friends));
});
test('adding or removing a friend preserves relative order of existing friends', () => {
  const options = { accountId: account, date: new Date('2026-12-08T03:00:00Z') };
  const original = orderFriendsForDay(friends, options);
  const newcomer = { id: 'newcomer' };
  const added = orderFriendsForDay([...friends, newcomer], options);
  assert.deepEqual(added.filter(friend => friend !== newcomer), original);
  const removed = orderFriendsForDay(friends.slice(1), options);
  assert.deepEqual(removed, original.filter(friend => friend !== friends[0]));
  assert.deepEqual(orderFriendsForDay([], options), []);
  assert.deepEqual(orderFriendsForDay(null, options), []);
});
