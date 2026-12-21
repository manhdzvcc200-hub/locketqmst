import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { CAPTION_LIBRARY } from '../public/caption-library.js';
import { bundledCaptionCatalog, bundledFrameCatalog, loadBundledFrameCatalog, filterCatalog } from '../public/admin-catalog.js';

const manifests = Object.fromEntries(await Promise.all([['regular','frame-library.json'],['booth','photobooth-library.json']].map(async ([kind,file]) => [kind,JSON.parse(await readFile(new URL('../public/' + file, import.meta.url),'utf8'))])));

test('admin catalog exposes all real bundled captions and frame files without writing custom content', async () => {
  const captions = bundledCaptionCatalog();
  assert.equal(captions.length, CAPTION_LIBRARY.length);
  assert.ok(captions.length > 100);
  assert.deepEqual(captions.map(item => item.text), CAPTION_LIBRARY.map(item => item.text));
  for (const kind of ['regular','booth']) {
    const frames = bundledFrameCatalog(manifests[kind],kind);
    assert.equal(frames.length,manifests[kind].frames.length);
    assert.ok(frames.every(item => item.kind === kind));
    await Promise.all(frames.flatMap(item => [access(new URL('../public' + item.imageUrl,import.meta.url)),access(new URL('../public' + item.thumbnailUrl,import.meta.url))]));
  }
  const twoPhoto = bundledFrameCatalog(manifests.booth,'booth').find(item => item.name === 'Hai khoảnh khắc');
  assert.equal(twoPhoto.photoCount,2);
  assert.match(twoPhoto.imageUrl,/booth-qmst-two-photo\.png$/);
});

test('admin catalog filters Vietnamese names and the selected kind or category', () => {
  const frames = [...bundledFrameCatalog(manifests.regular,'regular'),...bundledFrameCatalog(manifests.booth,'booth')];
  assert.equal(filterCatalog(frames,{query:'hai khoanh khac',kind:'booth'})[0].name,'Hai khoảnh khắc');
  assert.equal(filterCatalog(frames,{query:'hai khoanh khac',kind:'regular'}).length,0);
  const captions=bundledCaptionCatalog(), sample=captions[0];
  const filtered=filterCatalog(captions,{category:sample.category});
  assert.ok(filtered.length > 0);
  assert.ok(filtered.every(item => item.category === sample.category));
});

test('admin PTB catalog accepts protected image URLs returned through the Vercel manifest rewrite', () => {
  const hosted = { frames: manifests.booth.frames.map(frame => ({ ...frame,
    imageUrl: frame.imageUrl.replace('/assets/', '/api/photobooth-library/image/'),
    thumbnailUrl: frame.thumbnailUrl.replace('/assets/', '/api/photobooth-library/image/'),
    ...(frame.localImageUrl ? { localImageUrl: frame.localImageUrl.replace('/assets/', '/api/photobooth-library/image/') } : {}) })) };
  const frames = bundledFrameCatalog(hosted, 'booth');
  assert.equal(frames.length, manifests.booth.frames.length);
  assert.ok(frames.every(frame => frame.imageUrl.startsWith('/api/photobooth-library/image/')));
  assert.equal(bundledFrameCatalog({ frames: [{ name: 'bad', imageUrl: '/api/photobooth-library/image/optimized/../secret.png' }] }, 'booth').length, 0);
});

test('catalog loading keeps the successful real manifest when another source is unavailable', async () => {
  const requests=[];
  const loaded=await loadBundledFrameCatalog(async (url,options) => {
    requests.push({url,options});
    if(url === '/frame-library.json') return {ok:false};
    return {ok:true,json:async()=>manifests.booth};
  });
  assert.deepEqual(loaded.errors,['regular']);
  assert.equal(loaded.frames.length,manifests.booth.frames.length);
  assert.ok(loaded.frames.every(item => item.kind === 'booth'));
  assert.ok(requests.every(request => request.options.credentials === 'same-origin' && request.options.signal));
  const failed=await loadBundledFrameCatalog(async()=>{throw new Error('private diagnostic');});
  assert.deepEqual(failed,{frames:[],errors:['regular','booth']});
});

test('catalog file links reject remote, executable and malformed manifest entries', () => {
  const sample=manifests.booth.frames[0];
  const frames=bundledFrameCatalog({frames:[sample,sample,{...sample,imageUrl:'javascript:alert(1)'},{...sample,imageUrl:'https://unexpected.example/a.png'},{...sample,imageUrl:'/assets/optimized/../private.png'},{...sample,name:'',imageUrl:'/assets/optimized/unique.png'}]},'booth');
  assert.equal(frames.length,1);
  assert.equal(frames[0].imageUrl,sample.imageUrl);
  assert.throws(()=>bundledFrameCatalog({frames:{}},'booth'));
});

test('caption builder previews leading emoji, text and the exact two-color gradient without writing data', async () => {
  const source = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
  const fields = Object.fromEntries(Object.entries({ backgroundStart:'#ff758c',backgroundEnd:'#ff7eb3',textColor:'#ffffff',style:'pill',emoji:'💖',text:'Yêu bản thân mỗi ngày 🌸' }).map(([name,value]) => [name,{value}]));
  const emoji = {}, content = {}, count = {}, preview = {style:{},dataset:{},attrs:{},setAttribute(name,value){this.attrs[name]=value;}};
  const nodes = {'#caption-form':{elements:{namedItem:name=>fields[name]}},'#caption-live-preview':preview,'#caption-character-count':count,'[data-preview-emoji]':emoji,'[data-preview-text]':content};
  const context = vm.createContext({ $:selector=>nodes[selector], document:{querySelectorAll:()=>[]} });
  const start=source.indexOf('function updateCaptionPreview()'), end=source.indexOf('\nfunction updateFramePreview()',start);
  vm.runInContext(source.slice(start,end),context); vm.runInContext('updateCaptionPreview()',context);
  assert.equal(preview.style.background,'linear-gradient(135deg, #ff758c, #ff7eb3)');
  assert.equal(preview.style.color,'#ffffff'); assert.equal(preview.dataset.style,'pill');
  assert.equal(emoji.textContent,'💖'); assert.equal(content.textContent,'Yêu bản thân mỗi ngày 🌸');
  assert.equal(preview.attrs['aria-label'],'Xem trước caption: 💖 Yêu bản thân mỗi ngày 🌸');
  assert.equal(count.textContent,String(fields.text.value.length));
  fields.emoji.value=''; vm.runInContext('updateCaptionPreview()',context); assert.equal(emoji.hidden,true);
});
