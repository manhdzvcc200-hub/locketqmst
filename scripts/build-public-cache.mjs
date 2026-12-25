import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const publicRoot = process.argv[2] || join(root, 'public');
const workerPath = join(publicRoot, 'sw.js');
const worker = await readFile(workerPath, 'utf8');
const assetsMatch = worker.match(/const CORE_ASSETS = (\[[^\n]+\]);/);
if (!assetsMatch) throw new Error('Không đọc được danh sách asset tĩnh của service worker.');
const assets = [...assetsMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
if (!assets.includes('/') || new Set(assets).size !== assets.length) throw new Error('Danh sách asset tĩnh không hợp lệ.');
const digests = {};
for (const path of assets) {
  if (!/^\/(?:(?!api\b|admin\b)(?:[\w.-]+\/)*[\w.-]+)?$/.test(path) || path.includes('..')) {
    throw new Error(`Đường dẫn asset tĩnh không hợp lệ: ${path}`);
  }
  const file = join(publicRoot, path === '/' ? 'index.html' : path.slice(1));
  digests[path] = createHash('sha256').update(await readFile(file)).digest('hex');
}
const namePattern = /^const CACHE_NAME = ['"]luma-static-[^'"]+['"];$/m;
const digestsPattern = /^const ASSET_DIGESTS = \{[^\n]*\};$/m;
if (!namePattern.test(worker) || !digestsPattern.test(worker)) {
  throw new Error('Không cập nhật được phiên bản cache service worker.');
}
// Include worker logic as well as the asset manifest. An installing worker must
// never write to the running worker's cache when only the caching rules changed.
const template = worker.replace(namePattern, "const CACHE_NAME = 'luma-static-source';")
  .replace(digestsPattern, `const ASSET_DIGESTS = ${JSON.stringify(digests)};`);
const cacheName = `luma-static-build-${createHash('sha256').update(template).digest('hex').slice(0, 16)}`;
const nextWorker = template.replace(namePattern, `const CACHE_NAME = '${cacheName}';`);
if (nextWorker !== worker) await writeFile(workerPath, nextWorker);
console.log(`Static cache version: ${cacheName}`);
