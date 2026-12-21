-- The API checks Gold/Diamond limits and start times before these service-only RPCs.
begin;
create or replace function public.luma_schedule_stage(p_uid text,p_session_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare replay jsonb; total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('schedule:'||p_uid,0));
  replay:=public.luma_schedule_batch(p_uid,(p_payload->>'requestId')::uuid);
  if replay is not null then return replay; end if;
  total:=jsonb_array_length(p_payload->'files');
  if total is null or total not between 1 and 5 then raise exception 'Invalid upload count'; end if;
  if (select count(*) from public.luma_scheduled_posts where uid=p_uid and status in ('pending','publishing'))+total>20
    then return jsonb_build_object('state','limit'); end if;
  if not exists(select 1 from public.luma_sessions where id=p_session_id and record->'auth'->>'localId'=p_uid and expires_at>now())
    then raise exception 'Invalid session'; end if;
  insert into public.luma_schedule_uploads(id,uid,session_id,storage_path,due_at)
    select (value->>'id')::uuid,p_uid,p_session_id,value->>'storagePath',now()+interval '10 minutes'
    from jsonb_array_elements(p_payload->'files');
  return jsonb_build_object('state','staged');
end;
$$;

create or replace function public.luma_schedule_enqueue(p_uid text,p_session_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare replay jsonb; media jsonb; batch uuid:=gen_random_uuid(); n integer:=0; total integer;
  request_id uuid:=(p_payload->>'requestId')::uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('schedule:'||p_uid,0));
  replay:=public.luma_schedule_batch(p_uid,request_id);
  if replay is not null then return replay; end if;
  total:=jsonb_array_length(p_payload->'images');
  if total is null or total not between 1 and 5 or (p_payload->>'intervalMinutes')::integer not in (5,10)
    or jsonb_typeof(p_payload->'recipients') <> 'array' or jsonb_array_length(p_payload->'recipients') not between 1 and 1000
    or exists(select 1 from jsonb_array_elements_text(p_payload->'recipients') as r where r !~ '^[A-Za-z0-9_-]{1,128}$')
    then raise exception 'Invalid schedule'; end if;
  if (select count(*) from public.luma_scheduled_posts where uid=p_uid and status in ('pending','publishing'))+total>20
    then return jsonb_build_object('state','limit'); end if;
  if not exists(select 1 from public.luma_sessions where id=p_session_id and record->'auth'->>'localId'=p_uid and expires_at>now())
    then raise exception 'Invalid session'; end if;
  for media in select value from jsonb_array_elements(p_payload->'images') loop
    if media ? 'image' or length(media->>'caption')>200 then raise exception 'Invalid media metadata'; end if;
    delete from public.luma_schedule_uploads
    where id=(media->>'uploadId')::uuid and uid=p_uid and session_id=p_session_id
      and storage_path=media->>'storagePath' and claim is null and due_at>now() and attempts=0;
    if not found then raise exception 'Missing or expired upload reservation'; end if;
    insert into public.luma_scheduled_posts(id,uid,session_id,request_id,batch_id,position,scheduled_at,storage_path,download_url,image_md5,caption,recipients)
    values((media->>'uploadId')::uuid,p_uid,p_session_id,request_id,batch,n,
      to_timestamp((p_payload->>'startAt')::double precision/1000)+make_interval(mins=>n*(p_payload->>'intervalMinutes')::integer),
      media->>'storagePath',media->>'downloadUrl',media->>'md5',media->>'caption',p_payload->'recipients');
    n:=n+1;
  end loop;
  return public.luma_schedule_batch(p_uid,request_id);
end;
$$;

revoke all on function public.luma_schedule_stage(text,text,jsonb),public.luma_schedule_enqueue(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.luma_schedule_stage(text,text,jsonb),public.luma_schedule_enqueue(text,text,jsonb) to service_role;
commit;
