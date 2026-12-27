import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const root = new URL('../public/', import.meta.url);
const page = await readFile(new URL('download.html', root), 'utf8');
const version = page.match(/Phiên bản (\d+\.\d+\.\d+)</)?.[1];
const installers = [
  ['android', 'LocketQMST-' + version + '.apk', 'application/vnd.android.package-archive'],
  ['ios', 'LocketQMST-' + version + '-unsigned.ipa', 'application/octet-stream'],
];
function headers(path) {
  const rules = config.headers.filter(rule => rule.source === path);
  assert.equal(rules.length, 1, path);
  return Object.fromEntries(rules[0].headers.map(({ key, value }) => [key.toLowerCase(), value]));
}

test('the mobile download page offers two explicit, versioned downloads and revalidates changing files', async () => {
  assert.ok(version);
  assert.deepEqual(config.redirects.find(rule => rule.source === '/download'), {
    source: '/download', destination: '/download.html', statusCode: 302,
  });
  assert.equal(headers('/download.html')['cache-control'], 'no-cache');
  assert.equal(headers('/downloads/SHA256SUMS.txt')['cache-control'], 'no-cache');
  assert.equal(headers('/downloads/latest.json')['cache-control'], 'no-store');
  assert.match(headers('/downloads/latest.json')['content-type'], /^application\/json\b/);
  const links = [...page.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*\sdownload\b/g)].map(match => match[1]);
  assert.deepEqual(links, installers.map(([, name]) => '/downloads/' + name));
  assert.doesNotMatch(page, /<(?:script|iframe)\b|http-equiv="refresh"|rel="(?:prefetch|preload)"/i);
  assert.doesNotMatch(await readFile(new URL('sw.js', root), 'utf8'), /\/downloads\/|\.(apk|ipa)\b/);
  for (const [, name, type] of installers) {
    const response = headers('/downloads/' + name);
    assert.equal(response['content-type'], type);
    assert.equal(response['content-disposition'], 'attachment; filename="' + name + '"');
    assert.match(response['cache-control'], /\bimmutable\b/);
  }
});

test('the in-app update manifest and checksums match the installers linked on the download page', async () => {
  const folder = new URL('downloads/', root);
  const metadata = await readFile(new URL('latest.json', folder));
  assert.ok(metadata.length <= 16384);
  const release = JSON.parse(metadata);
  assert.equal(release.version, version);
  assert.ok(Number.isSafeInteger(release.build) && release.build > 0);
  const sums = (await readFile(new URL('SHA256SUMS.txt', folder), 'utf8')).trim().split(/\r?\n/);
  for (const [platform, name] of installers) {
    const bytes = await readFile(new URL(name, folder));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    assert.deepEqual(release[platform], { bytes: bytes.length, sha256 });
    assert.ok(sums.includes(sha256 + '  ' + name), name);
  }
});
