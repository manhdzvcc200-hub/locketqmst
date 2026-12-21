import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const start = source.indexOf('async function countdown(');
const end = source.indexOf('async function capture()', start);
assert.ok(start >= 0 && end > start, 'The camera countdown function must be available.');
const countdownSource = source.slice(start, end);

function timer({ onAdvance = () => {}, stream = {} } = {}) {
  const initialTime = 120_000;
  let clock = initialTime, displayed;
  const changes = [], waits = [], progress = [];
  const state = { captureCancelled: false, stream };
  const node = {
    hidden: true,
    get textContent() { return displayed; },
    set textContent(value) {
      const digit = String(value);
      if (digit !== displayed) changes.push({ digit, at: clock - initialTime });
      displayed = digit;
    },
  };
  const context = vm.createContext({ state,
    captureLight: {
      setCountdown(remaining, options) {
        node.hidden = false;
        node.textContent = Math.ceil(remaining);
        progress.push({ remaining, ...options });
      },
      clearCountdown() { node.hidden = true; },
    },
    performance: { now: () => clock },
    wait: async milliseconds => {
      waits.push(milliseconds);
      const previous = clock;
      clock += milliseconds;
      onAdvance({ previous: previous - initialTime, elapsed: clock - initialTime, state });
    },
  });
  vm.runInContext(`${countdownSource}\nthis.countdown = countdown;`, context);
  return { run: context.countdown, state, node, changes, waits, progress, elapsed: () => clock - initialTime };
}

for (const seconds of [3, 5, 10]) {
  test(`photobooth ${seconds}s timer waits the full duration and displays each positive second once`, async () => {
    const h = timer();
    const running = h.run(seconds);
    assert.equal(h.node.hidden, false, 'The countdown is visible while waiting.');
    await running;
    assert.equal(h.elapsed(), seconds * 1000);
    assert.deepEqual(h.changes, Array.from({ length: seconds }, (_, index) => ({ digit: String(seconds - index), at: index * 1000 })));
    assert.equal(h.changes.some(change => change.digit === '0'), false);
    assert.ok(h.waits.every(milliseconds => milliseconds > 0 && milliseconds <= 100));
    assert.ok(h.progress.every(item => item.duration === seconds && item.shot === 1 && item.total === 1));
    assert.equal(h.node.hidden, true, 'The countdown clears after completion.');
  });
}

test('photobooth countdown forwards its current shot and total to the overlay', async () => {
  const h = timer();
  await h.run(3, 2, 4);
  assert.ok(h.progress.length > 0);
  assert.ok(h.progress.every(item => item.duration === 3 && item.shot === 2 && item.total === 4));
  assert.equal(h.node.hidden, true);
});

test('cancelling a timer stops within one 100ms tick and always clears its overlay', async () => {
  const cancelledAt = 1325;
  const h = timer({ onAdvance: ({ elapsed, state }) => { if (elapsed >= cancelledAt) state.captureCancelled = true; } });
  await assert.rejects(h.run(10), /Đã huỷ hẹn giờ/);
  assert.ok(h.elapsed() >= cancelledAt && h.elapsed() - cancelledAt <= 100);
  assert.ok(h.elapsed() < 10_000, 'Cancellation must not wait out the selected timer.');
  assert.deepEqual(h.changes.map(change => change.digit), ['10', '9']);
  assert.equal(h.node.hidden, true);
});

test('a camera that stops during a timer rejects promptly and clears the overlay', async () => {
  const stoppedAt = 325;
  const h = timer({ onAdvance: ({ elapsed, state }) => { if (elapsed >= stoppedAt) state.stream = null; } });
  await assert.rejects(h.run(5), /Camera đã dừng/);
  assert.ok(h.elapsed() >= stoppedAt && h.elapsed() - stoppedAt <= 100);
  assert.ok(h.elapsed() < 5000);
  assert.equal(h.node.hidden, true);
  const unavailable = timer({ stream: null });
  await assert.rejects(unavailable.run(3), /Camera đã dừng/);
  assert.equal(unavailable.elapsed(), 0);
  assert.deepEqual(unavailable.changes, []);
  assert.equal(unavailable.node.hidden, true);
});

test('cancellation on the final timer tick cannot complete as a successful countdown', async () => {
  const h = timer({ onAdvance: ({ elapsed, state }) => { if (elapsed >= 3000) state.captureCancelled = true; } });
  await assert.rejects(h.run(3), /Đã huỷ hẹn giờ/);
  assert.equal(h.elapsed(), 3000);
  assert.equal(h.node.hidden, true);
});
