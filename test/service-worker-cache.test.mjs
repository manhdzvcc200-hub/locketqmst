import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = 'https://app.example';
const files = { '/': 'index', '/app.js': 'app-v2', '/styles.css': 'styles' };
const source = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
  .replace(/^const CORE_ASSETS = .*;$/m, "const CORE_ASSETS = ['/', '/app.js', '/styles.css'];");
let built;

before(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'luma-cache-test-'));
  try {
    const script = fileURLToPath(new URL('../scripts/build-public-cache.mjs', import.meta.url));
    const worker = join(dir, 'sw.js');
    await writeFile(worker, source);
    for (const [path, data] of Object.entries(files)) await writeFile(join(dir, path === '/' ? 'index.html' : path), data);
    async function build() {
      execFileSync(process.execPath, [script, dir]);
      return readFile(worker, 'utf8');
    }
    built = await build();
    assert.equal(await build(), built, 'repeated builds must produce an identical worker');
    await writeFile(join(dir, 'app.js'), 'app-v3');
    const cacheName = worker => worker.match(/^const CACHE_NAME = (.+);$/m)[1];
    assert.notEqual(cacheName(await build()), cacheName(built));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

function asset(path, body = files[path], options = {}) {
  return {
    url: origin + path, status: 200, type: 'basic', headers: new Headers(),
    clone: () => new Response(body), text: async () => body, ...options,
  };
}

function browser({ worker = built, host = origin, load = path => asset(path) } = {}) {
  const stores = new Map(), requests = [], listeners = {};
  const key = request => typeof request === 'string' ? request : new URL(request.url).pathname;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return { match: async request => entries.get(key(request)), put: async (request, value) => entries.set(key(request), value) };
    },
  };
  const context = vm.createContext({
    URL, Response, caches, crypto: webcrypto,
    Request: class extends Request { constructor(path, options) { super(new URL(path, host), options); } },
    self: { location: new URL(host), addEventListener: (type, fn) => { listeners[type] = fn; }, clients: { claim() {} } },
    async fetch(request) {
      const path = key(request);
      requests.push([path, request.cache]);
      return load(path, request.cache);
    },
  });
  vm.runInContext(worker, context);
  function dispatch(type, path = '/') {
    let result;
    const save = promise => { result = promise; };
    listeners[type]({ waitUntil: save, respondWith: save, request: new Request(new URL(path, host)) });
    return result;
  }
  return { stores, requests, dispatch, current: vm.runInContext('CACHE_NAME', context) };
}

test('first install uses normal HTTP caching, refreshing only a stale response', async () => {
  const { stores, requests, dispatch, current } = browser({
    load: (path, mode) => path === '/app.js' && mode === 'default' ? asset(path, 'stale') : asset(path),
  });
  await dispatch('install');
  assert.deepEqual(requests.filter(([, mode]) => mode !== 'default'), [['/app.js', 'reload']]);
  assert.equal(requests.length, 4);
  assert.equal(await stores.get(current).get('/app.js').text(), 'app-v2');
  await dispatch('fetch', '/app.js');
  assert.equal(requests.length, 4);
  assert.equal(dispatch('fetch', '/app.js?private=1'), undefined);
});

test('upgrade verifies legacy cache bytes and leaves the running version intact until activation', async () => {
  const { stores, requests, dispatch, current } = browser();
  const legacy = new Map(Object.keys(files).map(path => [path, asset(path)]));
  legacy.set('/app.js', asset('/app.js', 'app-v1'));
  stores.set('luma-static-build-f8fd3f97cec97b65', legacy);
  stores.set('unrelated', new Map([['/app.js', asset('/app.js')]]));
  await dispatch('install');
  assert.deepEqual(requests, [['/app.js', 'default']]);
  assert.equal(await legacy.get('/app.js').text(), 'app-v1');
  assert.equal(stores.get(current).size, 3);
  assert.equal(stores.size, 3);
  await dispatch('activate');
  assert.deepEqual([...stores.keys()], ['unrelated', current]);
});

test('stale, partial, redirected and non-basic responses cannot be installed', async () => {
  for (const bad of [
    asset('/', 'stale'), asset('/', 'index', { status: 206 }),
    asset('/', 'index', { headers: new Headers({ 'Content-Range': 'bytes 0-4/6' }) }),
    asset('/', 'index', { redirected: true }), asset('/', 'index', { type: 'cors' }),
    asset('/', 'index', { url: origin + '/admin' }), asset('/', 'index', { url: 'https://elsewhere.example/' }),
  ]) {
    const { stores, dispatch, current } = browser({ load: path => path === '/' ? bad : asset(path) });
    const legacy = new Map([['/', bad]]);
    stores.set('luma-static-legacy', legacy);
    await assert.rejects(dispatch('install'), /Không tải được/);
    assert.equal(stores.get('luma-static-legacy'), legacy);
    assert.equal(stores.get(current).has('/'), false);
  }
});

test('loopback development serves local edits without a rebuild and still works offline', async () => {
  const host = 'http://localhost:4173';
  let body = 'v1';
  const { dispatch } = browser({ worker: source, host, load(path) {
    if (!body) throw new Error('offline');
    return asset(path, body, { url: host + path, headers: new Headers({ 'Cache-Control': 'no-store' }) });
  } });
  await dispatch('install');
  body = 'v2';
  assert.equal(await (await dispatch('fetch', '/app.js')).text(), 'v2');
  body = null;
  assert.equal(await (await dispatch('fetch', '/app.js')).text(), 'v2');
});
