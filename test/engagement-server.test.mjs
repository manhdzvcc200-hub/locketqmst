import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFile,mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/server.mjs';

const origin='https://locketqmst.vercel.app';
const image=`data:image/jpeg;base64,${(await readFile(new URL('./fixtures/tiny.jpg',import.meta.url))).toString('base64')}`;
async function request(app,path,{cookie='',csrf='',body,headers={}}={}){
  const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);
  req.url=path;req.method=body===undefined?'GET':'POST';req.socket={remoteAddress:'203.0.113.23'};
  req.headers={host:'locketqmst.vercel.app',cookie,...(body===undefined?{}:{origin,'content-type':'application/json','x-csrf-token':csrf}),...headers};
  const res={headers:{},status:200,setHeader(name,value){this.headers[name.toLowerCase()]=value;},
    writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);},
    end(value=''){this.body=String(value);this.headersSent=true;}};
  await app.listeners('request')[0](req,res);
  const data=JSON.parse(res.body);
  return {status:res.status,data,cookie:res.headers['set-cookie']?.split(';')[0]||cookie,csrf:data.csrfToken||csrf};
}
async function fixture(t,{tier='gold',blocked=false}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'luma-engagement-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));
  let current='alice';
  const now=()=>Date.parse('2026-12-13T03:00:00Z');
  const member=()=>({uid:current,isGold:tier!=='free',tier,tierExpiresAt:null,isBlocked:blocked});
  const app=createApp({publicOrigin:origin,adminDataDir:dataDir,now,autoGoldOnLogin:false,mediaEncryptionKey:'a'.repeat(64),adapter:{
    uploadImageAsset:async(auth,{bytes})=>{
      assert.equal(auth.localId,'alice');assert.ok(bytes instanceof Uint8Array);
      const storagePath='users/alice/moments/thumbnails/0123456789abcdef0123.jpg';
      return {storagePath,downloadUrl:`https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(storagePath)}?alt=media&token=SYNTHETIC`};
    },
    deleteStorageAsset:async()=>true,
    login:async email=>({localId:email.split('@')[0],idToken:'SECRET-ID-TOKEN',refreshToken:'SECRET-REFRESH-TOKEN',expiresAt:now()+3600000}),
    profile:async auth=>({uid:auth.localId,name:auth.localId}),
    friends:async auth=>({friends:[{uid:auth.localId==='alice'?'bob':'alice',name:'Friend'}]}),
    refresh:async auth=>({...auth,expiresAt:now()+3600000}),
    history:async()=>({moments:[{id:'older',userId:current,createdAt:'2026-12-11T01:00:00Z'}],hasMore:false}),
  },adminStore:{getMember:async()=>member(),upsertMember:async()=>member()}});
  const login=async(uid)=>{
    current=uid;
    const guest=await request(app,'/api/session');
    return request(app,'/api/login',{...guest,body:{email:`${uid}@example.com`,password:'synthetic'}});
  };
  return{app,login};
}

test('server integrates same-origin CSRF for community writes and protects private images between logged-in friends',async t=>{
  const h=await fixture(t);
  assert.equal((await request(h.app,'/api/community/feed')).status,401);
  const alice=await h.login('alice');
  const payload={mode:'secret',image,caption:'Hello',recipients:['bob'],requestId:randomUUID()};
  const rejected=await request(h.app,'/api/community/moments',{...alice,body:payload,headers:{'x-csrf-token':'wrong'}});
  assert.equal(rejected.status,403);assert.equal(rejected.data.error.code,'CSRF_REJECTED');
  const created=await request(h.app,'/api/community/moments',{...alice,body:payload});
  assert.equal(created.status,200);const id=created.data.moment.id;
  const bob=await h.login('bob');
  const locked=await request(h.app,'/api/community/feed',bob);
  assert.equal(locked.status,200);assert.equal(locked.data.moments[0].image,null);
  assert.doesNotMatch(JSON.stringify(locked.data),/SECRET-ID|SECRET-REFRESH|recipients/);
  assert.equal((await request(h.app,'/api/community/reveal',{...bob,body:{momentId:id},headers:{'x-csrf-token':'wrong'}})).status,403);
  assert.doesNotMatch(JSON.stringify(locked.data),/SYNTHETIC|encryptedDownloadUrl|storagePath/);
  const revealed=await request(h.app,'/api/community/reveal',{...bob,body:{momentId:id,emoji:'❤️'}});
  assert.equal(revealed.status,200);assert.equal(revealed.data.moment.image,created.data.moment.image);assert.match(revealed.data.moment.image,/SYNTHETIC/);
});

test('verified Gold gets two shields and confirmed gap is reflected in persisted website ledger',async t=>{
  const h=await fixture(t),alice=await h.login('alice');
  const quota=await request(h.app,'/api/streak-shield',alice);
  assert.equal(quota.status,200);assert.equal(quota.data.allowance,2);
  assert.deepEqual((await request(h.app,'/api/bootstrap',alice)).data.streak.shield,quota.data);
  const restored=await request(h.app,'/api/streak-shield/restore',{...alice,body:{}});
  assert.equal(restored.status,200);assert.equal(restored.data.remaining,1);assert.deepEqual(restored.data.protectedDays,['2026-12-12']);
  const again=await request(h.app,'/api/streak-shield/restore',{...alice,body:{}});
  assert.equal(again.status,200);assert.equal(again.data.used,1);
  assert.equal((await request(h.app,'/api/bootstrap',alice)).data.streak.shield.remaining,1);
});
