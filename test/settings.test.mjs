import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePreferences } from '../public/settings.js';

test('legacy accent preferences migrate to Gold without losing theme or motion', () => {
  for (const accent of ['sage', 'rose']) {
    assert.deepEqual(normalizePreferences({ version: 1, theme: 'light', accent, motion: 'reduce' }), {
      version: 1, theme: 'light', accent: 'gold', motion: 'reduce',
    });
  }
});

test('appearance imports accept the two brand accents and reject unknown settings', () => {
  assert.deepEqual(normalizePreferences({ version: 1, theme: 'system', accent: 'diamond' }), {
    version: 1, theme: 'system', accent: 'diamond', motion: 'system',
  });
  for (const change of [{ accent: 'blue' }, { theme: 'other' }, { motion: 'fast' }, { version: 2 }]) {
    assert.throws(() => normalizePreferences({ version: 1, theme: 'dark', accent: 'gold', motion: 'system', ...change }));
  }
});
