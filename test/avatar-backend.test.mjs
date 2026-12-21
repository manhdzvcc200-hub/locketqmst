import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocketAdapter, MAX_AVATAR_BYTES } from '../src/locket.mjs';
import { createApp } from '../src/server.mjs';

const jpeg = (width = 512, height = 512) => Buffer.from([0xff,0xd8,0xff,0xc0,0,8,8,height >> 8,height & 255,width >> 8,width & 255,1,0xff,0xd9]);
const dataUrl = bytes => `data:image/jpeg;base64,${bytes.toString('base64')}`;
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const auth = () => ({ idToken:'private-id',refreshToken:'private-refresh',localId:'owner',expiresAt:Date.now()+3_600_000 });
const objectPath = 'users/owner/public/profile_pic.webp';
const avatar = `https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(objectPath)}?alt=media&token=issued-download-token&v=${createHash('sha256').update(jpeg()).digest('hex').slice(0,16)}`;

function upstream(replies) {
  const calls = [];
  const adapter = new LocketAdapter({ apiKey:'public-project-key',logger:()=>{},fetchImpl:async(url,options)=>{
    calls.push({ url:String(url),...options });
    assert.ok(replies.length,'unexpected upstream call');
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return response(reply.body ?? reply,reply.status ?? 200);
  } });
  return {adapter,calls};
}
const confirmed = () => [
  { name:objectPath,contentType:'image/jpeg',downloadTokens:'issued-download-token' },
  { localId:'owner',photoUrl:avatar,idToken:'rotated-id',refreshToken:'rotated-refresh',expiresIn:'3600' },
  { result:{ success:true } },
  { result:{ data:{ uid:'owner',first_name:'Owner',username:'owner',profile_picture_url:avatar } } },
  { users:[{localId:'owner',photoUrl:avatar}] },
];

test('avatar writes JPEG to the known public object and confirms both Locket and Auth profiles',async()=>{
  const {adapter,calls}=upstream(confirmed()),session=auth();
  const result=await adapter.updateAvatar(session,{bytes:jpeg()});
  assert.equal(result.updated,true);assert.equal(result.user.avatarUrl,avatar);
  assert.equal(calls.length,5);
  assert.equal(calls[0].url,`https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(objectPath)}`);
  assert.equal(calls[0].method,'POST');assert.equal(calls[0].headers['Content-Type'],'image/jpeg');
  assert.deepEqual(Buffer.from(calls[0].body),jpeg());
  assert.equal(JSON.parse(calls[1].body).photoUrl,avatar);
  assert.deepEqual(JSON.parse(calls[2].body),{data:{profile_picture_url:avatar}});
  assert.equal(calls[2].headers.Authorization,'Bearer rotated-id');
  assert.deepEqual(JSON.parse(calls[4].body),{idToken:'rotated-id'});
  assert.equal(session.refreshToken,'rotated-refresh');assert.equal(session.profile.avatarUrl,avatar);
  assert.doesNotMatch(JSON.stringify(result),/rotated-id|rotated-refresh|private-id/);
});

test('avatar upload never fabricates a token or changes a profile after failed storage',async()=>{
  for(const reply of [{}, {name:'users/other/public/profile_pic.webp',downloadTokens:'token'}, {body:{error:{message:'PERMISSION_DENIED'}},status:403}]){
    const {adapter,calls}=upstream([reply]);
    await assert.rejects(adapter.updateAvatar(auth(),{bytes:jpeg()}));assert.equal(calls.length,1);
  }
  const {adapter,calls}=upstream([]);
  await assert.rejects(adapter.updateAvatar(auth(),{bytes:Buffer.alloc(MAX_AVATAR_BYTES+1)}),{code:'INVALID_INPUT'});
  assert.equal(calls.length,0);
});

test('unconfirmed avatar writes retain rotated credentials and are never replayed',async()=>{
  for(const end of [new TypeError('private network detail'),{result:{data:{uid:'owner',profile_picture_url:'https://example.test/old.jpg'}}}]){
    const replies=confirmed().slice(0,3);replies.push(end);
    const {adapter,calls}=upstream(replies),session=auth();
    await assert.rejects(adapter.updateAvatar(session,{bytes:jpeg()}),{code:'SOCIAL_ACTION_UNCONFIRMED'});
    assert.equal(calls.length,4);assert.equal(session.idToken,'rotated-id');assert.equal(session.refreshToken,'rotated-refresh');
  }
  const replies=confirmed();replies[4]={users:[{localId:'other',photoUrl:avatar}]};
  await assert.rejects(upstream(replies).adapter.updateAvatar(auth(),{bytes:jpeg()}),{code:'SOCIAL_ACTION_UNCONFIRMED'});
});

const origin='https://locketqmst.vercel.app';
async function harness(t,overrides={},options={}){
  const dataDir=await mkdtemp(join(tmpdir(),'locket-avatar-test-'));t.after(()=>rm(dataDir,{recursive:true,force:true}));
  const adapter={login:async()=>auth(),profile:async()=>({uid:'owner',name:'Owner',username:'owner'}),refresh:async session=>session,...overrides};
  const app=createApp({adapter,publicOrigin:origin,adminDataDir:dataDir,adminStore:null,...options});
  let cookie='',csrf='';
  const request=async(path,body,headers={})=>{
    const req=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);req.url=path;req.method=body===undefined?'GET':'POST';
    req.headers={host:'locketqmst.vercel.app',cookie,...(body===undefined?{}:{origin,'content-type':'application/json','x-csrf-token':csrf}),...headers};req.socket={remoteAddress:'203.0.113.4'};
    const res={headers:{},headersSent:false,setHeader(name,value){this.headers[name.toLowerCase()]=value;},writeHead(status,values={}){this.status=status;Object.entries(values).forEach(([k,v])=>this.setHeader(k,v));this.headersSent=true;},end(body){this.body=String(body);this.headersSent=true;}};
    await app.listeners('request')[0](req,res);const data=JSON.parse(res.body);
    cookie=res.headers['set-cookie']?.split(';')[0]||cookie;csrf=data.csrfToken||csrf;return {status:res.status,data};
  };
  await request('/api/session');return {request,login:()=>request('/api/login',{email:'owner@example.test',password:'synthetic-test-password'})};
}

test('avatar route requires auth/CSRF and rejects wrong dimensions or size before adapter calls',async t=>{
  let writes=0;
  const h=await harness(t,{updateAvatar:async(_session,{bytes})=>{writes++;assert.deepEqual(bytes,jpeg());return {updated:true,user:{uid:'owner',name:'Owner',avatarUrl:avatar,idToken:'private-token'}};}});
  assert.equal((await h.request('/api/locket/update-avatar',{image:dataUrl(jpeg())})).status,401);
  await h.login();
  assert.equal((await h.request('/api/locket/update-avatar',{image:dataUrl(jpeg())},{'x-csrf-token':'wrong'})).status,403);
  assert.equal((await h.request('/api/locket/update-avatar',{image:dataUrl(jpeg(256,512))})).status,400);
  const large=Buffer.alloc(150000);jpeg().copy(large);large[large.length-2]=255;large[large.length-1]=217;
  assert.equal((await h.request('/api/locket/update-avatar',{image:dataUrl(large)})).status,413);
  assert.equal(writes,0);
  const result=await h.request('/api/locket/update-avatar',{image:dataUrl(jpeg())});
  assert.equal(result.status,200);assert.equal(result.data.user.avatar,avatar);assert.equal(writes,1);
  assert.equal((await h.request('/api/session')).data.user.avatar,avatar);
  assert.doesNotMatch(JSON.stringify(result.data),/private-token/);
});

test('avatar route refuses another account and preserves confirmed success when member sync fails',async t=>{
  const wrong=await harness(t,{updateAvatar:async()=>({updated:true,user:{uid:'other',avatarUrl:avatar}})});await wrong.login();
  assert.equal((await wrong.request('/api/locket/update-avatar',{image:dataUrl(jpeg())})).status,502);
  let failSync=false,synced;
  const adminStore={getMember:async()=>null,upsertMember:async row=>{if(failSync)throw new Error('private db detail');synced=row;}};
  const h=await harness(t,{updateAvatar:async()=>({updated:true,user:{uid:'owner',name:'Owner',username:'owner',avatarUrl:avatar}})},{adminStore});
  await h.login();failSync=true;
  const result=await h.request('/api/locket/update-avatar',{image:dataUrl(jpeg())});
  assert.equal(result.status,200);assert.equal(result.data.updated,true);assert.match(result.data.warning,/chưa đồng bộ/);
  assert.doesNotMatch(JSON.stringify(result.data),/private db detail/);assert.equal(synced.uid,'owner');
});

test('avatar writes block concurrent profile writes and never refresh/replay an uncertain adapter result',async t=>{
  let release,entered;
  const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{entered=resolve;});
  let writes=0,refreshes=0,profileWrites=0;
  const h=await harness(t,{updateAvatar:async()=>{writes++;entered();await gate;throw Object.assign(new Error('private timeout'),{code:'UPSTREAM_TIMEOUT',status:504});},
    updateProfile:async()=>{profileWrites++;return{};},refresh:async session=>{refreshes++;return session;}});
  await h.login();
  const pending=h.request('/api/locket/update-avatar',{image:dataUrl(jpeg())});await started;
  const concurrent=await h.request('/api/profile',{firstName:'New'});
  assert.equal(concurrent.status,409);assert.equal(profileWrites,0);release();
  assert.equal((await pending).status,502);assert.equal(writes,1);assert.equal(refreshes,0);
});

test('a second session with cached old avatar cannot overwrite the confirmed member avatar',async t=>{
  let member,upserts=0;
  const oldAvatar='https://example.test/old.jpg';
  const adminStore={getMember:async()=>member,upsertMember:async row=>{upserts++;member={...row,isBlocked:false};}};
  const adapter={profile:async()=>({uid:'owner',name:'Owner',username:'owner',avatarUrl:oldAvatar}),
    updateAvatar:async()=>({updated:true,user:{uid:'owner',name:'Owner',username:'owner',avatarUrl:avatar}})};
  const first=await harness(t,adapter,{adminStore}),second=await harness(t,adapter,{adminStore});
  await first.login();await second.login();
  const result=await first.request('/api/locket/update-avatar',{image:dataUrl(jpeg())});
  assert.equal(result.status,200);assert.equal(member.avatar,avatar);
  const afterEdit=upserts;
  assert.equal((await second.request('/api/session')).data.user.avatar,oldAvatar);
  assert.equal(member.avatar,avatar);assert.equal(upserts,afterEdit);
});
