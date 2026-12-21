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

  assert.equal(update.activate(worker), true);
  assert.equal(update.activate(worker), false);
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
  update.controllerChanged();
  assert.equal(reloads, 0);
  update.activate({ postMessage() {} });
  update.controllerChanged();
  update.destroy();
  scheduled[0]();
  assert.equal(cancelled, 1);
  assert.equal(reloads, 0);
});
