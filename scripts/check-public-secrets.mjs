import { readdir, readFile } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SECRET_PATTERNS = [
  ['server-only environment variable', /(?:NEXT_PUBLIC_)?(?:SUPABASE_(?:SERVICE_ROLE|SECRET)_KEY|LOCKET_APP_CHECK_TOKEN|CRON_SECRET|SERVER_ENCRYPTION_KEY)\b/],
  ['private key', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],
  ['provider secret', /(?:sb_secret_|sk_live_|sk_test_|gh[pousr]_|github_pat_|xox[baprs]-)[A-Za-z0-9_-]{16,}/],
  ['AWS access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
  ['embedded account token', /["']?(?:refreshToken|refresh_token|idToken|id_token|access_token)["']?\s*[:=]\s*["'][A-Za-z0-9_.-]{20,}["']/],
  ['embedded private credential', /["']?(?:[A-Z0-9_]*(?:SECRET|PRIVATE|SERVICE_ROLE)[A-Z0-9_]*|password|privateKey|clientSecret|serviceRoleKey)["']?\s*[:=]\s*["'][A-Za-z0-9_./+=-]{16,}["']/i],
];

// Inspect bytes as well as source files: copied assets and source maps are public too.
// Findings contain only a path and type, so a failed build never logs key values.
export async function scanPublicSecrets(directory) {
  const findings = [];
  async function scan(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name), name = relative(directory, path);
      if (entry.isSymbolicLink()) { findings.push({ path: name, reason: 'public symlink' }); continue; }
      if (entry.isDirectory()) { await scan(path); continue; }
      if (!entry.isFile()) continue;
      if (/^\.env(?:$|\.|rc$)|\.(?:key|pem|p12|pfx|keystore)$|service-account.*\.json$|firebase-adminsdk.*\.json$/i.test(basename(path))) {
        findings.push({ path: name, reason: 'secret configuration file' });
      }
      const content = (await readFile(path)).toString('latin1');
      for (const [reason, pattern] of SECRET_PATTERNS) {
        if (pattern.test(content)) findings.push({ path: name, reason });
      }
      for (const match of content.matchAll(/eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}/g)) {
        let role;
        try { role = JSON.parse(Buffer.from(match[0].split('.')[1], 'base64url').toString('utf8')).role; } catch { /* Unrecognized bearer tokens remain private. */ }
        if (role !== 'anon') { findings.push({ path: name, reason: 'non-public JWT' }); break; }
      }
    }
  }
  await scan(directory);
  return findings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL('../public/', import.meta.url));
  const findings = await scanPublicSecrets(root);
  if (findings.length) {
    console.error(findings.map(({ path, reason }) => `${path}: ${reason}`).join('\n'));
    process.exitCode = 1;
  } else console.log('Public secret scan passed.');
}
