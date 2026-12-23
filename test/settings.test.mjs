import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePreferences } from '../public/settings.js';

test('legacy theme and accent preferences migrate to Obsidian & Gold without losing motion', () => {
  for (const accent of ['sage', 'rose']) {
    assert.deepEqual(normalizePreferences({ version: 1, theme: 'light', accent, motion: 'reduce' }), {
      version: 1, theme: 'dark', accent: 'gold', motion: 'reduce',
    });
  }
});

test('appearance imports convert the previous premium accent to Gold while rejecting invalid preferences', () => {
  assert.deepEqual(normalizePreferences({ version: 1, theme: 'system', accent: 'diamond' }), {
    version: 1, theme: 'dark', accent: 'gold', motion: 'system',
  });
  for (const change of [{ accent: 'blue' }, { theme: 'other' }, { motion: 'fast' }, { version: 2 }]) {
    assert.throws(() => normalizePreferences({ version: 1, theme: 'dark', accent: 'gold', motion: 'system', ...change }));
  }
});
