import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID, randomBytes } from 'node:crypto';
import { createMemoryEngagementStore, createSupabaseEngagementStore } from '../src/engagement-store.mjs';
import { createEngagementRoutes } from '../src/engagement-routes.mjs';
import { createMediaStorage } from '../src/media-storage.mjs';
import { decodeImage } from '../src/server.mjs';

const image = `data:image/jpeg;base64,${(await readFile(new URL('./fixtures/tiny.jpg',import.meta.url))).toString('base64')}`;
const now = Date.parse('2026-12-13T03:00:00Z');
const self = (uid='alice') => ({ id: 'a'.repeat(64), auth: { localId:uid,profile:{name:uid},idToken:'MUST_NOT_LEAK',refreshToken:'MUST_NOT_PERSIST' } });
function harness({ tier='gold',clock=now, pages=[], friends=['bob'], store, media=true, failDelete=false }={}) {
  let time=clock, historyCalls=0;
  store ||= createMemoryEngagementStore({now:()=>time});
  const objects=new Map(), deleted=[];
  const adapter={
    async uploadImageAsset(auth,{bytes}) {
      const storagePath=`users/${auth.localId}/moments/thumbnails/${randomBytes(10).toString('hex')}.jpg`;
      const downloadUrl=`https://firebasestorage.googleapis.com/v0/b/locket-img/o/${encodeURIComponent(storagePath)}?alt=media&token=${randomUUID()}`;
      objects.set(downloadUrl,Buffer.from(bytes));
      return {storagePath,downloadUrl};
    },
    async deleteStorageAsset(auth,{downloadUrl}) {
      if (failDelete) throw new Error('Offline');
      deleted.push(downloadUrl); objects.delete(downloadUrl);
      return true;
    },
  };
  const mediaStorage=createMediaStorage({adapter,encryptionKey:'c'.repeat(64)});
  const handle=createEngagementRoutes({store,now:()=>time,decodeImage});
  const call=async (path,{uid='alice',method='GET',payload={},record=self(uid),memberTier=tier,friendIds=friends}={})=>{
    let result;
    const handled=await handle({req:{method},url:new URL(path,'https://test.local'),record,tier:memberTier,
      send:async(status,body)=>{result={status,body};},jsonBody:async()=>payload,
      sendBytes:async(bytes,type)=>{result={status:200,body:bytes,type};},
      fetchImpl:async(url,options)=>{
        assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
        return new Response(objects.get(url),{headers:{'content-type':'image/jpeg'}});
      },
      mediaStorage:media?{...mediaStorage,
        uploadImage:asset=>mediaStorage.uploadImage({...asset,auth:record.auth}),
        deleteImage:asset=>mediaStorage.deleteImage({...asset,auth:record.auth}),
      }:null,
      fail:(status,code,message)=>{throw Object.assign(new Error(message),{status,code});},
      authenticated:async(record,fn)=>fn(record.auth),
      adapter:{history:async()=>pages[historyCalls++]},
      loadFriends:async()=>({friends:friendIds.map(id=>({id}))})});
    return {handled,...result};
  };
  return {call,store,objects,deleted,setTime:value=>{time=value;},historyCalls:()=>historyCalls};
}
const photo=({mode='secret',recipients=['bob'],requestId=randomUUID(),...rest}={})=>({mode,image,caption:'Bí mật nhỏ',recipients,requestId,...rest});
const posted=(date,userId='alice')=>({id:date,userId,createdAt:`${date}T01:00:00Z`});

test('secret feed never returns source pixels before a saved recipient interaction',async()=>{
  const h=harness();
  const created=await h.call('/api/community/moments',{method:'POST',payload:photo()});
  const id=created.body.moment.id;
  const original=created.body.moment.image;
  assert.deepEqual(h.objects.get(original),decodeImage(image));
  const feed=await h.call('/api/community/feed',{uid:'bob',friendIds:['alice']});
  const locked=feed.body.moments[0];
  assert.equal(locked.image,null); assert.equal(locked.preview,null); assert.equal(locked.locked,true);
  assert.equal(JSON.stringify(locked).includes(image.slice(35,80)),false);
  assert.equal(JSON.stringify(feed).includes('MUST_NOT'),false);
  const revealed=await h.call(`/api/community/moments/${id}/reveal`,{method:'POST',uid:'bob',friendIds:['alice'],payload:{message:'Đẹp quá!'}});
  assert.equal(revealed.body.moment.image,original); assert.equal(revealed.body.moment.locked,false);
  assert.equal(Object.hasOwn(revealed.body.moment,'interactions'),false);
  const again=await h.call('/api/community/feed',{uid:'bob',friendIds:['alice']});
  assert.equal(again.body.moments[0].image,original);
  const owner=await h.call('/api/community/feed');
  assert.deepEqual(owner.body.moments[0].interactions.map(item=>item.message),['Đẹp quá!']);
});

test('authorization checks block strangers, removed friends, spoofed recipient ids and supplied previews',async()=>{
  const h=harness();
  const created=await h.call('/api/community/moments',{method:'POST',payload:photo()});
  const id=created.body.moment.id;
  await assert.rejects(h.call(`/api/community/moments/${id}/reveal`,{method:'POST',uid:'eve',friendIds:['alice'],payload:{emoji:'❤️'}}),{code:'ENGAGEMENT_NOT_FOUND'});
  const removed=await h.call('/api/community/feed',{uid:'bob',friendIds:[]});
  assert.deepEqual(removed.body.moments,[]);
  await assert.rejects(h.call(`/api/community/moments/${id}/reveal`,{method:'POST',uid:'bob',friendIds:[],payload:{emoji:'❤️'}}),{code:'ENGAGEMENT_NOT_FOUND'});
  for(const payload of [photo({recipients:['eve']}),photo({preview:image}),photo({recipients:['bob','bob']}),photo({userId:'eve'}),photo({image:'data:image/jpeg;base64,/9j/2Q=='})]) {
    await assert.rejects(h.call('/api/community/moments',{method:'POST',payload}),error=>error.status===400);
  }
  await assert.rejects(h.call('/api/community/feed',{record:{}}),{code:'AUTH_REQUIRED'});
});

test('community request ids deduplicate creates and co-op retries under parallel delivery',async()=>{
  const h=harness(),data=photo({mode:'coop'});
  const responses=await Promise.all(Array.from({length:8},()=>h.call('/api/community/moments',{method:'POST',payload:data})));
  assert.equal(new Set(responses.map(r=>r.body.moment.id)).size,1);
  const id=responses[0].body.moment.id,join={image,requestId:randomUUID()};
  const available=await h.call('/api/community/feed',{uid:'bob',friendIds:['alice']});
  assert.equal(available.body.moments[0].canJoin,true); assert.equal(available.body.moments[0].image,responses[0].body.moment.image);
  assert.equal(h.objects.size,1);
  const source=await h.call(`/api/community/moments/${id}/source`,{uid:'bob',friendIds:['alice']});
  assert.deepEqual(source.body,decodeImage(image));
  const joined=await Promise.all(Array.from({length:8},()=>h.call(`/api/community/moments/${id}/join`,{method:'POST',uid:'bob',friendIds:['alice'],payload:join})));
  assert.ok(joined.every(r=>r.body.moment.status==='complete')); assert.equal(h.objects.size,2);
  await assert.rejects(h.call(`/api/community/moments/${id}/join`,{method:'POST',uid:'bob',friendIds:['alice'],payload:{...join,requestId:randomUUID()}}),{code:'ENGAGEMENT_CONFLICT'});
  const owner=await h.call('/api/community/feed'); assert.equal(owner.body.moments[0].partnerId,'bob');
  const strangers=await h.call('/api/community/feed',{uid:'eve',friendIds:['alice']}); assert.equal(strangers.body.moments.length,0);
});

test('secret unlocks are idempotent and only accept a single real reaction or short message',async()=>{
  const h=harness(),created=await h.call('/api/community/moments',{method:'POST',payload:photo()});
  const path=`/api/community/moments/${created.body.moment.id}/reveal`;
  for(const payload of [{},{emoji:'pwn'},{message:' '},{message:'x'.repeat(201)},{emoji:'❤️',message:'hello'}]) {
    await assert.rejects(h.call(path,{method:'POST',uid:'bob',friendIds:['alice'],payload}),{code:'INVALID_INPUT'});
  }
  await Promise.all(['❤️','🔥','😂'].map(emoji=>h.call(path,{method:'POST',uid:'bob',friendIds:['alice'],payload:{emoji}})));
  const owner=await h.call('/api/community/feed');assert.equal(owner.body.moments[0].interactions.length,1);
});

test('Gold removes the daily shared-photo cap and expires previous media after 30 days',async()=>{
  const h=harness();
  for(let i=0;i<3;i++) await h.call('/api/community/moments',{method:'POST',payload:photo()});
  const fourth=await h.call('/api/community/moments',{method:'POST',payload:photo({mode:'coop'})});
  assert.equal(fourth.status,200);
  h.setTime(now+86400000);
  await h.call('/api/community/moments',{method:'POST',payload:photo()});
  h.setTime(now+32*86400000);
  const empty=await h.call('/api/community/feed');assert.deepEqual(empty.body.moments,[]);
  await h.call('/api/community/moments',{method:'POST',payload:photo()});
});

test('a shield proves the missed day from ordered own history and consumes once across sessions',async()=>{
  const pages=[{moments:[posted('2026-12-13')],hasMore:true,cursor:'p2'},{moments:[posted('2026-12-11'),posted('2026-12-10')],hasMore:true,cursor:'p3'}];
  const h=harness({pages});
  const response=await h.call('/api/streak-shield/restore',{method:'POST'});
  assert.equal(h.historyCalls(),2);assert.equal(response.body.protectedDay,'2026-12-12');assert.equal(response.body.remaining,1);
  const repeats=await Promise.all(Array.from({length:6},()=>h.call('/api/streak-shield/restore',{method:'POST'})));
  assert.ok(repeats.every(r=>r.body.used===1));assert.equal(h.historyCalls(),2);
  const free=await h.call('/api/streak-shield',{memberTier:'free'});assert.equal(free.body.allowance,0);
  await assert.rejects(h.call('/api/streak-shield/restore',{method:'POST',memberTier:'free'}),{code:'GOLD_REQUIRED'});
});

test('shield refuses partial, foreign, future and unordered history rather than inventing a missed day',async()=>{
  for(const pages of [
    [{moments:[posted('2026-12-13')],hasMore:true,cursor:'same'},{moments:[],hasMore:true,cursor:'same'}],
    [{moments:[posted('2026-12-11','eve')],hasMore:false}],
    [{moments:[posted('2026-12-14')],hasMore:false}],
    [{moments:[posted('2026-12-10'),posted('2026-12-11')],hasMore:false}],
  ]) {
    const h=harness({pages});
    await assert.rejects(h.call('/api/streak-shield/restore',{method:'POST'}),{code:'SHIELD_HISTORY_UNAVAILABLE'});
    assert.equal((await h.call('/api/streak-shield')).body.used,0);
  }
  for(const moments of [[posted('2026-12-12'),posted('2026-12-11')],[posted('2026-12-10')]]){
    const h=harness({pages:[{moments,hasMore:false}]});
    await assert.rejects(h.call('/api/streak-shield/restore',{method:'POST'}),{code:'SHIELD_NOT_NEEDED'});
  }
});

test('shield month boundaries follow Vietnam midnight and Gold quota is atomic',async()=>{
  const h=harness({clock:Date.parse('2026-12-31T17:01:00Z'),pages:[{moments:[posted('2026-12-30')],hasMore:false}]});
  const saved=await h.call('/api/streak-shield/restore',{method:'POST'});
  assert.equal(saved.body.month,'2027-01');assert.equal(saved.body.protectedDay,'2026-12-31');
  const store=createMemoryEngagementStore();
  const results=await Promise.allSettled(['2026-12-01','2026-12-02','2026-12-03'].map(date=>store.protectDay('alice',{date,month:'2026-12',allowance:2})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);assert.equal(results.filter(r=>r.status==='rejected').length,1);
});

test('Supabase store uses service-only RPC, strips unexpected fields, and fails closed on outages',async()=>{
  const own={id:randomUUID(),userId:'alice',userName:'Alice',caption:'Bí mật',createdAt:new Date(now).toISOString(),mode:'secret',locked:false,image:null,preview:null,
    imageRef:{storagePath:'users/alice/moments/thumbnails/1234567890abcdef1234.jpg',encryptedDownloadUrl:`v1.${'i'.repeat(16)}.${'t'.repeat(22)}.cipher`},previewRef:null,
    partnerId:null,partnerName:'',status:'published',canJoin:false,canReveal:false};
  let captured;
  const store=createSupabaseEngagementStore({url:'https://dedicated.supabase.co',serviceRoleKey:'secret.service.key',fetchImpl:async(url,options)=>{
    captured={url,options,body:JSON.parse(options.body)};
    return new Response(JSON.stringify({...own,privateToken:'nope',recipients:['secret']}));
  }});
  const data={mode:'secret',caption:'Bí mật',userName:'Alice',recipients:['bob'],requestId:randomUUID(),tier:'gold',imageRef:own.imageRef};
  const dto=await store.createMoment('alice',data);
  assert.equal(captured.body.p_payload.tier,'diamond','older RPCs require the legacy unrestricted quota key');
  assert.equal(data.tier,'gold');
  assert.equal(dto.tier,undefined);
  await store.createMoment('alice',{...data,tier:'free'});
  assert.equal(captured.body.p_payload.tier,'free');
  assert.equal(dto.privateToken,undefined);assert.equal(dto.recipients,undefined);
  assert.equal(captured.url,'https://dedicated.supabase.co/rest/v1/rpc/luma_engagement');
  assert.equal(captured.options.redirect,'error');assert.equal(captured.options.headers.Authorization,'Bearer secret.service.key');
  assert.equal(captured.body.p_uid,'alice');assert.equal(captured.body.p_action,'create');
  for(const fetchImpl of [async()=>{throw Error('private')},async()=>new Response('{}',{status:503}),async()=>new Response('null')]){
    const offline=createSupabaseEngagementStore({url:'https://dedicated.supabase.co',serviceRoleKey:'secret',fetchImpl});
    await assert.rejects(offline.feed('alice'),{code:'ENGAGEMENT_STORE_UNAVAILABLE'});
  }
});

test('migration denies direct browser access and protects secret DTO, joins and shields in transactions',async()=>{
  const sql=await readFile(new URL('../supabase/migrations/20261213_engagement.sql',import.meta.url),'utf8');
  const mediaSql=await readFile(new URL('../supabase/migrations/20261214_community_media.sql',import.meta.url),'utf8');
  assert.match(sql,/revoke all on public\.community_moments,public\.streak_shield_uses from public,anon,authenticated/);
  assert.match(sql,/current_setting\('role',true\) is distinct from 'service_role'/);
  assert.match(mediaSql,/pg_advisory_xact_lock/);assert.match(mediaSql,/for update/);
  assert.match(mediaSql,/drop column if exists image/);assert.match(mediaSql,/encrypted_download_url/);
  assert.match(mediaSql,/luma_engagement_cleanup_candidates/);assert.match(mediaSql,/luma_engagement_cleanup_finalize/);
  assert.match(mediaSql,/interval '30 days'/);assert.match(mediaSql,/No rows or media were changed/);
});


test('community feed paginates a bounded three-image response without losing moments',async()=>{
  const h=harness();
  for(let i=0;i<8;i++)await h.call('/api/community/moments',{method:'POST',payload:photo()});
  const ids=[];let cursor='';
  for(let page=0;page<4;page++){
    const response=await h.call(`/api/community/feed${cursor?'?cursor='+cursor:''}`);
    assert.ok(response.body.moments.length<=3);
    ids.push(...response.body.moments.map(moment=>moment.id));
    if(!response.body.hasMore)break;
    assert.ok(response.body.nextCursor);cursor=response.body.nextCursor;
  }
  assert.equal(ids.length,8);assert.equal(new Set(ids).size,8);
});


test('reserved JavaScript object names are treated as recipient ids rather than prototype fields',async()=>{
  const h=harness({friends:['__proto__']});
  const created=await h.call('/api/community/moments',{method:'POST',payload:photo({recipients:['__proto__']})});
  const result=await h.call(`/api/community/moments/${created.body.moment.id}/reveal`,{method:'POST',uid:'__proto__',friendIds:['alice'],payload:{emoji:'❤️'}});
  assert.equal(result.body.moment.locked,false);assert.equal(result.body.moment.image,created.body.moment.image);
  const owner=await h.call('/api/community/feed');assert.equal(owner.body.moments[0].interactions[0].userId,'__proto__');
});

test('secret preview is a bounded 16×16 raster hint and never exposes original pixels before reveal',async()=>{
  const preview=`data:image/jpeg;base64,${(await readFile(new URL('./fixtures/secret-preview-16.jpg',import.meta.url))).toString('base64')}`;
  assert.ok(decodeImage(preview,{width:16,height:16,maxBytes:2048}).length<=2048);
  const h=harness();
  const saved=await h.call('/api/community/moments',{method:'POST',payload:photo({preview})});
  assert.equal(saved.body.moment.preview,null,'author already has original');
  const locked=await h.call('/api/community/feed',{uid:'bob',friendIds:['alice']});
  assert.deepEqual(h.objects.get(locked.body.moments[0].preview),decodeImage(preview));assert.equal(locked.body.moments[0].image,null);
  const revealed=await h.call(`/api/community/moments/${saved.body.moment.id}/reveal`,{method:'POST',uid:'bob',friendIds:['alice'],payload:{emoji:'❤️'}});
  assert.equal(revealed.body.moment.image,saved.body.moment.image);assert.equal(revealed.body.moment.preview,null);
  await assert.rejects(h.call('/api/community/moments',{method:'POST',payload:photo({mode:'coop',preview})}),{code:'INVALID_INPUT'});
  await assert.rejects(h.call('/api/community/moments',{method:'POST',payload:photo({preview:image})}),{code:'INVALID_IMAGE'});
  // A correctly sized JPEG with excessive trailing metadata still exceeds the byte cap.
  const bytes=decodeImage(preview,{width:16,height:16,maxBytes:2048});
  const oversized=Buffer.concat([bytes.subarray(0,-2),Buffer.alloc(1450),bytes.subarray(-2)]);
  await assert.rejects(h.call('/api/community/moments',{method:'POST',payload:photo({preview:`data:image/jpeg;base64,${oversized.toString('base64')}`})}),{code:'IMAGE_TOO_LARGE'});
});


test('community media stores only encrypted references and keeps original data out of a locked response',async()=>{
  const preview=`data:image/jpeg;base64,${(await readFile(new URL('./fixtures/secret-preview-16.jpg',import.meta.url))).toString('base64')}`;
  const h=harness(), payload=photo({preview});
  const created=await h.call('/api/community/moments',{method:'POST',payload});
  const {id,image:original}=created.body.moment;
  const row=await h.store.getMoment('alice',id);
  assert.match(row.imageRef.encryptedDownloadUrl,/^v1\./);
  assert.doesNotMatch(JSON.stringify(row),/data:image|https:|token=/);
  const repeat=await h.call('/api/community/moments',{method:'POST',payload});
  assert.equal(repeat.body.moment.image,original); assert.equal(h.objects.size,2);
  const locked=await h.call('/api/community/feed',{uid:'bob',friendIds:['alice']});
  assert.equal(locked.body.moments[0].image,null);
  assert.doesNotMatch(JSON.stringify(locked),/imageRef|previewRef|storagePath|encryptedDownloadUrl|SessionId/);
  assert.ok(!JSON.stringify(locked).includes(original));
  const previewUrl=locked.body.moments[0].preview;
  assert.deepEqual(h.objects.get(previewUrl),decodeImage(preview));
  await assert.rejects(h.call(`/api/community/moments/${id}/source`,{uid:'bob',friendIds:['alice']}),{code:'ENGAGEMENT_NOT_FOUND'});
  const reveal=(uid,interaction={emoji:'❤️'})=>h.call('/api/community/reveal',{uid,friendIds:['alice'],method:'POST',payload:{momentId:id,...interaction}});
  await assert.rejects(reveal('eve'),{code:'ENGAGEMENT_NOT_FOUND'});
  await assert.rejects(reveal('bob',{}),{code:'INVALID_INPUT'});
  const unlocked=await reveal('bob');
  assert.equal(unlocked.body.moment.image,original);
  assert.equal((await h.store.getMoment('alice',id)).interactions[0].userId,'bob');
  h.setTime(now+31*86400000);
  const pending=await h.store.cleanupCandidates();
  assert.equal(pending.length,1);
  assert.equal(await h.store.cleanupFinalize(id,[pending[0].storage_path]),false);
  assert.equal(await h.store.cleanupFinalize(id,[pending[0].storage_path,pending[0].preview_path]),true);
});

test('storage is required and uncertain commit never deletes potentially live media',async()=>{
  const payload=photo(), path='/api/community/moments';
  await assert.rejects(harness({media:false}).call(path,{method:'POST',payload}),{code:'ENGAGEMENT_STORE_UNAVAILABLE'});
  const h=harness(), create=h.store.createMoment;
  h.store.createMoment=async(...args)=>{await create(...args);throw new Error('Lost response');};
  await assert.rejects(h.call(path,{method:'POST',payload}),/Lost response/);
  assert.equal(h.objects.size,1);assert.equal(h.deleted.length,0);
  h.store.createMoment=create;
  const saved=await h.call(path,{method:'POST',payload});
  assert.ok(h.objects.has(saved.body.moment.image));assert.equal(h.objects.size,1);
  const offline=harness({failDelete:true});
  offline.store.createMoment=async()=>{throw Object.assign(new Error(),{code:'ENGAGEMENT_LIMIT'});};
  await assert.rejects(offline.call(path,{method:'POST',payload}),{code:'ENGAGEMENT_LIMIT'});
  offline.setTime(now+16*60000);
  assert.equal((await offline.store.cleanupCandidates()).length,1);
});

test('Free recipients can unlock a secret by heart, but cannot create or use premium reactions', async () => {
  const h = harness();
  const path = '/api/community/moments';
  const user = {method:'POST',memberTier:'free'};
  await assert.rejects(h.call(path,{...user,payload:photo()}),{code:'GOLD_REQUIRED'});
  const {body:{moment:{id}}} = await h.call(path,{method:'POST',payload:photo()});
  const reveal = emoji => h.call(path+'/'+id+'/reveal',{...user,uid:'bob',friendIds:['alice'],payload:{emoji}});
  await assert.rejects(reveal('🔥'),{code:'GOLD_REQUIRED'});
  assert.equal((await reveal('❤️')).body.moment.locked,false);
});
