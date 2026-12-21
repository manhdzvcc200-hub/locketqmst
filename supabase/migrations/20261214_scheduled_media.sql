begin;

-- Drain or cancel the old queue before applying this migration. Never silently
-- destroy a queued image that still has no Firebase object.
lock table public.luma_scheduled_posts in access exclusive mode;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema='public'
    and table_name='luma_scheduled_posts' and column_name='image') then
    if exists (select 1 from public.luma_scheduled_posts where image is not null) then
      raise exception 'Drain or cancel legacy scheduled photos before removing the image column';
    end if;
  end if;
end;
$$;

alter table public.luma_scheduled_posts
  drop column if exists image,
  add column if not exists storage_path text,
  add column if not exists download_url text,
  add column if not exists image_md5 text;

alter table public.luma_scheduled_posts drop constraint if exists luma_schedule_media;
alter table public.luma_scheduled_posts add constraint luma_schedule_media check (
  case when status in ('pending','publishing') then
    storage_path is not null and download_url is not null and image_md5 is not null and session_id is not null
    and uid ~ '^[A-Za-z0-9_-]{1,128}$'
    and storage_path ~ ('^users/' || uid || '/moments/thumbnails/[a-f0-9]{20}[.]jpg$')
    and image_md5 ~ '^[a-f0-9]{32}$'
    and download_url ~ ('^https://firebasestorage[.]googleapis[.]com/v0/b/locket-img/o/'
      || replace(replace(storage_path, '/', '%2F'), '.', '[.]') || '[?]alt=media&token=[A-Za-z0-9_%~-]{1,255}$')
  else storage_path is null and download_url is null and image_md5 is null end
);

-- Before an upload, reserve the path for ten minutes. Committing an enqueue
-- consumes the reservation atomically. A crash leaves a recoverable cleanup
-- item. Only cancelled, expired or definitely unsent posts re-enter cleanup.
create table if not exists public.luma_schedule_uploads (
  id uuid primary key, uid text not null check(uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  session_id text not null, storage_path text not null unique,
  due_at timestamptz not null default now(), attempts integer not null default 0,
  claim uuid, claimed_at timestamptz,
  check(storage_path ~ ('^users/' || uid || '/moments/thumbnails/[a-f0-9]{20}[.]jpg$'))
);
create index if not exists luma_schedule_uploads_due on public.luma_schedule_uploads(due_at);
alter table public.luma_schedule_uploads enable row level security;
revoke all on table public.luma_schedule_uploads from public,anon,authenticated;
drop policy if exists luma_browser_deny on public.luma_schedule_uploads;
create policy luma_browser_deny on public.luma_schedule_uploads as restrictive for all to anon,authenticated using(false) with check(false);

create or replace function public.luma_schedule_batch(p_uid text, p_request_id uuid)
returns jsonb language sql security definer set search_path='' as $$
  select jsonb_build_object('batchId',j.batch_id,'jobs',jsonb_agg(public.luma_schedule_view(j) order by j.position))
  from public.luma_scheduled_posts j where j.uid=p_uid and j.request_id=p_request_id group by j.batch_id;
$$;

create or replace function public.luma_schedule_stage(p_uid text,p_session_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare replay jsonb; total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('schedule:'||p_uid,0));
  replay:=public.luma_schedule_batch(p_uid,(p_payload->>'requestId')::uuid);
  if replay is not null then return replay; end if;
  total:=jsonb_array_length(p_payload->'files');
  if total is null or total not between 3 and 5 then raise exception 'Invalid upload count'; end if;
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
  if total is null or total not between 3 and 5 or (p_payload->>'intervalMinutes')::integer not in (5,10)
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

create or replace function public.luma_schedule_cancel(p_uid text,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare j public.luma_scheduled_posts;
begin
  select * into j from public.luma_scheduled_posts where id=p_id and uid=p_uid and status='pending' for update;
  if not found then return false; end if;
  insert into public.luma_schedule_uploads(id,uid,session_id,storage_path) values(j.id,j.uid,j.session_id,j.storage_path);
  update public.luma_scheduled_posts set status='cancelled',session_id=null,storage_path=null,download_url=null,image_md5=null where id=j.id;
  return true;
end;
$$;

create or replace function public.luma_schedule_purge()
returns integer language plpgsql security definer set search_path='' as $$
declare removed integer;
begin
  with expired as (
    delete from public.luma_scheduled_posts where status='pending' and created_at<now()-interval '8 days'
    returning id,uid,session_id,storage_path
  )
  insert into public.luma_schedule_uploads(id,uid,session_id,storage_path)
    select id,uid,session_id,storage_path from expired;
  get diagnostics removed=row_count;
  with old_jobs as (
    delete from public.luma_scheduled_posts where status='failed'
      or (status in ('published','uncertain','cancelled') and created_at<now()-interval '30 days') returning id
  ) select removed+count(*) into removed from old_jobs;
  return removed;
end;
$$;

create or replace function public.luma_schedule_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.luma_scheduled_posts; token uuid:=gen_random_uuid();
begin
  update public.luma_scheduled_posts set status='uncertain',session_id=null,storage_path=null,download_url=null,image_md5=null,claim=null,
    error='Lượt đăng gián đoạn. Kiểm tra Locket trước khi xếp lại ảnh.'
    where status='publishing' and claimed_at<now()-interval '10 minutes';
  select * into j from public.luma_scheduled_posts where status='pending' and scheduled_at<=now() and created_at>=now()-interval '8 days'
    order by scheduled_at for update skip locked limit 1;
  if not found then return null; end if;
  update public.luma_scheduled_posts set status='publishing',claimed_at=now(),claim=token where id=j.id;
  return jsonb_build_object('id',j.id,'uid',j.uid,'sessionId',j.session_id,'storagePath',j.storage_path,
    'downloadUrl',j.download_url,'md5',j.image_md5,'caption',j.caption,'recipients',j.recipients,'claim',token);
end;
$$;

create or replace function public.luma_schedule_complete(p_id uuid,p_claim uuid,p_outcome jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare j public.luma_scheduled_posts; next_status text:=p_outcome->>'status';
begin
  if next_status is null or next_status not in ('published','failed','uncertain') then raise exception 'Invalid outcome'; end if;
  select * into j from public.luma_scheduled_posts where id=p_id and claim=p_claim and status='publishing' for update;
  if not found then return false; end if;
  if next_status='failed' then
    insert into public.luma_schedule_uploads(id,uid,session_id,storage_path) values(j.id,j.uid,j.session_id,j.storage_path);
  end if;
  update public.luma_scheduled_posts set status=next_status,published_id=p_outcome->>'publishedId',error=p_outcome->>'error',
    session_id=null,storage_path=null,download_url=null,image_md5=null,claim=null where id=j.id;
  return true;
end;
$$;

create or replace function public.luma_schedule_cleanup_claim(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.luma_schedule_uploads; token uuid:=gen_random_uuid(); active_session text;
begin
  select * into f from public.luma_schedule_uploads where
    ((p_id is null and due_at<=now()) or id=p_id)
    and (claim is null or claimed_at<now()-interval '10 minutes')
    order by due_at for update skip locked limit 1;
  if not found then return null; end if;
  update public.luma_schedule_uploads set claim=token,claimed_at=now() where id=f.id;
  -- A later sign-in by this owner may authorize deletion only, never publication.
  select id into active_session from public.luma_sessions
    where record->'auth'->>'localId'=f.uid and expires_at>now()
    order by (id=f.session_id) desc,expires_at desc limit 1;
  return jsonb_build_object('id',f.id,'uid',f.uid,'sessionId',coalesce(active_session,f.session_id),'storagePath',f.storage_path,'claim',token);
end;
$$;

create or replace function public.luma_schedule_cleanup_complete(p_id uuid,p_claim uuid,p_deleted boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_deleted then
    delete from public.luma_schedule_uploads where id=p_id and claim=p_claim;
  else
    update public.luma_schedule_uploads set attempts=attempts+1,claim=null,claimed_at=null,
      due_at=now()+interval '1 minute'*power(2,least(attempts+1,8)) where id=p_id and claim=p_claim;
  end if;
  return found;
end;
$$;

revoke all on function public.luma_schedule_batch(text,uuid),public.luma_schedule_stage(text,text,jsonb),public.luma_schedule_cleanup_claim(uuid),
  public.luma_schedule_cleanup_complete(uuid,uuid,boolean),public.luma_schedule_purge() from public,anon,authenticated;
grant execute on function public.luma_schedule_batch(text,uuid),public.luma_schedule_stage(text,text,jsonb),public.luma_schedule_cleanup_claim(uuid),
  public.luma_schedule_cleanup_complete(uuid,uuid,boolean),public.luma_schedule_purge() to service_role;
commit;
