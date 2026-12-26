import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../public/', import.meta.url);
async function stylesheet(file) {
  const css = await readFile(new URL(file, root), 'utf8');
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('the app and admin hide native scrollbars on the document and nested scrollers', async () => {
  for (const file of ['styles.css', 'admin.css', 'scrollbars.css']) {
    const css = await stylesheet(file);
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    assert.ok(rules.some(([, selectors, declarations]) => selectors.split(',').some(selector => selector.trim() === '*')
      && /\bscrollbar-width\s*:\s*none\b/i.test(declarations)), file);
    assert.ok(rules.some(([, selectors, declarations]) => selectors.split(',').some(selector => /^\*?::-webkit-scrollbar$/.test(selector.trim()))
      && /\bdisplay\s*:\s*none\b/i.test(declarations)), file);
  }
});

test('all public and admin entry pages apply the shared policy after their component styles', async () => {
  for (const file of ['index.html', 'admin-login.html', 'diamond.html', 'download.html', '../src/admin.html']) {
    const html = await readFile(new URL(file, root), 'utf8');
    const links = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)].map(match => match[1]);
    assert.equal(links.at(-1), '/scrollbars.css', file);
  }
});

test('the shared scrollbar policy leaves both scrolling axes enabled', async () => {
  const css = await stylesheet('scrollbars.css');
  assert.doesNotMatch(css, /\b(?:overflow(?:-[xy])?|touch-action|pointer-events)\s*:/i);
  const android = await readFile(new URL('../native/android/app/src/main/java/app/locketqmst/mobile/StudioActivity.java', root), 'utf8');
  assert.match(android, /setVerticalScrollBarEnabled\(false\)/);
  assert.match(android, /setHorizontalScrollBarEnabled\(false\)/);
  const ios = await readFile(new URL('../native/ios/LocketQMST/WebViewController.swift', root), 'utf8');
  assert.match(ios, /showsVerticalScrollIndicator = false/);
  assert.match(ios, /showsHorizontalScrollIndicator = false/);
});

test('individual stylesheets never bring back visible scrollbars', async () => {
  for (const file of await readdir(root, { recursive: true })) {
    if (!file.endsWith('.css')) continue;
    const css = await stylesheet(file);
    assert.doesNotMatch(css, /\bscrollbar-width\s*:\s*(?:thin|auto)\b|\bscrollbar-color\s*:/i, file);
  }
});
