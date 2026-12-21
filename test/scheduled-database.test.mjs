import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

test('PostgreSQL scheduled queue: exact request replay, exclusive claims, ownership, stale uncertainty and private fields', {skip:!process.env.PGLITE_MODULE_PATH}, async()=>{
  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_MODULE_PATH).href);const db=new PGlite();
  const session='a'.repeat(64), csrf='b'.repeat(64),uid='owner';
  const sql=async(query,args=[])=>(await db.query(query,args)).rows[0]?.r;
  const enqueue=body=>sql('select public.luma_schedule_enqueue($1,$2,$3::jsonb) as r',[uid,session,JSON.stringify(body)]);
  const stage=body=>sql('select public.luma_schedule_stage($1,$2,$3::jsonb) as r',[uid,session,JSON.stringify({
    requestId:body.requestId,files:body.images.map(({uploadId,storagePath})=>({id:uploadId,storagePath})),
  })]);
  const makeBody=(count=3)=>({requestId:randomUUID(),intervalMinutes:5,startAt:Date.now()-10000,recipients:['friend'],images:Array.from({length:count},(_,n)=>{
    const storagePath='users/'+uid+'/moments/thumbnails/'+randomBytes(10).toString('hex')+'.jpg';
    return {uploadId:randomUUID(),storagePath,downloadUrl:'https://firebasestorage.googleapis.com/v0/b/locket-img/o/'+encodeURIComponent(storagePath)+'?alt=media&token=sensitive-photo-'+n,
      md5:'a'.repeat(32),caption:'Caption '+n};
  })});
  const cleanup=id=>sql('select public.luma_schedule_cleanup_claim($1::uuid) as r',[id||null]);
  const cleaned=(file,ok)=>sql('select public.luma_schedule_cleanup_complete($1::uuid,$2::uuid,$3) as r',[file.id,file.claim,ok]);
  const purge=()=>sql('select public.luma_schedule_purge() as r');
  const list=()=>sql('select public.luma_schedule_list($1) as r',[uid]);
  const claim=()=>sql('select public.luma_schedule_claim() as r');
  const cancel=(who,id)=>sql('select public.luma_schedule_cancel($1,$2::uuid) as r',[who,id]);
  const complete=(id,token,outcome)=>sql('select public.luma_schedule_complete($1::uuid,$2::uuid,$3::jsonb) as r',[id,token,JSON.stringify(outcome)]);
  try {
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls;grant usage on schema public to anon,authenticated,service_role');
    for(const name of ['20261209_sessions.sql','20261213_scheduled_posts.sql','20261213_scheduled_posts.sql'])await db.exec(await readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8'));
    const migration=await readFile(new URL('../supabase/migrations/20261214_scheduled_media.sql',import.meta.url),'utf8');
    await db.exec("insert into public.luma_scheduled_posts(uid,request_id,batch_id,position,scheduled_at,image,caption,recipients) values('owner',gen_random_uuid(),gen_random_uuid(),0,now(),'legacy-photo','','[]')");
    await assert.rejects(db.exec(migration),/Drain or cancel legacy/);
    await db.exec('rollback');
    assert.equal(await sql('select image as r from public.luma_scheduled_posts'),'legacy-photo');
    await db.exec("delete from public.luma_scheduled_posts where image='legacy-photo'");
    await db.exec(migration);await db.exec(migration);
    const limits=await readFile(new URL('../supabase/migrations/20261215_scheduling_limits.sql',import.meta.url),'utf8');
    await db.exec(limits);await db.exec(limits);
    assert.equal(await sql("select count(*)::integer as r from information_schema.columns where table_name='luma_scheduled_posts' and column_name='image'"),0);
    await db.query('insert into public.luma_sessions(id,record,expires_at) values($1,$2::jsonb,now()+interval \'1 day\')',[session,JSON.stringify({id:session,csrfToken:csrf,auth:{localId:uid,refreshToken:'must-not-leave'}})]);
    await db.exec('set role authenticated');await assert.rejects(list(),e=>e.code==='42501');await assert.rejects(cleanup(),e=>e.code==='42501');
    await assert.rejects(stage(makeBody(1)),e=>e.code==='42501');
    await assert.rejects(enqueue(makeBody(1)),e=>e.code==='42501');
    await assert.rejects(db.exec('select * from public.luma_schedule_uploads'),e=>e.code==='42501');await db.exec('reset role;set role service_role');
    const body=makeBody();
    assert.equal((await stage(body)).state,'staged');
    const invalid=structuredClone(body);
    invalid.images[0].image='data:image/jpeg;base64,broken';
    await assert.rejects(enqueue(invalid),/Invalid media metadata/);
    delete invalid.images[0].image;
    invalid.images[0].downloadUrl='data:image/jpeg;base64,broken';
    await assert.rejects(enqueue(invalid),e=>e.code==='23514');
    const batch=await enqueue(body);assert.equal(batch.jobs.length,3);
    const repeated=await enqueue(body);assert.deepEqual(repeated,batch);assert.deepEqual(await stage(body),batch);
    assert.equal(await cleanup(body.images[0].uploadId),null);
    assert.doesNotMatch(JSON.stringify(batch),/storagePath|downloadUrl|sensitive-photo|sessionId/);
    assert.equal((await list()).length,3);assert.ok(!JSON.stringify(await list()).includes('sensitive-photo'));assert.ok(!JSON.stringify(await list()).includes(session));assert.ok(!JSON.stringify(await list()).includes('refreshToken'));
    const picked=await Promise.all([claim(),claim(),claim()]);const claimed=picked.filter(Boolean);assert.equal(claimed.length,1);assert.equal(claimed[0].position,undefined);assert.equal(claimed[0].image,undefined);
    assert.equal(claimed[0].storagePath,body.images[0].storagePath);assert.equal(claimed[0].downloadUrl,body.images[0].downloadUrl);assert.equal(claimed[0].md5,body.images[0].md5);
    assert.equal(await cancel('other',batch.jobs[1].id),false);assert.equal(await cancel(uid,batch.jobs[1].id),true);assert.equal(await cancel(uid,claimed[0].id),false);
    const file=await cleanup(batch.jobs[1].id);
    assert.equal(file.storagePath,body.images[1].storagePath);assert.equal(await cleanup(file.id),null);
    assert.equal(await cleaned({...file,claim:randomUUID()},true),false);
    assert.equal(await cleaned(file,false),true);assert.equal(await cleanup(),null);
    await db.exec("reset role; update public.luma_schedule_uploads set due_at=now(); set role service_role");
    const retry=await cleanup();assert.equal(retry.id,file.id);assert.equal(await cleaned(retry,true),true);
    assert.equal(await cleanup(),null);
    assert.equal(await complete(claimed[0].id,'22222222-2222-4222-8222-222222222222',{status:'published',publishedId:'wrong'}),false);
    await db.exec('reset role');await db.query("update public.luma_scheduled_posts set claimed_at=now()-interval '11 minutes' where id=$1",[claimed[0].id]);await db.exec('set role service_role');assert.equal(await claim(),null);
    const stale=(await list()).find(j=>j.id===claimed[0].id);assert.equal(stale.status,'uncertain');
    assert.equal(await complete(claimed[0].id,claimed[0].claim,{status:'published',publishedId:'late'}),false);
    await db.exec('reset role');assert.equal((await db.query('select download_url,session_id from public.luma_scheduled_posts where id=$1',[claimed[0].id])).rows[0].download_url,null);
    await db.query("update public.luma_scheduled_posts set scheduled_at=now()-interval '1 second' where id=$1",[batch.jobs[2].id]);await db.exec('set role service_role');const last=await claim();assert.equal(last.id,batch.jobs[2].id);
    assert.equal(await complete(last.id,last.claim,{status:'published',publishedId:'confirmed'}),true);assert.equal(await claim(),null);
    const final=await list();assert.deepEqual(new Set(final.map(j=>j.status)),new Set(['published','cancelled','uncertain']));
    assert.equal(await cleanup(),null,'uncertain and published files are preserved');
    const next=makeBody();await stage(next);await enqueue(next);
    const failed=await claim();assert.equal(await complete(failed.id,failed.claim,{status:'failed'}),true);
    await db.exec("reset role; update public.luma_scheduled_posts set created_at=now()-interval '9 days' where status='pending';set role service_role");
    assert.equal(await claim(),null,'expired work is never published');assert.equal(await purge(),3);
    for(let i=0;i<3;i++){const abandoned=await cleanup();assert.ok(next.images.some(m=>m.storagePath===abandoned.storagePath));assert.equal(await cleaned(abandoned,true),true);}
    assert.equal(await cleanup(),null);
    for(const n of [0,6]){
      await assert.rejects(stage(makeBody(n)),/Invalid upload count/);
      await assert.rejects(enqueue(makeBody(n)),/Invalid schedule/);
    }
    for(const n of [1,2,5]){
      const smallBatch=makeBody(n);
      assert.equal((await stage(smallBatch)).state,'staged');
      assert.equal((await enqueue(smallBatch)).jobs.length,n);
    }
  } finally {await db.close();}
});
