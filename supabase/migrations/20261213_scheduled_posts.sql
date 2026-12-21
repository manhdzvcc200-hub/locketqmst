begin;
create table if not exists public.luma_scheduled_posts (
  id uuid primary key default gen_random_uuid(), uid text not null,
  session_id text, request_id uuid not null, batch_id uuid not null,
  position integer not null check(position between 0 and 4), scheduled_at timestamptz not null,
  status text not null default 'pending' check(status in ('pending','publishing','published','failed','uncertain','cancelled')),
  image text, caption text not null, recipients jsonb not null,
  claim uuid, claimed_at timestamptz, published_id text, error text,
  created_at timestamptz not null default now(), unique(uid, request_id, position)
);
create index if not exists luma_scheduled_due on public.luma_scheduled_posts(scheduled_at) where status='pending';
alter table public.luma_scheduled_posts enable row level security;
revoke all on public.luma_scheduled_posts from public,anon,authenticated;
drop policy if exists luma_browser_deny on public.luma_scheduled_posts;
create policy luma_browser_deny on public.luma_scheduled_posts as restrictive for all to anon,authenticated using(false) with check(false);
create or replace function public.luma_schedule_view(j public.luma_scheduled_posts)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',j.id,'batchId',j.batch_id,'position',j.position,'scheduledAt',j.scheduled_at,'status',j.status,'publishedId',j.published_id,'error',j.error));
$$;
create or replace function public.luma_schedule_enqueue(p_uid text,p_session_id text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare batch uuid; image jsonb; n integer:=0; total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('schedule:'||p_uid,0));
  select batch_id into batch from public.luma_scheduled_posts where uid=p_uid and request_id=(p_payload->>'requestId')::uuid limit 1;
  if batch is null then
    total:=jsonb_array_length(p_payload->'images');
    if total<3 or total>5 or (p_payload->>'intervalMinutes')::integer not in (5,10) then raise exception 'Invalid schedule'; end if;
    if (select count(*) from public.luma_scheduled_posts where uid=p_uid and status in ('pending','publishing'))+total>20 then return jsonb_build_object('state','limit'); end if;
    if not exists(select 1 from public.luma_sessions where id=p_session_id and record->'auth'->>'localId'=p_uid and expires_at>now()) then raise exception 'Invalid session'; end if;
    batch:=gen_random_uuid();
    for image in select value from jsonb_array_elements(p_payload->'images') loop
      insert into public.luma_scheduled_posts(uid,session_id,request_id,batch_id,position,scheduled_at,image,caption,recipients)
      values(p_uid,p_session_id,(p_payload->>'requestId')::uuid,batch,n,to_timestamp((p_payload->>'startAt')::double precision/1000)+make_interval(mins=>n*(p_payload->>'intervalMinutes')::integer),image->>'image',image->>'caption',p_payload->'recipients');
      n:=n+1;
    end loop;
  end if;
  -- Retain final status for 30 days; pending images expire after 8 days.
  delete from public.luma_scheduled_posts where created_at<now()-interval '30 days' or (status='pending' and created_at<now()-interval '8 days');
  return jsonb_build_object('batchId',batch,'jobs',(select jsonb_agg(public.luma_schedule_view(j) order by position) from public.luma_scheduled_posts j where batch_id=batch));
end;
$$;
create or replace function public.luma_schedule_list(p_uid text)
returns jsonb language sql security definer set search_path='' as $$
select coalesce(jsonb_agg(public.luma_schedule_view(j) order by scheduled_at desc),'[]'::jsonb) from (select * from public.luma_scheduled_posts where uid=p_uid order by scheduled_at desc limit 100) j;
$$;
create or replace function public.luma_schedule_cancel(p_uid text,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.luma_scheduled_posts set status='cancelled',image=null,session_id=null where id=p_id and uid=p_uid and status='pending'; return found;
end;
$$;
create or replace function public.luma_schedule_claim()
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.luma_scheduled_posts; token uuid:=gen_random_uuid();
begin
 update public.luma_scheduled_posts set status='uncertain',image=null,session_id=null,error='Lượt đăng gián đoạn. Kiểm tra Locket trước khi xếp lại ảnh.' where status='publishing' and claimed_at<now()-interval '10 minutes';
 select * into j from public.luma_scheduled_posts where status='pending' and scheduled_at<=now() order by scheduled_at for update skip locked limit 1;
 if not found then return null; end if;
 update public.luma_scheduled_posts set status='publishing',claimed_at=now(),claim=token where id=j.id;
 return jsonb_build_object('id',j.id,'uid',j.uid,'sessionId',j.session_id,'image',j.image,'caption',j.caption,'recipients',j.recipients,'claim',token);
end;
$$;
create or replace function public.luma_schedule_complete(p_id uuid,p_claim uuid,p_outcome jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_outcome->>'status' not in ('published','failed','uncertain') then raise exception 'Invalid outcome'; end if;
 update public.luma_scheduled_posts set status=p_outcome->>'status',published_id=p_outcome->>'publishedId',error=p_outcome->>'error',image=null,session_id=null,claim=null where id=p_id and claim=p_claim and status='publishing';
 return found;
end;
$$;
revoke all on function public.luma_schedule_view(public.luma_scheduled_posts),public.luma_schedule_enqueue(text,text,jsonb),public.luma_schedule_list(text),public.luma_schedule_cancel(text,uuid),public.luma_schedule_claim(),public.luma_schedule_complete(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.luma_schedule_view(public.luma_scheduled_posts),public.luma_schedule_enqueue(text,text,jsonb),public.luma_schedule_list(text),public.luma_schedule_cancel(text,uuid),public.luma_schedule_claim(),public.luma_schedule_complete(uuid,uuid,jsonb) to service_role;
commit;
