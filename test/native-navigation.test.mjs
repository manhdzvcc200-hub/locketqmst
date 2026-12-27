import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
const root = new URL('../native/',import.meta.url);
const read = path => readFile(new URL(path,root),'utf8');
for(const [platform,path] of [['Android','android/app/src/main/'],['iOS','ios/LocketQMST/']]) {
  test(platform+' camera and tools stay inside the native app',async()=>{
    const files = await readdir(new URL(path,root),{recursive:true});
    const source = (await Promise.all(files.filter(file=>/\.(swift|kt|java|xml)$/.test(file)).map(file=>read(path+file)))).join('\n');
    assert.doesNotMatch(source,/\b(?:StudioActivity|StudioRoute|WKWebView|SFSafariViewController|WebView|ACTION_VIEW|CATEGORY_BROWSABLE|CustomTabsIntent)\b|\.studio\(|#camera|openStudio/);
    assert.match(source,/Khung PTB/);
    assert.match(source,/NativeVideo/);
    assert.match(source,/QMST Recap/);
    assert.match(source,/streak-shield\/restore/);
    assert.match(source,/Hẹn giờ chụp/);
  });
}
test('no browser bridge or web pages are bundled',async()=>{
  const assets = await readdir(new URL('shared/',root),{recursive:true});
  assert.deepEqual(assets.filter(v=>/\.(?:js|html?)$/.test(v)),[]);
  const project=await read('ios/LocketQMST.xcodeproj/project.pbxproj');
  assert.doesNotMatch(project,/WebViewController|native-bridge/);
  for (const name of (await readdir(new URL('ios/LocketQMST/',root))).filter(v=>v.endsWith('.swift'))) {
    assert.ok(project.includes('path = '+name+';'),name+' not compiled by Xcode');
  }
});
