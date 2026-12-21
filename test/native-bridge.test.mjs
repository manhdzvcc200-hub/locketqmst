import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../native/shared/native-bridge.js', import.meta.url), 'utf8');
function harness({ ios = false, origin = 'https://locketqmst.vercel.app', framed = false, blob = new Blob(['photo'], { type: 'image/png' }) } = {}) {
  const messages = [], alerts = [], ordinary = [], listeners = {};
  let context;
  class Anchor {
    constructor(url, filename) { this.href = url; this.download = filename; }
    hasAttribute(name) { return name === 'download' && this.download !== undefined; }
    click() { ordinary.push(this.href); }
  }
  const postMessage = raw => {
    const message = ios ? raw : JSON.parse(raw);
    messages.push(message);
    if (message.type === 'end') context.__locketNativeResult(message.id, null);
  };
  context = vm.createContext({
    location: { origin, href: origin + '/#camera' },
    HTMLAnchorElement: Anchor,
    document: { addEventListener(name, listener) { listeners[name] = listener; } },
    alert: text => alerts.push(text),
    fetch: async () => ({ ok: true, headers: new Headers(), blob: async () => blob }),
    URL, Blob, Uint8Array, String, btoa, setTimeout, clearTimeout,
    ...(ios ? { webkit: { messageHandlers: { locketNative: { postMessage } } } } : { LocketNative: { postMessage } }),
  });
  context.window = context;
  context.top = framed ? {} : context;
  vm.runInContext(source, context);
  return { context, messages, alerts, ordinary, listeners, Anchor };
}
async function until(predicate) {
  for (let tries = 0; tries < 150; tries++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 4)); }
  assert.fail('Native bridge did not finish');
}
for (const ios of [false, true]) test(`native downloads preserve multi-chunk image bytes on ${ios ? 'iOS' : 'Android'}`, async () => {
  const bytes = Uint8Array.from({ length: 450_001 }, (_, i) => i % 251);
  const { Anchor, messages, ordinary } = harness({ ios, blob: new Blob([bytes], { type: 'image/png' }) });
  new Anchor('blob:https://locketqmst.vercel.app/sample', 'ảnh.png').click();
  await until(() => messages.some(m => m.type === 'end'));
  assert.equal(ordinary.length, 0);
  const begin = messages[0];
  assert.deepEqual([begin.type, begin.name, begin.mime, begin.size], ['begin', 'ảnh.png', 'image/png', bytes.length]);
  const chunks = messages.filter(m => m.type === 'chunk').map(m => Buffer.from(m.data, 'base64'));
  assert.deepEqual(Buffer.concat(chunks), Buffer.from(bytes));
  assert.ok(chunks.every(chunk => chunk.length <= 192 * 1024));
  assert.ok(messages.every(m => m.id === begin.id));
});
test('normal navigation retains the browser click behavior', () => {
  const { Anchor, ordinary, messages } = harness();
  new Anchor('/#feed', undefined).click();
  assert.deepEqual(ordinary, ['/#feed']);
  assert.equal(messages.length, 0);
});
test('untrusted pages and child frames cannot install the native bridge', () => {
  for (const options of [{ origin: 'https://example.org' }, { framed: true }]) {
    const { context, Anchor, ordinary, messages } = harness(options);
    new Anchor('blob:sample', 'image.png').click();
    assert.equal(context.__locketNativeInstalled, undefined);
    assert.equal(ordinary.length, 1);
    assert.equal(messages.length, 0);
  }
});
test('large files and external download URLs fail before native transfer', async () => {
  for (const options of [{ blob: { size: 128 * 1024 * 1024 + 1 } }, {}]) {
    const { Anchor, messages, alerts } = harness(options);
    new Anchor(options.blob ? 'blob:sample' : 'https://example.org/private.png', 'image.png').click();
    await until(() => alerts.length > 0);
    assert.equal(messages.some(m => m.type === 'begin'), false);
  }
});
test('overlapping downloads cannot mix transfers and native failures allow retry', async () => {
  const { Anchor, messages, alerts, context } = harness();
  new Anchor('blob:one', 'one.png').click();
  new Anchor('blob:two', 'two.png').click();
  await until(() => messages.some(m => m.type === 'end'));
  assert.equal(alerts.length, 1);
  assert.equal(messages.filter(m => m.type === 'begin').length, 1);
  new Anchor('blob:retry', 'retry.png').click();
  await until(() => messages.filter(m => m.type === 'end').length === 2);
  assert.equal(messages.filter(m => m.type === 'begin')[1].name, 'retry.png');
  context.__locketNativeResult('stale-transfer', 'ignore');
  assert.equal(alerts.length, 1);
});
