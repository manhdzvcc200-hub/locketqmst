begin;

-- A bucket upload needs the consenting owner's authenticated Locket session.
-- Allow a pre-backfilled migration, but never silently discard legacy photos.
alter table public.community_moments
  add column if not exists storage_path text,
  add column if not exists encrypted_download_url text,
  add column if not exists preview_path text,
  add column if not exists preview_encrypted_download_url text,
  add column if not exists joined_path text,
  add column if not exists joined_encrypted_download_url text,
  add column if not exists owner_session_id text,
  add column if not exists partner_session_id text,
  add column if not exists cleanup_after timestamptz;
do $$
begin
  if exists(select 1 from public.community_moments m where m.storage_path is null or m.encrypted_download_url is null
    or (to_jsonb(m)->>'preview' is not null and m.preview_path is null)
    or (m.status='complete' and m.joined_path is null)) then
    raise exception 'Upload legacy community images and previews to Firebase Storage before retrying. No rows or media were changed.';
  end if;
end;
$$;
alter table public.community_moments
  drop column if exists image,
  drop column if exists preview,
  alter column storage_path set not null,
  alter column encrypted_download_url set not null,
  drop constraint if exists community_moments_media_metadata_check;
alter table public.community_moments add constraint community_moments_media_metadata_check check (
  storage_path ~ ('^users/'||owner_uid||'/moments/thumbnails/[0-9a-f]{20}\.jpg$')
  and encrypted_download_url ~ '^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]+$' and length(encrypted_download_url)<=2090
  and (preview_path is null) = (preview_encrypted_download_url is null)
  and (preview_path is null or (mode='secret' and preview_path<>storage_path
    and preview_path ~ ('^users/'||owner_uid||'/moments/thumbnails/[0-9a-f]{20}\.jpg$')
    and preview_encrypted_download_url ~ '^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]+$' and length(preview_encrypted_download_url)<=2090))
  and (status='complete') = (joined_path is not null)
  and (joined_path is null) = (joined_encrypted_download_url is null)
  and (joined_path is null or (partner_uid is not null and partner_uid=any(recipients)
    and joined_path ~ ('^users/'||partner_uid||'/moments/thumbnails/[0-9a-f]{20}\.jpg$')
    and joined_encrypted_download_url ~ '^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]+$' and length(joined_encrypted_download_url)<=2090))
  and (owner_session_id is null or owner_session_id ~ '^[a-f0-9]{64}$')
  and (partner_session_id is null or partner_session_id ~ '^[a-f0-9]{64}$')
);

-- Reserve uploaded assets until the transaction that creates or joins a moment
-- commits. Lost responses and failed compensating deletes leave retryable work.
create table if not exists public.community_pending_media (
  id uuid primary key default gen_random_uuid(),
  owner_uid text not null check (owner_uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  owner_session_id text not null check (owner_session_id ~ '^[a-f0-9]{64}$'),
  storage_path text not null unique check (storage_path ~ ('^users/'||owner_uid||'/moments/thumbnails/[0-9a-f]{20}\.jpg$')),
  encrypted_download_url text not null check (encrypted_download_url ~ '^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]+$'
    and length(encrypted_download_url)<=2090),
  expires_at timestamptz not null default clock_timestamp()+interval '15 minutes',
  cleanup_after timestamptz
);
create index if not exists community_pending_expiry on public.community_pending_media(expires_at);
alter table public.community_pending_media enable row level security;
revoke all on public.community_pending_media from public,anon,authenticated;
drop policy if exists luma_browser_deny on public.community_pending_media;
create policy luma_browser_deny on public.community_pending_media as restrictive for all to anon,authenticated using(false) with check(false);
grant select,insert,update,delete on public.community_pending_media to service_role;

create or replace function public.luma_community_view(p public.community_moments,p_uid text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id',(p).id,'userId',(p).owner_uid,'userName',(p).owner_name,'caption',(p).caption,'createdAt',(p).created_at,'mode',(p).mode,
    'locked',(p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid),
    'image',null,
    'imageRef',case when (p).mode<>'secret' or (p).owner_uid=p_uid or (p).unlocks ? p_uid then
      case when (p).status='complete' and (p).joined_path is not null then jsonb_build_object('storagePath',(p).joined_path,'encryptedDownloadUrl',(p).joined_encrypted_download_url)
      when (p).storage_path is not null then jsonb_build_object('storagePath',(p).storage_path,'encryptedDownloadUrl',(p).encrypted_download_url) else null end
      else null end,
    'preview',null,
    'previewRef',case when (p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid) and (p).preview_path is not null
      then jsonb_build_object('storagePath',(p).preview_path,'encryptedDownloadUrl',(p).preview_encrypted_download_url) else null end,
    'partnerId',(p).partner_uid,'partnerName',(p).partner_name,'status',(p).status,
    'canJoin',(p).mode='coop' and (p).status='waiting' and (p).owner_uid<>p_uid,
    'canReveal',(p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid)
  ) || case when (p).owner_uid=p_uid then jsonb_build_object('interactionCount',(select count(*) from jsonb_object_keys((p).unlocks)),'interactions',
    coalesce((select jsonb_agg(recent.value || jsonb_build_object('userId',recent.key)) from (select key,value from jsonb_each((p).unlocks) order by value->>'createdAt' desc,key limit 50) recent),'[]'::jsonb)) else '{}'::jsonb end
  where ((p).owner_uid=p_uid or p_uid=any((p).recipients)) and (p).created_at>=statement_timestamp()-interval '30 days';
$$;
revoke all on function public.luma_community_view(public.community_moments,text) from public,anon,authenticated;
grant execute on function public.luma_community_view(public.community_moments,text) to service_role;

create or replace function public.luma_engagement(p_action text,p_uid text,p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  m public.community_moments%rowtype;
  cursor_row public.community_moments%rowtype;
  at_time timestamptz := clock_timestamp();
  today date := (clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  month_value text;
  date_value date;
  allowance integer;
  used integer;
  count_value integer;
  recent_value integer;
  moments_value jsonb;
  protected_value jsonb;
  next_value uuid;
  more_value boolean;
  interaction jsonb;
  ids text[];
  image_ref jsonb;
  preview_ref jsonb;
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
  if p_uid is null or p_uid !~ '^[A-Za-z0-9_-]{1,128}$' or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1200000 then
    return jsonb_build_object('error','INVALID_INPUT');
  end if;
  if p_action in ('shield','protect') then
    month_value := p_payload->>'month';
    if month_value is null or month_value<>to_char(today,'YYYY-MM') or coalesce(p_payload->>'allowance','') !~ '^[012]$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    allowance := (p_payload->>'allowance')::integer;
    perform pg_advisory_xact_lock(hashtextextended('luma-shield:'||p_uid,0));
    if p_action='protect' then
      if allowance=0 or coalesce(p_payload->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
      begin date_value := (p_payload->>'date')::date; exception when others then return jsonb_build_object('error','INVALID_INPUT'); end;
      if date_value<>today-1 then return jsonb_build_object('error','INVALID_INPUT'); end if;
      if not exists(select 1 from public.streak_shield_uses where uid=p_uid and protected_day=date_value) then
        select count(*) into used from public.streak_shield_uses where uid=p_uid and consumed_month=month_value;
        if used>=allowance then return jsonb_build_object('error','SHIELD_EMPTY'); end if;
        insert into public.streak_shield_uses(uid,protected_day,consumed_month) values(p_uid,date_value,month_value);
      end if;
    end if;
    select count(*) into used from public.streak_shield_uses where uid=p_uid and consumed_month=month_value;
    select coalesce(jsonb_agg(protected_day order by protected_day),'[]'::jsonb) into protected_value from public.streak_shield_uses where uid=p_uid;
    return jsonb_build_object('month',month_value,'allowance',allowance,'used',used,'remaining',greatest(0,allowance-used),'protectedDays',protected_value,'scope','website')
      || case when p_action='protect' then jsonb_build_object('protectedDay',date_value) else '{}'::jsonb end;
  end if;
  if p_payload ?| array['image','preview'] then return jsonb_build_object('error','INVALID_INPUT'); end if;
  if p_action='discard' then
    delete from public.community_pending_media where owner_uid=p_uid and storage_path=p_payload->>'storagePath';
    return 'true'::jsonb;
  end if;
  if p_action in ('create','stage','join') then
    image_ref := p_payload->'imageRef';
    if jsonb_typeof(image_ref) is distinct from 'object'
      or coalesce(image_ref->>'storagePath','') !~ ('^users/'||p_uid||'/moments/thumbnails/[0-9a-f]{20}\.jpg$')
      or coalesce(image_ref->>'encryptedDownloadUrl','') !~ '^v1\.[a-zA-Z0-9_-]{16}\.[a-zA-Z0-9_-]{22}\.[a-zA-Z0-9_-]+$'
      or length(image_ref->>'encryptedDownloadUrl')>2090 or (image_ref-'storagePath'-'encryptedDownloadUrl')<>'{}'::jsonb then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
  end if;
  if p_action='stage' then
    if coalesce(p_payload->>'sessionId','') !~ '^[a-f0-9]{64}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    insert into public.community_pending_media(owner_uid,owner_session_id,storage_path,encrypted_download_url)
      values(p_uid,p_payload->>'sessionId',image_ref->>'storagePath',image_ref->>'encryptedDownloadUrl');
    return 'true'::jsonb;
  end if;
  if p_action='create' then
    preview_ref := p_payload->'previewRef';
    if coalesce(p_payload->>'requestId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      or coalesce(p_payload->>'mode','') not in ('secret','coop') or jsonb_typeof(p_payload->'caption') is distinct from 'string' or length(p_payload->>'caption')>200
      or jsonb_typeof(p_payload->'userName') is distinct from 'string' or length(p_payload->>'userName')>200
      or jsonb_typeof(p_payload->'recipients') is distinct from 'array' or jsonb_array_length(p_payload->'recipients') not between 1 and 1000
      or coalesce(p_payload->>'ownerSessionId','') !~ '^[a-f0-9]{64}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if exists(select 1 from jsonb_array_elements(p_payload->'recipients') x where jsonb_typeof(x)<>'string' or (x#>>'{}') !~ '^[A-Za-z0-9_-]{1,128}$' or (x#>>'{}')=p_uid) then return jsonb_build_object('error','INVALID_INPUT'); end if;
    select array_agg(distinct value) into ids from jsonb_array_elements_text(p_payload->'recipients');
    if cardinality(ids)<>jsonb_array_length(p_payload->'recipients') or (p_payload->>'mode'='coop' and cardinality(ids)<>1) then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if preview_ref is not null and (p_payload->>'mode'<>'secret' or jsonb_typeof(preview_ref) is distinct from 'object'
      or (preview_ref->>'storagePath')=(image_ref->>'storagePath') or (preview_ref-'storagePath'-'encryptedDownloadUrl')<>'{}'::jsonb)
      then return jsonb_build_object('error','INVALID_INPUT'); end if;
    perform pg_advisory_xact_lock(hashtextextended('luma-community:'||p_uid,0));
    select * into m from public.community_moments where owner_uid=p_uid and request_id=(p_payload->>'requestId')::uuid;
    if found then
      if m.created_at<at_time-interval '30 days' then return jsonb_build_object('error','ENGAGEMENT_NOT_FOUND'); end if;
      return public.luma_community_view(m,p_uid);
    end if;
    select count(*),count(*) filter(where created_at>at_time-interval '1 day') into count_value,recent_value from public.community_moments where owner_uid=p_uid and created_at>=at_time-interval '30 days';
    if count_value>=20 or recent_value>=10 then return jsonb_build_object('error','ENGAGEMENT_LIMIT'); end if;
    perform 1 from public.community_pending_media where owner_uid=p_uid and owner_session_id=p_payload->>'ownerSessionId'
      and storage_path=image_ref->>'storagePath' and encrypted_download_url=image_ref->>'encryptedDownloadUrl' and expires_at>at_time for update;
    if not found then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if preview_ref is not null then
      perform 1 from public.community_pending_media where owner_uid=p_uid and owner_session_id=p_payload->>'ownerSessionId'
        and storage_path=preview_ref->>'storagePath' and encrypted_download_url=preview_ref->>'encryptedDownloadUrl' and expires_at>at_time for update;
      if not found then return jsonb_build_object('error','INVALID_INPUT'); end if;
    end if;
    delete from public.community_pending_media where owner_uid=p_uid and storage_path in (image_ref->>'storagePath',preview_ref->>'storagePath');
    insert into public.community_moments(owner_uid,owner_name,mode,caption,storage_path,encrypted_download_url,preview_path,preview_encrypted_download_url,owner_session_id,recipients,request_id,status)
      values(p_uid,p_payload->>'userName',p_payload->>'mode',p_payload->>'caption',image_ref->>'storagePath',image_ref->>'encryptedDownloadUrl',preview_ref->>'storagePath',preview_ref->>'encryptedDownloadUrl',
        p_payload->>'ownerSessionId',ids,(p_payload->>'requestId')::uuid,case when p_payload->>'mode'='coop' then 'waiting' else 'published' end) returning * into m;
    return public.luma_community_view(m,p_uid);
  end if;
  if p_action='feed' then
    if jsonb_typeof(p_payload->'friendIds') is distinct from 'array' or jsonb_array_length(p_payload->'friendIds')>20000 then return jsonb_build_object('error','INVALID_INPUT'); end if;
    select coalesce(array_agg(value),'{}'::text[]) into ids from jsonb_array_elements_text(p_payload->'friendIds');
    if coalesce(p_payload->>'cursor','')<>'' then
      if (p_payload->>'cursor') !~* '^[a-f0-9-]{36}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
      begin select * into cursor_row from public.community_moments where id=(p_payload->>'cursor')::uuid and created_at>=at_time-interval '30 days' and (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)));
      exception when invalid_text_representation then return jsonb_build_object('error','INVALID_INPUT'); end;
      if not found then return jsonb_build_object('error','INVALID_INPUT'); end if;
    end if;
    select coalesce(jsonb_agg(page.value order by page.created_at desc,page.id desc),'[]'::jsonb) into moments_value
      from (select public.luma_community_view(cm,p_uid) as value,cm.created_at,cm.id from public.community_moments cm where created_at>=at_time-interval '30 days' and (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
        and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) order by created_at desc,id desc limit 3) page;
    select id into next_value from public.community_moments where created_at>=at_time-interval '30 days' and (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
      and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) order by created_at desc,id desc offset 2 limit 1;
    select exists(select 1 from public.community_moments where created_at>=at_time-interval '30 days' and (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
      and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) offset 3) into more_value;
    return jsonb_build_object('moments',moments_value,'hasMore',more_value,'nextCursor',case when more_value then next_value else null end);
  end if;
  if p_action not in ('get','reveal','join') or coalesce(p_payload->>'id','') !~* '^[a-f0-9-]{36}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
  begin select * into m from public.community_moments where id=(p_payload->>'id')::uuid and created_at>=at_time-interval '30 days' and (owner_uid=p_uid or p_uid=any(recipients)) for update;
  exception when invalid_text_representation then return jsonb_build_object('error','INVALID_INPUT'); end;
  if not found then return jsonb_build_object('error','ENGAGEMENT_NOT_FOUND'); end if;
  if p_action='reveal' then
    if m.mode<>'secret' or m.owner_uid=p_uid then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if p_payload ? 'emoji' and not(p_payload ? 'message') and (p_payload->>'emoji') in ('❤️','❤','😍','😂','🔥','🥰','😮','👏','💛') then
      interaction := jsonb_build_object('emoji',p_payload->>'emoji','createdAt',at_time);
    elsif p_payload ? 'message' and not(p_payload ? 'emoji') and jsonb_typeof(p_payload->'message')='string' and length(btrim(p_payload->>'message')) between 1 and 200 then
      interaction := jsonb_build_object('message',btrim(p_payload->>'message'),'createdAt',at_time);
    else return jsonb_build_object('error','INVALID_INPUT'); end if;
    if not(m.unlocks ? p_uid) then update public.community_moments set unlocks=unlocks||jsonb_build_object(p_uid,interaction) where id=m.id returning * into m; end if;
  elsif p_action='join' then
    if m.mode<>'coop' or m.owner_uid=p_uid or coalesce(p_payload->>'requestId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      or coalesce(p_payload->>'partnerSessionId','') !~ '^[a-f0-9]{64}$'
      or jsonb_typeof(p_payload->'partnerName') is distinct from 'string' or length(p_payload->>'partnerName')>200 then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if m.status='complete' then
      if m.partner_uid<>p_uid or m.join_request_id<>(p_payload->>'requestId')::uuid then return jsonb_build_object('error','ENGAGEMENT_CONFLICT'); end if;
    else
      delete from public.community_pending_media where owner_uid=p_uid and owner_session_id=p_payload->>'partnerSessionId'
        and storage_path=image_ref->>'storagePath' and encrypted_download_url=image_ref->>'encryptedDownloadUrl' and expires_at>at_time;
      if not found then return jsonb_build_object('error','INVALID_INPUT'); end if;
      update public.community_moments set joined_path=image_ref->>'storagePath',joined_encrypted_download_url=image_ref->>'encryptedDownloadUrl',
        partner_session_id=p_payload->>'partnerSessionId',status='complete',partner_uid=p_uid,partner_name=p_payload->>'partnerName',join_request_id=(p_payload->>'requestId')::uuid where id=m.id returning * into m;
    end if;
  end if;
  return public.luma_community_view(m,p_uid);
end;
$$;
revoke all on function public.luma_engagement(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.luma_engagement(text,text,jsonb) to service_role;

create or replace function public.luma_engagement_cleanup_candidates(p_limit integer default 100)
returns table(id uuid,owner_uid text,storage_path text,encrypted_download_url text,preview_path text,preview_encrypted_download_url text,
  joined_path text,joined_encrypted_download_url text,owner_session_id text,partner_session_id text,partner_uid text,expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare at_time timestamptz := clock_timestamp();
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
  if p_limit is null or p_limit<1 or p_limit>1000 then raise exception 'Invalid cleanup batch size'; end if;
  -- Lease only rows returned to this worker. Rotate retried failures behind new work.
  return query with candidates as materialized (
    select * from (
      select m.id, m.cleanup_after, m.created_at+interval '30 days' as deadline, false as pending
      from public.community_moments m where m.created_at<at_time-interval '30 days' and (m.cleanup_after is null or m.cleanup_after<=at_time)
      union all
      select q.id, q.cleanup_after, q.expires_at, true from public.community_pending_media q
      where q.expires_at<=at_time and (q.cleanup_after is null or q.cleanup_after<=at_time)
    ) a order by coalesce(a.cleanup_after,a.deadline),a.id limit p_limit
  ), expired as (
    update public.community_moments m set cleanup_after=at_time+interval '15 minutes'
      from candidates c where not c.pending and m.id=c.id and (m.cleanup_after is null or m.cleanup_after<=at_time)
      returning m.*
  ), orphaned as (
    update public.community_pending_media q set cleanup_after=at_time+interval '15 minutes'
      from candidates c where c.pending and q.id=c.id and (q.cleanup_after is null or q.cleanup_after<=at_time)
      returning q.*
  )
  select e.id,e.owner_uid,e.storage_path,e.encrypted_download_url,e.preview_path,e.preview_encrypted_download_url,
    e.joined_path,e.joined_encrypted_download_url,e.owner_session_id,e.partner_session_id,e.partner_uid,e.created_at+interval '30 days'
    from expired e
  union all
  select o.id,o.owner_uid,o.storage_path,o.encrypted_download_url,null,null,null,null,o.owner_session_id,null,null,o.expires_at from orphaned o;
end;
$$;
revoke all on function public.luma_engagement_cleanup_candidates(integer) from public,anon,authenticated;
grant execute on function public.luma_engagement_cleanup_candidates(integer) to service_role;

create or replace function public.luma_engagement_cleanup_finalize(p_id uuid,p_deleted_paths text[])
returns boolean language plpgsql security definer set search_path = '' as $$
declare m public.community_moments%rowtype; expected text[]; provided text[];
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
  select * into m from public.community_moments where id=p_id for update;
  if not found then
    delete from public.community_pending_media where id=p_id and expires_at<=clock_timestamp() and array[storage_path]=p_deleted_paths;
    return found;
  end if;
  if m.created_at>=clock_timestamp()-interval '30 days' then return false; end if;
  select coalesce(array_agg(path order by path),'{}'::text[]) into expected from unnest(array[m.storage_path,m.preview_path,m.joined_path]) path where path is not null;
  select coalesce(array_agg(distinct path order by path),'{}'::text[]) into provided from unnest(coalesce(p_deleted_paths,'{}'::text[])) path where path is not null;
  if expected is distinct from provided then return false; end if;
  delete from public.community_moments where id=p_id;
  return true;
end;
$$;
revoke all on function public.luma_engagement_cleanup_finalize(uuid,text[]) from public,anon,authenticated;
grant execute on function public.luma_engagement_cleanup_finalize(uuid,text[]) to service_role;

commit;
