import test from 'node:test';
import assert from 'node:assert/strict';
import { createMembershipAccess } from '../public/membership-access.js';

const full = { momentViewers: true, photoboothFrames: true, fancyCaptions: true };
const locked = { momentViewers: false, photoboothFrames: false, fancyCaptions: false };
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
function harness(api) {
  const session = { authenticated: true, csrfToken: 'one', user: { id: 'me' }, features: { ...locked } };
  let time = Date.parse('2026-12-12T00:00:00Z'), changes = 0;
  const tasks = new Set();
  const access = createMembershipAccess({ api, getSession: () => session, onChange: () => changes++, now: () => time,
    schedule: (callback, delay) => { const task = { callback, delay, at: time + delay }; tasks.add(task); return task; }, cancel: task => { tasks.delete(task); } });
  const nextTask = () => [...tasks].sort((a, b) => a.at - b.at)[0];
  return { access, session, advance(ms) { time += ms; }, fire() { const task = nextTask(); tasks.delete(task); task.callback(); }, get task() { return nextTask(); }, get changes() { return changes; } };
}

test('membership access uses server features regardless of badge preference and expires before a refresh completes', async () => {
  let pending, count = 0;
  const h = harness(() => ++count === 1 ? { isGold: true, tier: 'gold', tierExpiresAt: '2026-12-12T00:00:05Z', features: full, show_gold_badge: false }
    : new Promise(resolve => { pending = resolve; }));
  await h.access.refresh();
  assert.deepEqual(h.session.features, full); assert.equal(h.session.membershipTier, 'gold'); assert.equal(h.task.delay, 5000);
  h.advance(5000); h.fire();
  assert.deepEqual(h.session.features, locked); assert.equal(h.session.membershipTier, 'free');
  pending({ isGold: false, tier: 'free', features: full }); await flush();
  assert.deepEqual(h.session.features, locked); assert.equal(h.task.delay, 5 * 60_000);
});

test('failed and malformed entitlement checks lock paid features and later refresh recovers Diamond', async () => {
  let mode = 'paid';
  const h = harness(() => { if (mode === 'error') throw new Error('unavailable'); return mode === 'bad'
    ? { isGold: true, tier: 'diamond', tierExpiresAt: 'bad', features: full }
    : { isGold: true, tier: 'diamond', tierExpiresAt: null, features: full }; });
  await h.access.refresh(); assert.deepEqual(h.session.features, full);
  mode = 'error'; await h.access.refresh({ force: true }); assert.deepEqual(h.session.features, locked);
  mode = 'bad'; await h.access.refresh({ force: true }); assert.deepEqual(h.session.features, locked);
  mode = 'paid'; await h.access.refresh({ force: true }); assert.deepEqual(h.session.features, full);
});

test('a stalled poll cannot keep paid access beyond expiry', async () => {
  let calls = 0, finish;
  const h = harness(() => ++calls === 1 ? { isGold: true, tier: 'gold', tierExpiresAt: '2026-12-12T00:01:05Z', features: full }
    : new Promise(resolve => { finish = resolve; }));
  await h.access.refresh(); assert.equal(h.task.delay, 65_000);
  h.advance(65_000); h.fire(); assert.deepEqual(h.session.features, locked);
  finish({ isGold: false, tier: 'free', features: locked }); await flush();
  assert.deepEqual(h.session.features, locked);
});

test('late membership checks cannot grant rights to a different session and logout cancels refresh', async () => {
  let resolveOld;
  const h = harness(() => new Promise(resolve => { resolveOld = resolve; }));
  const pending = h.access.refresh();
  h.session.csrfToken = 'two'; h.session.user.id = 'other';
  resolveOld({ isGold: true, tier: 'gold', features: full }); await pending;
  assert.deepEqual(h.session.features, locked); assert.equal(h.task, undefined);
  h.session.authenticated = false; await h.access.refresh();
  assert.deepEqual(h.session.features, locked); assert.equal(h.task, undefined);
});

test('concurrent refreshes share one check while forced refresh detects admin downgrade', async () => {
  let calls = 0, paid = true;
  const h = harness(async () => { calls++; return { isGold: paid, tier: paid ? 'gold' : 'free', features: paid ? full : locked }; });
  await Promise.all([h.access.refresh(), h.access.refresh()]); assert.equal(calls, 1);
  await h.access.refresh(); assert.equal(calls, 1);
  paid = false; await h.access.refresh({ force: true }); assert.equal(calls, 2); assert.deepEqual(h.session.features, locked);
});

test('a delayed session snapshot cannot restore rights rejected by the latest membership check', async () => {
  let calls = 0;
  const h = harness(async () => { calls++; return { isGold: false, tier: 'free', features: locked }; });
  await h.access.refresh();
  h.session.features = { ...full };
  await h.access.refresh();
  assert.equal(calls, 1); assert.deepEqual(h.session.features, locked);
});
