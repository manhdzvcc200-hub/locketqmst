import test from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, shiftDay, calculateStreak, calculateFriendStreaks } from '../public/utils/streakCalculator.js';

const now = '2026-12-11T05:00:00Z';
const post = (date, userId = 'me', id = `${userId}-${date}`, extra = {}) => ({
  id, userId, createdAt: `${date}T03:00:00Z`, imageUrl: `https://media.example/${id}.jpg`, ...extra,
});
const calculate = (moments, options = {}) => calculateStreak(moments, { userId: 'me', now, ...options });

test('Vietnam midnight, offset timestamps, seconds and leap-day shifts ignore host timezone', () => {
  assert.equal(dayKey('2026-12-10T16:59:59.999Z'), '2026-12-10');
  assert.equal(dayKey('2026-12-10T17:00:00Z'), '2026-12-11');
  assert.equal(dayKey('2026-12-11T00:00:00+07:00'), '2026-12-11');
  assert.equal(dayKey(Date.parse('2026-12-10T17:00:00Z') / 1000), '2026-12-11');
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29');
  assert.equal(shiftDay('2027-01-01', -1), '2026-12-31');
  assert.equal(shiftDay('2026-02-30', 1), null);
  for (const invalid of [null, '', '2026-12-11', '2026-12-11T03:00:00', '2026-02-30T00:00:00Z', new Date(NaN)]) assert.equal(dayKey(invalid), null);
});

test('only unique, nonfuture posts by the signed-in account extend daily streaks', () => {
  const moments = [post('2026-12-11'), post('2026-12-10'), post('2026-12-09'),
    post('2026-12-11', 'me', 'another-today'), post('2026-12-10'),
    post('2026-12-08', 'friend'), post('2026-12-12'), post('2026-12-07', 'me', 'bad', { createdAt: null })];
  const result = calculate(moments, { historyComplete: true });
  assert.equal(result.status, 'active_today');
  assert.equal(result.currentCount, 3);
  assert.equal(result.longestCount, 3);
  assert.equal(result.days.length, 3);
  assert.equal(result.days[0].count, 2);
  assert.equal(result.days[1].count, 1);
  assert.equal(result.isPartial, false);
  assert.equal(calculateStreak(moments, { now }).currentCount, 0, 'missing account cannot count everybody');
});

test('pending_today keeps yesterday chain and counts down exactly to Vietnam day end', () => {
  const result = calculate([post('2026-12-10'), post('2026-12-09')]);
  assert.equal(result.status, 'pending_today');
  assert.equal(result.currentCount, 2);
  assert.equal(result.countdownMs, 12 * 60 * 60 * 1000);
  assert.equal(result.dayEnd, Date.parse('2026-12-11T17:00:00Z'));
  assert.equal(result.canRescue, false);
  assert.equal(result.isPartial, true);
});

test('missed-yesterday rescue window opens at midnight and closes after 24 hours', () => {
  const moments = [post('2026-12-09'), post('2026-12-08'), post('2026-12-07')];
  const opened = calculate(moments, { now: '2026-12-10T17:00:00Z' });
  assert.equal(opened.status, 'broken_yesterday');
  assert.equal(opened.currentCount, 0);
  assert.equal(opened.canRescue, true);
  assert.equal(opened.rescueDay, '2026-12-10');
  assert.equal(opened.recoverableCount, 4);
  assert.equal(opened.rescueUntil, Date.parse('2026-12-11T17:00:00Z'));
  assert.equal(calculate(moments, { now: '2026-12-11T16:59:59.999Z' }).canRescue, true);
  const expired = calculate(moments, { now: '2026-12-11T17:00:00Z' });
  assert.equal(expired.canRescue, false);
  assert.equal(expired.status, 'inactive');
  assert.equal(expired.rescueDay, null);
  assert.equal(expired.recoverableCount, 0);
  assert.equal(calculate([post('2026-12-07')]).canRescue, false, 'older unrelated activity cannot be rescued');
});

test('today activity has status priority without pretending yesterday was restored', () => {
  const result = calculate([post('2026-12-11'), post('2026-12-09'), post('2026-12-08')]);
  assert.equal(result.status, 'active_today');
  assert.equal(result.currentCount, 1);
  assert.equal(result.longestCount, 2);
  assert.equal(result.canRescue, true);
  assert.equal(result.recoverableCount, 4);
  assert.equal(result.days.some(day => day.date === result.yesterday), false);
});

test('deduplication and latest thumbnail are stable regardless of API batch order', () => {
  const moments = [post('2026-12-11', 'me', 'same', { createdAt: '2026-12-11T01:00:00Z', imageUrl: 'https://media.example/old.jpg' }),
    post('2026-12-11', 'me', 'same', { createdAt: '2026-12-11T04:00:00Z', imageUrl: 'https://media.example/new.jpg' }),
    post('2026-12-11', 'me', 'other')];
  assert.deepEqual(calculate(moments), calculate([...moments].reverse()));
  assert.equal(calculate(moments).days[0].count, 2);
  assert.equal(calculate(moments).days[0].thumbnailUrl, 'https://media.example/new.jpg');
});

test('friend streaks count shared posting days without inferring recipients or reactions', () => {
  const moments = [post('2026-12-11'), post('2026-12-10'), post('2026-12-09'),
    post('2026-12-11', 'a'), post('2026-12-10', 'a'),
    post('2026-12-10', 'b'), post('2026-12-09', 'b'), post('2026-12-08', 'b'), post('2026-12-11', 'stranger')];
  const results = calculateFriendStreaks(moments, [{ id: 'a', name: 'An' }, { id: 'b', name: 'Bình' }, { id: 'c' }, { id: 'me' }, { id: 'a' }], { userId: 'me', now });
  assert.equal(results.length, 3);
  const [a, b, c] = ['a', 'b', 'c'].map(id => results.find(friend => friend.id === id));
  assert.equal(a.currentCount, 2);
  assert.equal(a.status, 'active_today');
  assert.equal(b.currentCount, 2);
  assert.equal(b.status, 'pending_today');
  assert.equal(b.longestCount, 2, 'friend-only older day does not count');
  assert.equal(c.currentCount, 0);
  assert.equal(c.lastDate, null);
  assert.deepEqual(a.sharedDays, ['2026-12-11', '2026-12-10']);
});


test('friend rankings scan the feed once and deduplicate posts per author across Vietnam midnight', () => {
  const moments = [post('2026-12-11'), post('2026-12-10'), null,
    post('2026-12-10', 'b', 'same'), post('2026-12-10', 'a', 'same'),
    post('2026-12-10', 'a', 'same', { createdAt: '2026-12-10T17:00:00Z' }),
    post('2026-12-12', 'b', 'same'), post('2026-12-11', 'stranger')];
  let scans = 0;
  moments[Symbol.iterator] = function () { scans++; return this.values(); };
  const friends = [{ uid: 'b', name: 'Bình' }, { id: 'a', name: 'An' }, { id: 'a' }, { id: 'me' }, { id: 'c' }];
  const ranking = calculateFriendStreaks(moments, friends, { userId: 'me', now, historyComplete: true });
  assert.deepEqual(ranking.map(f => [f.id, f.sharedDays, f.status, f.isPartial]), [
    ['a', ['2026-12-11'], 'active_today', false],
    ['b', ['2026-12-10'], 'pending_today', false],
    ['c', [], 'inactive', false],
  ]);
  assert.equal(scans, 1);
});

test('server shield dates bridge the website count without fabricating photos or friend activity', () => {
  const moments = [post('2026-12-11'), post('2026-12-09'), post('2026-12-08'), post('2026-12-10','friend')];
  const result = calculate(moments, {protectedDays:['2026-12-10','2026-12-10','2026-12-12','2026-02-30'], historyComplete:true});
  assert.equal(result.currentCount,4); assert.equal(result.longestCount,4);
  assert.equal(result.canRescue,false); assert.equal(result.status,'active_today');
  assert.deepEqual(result.protectedDays,['2026-12-10']); assert.equal(result.scope,'website');
  assert.equal(result.days.length,3); assert.equal(result.days.some(day=>day.date==='2026-12-10'),false);
  const pending = calculate(moments.filter(moment=>moment.createdAt.slice(0,10)!=='2026-12-11'), {protectedDays:['2026-12-10']});
  assert.equal(pending.status,'pending_today');assert.equal(pending.currentCount,3);
  const friends=calculateFriendStreaks(moments,[{id:'friend'}],{userId:'me',now,protectedDays:['2026-12-10']});
  assert.equal(friends[0].currentCount,0);assert.deepEqual(friends[0].sharedDays,[]);
  assert.equal(calculateStreak([],{now,protectedDays:['2026-12-10']}).currentCount,0);
});
