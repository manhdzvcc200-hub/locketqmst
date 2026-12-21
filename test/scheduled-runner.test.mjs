import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createMemoryScheduleStore,createScheduleRunner,createSupabaseScheduleStore } from '../src/scheduled-posts.mjs';

const initialTime=Date.parse('2026-12-13T03:00:00Z');
function fixture({publish,openSession,finishSession}={}){
  let time=initialTime;
  const store=createMemoryScheduleStore({now:()=>time});
  const sessions=new Map([['session-alice',{id:'session-alice',expiresAt:time+86400000,auth:{localId:'alice',refreshToken:'PRIVATE-REFRESH'}}]]);
  const attempts=[],finishes=[];
  const options={store,now:()=>time,
    openSession:openSession||(async id=>sessions.has(id)?{record:sessions.get(id)}:null),
    finishSession:finishSession||(async handle=>{finishes.push(handle.record.id);}),
    publish:publish||(async(record,job,mark)=>{mark();attempts.push(job.id);return{id:`posted-${job.id}`};})};
  const enqueue=async({uid='alice',sessionId='session-alice',requestId=randomUUID(),startAt=time,images=3,intervalMinutes=5}={})=>{
    const files=Array.from({length:images},()=>({id:randomUUID(),storagePath:'users/'+uid+'/moments/thumbnails/'+randomBytes(10).toString('hex')+'.jpg'}));
    const replay=await store.stage(uid,sessionId,{requestId,files});
    if(replay)return replay;
    return store.enqueue(uid,sessionId,{requestId,startAt,intervalMinutes,recipients:['friend'],images:files.map(({id,storagePath},position)=>({
      uploadId:id,storagePath,downloadUrl:'https://firebasestorage.googleapis.com/v0/b/locket-img/o/'+encodeURIComponent(storagePath)+'?alt=media&token=private-pixels',
      md5:'b'.repeat(32),caption:'Caption '+position,
    }))});
  };
  return{store,runner:createScheduleRunner(options),runnerOptions:options,sessions,attempts,finishes,enqueue,advance:ms=>{time+=ms;}};
}
const statuses=async h=>(await h.store.list('alice')).map(job=>job.status);

 test('parallel ticks and separate runners claim each scheduled image once, and never retry confirmed uploads',async()=>{
  const h=fixture();await h.enqueue({startAt:initialTime-20*60000,images:5});
  const other=createScheduleRunner(h.runnerOptions);
  const sameOne=h.runner.run(),sameTwo=h.runner.run();assert.equal(sameOne,sameTwo,'same-instance ticks share a single execution');
  await Promise.all([sameOne,sameTwo,other.run(),other.run()]);
  assert.equal(h.attempts.length,5);assert.equal(new Set(h.attempts).size,5);
  assert.ok((await statuses(h)).every(status=>status==='published'));
  await Promise.all([h.runner.run(),other.run()]);assert.equal(h.attempts.length,5);
  assert.equal(h.finishes.length,5);
  const visible=JSON.stringify(await h.store.list('alice'));
  assert.doesNotMatch(visible,/private-pixels|PRIVATE-REFRESH|session-alice|recipients|claim/);
});

test('ambiguous outcomes stop after one attempt while preflight failures are marked unsent',async()=>{
  const errors=['throw-before','throw-after','confirmed'];const sent=[];
  const h=fixture({publish:async(record,job,mark)=>{
    const action=errors.shift();
    if(action==='throw-before')throw Error('private preflight detail');
    mark();sent.push(job.id);
    if(action==='throw-after')throw Error('private remote timeout after upload');
    return{id:'remote-confirmed'};
  }});
  await h.enqueue({startAt:initialTime-15*60000});await h.runner.run();
  assert.deepEqual(new Set(await statuses(h)),new Set(['failed','uncertain','published']));
  assert.equal(sent.length,2);await h.runner.run();assert.equal(sent.length,2);
  assert.doesNotMatch(JSON.stringify(await h.store.list('alice')),/private preflight|private remote/);
});

test('logout, account mismatch, expired sessions and session-store errors never send queued images',async()=>{
  for(const kind of ['logout','mismatch','expired','busy']){
    let publishes=0,finishes=0;
    const h=fixture({publish:async()=>{publishes++;return{id:'must-not-run'};},finishSession:async()=>{finishes++;}});
    if(kind==='logout')h.sessions.clear();
    if(kind==='mismatch')h.sessions.get('session-alice').auth.localId='other-account';
    if(kind==='expired')h.sessions.get('session-alice').expiresAt=initialTime-1;
    if(kind==='busy')h.runnerOptions.openSession=async()=>{throw Error('database lease busy');};
    const runner=kind==='busy'?createScheduleRunner(h.runnerOptions):h.runner;
    await h.enqueue({startAt:initialTime-15*60000});await runner.run();
    assert.equal(publishes,0,kind);assert.ok((await statuses(h)).every(status=>status==='failed'),kind);
    assert.equal(finishes,['mismatch','expired'].includes(kind)?3:0,kind);
    await runner.run();assert.equal(publishes,0,kind);
  }
});

test('successful upload stays published if saving the renewed session fails',async()=>{
  const h=fixture({finishSession:async()=>{throw Error('storage unavailable after publish');}});
  await h.enqueue({startAt:initialTime-15*60000});await h.runner.run();
  assert.ok((await statuses(h)).every(status=>status==='published'));
  assert.equal(h.attempts.length,3);await h.runner.run();assert.equal(h.attempts.length,3);
});

test('cancellation checks owner and only removes pending jobs; claimed upload completes once',async()=>{
  const h=fixture(),batch=await h.enqueue({startAt:initialTime-15*60000});
  assert.equal(await h.store.cancel('eve',batch.jobs[0].id),false);
  assert.equal(await h.store.cancel('alice',batch.jobs[0].id),true);
  const claimed=await h.store.claim();assert.ok(claimed);
  assert.equal(await h.store.cancel('alice',claimed.id),false);
  await h.store.complete(claimed.id,claimed.claim,{status:'published',publishedId:'once'});
  await h.runner.run();
  assert.equal(h.attempts.length,1);
  assert.deepEqual(new Set(await statuses(h)),new Set(['published','cancelled']));
  await assert.rejects(h.store.complete(claimed.id,claimed.claim,{status:'published',publishedId:'duplicate'}),{code:'SCHEDULE_STORE_UNAVAILABLE'});
});

test('stale publishing claims become uncertain without rerunning the upload after an instance crashes',async()=>{
  const h=fixture(),batch=await h.enqueue();
  const abandoned=await h.store.claim();assert.equal(abandoned.id,batch.jobs[0].id);
  h.advance(11*60000);await h.runner.run();
  const jobs=await h.store.list('alice'),stale=jobs.find(job=>job.id===abandoned.id);
  assert.equal(stale.status,'uncertain');assert.equal(h.attempts.includes(abandoned.id),false);
  assert.equal(h.attempts.length,2);
  await assert.rejects(h.store.complete(abandoned.id,abandoned.claim,{status:'published',publishedId:'late'}),{code:'SCHEDULE_STORE_UNAVAILABLE'});
  await h.runner.run();assert.equal(h.attempts.length,2);
});

test('queue batch retries preserve exact jobs, enforce the pending limit and keep future images waiting',async()=>{
  const h=fixture(),requestId=randomUUID();
  const [one,two]=await Promise.all([h.enqueue({requestId}),h.enqueue({requestId})]);assert.deepEqual(one,two);
  await h.runner.run();assert.equal(h.attempts.length,1);
  const jobs=await h.store.list('alice');assert.equal(jobs.filter(job=>job.status==='pending').length,2);
  await h.runner.run();assert.equal(h.attempts.length,1);
  for(let n=0;n<3;n++)await h.enqueue({startAt:initialTime+86400000,images:5});
  await assert.rejects(h.enqueue({startAt:initialTime+86400000,images:5}),{code:'SCHEDULE_LIMIT'});
  h.advance(5*60000);await h.runner.run();assert.equal(h.attempts.length,2);
});

test('a completed upload is not retried if the queue completion write fails',async()=>{
  const h=fixture();await h.enqueue();const original=h.store.complete;
  h.store.complete=async()=>{throw Object.assign(Error('database unavailable'),{code:'SCHEDULE_STORE_UNAVAILABLE'});};
  await assert.rejects(h.runner.run(),{code:'SCHEDULE_STORE_UNAVAILABLE'});assert.equal(h.attempts.length,1);
  h.store.complete=original;
  await h.runner.run();assert.equal(h.attempts.length,1,'publishing is retained so the job cannot be sent twice');
  h.advance(11*60000);await h.runner.run();
  assert.equal((await h.store.list('alice')).filter(job=>job.status==='uncertain').length,1);
  assert.equal(h.attempts.length,3);
});

test('Supabase queue sends secrets only to the service RPC and fails closed on network errors',async()=>{
  const calls=[];
  const store=createSupabaseScheduleStore({url:'https://dedicated.supabase.co',serviceRoleKey:'private.service.key',fetchImpl:async(url,options)=>{
    calls.push({url,options,body:JSON.parse(options.body)});return new Response('true');
  }});
  await store.complete('job','claim',{status:'published',publishedId:'remote'});
  assert.equal(calls[0].url,'https://dedicated.supabase.co/rest/v1/rpc/luma_schedule_complete');
  assert.equal(calls[0].options.headers.Authorization,'Bearer private.service.key');assert.equal(calls[0].options.redirect,'error');
  const offline=createSupabaseScheduleStore({url:'https://dedicated.supabase.co',serviceRoleKey:'private',fetchImpl:async()=>{throw Error('private network detail');}});
  await assert.rejects(offline.claim(),error=>error.code==='SCHEDULE_STORE_UNAVAILABLE'&&!error.message.includes('private network'));
});

test('Supabase upload reservations and enqueue RPCs strip raw image data and unrelated fields', async () => {
  const calls = [], batchId = randomUUID();
  const store = createSupabaseScheduleStore({
    url: 'https://dedicated.supabase.co', serviceRoleKey: 'private.service.key', fetchImpl: async (url, options) => {
      calls.push(options.body);
      return Response.json(url.endsWith('_stage') ? { state: 'staged' } : { batchId, jobs: [] });
    },
  });
  const files = [1, 2, 3].map(() => ({
    id: randomUUID(), storagePath: 'users/alice/moments/thumbnails/' + randomBytes(10).toString('hex') + '.jpg',
    bytes: Buffer.from('raw JPEG'), image: 'data:image/jpeg;base64,SECRET',
  }));
  const requestId = randomUUID(), images = files.map(file => ({
    ...file, uploadId: file.id, caption: 'Test', md5: 'a'.repeat(32),
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/locket-img/o/' + encodeURIComponent(file.storagePath) + '?alt=media&token=token',
  }));
  await store.stage('alice', 'session', { requestId, files });
  await store.enqueue('alice', 'session', { requestId, images, recipients: ['friend'], intervalMinutes: 5, startAt: Date.now() });
  assert.equal(calls.length, 2);
  for (const body of calls) assert.doesNotMatch(body, /"image"|"bytes"|base64|Buffer|SECRET/);
});
