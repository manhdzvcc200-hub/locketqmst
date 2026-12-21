begin;

-- These images are website-only. Never upload secret originals to the native
-- Locket feed: its clients cannot enforce this website's reveal permissions.
create table if not exists public.community_moments (
  id uuid primary key default gen_random_uuid(),
  owner_uid text not null check (owner_uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  owner_name text not null check (length(owner_name) <= 200),
  mode text not null check (mode in ('secret','coop')),
  caption text not null check (length(caption) <= 200),
  image text not null check (length(image) between 24 and 1066690),
  recipients text[] not null check (cardinality(recipients) between 1 and 1000),
  request_id uuid not null,
  status text not null check (status in ('waiting','published','complete')),
  partner_uid text,
  partner_name text not null default '',
  join_request_id uuid,
  unlocks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp(),
  unique(owner_uid,request_id),
  check ((mode = 'secret' and status = 'published') or (mode = 'coop' and cardinality(recipients) = 1 and status in ('waiting','complete')))
);
-- A separate tiny raster hint can be shown before reveal; originals stay private.
alter table public.community_moments add column if not exists preview text check (preview is null or length(preview)<=5487);
create index if not exists community_moments_owner_time on public.community_moments(owner_uid,created_at desc,id desc);
create index if not exists community_moments_created_at on public.community_moments(created_at);
create index if not exists community_moments_recipients on public.community_moments using gin(recipients);
create table if not exists public.streak_shield_uses (
  uid text not null check (uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  protected_day date not null,
  consumed_month text not null check (consumed_month ~ '^[0-9]{4}-[0-9]{2}$'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(uid,protected_day)
);
create index if not exists streak_shield_month on public.streak_shield_uses(uid,consumed_month);

-- No browser or Supabase-authenticated client can read originals or write grants.
alter table public.community_moments enable row level security;
alter table public.streak_shield_uses enable row level security;
revoke all on public.community_moments,public.streak_shield_uses from public,anon,authenticated;
drop policy if exists luma_browser_deny on public.community_moments;
create policy luma_browser_deny on public.community_moments as restrictive for all to anon,authenticated using(false) with check(false);
drop policy if exists luma_browser_deny on public.streak_shield_uses;
create policy luma_browser_deny on public.streak_shield_uses as restrictive for all to anon,authenticated using(false) with check(false);
grant select,insert,update,delete on public.community_moments,public.streak_shield_uses to service_role;

create or replace function public.luma_community_view(p public.community_moments,p_uid text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id',(p).id,'userId',(p).owner_uid,'userName',(p).owner_name,'caption',(p).caption,'createdAt',(p).created_at,'mode',(p).mode,
    'locked',(p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid),
    'image',case when (p).mode<>'secret' or (p).owner_uid=p_uid or (p).unlocks ? p_uid then (p).image else null end,
    'preview',case when (p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid) then (p).preview else null end,'partnerId',(p).partner_uid,'partnerName',(p).partner_name,'status',(p).status,
    'canJoin',(p).mode='coop' and (p).status='waiting' and (p).owner_uid<>p_uid,
    'canReveal',(p).mode='secret' and (p).owner_uid<>p_uid and not((p).unlocks ? p_uid)
  ) || case when (p).owner_uid=p_uid then jsonb_build_object('interactionCount',(select count(*) from jsonb_object_keys((p).unlocks)),'interactions',
    coalesce((select jsonb_agg(recent.value || jsonb_build_object('userId',recent.key)) from (select key,value from jsonb_each((p).unlocks) order by value->>'createdAt' desc,key limit 50) recent),'[]'::jsonb)) else '{}'::jsonb end;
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
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege using message='Service role required'; end if;
  if p_uid is null or p_uid !~ '^[A-Za-z0-9_-]{1,128}$' or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>1200000 then
    return jsonb_build_object('error','INVALID_INPUT');
  end if;
  delete from public.community_moments where created_at < at_time - interval '30 days';
  if p_action in ('shield','protect') then
    month_value := p_payload->>'month';
    if month_value is null or month_value<>to_char(today,'YYYY-MM') or coalesce(p_payload->>'allowance','') !~ '^[012]$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    allowance := (p_payload->>'allowance')::integer;
    -- One lock serializes two sessions and two cold instances for the same UID.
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
  if p_action='create' then
    if coalesce(p_payload->>'requestId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      or coalesce(p_payload->>'mode','') not in ('secret','coop') or jsonb_typeof(p_payload->'caption') is distinct from 'string' or length(p_payload->>'caption')>200
      or jsonb_typeof(p_payload->'userName') is distinct from 'string' or length(p_payload->>'userName')>200
      or jsonb_typeof(p_payload->'recipients') is distinct from 'array' or jsonb_array_length(p_payload->'recipients') not between 1 and 1000
      or coalesce(p_payload->>'image','') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$' or length(p_payload->>'image')>1066690 then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if exists(select 1 from jsonb_array_elements(p_payload->'recipients') x where jsonb_typeof(x)<>'string' or (x#>>'{}') !~ '^[A-Za-z0-9_-]{1,128}$' or (x#>>'{}')=p_uid) then return jsonb_build_object('error','INVALID_INPUT'); end if;
    select array_agg(distinct value) into ids from jsonb_array_elements_text(p_payload->'recipients');
    if cardinality(ids)<>jsonb_array_length(p_payload->'recipients') or (p_payload->>'mode'='coop' and cardinality(ids)<>1) then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if p_payload ? 'preview' and (p_payload->>'mode'<>'secret' or jsonb_typeof(p_payload->'preview') is distinct from 'string' or length(p_payload->>'preview')>5487
      or coalesce(p_payload->>'preview','') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$') then return jsonb_build_object('error','INVALID_INPUT'); end if;
    perform pg_advisory_xact_lock(hashtextextended('luma-community:'||p_uid,0));
    select * into m from public.community_moments where owner_uid=p_uid and request_id=(p_payload->>'requestId')::uuid;
    if found then return public.luma_community_view(m,p_uid); end if;
    select count(*),count(*) filter(where created_at>at_time-interval '1 day') into count_value,recent_value from public.community_moments where owner_uid=p_uid;
    if count_value>=20 or recent_value>=10 then return jsonb_build_object('error','ENGAGEMENT_LIMIT'); end if;
    insert into public.community_moments(owner_uid,owner_name,mode,caption,image,preview,recipients,request_id,status)
      values(p_uid,p_payload->>'userName',p_payload->>'mode',p_payload->>'caption',p_payload->>'image',p_payload->>'preview',ids,(p_payload->>'requestId')::uuid,
        case when p_payload->>'mode'='coop' then 'waiting' else 'published' end) returning * into m;
    return public.luma_community_view(m,p_uid);
  end if;
  if p_action='feed' then
    if jsonb_typeof(p_payload->'friendIds') is distinct from 'array' or jsonb_array_length(p_payload->'friendIds')>20000 then return jsonb_build_object('error','INVALID_INPUT'); end if;
    select coalesce(array_agg(value),'{}'::text[]) into ids from jsonb_array_elements_text(p_payload->'friendIds');
    if coalesce(p_payload->>'cursor','')<>'' then
      if (p_payload->>'cursor') !~* '^[a-f0-9-]{36}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
      begin select * into cursor_row from public.community_moments where id=(p_payload->>'cursor')::uuid and (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)));
      exception when invalid_text_representation then return jsonb_build_object('error','INVALID_INPUT'); end;
      if not found then return jsonb_build_object('error','INVALID_INPUT'); end if;
    end if;
    select coalesce(jsonb_agg(page.value order by page.created_at desc,page.id desc),'[]'::jsonb) into moments_value
      from (select public.luma_community_view(cm,p_uid) as value,cm.created_at,cm.id from public.community_moments cm where (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
        and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) order by created_at desc,id desc limit 3) page;
    select id into next_value from public.community_moments where (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
      and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) order by created_at desc,id desc offset 2 limit 1;
    select exists(select 1 from public.community_moments where (owner_uid=p_uid or (p_uid=any(recipients) and owner_uid=any(ids)))
      and (cursor_row.id is null or (created_at,id)<(cursor_row.created_at,cursor_row.id)) offset 3) into more_value;
    return jsonb_build_object('moments',moments_value,'hasMore',more_value,'nextCursor',case when more_value then next_value else null end);
  end if;
  if p_action not in ('get','reveal','join') or coalesce(p_payload->>'id','') !~* '^[a-f0-9-]{36}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
  begin select * into m from public.community_moments where id=(p_payload->>'id')::uuid and (owner_uid=p_uid or p_uid=any(recipients)) for update;
  exception when invalid_text_representation then return jsonb_build_object('error','INVALID_INPUT'); end;
  if not found then return jsonb_build_object('error','ENGAGEMENT_NOT_FOUND'); end if;
  if p_action='reveal' then
    if m.mode<>'secret' or m.owner_uid=p_uid then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if p_payload ? 'emoji' and not(p_payload ? 'message') and (p_payload->>'emoji') in ('❤️','❤','😍','😂','🔥','🥰','😮','👏','💛') then
      interaction := jsonb_build_object('emoji',p_payload->>'emoji','createdAt',at_time);
    elsif p_payload ? 'message' and not(p_payload ? 'emoji') and jsonb_typeof(p_payload->'message')='string' and length(btrim(p_payload->>'message')) between 1 and 200 then
      interaction := jsonb_build_object('message',btrim(p_payload->>'message'),'createdAt',at_time);
    else return jsonb_build_object('error','INVALID_INPUT'); end if;
    if not(m.unlocks ? p_uid) then
      update public.community_moments set unlocks=unlocks||jsonb_build_object(p_uid,interaction) where id=m.id returning * into m;
    end if;
  elsif p_action='join' then
    if m.mode<>'coop' or m.owner_uid=p_uid or coalesce(p_payload->>'requestId','') !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
      or coalesce(p_payload->>'image','') !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$' or length(p_payload->>'image')>1066690
      or jsonb_typeof(p_payload->'partnerName') is distinct from 'string' or length(p_payload->>'partnerName')>200 then return jsonb_build_object('error','INVALID_INPUT'); end if;
    if m.status='complete' then
      if m.partner_uid<>p_uid or m.join_request_id<>(p_payload->>'requestId')::uuid then return jsonb_build_object('error','ENGAGEMENT_CONFLICT'); end if;
    else
      update public.community_moments set image=p_payload->>'image',status='complete',partner_uid=p_uid,partner_name=p_payload->>'partnerName',join_request_id=(p_payload->>'requestId')::uuid where id=m.id returning * into m;
    end if;
  end if;
  return public.luma_community_view(m,p_uid);
end;
$$;
revoke all on function public.luma_engagement(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.luma_engagement(text,text,jsonb) to service_role;

commit;
