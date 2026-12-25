import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceWorkerUpdateCoordinator } from '../public/settings.js';

test('a waiting service worker activates automatically and reload waits for a safe moment', () => {
  let safe = false, reloads = 0;
  const messages = [], scheduled = [];
  const update = createServiceWorkerUpdateCoordinator({
    canReload: () => safe,
    reload: () => reloads++,
    schedule: callback => { scheduled.push(callback); return scheduled.length; },
    cancel: () => {},
  });
  const worker = { postMessage: message => messages.push(message) };

  const registration = { active: {}, waiting: worker };
  assert.equal(update.activate(registration), true);
  assert.equal(update.activate(registration), false);
  assert.deepEqual(messages, [{ type: 'SKIP_WAITING' }]);
  update.controllerChanged();
  scheduled.shift()();
  assert.equal(reloads, 0);
  assert.equal(scheduled.length, 1);

  safe = true;
  scheduled.shift()();
  update.controllerChanged();
  assert.equal(reloads, 1);
});

test('a first install or destroyed update coordinator never reloads the page', () => {
  let reloads = 0, cancelled = 0;
  const scheduled = [];
  const update = createServiceWorkerUpdateCoordinator({
    reload: () => reloads++,
    schedule: callback => { scheduled.push(callback); return scheduled.length; },
    cancel: () => cancelled++,
  });
  assert.equal(update.activate({ active: null, waiting: { postMessage() { assert.fail('first install'); } } }), false);
  update.controllerChanged();
  assert.equal(scheduled.length, 0);
  assert.equal(reloads, 0);
  update.activate({ active: {}, waiting: { postMessage() {} } });
  update.controllerChanged();
  update.destroy();
  scheduled[0]();
  assert.equal(cancelled, 1);
  assert.equal(reloads, 0);
});
