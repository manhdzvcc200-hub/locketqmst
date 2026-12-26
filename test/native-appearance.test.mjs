import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const bridge=await readFile(new URL('../native/shared/native-bridge.js',import.meta.url),'utf8');
function node() {
  const props=new Map();
  return {isConnected:true,style:{
    getPropertyValue:key=>props.get(key)?.[0]??'',getPropertyPriority:key=>props.get(key)?.[1]??'',
    setProperty:(key,value,priority='')=>props.set(key,[value,priority]),removeProperty:key=>props.delete(key),
  }};
}
for(const os of ['Android','iOS']) test(os+' restores Studio appearance without persisting it or starting transfers',()=>{
  const root=node(),input=node(),buttons=[];
  root.style.setProperty('--ds-text','#fff');
  input.style.setProperty('color','white','important');
  let added;
  const receiver={postMessage(){assert.fail('Colour changes cannot transfer data')}};
  const realm=vm.createContext({
    location:new URL('https://locketqmst.vercel.app/#settings'),
    document:{documentElement:root,querySelectorAll:query=>query.includes('#clip-dialog')?[input]:buttons,addEventListener(){}},
    HTMLAnchorElement:class {click(){}},MutationObserver:class {
      constructor(fn){this.fn=fn} observe(){added=this.fn} disconnect(){added=undefined}
    },
    ...(os==='iOS'?{webkit:{messageHandlers:{locketNative:receiver}}}:{LocketNative:receiver}),
  });
  realm.top=realm.window=realm;
  vm.runInContext(bridge.replace('/*QMST_LIGHT*/false','true'),realm);
  assert.equal(root.style.getPropertyValue('--ds-text'),'#000000');
  assert.equal(input.style.getPropertyValue('color'),'#000000');
  const button={...node(),nodeType:1,matches:q=>q.includes('.clip-primary'),querySelectorAll:()=>[]};
  buttons.push(button);
  added([{addedNodes:[button,{nodeType:3}],removedNodes:[]}]);
  assert.equal(button.style.getPropertyValue('background'),'#ffd252');
  button.isConnected=false;
  added([{addedNodes:[],removedNodes:[button]}]);
  assert.equal(button.style.getPropertyValue('background'),'');
  button.isConnected=true;
  added([{addedNodes:[{nodeType:1,isConnected:true,querySelectorAll:q=>q.includes('.clip-primary')?[button]:[]}],removedNodes:[]}]);
  assert.equal(buttons[0].style.getPropertyValue('background'),'#ffd252');
  realm.__qmstSetLight(true);realm.__qmstSetLight(false);
  assert.equal(root.style.getPropertyValue('--ds-text'),'#fff');
  assert.equal(root.style.getPropertyValue('color-scheme'),'');
  assert.equal(input.style.getPropertyValue('color'),'white');
  assert.equal(input.style.getPropertyPriority('color'),'important');
  assert.equal(buttons[0].style.getPropertyValue('background'),'');
  assert.equal(added,undefined);
});
