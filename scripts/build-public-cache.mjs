import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = join(root, 'public');
const workerPath = join(publicRoot, 'sw.js');
const worker = await readFile(workerPath, 'utf8');
const assetsMatch = worker.match(/const CORE_ASSETS = (\[[^\n]+\]);/);
if (!assetsMatch) throw new Error('Không đọc được danh sách asset tĩnh của service worker.');
const assets = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
const hash = createHash('sha256');
for (const path of assets) {
  const file = join(publicRoot, path === '/' ? 'index.html' : path.slice(1));
  hash.update(path);
  hash.update(await readFile(file));
}
const cacheName = `luma-static-build-${hash.digest('hex').slice(0, 16)}`;
const nextWorker = worker.replace(/const CACHE_NAME = ['"]luma-static-[^'"]+['"];?/, `const CACHE_NAME = '${cacheName}';`);
if (nextWorker === worker && !worker.includes(`const CACHE_NAME = '${cacheName}';`)) {
  throw new Error('Không cập nhật được phiên bản cache service worker.');
}
if (nextWorker !== worker) await writeFile(workerPath, nextWorker);
console.log(`Static cache version: ${cacheName}`);
