-- LocketQMST admin: run after the existing sessions/profile_preferences/admin_state
-- migrations. All identities are Locket UIDs verified by the Node server session.
-- Never grant the browser direct writes or expose SUPABASE_SERVICE_ROLE_KEY.
begin;

create table if not exists public.profiles (
  uid text primary key check (uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  display_name text not null default '' check (length(display_name) <= 200),
  username text not null default '' check (length(username) <= 200),
  avatar text not null default '' check (length(avatar) <= 2048),
  is_gold boolean not null default false,
  tier text not null default 'free' check (tier in ('free','gold','diamond')),
  gold_expires_at timestamptz,
  tier_expires_at timestamptz,
  is_blocked boolean not null default false,
  successful_uploads bigint not null default 0 check (successful_uploads >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (is_gold or gold_expires_at is null)
);

-- This feature migration is safe to rerun while the feature is being installed.
alter table public.profiles add column if not exists tier text not null default 'free' check (tier in ('free','gold','diamond'));
-- Canonical expiry retains the old Gold name as a compatibility mirror.
alter table public.profiles add column if not exists tier_expires_at timestamptz;
update public.profiles set tier_expires_at = gold_expires_at where tier_expires_at is null and gold_expires_at is not null;
-- Legacy Gold data is backfilled once; reruns cannot resurrect revoked Free grants.
do $$ begin
  if not exists(select 1 from pg_constraint where conrelid='public.profiles'::regclass and conname='profiles_tier_membership_valid') then
    update public.profiles set tier='gold' where is_gold and tier='free';
    alter table public.profiles add constraint profiles_tier_membership_valid check(tier in ('free','gold','diamond'));
  end if;
end $$;
create or replace function public.luma_sync_tier_expiry() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' then
    new.tier_expires_at := coalesce(new.tier_expires_at,new.gold_expires_at);
  elsif new.tier_expires_at is not distinct from old.tier_expires_at and new.gold_expires_at is distinct from old.gold_expires_at then
    new.tier_expires_at := new.gold_expires_at;
  end if;
  if new.tier='free' or not new.is_gold then new.tier_expires_at := null; end if;
  new.gold_expires_at := new.tier_expires_at;
  return new;
end $$;
revoke all on function public.luma_sync_tier_expiry() from public,anon,authenticated;
drop trigger if exists luma_sync_tier_expiry on public.profiles;
create trigger luma_sync_tier_expiry before insert or update on public.profiles for each row execute function public.luma_sync_tier_expiry();

create table if not exists public.tier_change_history (
  id uuid primary key default gen_random_uuid(),
  uid text not null references public.profiles(uid),
  actor_uid text not null check (actor_uid ~ '^[A-Za-z0-9_-]{1,128}$'),
  previous_tier text not null check (previous_tier in ('free','gold','diamond')),
  tier text not null check (tier in ('free','gold','diamond')),
  expires_at timestamptz,
  note text not null default '' check (length(note) <= 500 and note !~ '[[:cntrl:]]'),
  created_at timestamptz not null default now()
);

create table if not exists public.gift_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^QMST-(GOLD|DIAMOND)-[A-Z0-9]{8,32}$'),
  tier text not null default 'gold' check(tier in ('gold','diamond')),
  max_uses integer not null check (max_uses between 1 and 100000),
  used_count integer not null default 0 check (used_count >= 0 and used_count <= max_uses),
  plan text not null check (plan in ('30d', '1y', 'lifetime')),
  enabled boolean not null default true,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.gift_codes add column if not exists tier text not null default 'gold' check(tier in ('gold','diamond'));
alter table public.gift_codes drop constraint if exists gift_codes_code_check;
alter table public.gift_codes add constraint gift_codes_code_check check(code ~ '^QMST-(GOLD|DIAMOND)-[A-Z0-9]{8,32}$');

create table if not exists public.system_settings (
  key text primary key check (key = 'banner'),
  enabled boolean not null default false,
  message text not null default '' check (length(message) <= 300),
  updated_at timestamptz not null default now(),
  check (not enabled or length(btrim(message)) > 0)
);
insert into public.system_settings (key) values ('banner') on conflict (key) do nothing;

-- The unique pair and gift-code row lock prevent replays and concurrent overuse.
create table if not exists public.gift_code_redemptions (
  gift_code_id uuid not null references public.gift_codes(id),
  uid text not null references public.profiles(uid),
  redeemed_at timestamptz not null default now(),
  primary key (gift_code_id, uid)
);

create table if not exists public.successful_upload_events (
  event_id text primary key check (length(event_id) between 1 and 200),
  uid text not null references public.profiles(uid),
  created_at timestamptz not null default now()
);

create table if not exists public.gold_redemption_attempts (
  uid text primary key references public.profiles(uid),
  window_started_at timestamptz not null,
  attempt_count integer not null check (attempt_count between 1 and 11)
);

-- A previously self-selected display badge is not proof of a Gold entitlement.
-- Keep the legacy column for the separate security-hardening migration and its
-- CHECK/RPC, but profiles is the sole source of entitlement truth.
alter table public.user_profiles add column if not exists is_gold boolean not null default false;
insert into public.profiles (uid, username, display_name, is_gold, tier)
select user_id, coalesce(left(username, 200), ''), coalesce(left(display_name, 200), ''), is_gold, case when is_gold then 'gold' else 'free' end
  from public.user_profiles where user_id ~ '^[A-Za-z0-9_-]{1,128}$'
on conflict (uid) do nothing;
with entitlement as (
  select u.user_id,coalesce(p.is_gold and not p.is_blocked and
    (p.tier_expires_at is null or p.tier_expires_at > now()),false) as active
  from public.user_profiles u left join public.profiles p on p.uid = u.user_id
)
update public.user_profiles u set is_gold = e.active,
  show_gold_badge = coalesce(u.show_gold_badge,false) and e.active
  from entitlement e where u.user_id = e.user_id;

-- Table-level REVOKE does not clear historical column grants. Clear both, then
-- add restrictive policies so even a later accidental grant cannot reopen data.
do $$
declare t text; cols text;
begin
  foreach t in array array['profiles','gift_codes','system_settings','gift_code_redemptions','successful_upload_events','gold_redemption_attempts','tier_change_history','user_profiles'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    select string_agg(quote_ident(attname), ', ') into cols from pg_attribute
      where attrelid = ('public.' || t)::regclass and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on public.%I from public, anon, authenticated', cols, t);
    execute format('drop policy if exists luma_browser_deny on public.%I', t);
    execute format('create policy luma_browser_deny on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end;
$$;

-- Keep display preferences unable to grant or resurrect an entitlement. Readers
-- must also use badge_profiles below because Gold can expire without a write.
create or replace function public.luma_guard_gold_badge()
returns trigger language plpgsql security definer set search_path = '' as $$
declare active boolean;
begin
  select exists (
    select 1 from public.profiles p where p.uid = new.user_id and p.is_gold
      and not p.is_blocked and (p.tier_expires_at is null or p.tier_expires_at > clock_timestamp())
  ) into active;
  new.is_gold := active;
  if new.show_gold_badge is true and not active then
    raise check_violation using message = 'GOLD_REQUIRED';
  end if;
  return new;
end;
$$;
revoke all on function public.luma_guard_gold_badge() from public, anon, authenticated;
drop trigger if exists luma_guard_gold_badge on public.user_profiles;
create trigger luma_guard_gold_badge before insert or update on public.user_profiles
  for each row execute function public.luma_guard_gold_badge();

-- A single service-only RPC keeps each mutation and its side effects in one
-- transaction. The API checks the requesting Locket UID before calling it.
create or replace function public.luma_admin_control(p_action text, p_payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles%rowtype;
  g public.gift_codes%rowtype;
  result jsonb;
  items jsonb;
  uid_value text;
  plan_value text;
  duration_value interval;
  page_value integer;
  size_value integer;
  query_value text;
  count_value bigint;
  enabled_value boolean;
  tier_value text;
  expiry_value timestamptz;
  timestamp_value timestamptz := clock_timestamp();
begin
  if current_setting('role', true) is distinct from 'service_role' then
    raise insufficient_privilege using message = 'Service role required';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or octet_length(p_payload::text) > 32768 then
    return jsonb_build_object('error', 'INVALID_INPUT');
  end if;
  uid_value := p_payload->>'uid';
  if p_action in ('member','upsert_member','set_gold','set_tier','set_blocked','redeem','record_upload') and
      (uid_value is null or uid_value !~ '^[A-Za-z0-9_-]{1,128}$') then
    return jsonb_build_object('error', 'INVALID_INPUT');
  end if;
  if p_action in ('set_gold','create_gift_code') then
    plan_value := p_payload->>'plan';
    if plan_value is null or plan_value not in ('30d','1y','lifetime') then return jsonb_build_object('error','INVALID_INPUT'); end if;
    duration_value := case plan_value when '30d' then interval '30 days' when '1y' then interval '1 year' else null end;
  end if;

  if p_action = 'upsert_member' then
    if jsonb_typeof(p_payload->'displayName') is distinct from 'string' or length(p_payload->>'displayName') > 200 or
       jsonb_typeof(p_payload->'username') is distinct from 'string' or length(p_payload->>'username') > 200 or
       jsonb_typeof(p_payload->'avatar') is distinct from 'string' or length(p_payload->>'avatar') > 2048 then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    insert into public.profiles(uid,display_name,username,avatar)
      values(uid_value,p_payload->>'displayName',p_payload->>'username',p_payload->>'avatar')
      on conflict(uid) do update set display_name = excluded.display_name,
        username = excluded.username, avatar = excluded.avatar, updated_at = timestamp_value;
    insert into public.user_profiles(user_id,display_name,username,show_gold_badge)
      values(uid_value,p_payload->>'displayName',p_payload->>'username',false)
      on conflict(user_id) do update set display_name = excluded.display_name, username = excluded.username,
        show_gold_badge = public.user_profiles.show_gold_badge and exists (
          select 1 from public.profiles current_profile where current_profile.uid = uid_value and current_profile.is_gold
            and not current_profile.is_blocked and (current_profile.tier_expires_at is null or current_profile.tier_expires_at > timestamp_value)
        );
  elsif p_action = 'set_gold' then
    if jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    enabled_value := (p_payload->>'enabled')::boolean;
    update public.profiles set is_gold = enabled_value, tier = case when enabled_value then 'gold' else 'free' end,
      tier_expires_at = case when not enabled_value or plan_value = 'lifetime' then null else timestamp_value + duration_value end,
      updated_at = timestamp_value where uid = uid_value returning * into p;
    if not found then return jsonb_build_object('error','MEMBER_NOT_FOUND'); end if;
    update public.user_profiles set show_gold_badge = enabled_value and not p.is_blocked where user_id = uid_value;
  elsif p_action = 'set_tier' then
    tier_value := p_payload->>'tier';
    if tier_value is null or tier_value not in ('free','gold','diamond') or
       coalesce(p_payload->>'actorUid','') !~ '^[A-Za-z0-9_-]{1,128}$' or
       jsonb_typeof(p_payload->'note') is distinct from 'string' or length(p_payload->>'note') > 500 or (p_payload->>'note') ~ '[[:cntrl:]]' then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    select * into p from public.profiles where uid = uid_value for update;
    if not found then return jsonb_build_object('error','MEMBER_NOT_FOUND'); end if;
    timestamp_value := clock_timestamp();
    if tier_value = 'free' then expiry_value := null;
    elsif p_payload->>'durationType' = '30days' then expiry_value := timestamp_value + interval '30 days';
    elsif p_payload->>'durationType' = '1year' then expiry_value := timestamp_value + interval '365 days';
    elsif p_payload->>'durationType' = 'forever' then expiry_value := null;
    elsif p_payload->>'durationType' = 'custom' then
      if coalesce(p_payload->>'customDate','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return jsonb_build_object('error','INVALID_INPUT'); end if;
      begin
        expiry_value := (((p_payload->>'customDate')::date + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh') - interval '1 microsecond';
      exception when datetime_field_overflow or invalid_datetime_format then return jsonb_build_object('error','INVALID_INPUT'); end;
      if expiry_value <= timestamp_value then return jsonb_build_object('error','INVALID_INPUT'); end if;
    else return jsonb_build_object('error','INVALID_INPUT'); end if;
    update public.profiles set tier = tier_value, is_gold = tier_value <> 'free', tier_expires_at = expiry_value,
      updated_at = timestamp_value where uid = uid_value;
    update public.user_profiles set show_gold_badge = tier_value <> 'free' and not p.is_blocked where user_id = uid_value;
    insert into public.tier_change_history(uid,actor_uid,previous_tier,tier,expires_at,note)
      values(uid_value,p_payload->>'actorUid',p.tier,tier_value,expiry_value,btrim(p_payload->>'note'));
  elsif p_action = 'set_blocked' then
    if jsonb_typeof(p_payload->'blocked') is distinct from 'boolean' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    update public.profiles set is_blocked = (p_payload->>'blocked')::boolean, updated_at = timestamp_value
      where uid = uid_value returning * into p;
    if not found then return jsonb_build_object('error','MEMBER_NOT_FOUND'); end if;
    update public.user_profiles set show_gold_badge = show_gold_badge and not p.is_blocked
      and p.is_gold and (p.tier_expires_at is null or p.tier_expires_at > timestamp_value) where user_id = uid_value;
  elsif p_action = 'redeem' then
    -- Every redemption locks the profile first, then the code. This order also
    -- serializes different codes for one user so duration grants are not lost.
    select * into p from public.profiles where uid = uid_value for update;
    if not found then return jsonb_build_object('error','MEMBER_NOT_FOUND'); end if;
    if p.is_blocked then return jsonb_build_object('error','ACCOUNT_BLOCKED'); end if;
    timestamp_value := clock_timestamp();
    insert into public.gold_redemption_attempts(uid,window_started_at,attempt_count)
      values(uid_value,timestamp_value,1) on conflict(uid) do update set
        window_started_at = case when public.gold_redemption_attempts.window_started_at <= timestamp_value - interval '15 minutes' then timestamp_value else public.gold_redemption_attempts.window_started_at end,
        attempt_count = case when public.gold_redemption_attempts.window_started_at <= timestamp_value - interval '15 minutes' then 1 else least(11,public.gold_redemption_attempts.attempt_count + 1) end
      returning attempt_count into count_value;
    if count_value > 10 then return jsonb_build_object('error','GIFT_CODE_RATE_LIMIT'); end if;
    if jsonb_typeof(p_payload->'code') is distinct from 'string' or (p_payload->>'code') !~ '^QMST-(GOLD|DIAMOND)-[A-Z0-9]{8,32}$' then
      return jsonb_build_object('error','GIFT_CODE_INVALID');
    end if;
    select * into g from public.gift_codes where code = p_payload->>'code' for update;
    timestamp_value := clock_timestamp();
    if not found or not g.enabled or (g.expires_at is not null and g.expires_at <= timestamp_value) or g.used_count >= g.max_uses then
      return jsonb_build_object('error','GIFT_CODE_INVALID');
    end if;
    if exists(select 1 from public.gift_code_redemptions where gift_code_id = g.id and uid = uid_value) then
      return jsonb_build_object('error','GIFT_CODE_REDEEMED');
    end if;
    duration_value := case g.plan when '30d' then interval '30 days' when '1y' then interval '1 year' else null end;
    update public.profiles set is_gold = true,
      tier = case when p.tier='diamond' and p.is_gold and (p.tier_expires_at is null or p.tier_expires_at>timestamp_value) then 'diamond' else g.tier end,
      tier_expires_at = case when g.plan='lifetime' or (p.is_gold and p.tier_expires_at is null) then null
        else greatest(timestamp_value,coalesce(p.tier_expires_at,timestamp_value)) + duration_value end,
      updated_at = timestamp_value where uid = uid_value;
    insert into public.gift_code_redemptions(gift_code_id,uid) values(g.id,uid_value);
    update public.gift_codes set used_count = used_count + 1 where id = g.id;
    update public.user_profiles set show_gold_badge = true where user_id = uid_value;
  elsif p_action = 'record_upload' then
    if jsonb_typeof(p_payload->'eventId') is distinct from 'string' or length(p_payload->>'eventId') not between 1 and 200 then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    select * into p from public.profiles where uid = uid_value for update;
    if not found then return jsonb_build_object('error','MEMBER_NOT_FOUND'); end if;
    insert into public.successful_upload_events(event_id,uid) values(p_payload->>'eventId',uid_value) on conflict(event_id) do nothing;
    if found then update public.profiles set successful_uploads = successful_uploads + 1, updated_at = timestamp_value where uid = uid_value; end if;
    return jsonb_build_object('ok',true);
  elsif p_action = 'members' then
    if coalesce(p_payload->>'page','') !~ '^[1-9][0-9]{0,5}$' or coalesce(p_payload->>'pageSize','') !~ '^[1-9][0-9]?$' or
       jsonb_typeof(p_payload->'query') is distinct from 'string' or length(p_payload->>'query') > 200 then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    page_value := (p_payload->>'page')::integer;
    size_value := least((p_payload->>'pageSize')::integer, 50);
    -- Literal substring search; percent/underscore never become wildcards.
    query_value := lower(ltrim(p_payload->>'query','@'));
    select count(*) into count_value from public.profiles where query_value = '' or
      strpos(lower(display_name),query_value) > 0 or strpos(lower(username),query_value) > 0 or strpos(lower(uid),query_value) > 0;
    select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at desc,rows.uid), '[]'::jsonb) into items from (
      select uid,display_name,username,avatar,is_gold and not is_blocked and (tier_expires_at is null or tier_expires_at > timestamp_value) as is_gold,
        case when is_gold and not is_blocked and (tier_expires_at is null or tier_expires_at > timestamp_value) then tier else 'free' end as tier,
        tier as configured_tier,
        tier_expires_at,tier_expires_at as gold_expires_at,is_blocked,created_at,successful_uploads from public.profiles where query_value = '' or
        strpos(lower(display_name),query_value) > 0 or strpos(lower(username),query_value) > 0 or strpos(lower(uid),query_value) > 0
      order by created_at desc,uid offset (page_value - 1) * size_value limit size_value
    ) rows;
    return jsonb_build_object('users',items,'total',count_value,'page',page_value,'pageSize',size_value);
  elsif p_action = 'badge_profiles' then
    if jsonb_typeof(p_payload->'ids') is distinct from 'array' or jsonb_array_length(p_payload->'ids') > 100 then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    if exists(select 1 from jsonb_array_elements(p_payload->'ids') x where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[A-Za-z0-9_-]{1,128}$') then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('user_id',profile_row.uid,
      'show_gold_badge',coalesce(u.show_gold_badge,false) and profile_row.is_gold and not profile_row.is_blocked and (profile_row.tier_expires_at is null or profile_row.tier_expires_at > timestamp_value),
      'is_gold',profile_row.is_gold and not profile_row.is_blocked and (profile_row.tier_expires_at is null or profile_row.tier_expires_at > timestamp_value),
      'tier',case when profile_row.is_gold and not profile_row.is_blocked and (profile_row.tier_expires_at is null or profile_row.tier_expires_at > timestamp_value) then profile_row.tier else 'free' end,
      'gold_expires_at',profile_row.tier_expires_at,'tier_expires_at',profile_row.tier_expires_at)), '[]'::jsonb) into result
      from public.profiles profile_row left join public.user_profiles u on u.user_id = profile_row.uid where profile_row.uid in (select jsonb_array_elements_text(p_payload->'ids'));
    return result;
  elsif p_action = 'overview' then
    select jsonb_build_object('members', count(*),
      'goldMembers', count(*) filter(where tier='gold' and is_gold and not is_blocked and (tier_expires_at is null or tier_expires_at > timestamp_value)),
      'diamondMembers',count(*) filter(where tier='diamond' and is_gold and not is_blocked and (tier_expires_at is null or tier_expires_at > timestamp_value)),
      'successfulUploads',coalesce(sum(successful_uploads),0),
      'activeGiftCodes',(select count(*) from public.gift_codes where enabled and used_count < max_uses and (expires_at is null or expires_at > timestamp_value))) into result from public.profiles;
    return jsonb_build_object('stats',result,'banner',(select jsonb_build_object('enabled',enabled,'message',message) from public.system_settings where key = 'banner'));
  elsif p_action = 'create_gift_code' then
    if jsonb_typeof(p_payload->'code') is distinct from 'string' or (p_payload->>'code') !~ '^QMST-(GOLD|DIAMOND)-[A-Z0-9]{8,32}$' or
       coalesce(p_payload->>'maxUses','') !~ '^[1-9][0-9]{0,5}$' or (p_payload->>'maxUses')::integer > 100000 or
       (p_payload->'expiresAt' is not null and p_payload->'expiresAt' <> 'null'::jsonb and jsonb_typeof(p_payload->'expiresAt') <> 'string') then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    if p_payload->>'expiresAt' is not null and (p_payload->>'expiresAt')::timestamptz <= timestamp_value then return jsonb_build_object('error','INVALID_INPUT'); end if;
    tier_value := coalesce(p_payload->>'tier','gold');
    if tier_value not in ('gold','diamond') or (p_payload->>'code') !~ ('^QMST-' || upper(tier_value) || '-[A-Z0-9]{8,32}$') then return jsonb_build_object('error','INVALID_INPUT'); end if;
    insert into public.gift_codes(code,tier,max_uses,plan,expires_at) values(p_payload->>'code',tier_value,(p_payload->>'maxUses')::integer,plan_value,(p_payload->>'expiresAt')::timestamptz) returning * into g;
    return to_jsonb(g);
  elsif p_action = 'set_gift_code_enabled' then
    if coalesce(p_payload->>'id','') !~ '^[a-fA-F0-9-]{36}$' or jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then return jsonb_build_object('error','INVALID_INPUT'); end if;
    update public.gift_codes set enabled = (p_payload->>'enabled')::boolean where id = (p_payload->>'id')::uuid returning * into g;
    if not found then return jsonb_build_object('error','GIFT_CODE_NOT_FOUND'); end if;
    return to_jsonb(g);
  elsif p_action = 'gift_codes' then
    select coalesce(jsonb_agg(to_jsonb(rows) order by rows.created_at desc,rows.id), '[]'::jsonb) into result
      from (select * from public.gift_codes order by created_at desc,id limit 200) rows;
    return result;
  elsif p_action = 'set_banner' then
    if jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' or jsonb_typeof(p_payload->'message') is distinct from 'string' or
      length(p_payload->>'message') > 300 or ((p_payload->>'enabled')::boolean and length(btrim(p_payload->>'message')) = 0) then
      return jsonb_build_object('error','INVALID_INPUT');
    end if;
    update public.system_settings set enabled = (p_payload->>'enabled')::boolean, message = btrim(p_payload->>'message'), updated_at = timestamp_value where key = 'banner';
  elsif p_action not in ('member','banner') then
    return jsonb_build_object('error','INVALID_INPUT');
  end if;

  if p_action in ('banner','set_banner') then
    return (select jsonb_build_object('enabled',enabled,'message',message) from public.system_settings where key = 'banner');
  end if;
  select * into p from public.profiles where uid = uid_value;
  if not found then return 'null'::jsonb; end if;
  return jsonb_build_object('uid',p.uid,'display_name',p.display_name,'username',p.username,'avatar',p.avatar,
    'tier',case when p.is_gold and not p.is_blocked and (p.tier_expires_at is null or p.tier_expires_at > timestamp_value) then p.tier else 'free' end,
    'configured_tier',p.tier,
    'is_gold',p.is_gold and not p.is_blocked and (p.tier_expires_at is null or p.tier_expires_at > timestamp_value),
    'gold_expires_at',p.tier_expires_at,'tier_expires_at',p.tier_expires_at,'is_blocked',p.is_blocked,'created_at',p.created_at,'successful_uploads',p.successful_uploads);
end;
$$;

revoke all on function public.luma_admin_control(text,jsonb) from public, anon, authenticated;
grant execute on function public.luma_admin_control(text,jsonb) to service_role;

commit;
