import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanPublicSecrets } from '../scripts/check-public-secrets.mjs';

const jwt = role => [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
  Buffer.from(JSON.stringify({ role, sub: 'synthetic-user' })).toString('base64url'), 'synthetic-signature-value'].join('.');

test('public scanner catches server keys in sources, maps and binary asset metadata without logging values', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locket-public-secrets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const secret = 'sb_' + 'secret_' + 'synthetic-value-not-a-real-key';
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'app.js.map'), JSON.stringify({ sourcesContent: ['process.env.SUPABASE_SERVICE_ROLE_KEY'] }));
  await writeFile(join(root, 'assets', 'image.png'), Buffer.concat([Buffer.from([137, 80, 78, 71, 0]), Buffer.from(secret)]));
  await writeFile(join(root, '.env.production'), 'SYNTHETIC_CONFIG=true');
  await writeFile(join(root, 'token.js'), `const session = { refreshToken: '${'synthetic-token-'.repeat(3)}' };`);
  await writeFile(join(root, 'privileged.json'), JSON.stringify({ key: jwt('service_role') }));
  await writeFile(join(root, 'private-config.js'), `const config = { NEXT_PUBLIC_CUSTOM_SECRET: '${'synthetic-private-'.repeat(2)}' };`);
  const findings = await scanPublicSecrets(root);
  for (const path of ['app.js.map', 'assets/image.png', '.env.production', 'token.js', 'privileged.json', 'private-config.js']) {
    assert.ok(findings.some(item => item.path === path), path);
  }
  assert.equal(JSON.stringify(findings).includes(secret), false);
});

test('public scanner permits public configuration and an anonymous Supabase key but blocks symlinks', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locket-public-safe-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'config.js'), `const url = 'https://synthetic.supabase.co'; const key = '${jwt('anon')}';`);
  assert.deepEqual(await scanPublicSecrets(root), []);
  await symlink(join(root, 'config.js'), join(root, 'linked.js'));
  assert.deepEqual(await scanPublicSecrets(root), [{ path: 'linked.js', reason: 'public symlink' }]);
});

test('environment and private key files are ignored while the sample remains trackable', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locket-gitignore-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, '.gitignore'), await readFile(new URL('../.gitignore', import.meta.url)));
  assert.equal(spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8' }).status, 0);
  const paths = ['.env', '.env.production', 'nested/.env.local', 'signing.pem', 'signing.key', 'service-account-test.json'];
  const ignored = spawnSync('git', ['check-ignore', '--no-index', ...paths], { cwd: root, encoding: 'utf8' });
  assert.equal(ignored.status, 0);
  assert.deepEqual(ignored.stdout.trim().split('\n'), paths);
  assert.equal(spawnSync('git', ['check-ignore', '--no-index', '.env.example'], { cwd: root }).status, 1);
});
