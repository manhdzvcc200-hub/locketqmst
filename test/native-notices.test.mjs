import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';

const script = await readFile(new URL('../native/shared/native-bridge.js',import.meta.url),'utf8');

function element(children={}) {
  const rules = new Map();
  return {
    rules, children, querySelector:selector=>children[selector],
    style:{setProperty:(k,v)=>rules.set(k,v),removeProperty:k=>rules.delete(k)},
  };
}

for (const ios of [true,false]) test((ios ? 'iOS' : 'Android') + ' keeps the complete Studio announcement visible on mount, refresh and removal',()=>{
  const body = element();
  const track = element({'.system-banner-text':element()});
  const toggle = element();
  const banner = element({'.system-banner-viewport':track,'.system-banner-toggle':toggle});
  body.children[':scope > .system-banner'] = banner;
  let observe, resize, ready;
  const receiver = {postMessage:()=>assert.fail('Layout must never start a file transfer')};
  const page = vm.createContext({
    location:new URL('https://locketqmst.vercel.app/#camera'),
    HTMLAnchorElement:class { click(){} },
    document:{body:ios?null:body,addEventListener(type,callback) { if (type==='DOMContentLoaded') ready=callback; }},
    MutationObserver:class {
      constructor(fn) { this.fn=fn; }
      observe(){ observe=this.fn; }
      disconnect(){ observe=undefined; }
    },
    ResizeObserver:class {
      constructor(fn) { this.fn=fn; }
      observe(){ resize=this.fn; }
      disconnect(){ resize=undefined; }
    },
    ...(ios?{webkit:{messageHandlers:{locketNative:receiver}}}:{LocketNative:receiver}),
  });
  page.top=page.window=page;
  vm.runInContext(script,page);
  if (ios) { assert.equal(observe,undefined); page.document.body=body; ready(); }
  assert.equal(toggle.rules.get('display'),'none');
  assert.equal(track.rules.get('overflow'),'visible');
  assert.equal(track.rules.get('mask-image'),'none');
  for (const height of [48,130,0,68]) {
    const label = track.children['.system-banner-text'];
    assert.equal(label.rules.get('white-space'),'normal');
    assert.equal(label.rules.get('animation'),'none');
    assert.equal(label.rules.get('padding-inline-start'),'0');
    assert.equal(label.rules.get('overflow-wrap'),'anywhere');
    banner.offsetHeight=height;
    resize();
    assert.equal(body.rules.get('--bar'),height+'px');
    track.children['.system-banner-text']=element();
    observe();
  }
  delete body.children[':scope > .system-banner'];
  observe();
  assert.equal(body.rules.has('--bar'),false);
  assert.equal(resize,undefined);
});
