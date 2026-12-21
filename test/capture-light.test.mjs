import test from 'node:test';
import assert from 'node:assert/strict';
import { mountCaptureLight } from '../public/capture-light.js';

class Element extends EventTarget {
  constructor() { super(); this.hidden = false; this.dataset = {}; this.attributes = new Map(); this.properties = new Map(); this.style = { filter: '', setProperty: (key, value) => this.properties.set(key, value), removeProperty: key => this.properties.delete(key) }; }
  setAttribute(key, value) { this.attributes.set(key, value); }
}
function harness() {
  const viewfinder = new Element(), video = new Element(), countdownNode = new Element(), toggleButton = new Element();
  const value = new Element(), progress = new Element(), shot = new Element();
  video.style.filter = 'sepia(.2) saturate(.8)';
  countdownNode.querySelector = selector => selector === '.capture-countdown-value' ? value : progress;
  viewfinder.querySelector = () => shot;
  const controls = mountCaptureLight({ viewfinder, video, countdownNode, toggleButton });
  return { controls, viewfinder, video, countdownNode, toggleButton, value, progress, shot };
}

test('countdown updates the visible number, ring progress and actual shot without changing video pixels', () => {
  const h = harness();
  h.controls.setCountdown(2.2, { duration: 3, shot: 2, total: 4 });
  assert.equal(h.value.textContent, '3');
  assert.equal(h.countdownNode.hidden, false);
  assert.equal(h.shot.textContent, 'Tấm 2/4');
  assert.equal(h.shot.hidden, false);
  assert.ok(Math.abs(Number(h.progress.style.strokeDashoffset) - 26.6666667) < .001);
  assert.equal(h.viewfinder.dataset.captureCounting, 'true');
  assert.equal(h.video.style.filter, 'sepia(.2) saturate(.8)');
  h.controls.setCountdown(1, { duration: 3 }); assert.equal(h.shot.hidden, true);
  h.controls.clearCountdown(); assert.equal(h.countdownNode.hidden, true); assert.equal(h.viewfinder.dataset.captureCounting, 'false');
  h.controls.dispose();
});

test('screen light is opt-in, locks during capture and every flash settles within 150ms', async t => {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  const timers = new Map(); let id = 0;
  globalThis.setTimeout = (callback, delay) => { timers.set(++id, { callback, delay }); return id; };
  globalThis.clearTimeout = key => timers.delete(key);
  t.after(() => { globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; });
  const h = harness();
  await h.controls.flash(); assert.equal(timers.size, 0); assert.equal(h.viewfinder.dataset.captureFlash, 'false');
  h.toggleButton.dispatchEvent(new Event('click'));
  assert.equal(h.toggleButton.attributes.get('aria-pressed'), 'true');
  h.controls.setLocked(true); h.toggleButton.dispatchEvent(new Event('click'));
  assert.equal(h.viewfinder.dataset.captureLight, 'true'); assert.equal(h.toggleButton.disabled, true);
  const pending = h.controls.flash(); assert.equal(h.viewfinder.dataset.captureFlash, 'true');
  const timer = [...timers.values()][0]; assert.equal(timer.delay, 150); timer.callback(); await pending;
  assert.equal(h.viewfinder.dataset.captureFlash, 'false'); assert.equal(timers.size, 0);
  const cancelled = h.controls.flash(); h.controls.setEnabled(false); await cancelled;
  assert.equal(timers.size, 0); assert.equal(h.viewfinder.dataset.captureFlash, 'false');
  h.controls.dispose();
});

test('filters compose through one CSS variable and disposal clears active light/countdown/timers', async () => {
  const h = harness();
  assert.equal(h.video.properties.get('--capture-preview-filter'), 'sepia(.2) saturate(.8)');
  h.controls.setFilter('grayscale(1)'); assert.equal(h.video.properties.get('--capture-preview-filter'), 'grayscale(1)');
  h.controls.setFilter('none'); assert.equal(h.video.properties.has('--capture-preview-filter'), false);
  h.controls.setEnabled(true); h.controls.setCountdown(2, { duration: 3, shot: 1, total: 4 });
  const pending = h.controls.flash(); h.controls.dispose(); await pending;
  assert.equal(h.countdownNode.hidden, true); assert.equal(h.shot.hidden, true);
  assert.equal(h.viewfinder.dataset.captureLight, 'false'); assert.equal(h.viewfinder.dataset.captureFlash, 'false');
  h.toggleButton.dispatchEvent(new Event('click')); assert.equal(h.viewfinder.dataset.captureLight, 'false');
});
