import { readdir, readFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join, relative, resolve, dirname } from 'node:path';
import { scanPublicSecrets } from './check-public-secrets.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(root, 'public');
const errors = [];
for (const { path, reason } of await scanPublicSecrets(publicRoot)) errors.push(`Unsafe public asset ${path}: ${reason}`);
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(join(directory, entry.name)) : join(directory, entry.name)))).flat();
}
const sources = (await Promise.all(['src', 'api', 'public', 'scripts'].map(name => files(join(root, name))))).flat().filter(path => /\.(?:mjs|js)$/.test(path));
for (const file of sources) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) errors.push(`${relative(root, file)}: ${result.stderr || result.error?.message || 'Syntax check failed'}`);
}
const html = await readFile(join(publicRoot, 'index.html'), 'utf8');
const assets = [...html.matchAll(/<(?:link|script)\b[^>]*(?:href|src)="(\/[^"#?]+)"/g)].map(match => match[1]);
const modules = new Map();
for (const file of sources.filter(path => path.startsWith(publicRoot + '/'))) {
  const source = await readFile(file, 'utf8');
  const dependencies = [...source.matchAll(/\bimport\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g)].map(match => match[1]).filter(path => path.startsWith('/') || path.startsWith('.'));
  modules.set('/' + relative(publicRoot, file), dependencies.map(path => path.startsWith('/') ? path : '/' + relative(publicRoot, resolve(dirname(file), path))));
}
for (const path of new Set([...assets, ...[...modules.values()].flat()])) {
  try { await access(join(publicRoot, path.slice(1))); } catch { errors.push(`Missing public asset: ${path}`); }
}
const sw = await readFile(join(publicRoot, 'sw.js'), 'utf8');
const core = new Set([...(sw.match(/const CORE_ASSETS = \[([^\]]+)\]/)?.[1] || '').matchAll(/'([^']+)'/g)].map(match => match[1]));
// A stale entry rejects cache.addAll() and blocks the entire service worker update.
for (const path of core) {
  try { await access(join(publicRoot, path === '/' ? 'index.html' : path.slice(1))); }
  catch { errors.push(`Missing offline asset: ${path}`); }
}
const visited = new Set();
function visit(path) {
  if (visited.has(path)) return;
  visited.add(path);
  if (!core.has(path)) errors.push(`Offline cache missing dependency: ${path}`);
  for (const dependency of modules.get(path) || []) visit(dependency);
}
visit('/app.js');
for (const path of assets.filter(path => path.endsWith('.css'))) if (!core.has(path)) errors.push(`Offline cache missing stylesheet: ${path}`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`Build check passed: ${sources.length} JavaScript modules, public assets and offline dependencies.`);
