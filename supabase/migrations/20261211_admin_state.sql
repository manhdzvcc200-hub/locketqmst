-- Shared server-only admin state. Apply in the dedicated Locket Supabase project.
begin;

create table if not exists public.luma_admin_state (
  id smallint primary key check (id = 1),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  lease_owner uuid,
  lease_until timestamptz
);

insert into public.luma_admin_state (id, payload)
values (1, '{"version":1,"credentials":null,"content":{"captions":[],"frames":[]},"accounts":[],"sessions":[],"attempts":[]}'::jsonb)
on conflict (id) do nothing;

alter table public.luma_admin_state enable row level security;
revoke all on public.luma_admin_state from public, anon, authenticated;

create or replace function public.luma_admin_open(p_owner uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved jsonb;
begin
  if p_owner is null then return jsonb_build_object('state', 'missing'); end if;
  update public.luma_admin_state
    set lease_owner = p_owner, lease_until = clock_timestamp() + interval '150 seconds'
    where id = 1 and (lease_until is null or lease_until <= clock_timestamp())
    returning payload into saved;
  if found then return jsonb_build_object('state', 'ok', 'data', saved); end if;
  if exists (select 1 from public.luma_admin_state where id = 1) then
    return jsonb_build_object('state', 'busy');
  end if;
  return jsonb_build_object('state', 'missing');
end;
$$;

create or replace function public.luma_admin_finish(p_owner uuid, p_state jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare session_item jsonb; session_id text; session_ids text[] := array[]::text[];
  attempt_item jsonb; attempt_address text; attempt_addresses text[] := array[]::text[]; attempt_timestamp jsonb;
begin
  if p_owner is null or p_state is null then return false; end if;
  if jsonb_typeof(p_state) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_state)) <> 6 or jsonb_typeof(p_state->'version') is distinct from 'number' or
     p_state->>'version' is distinct from '1' or octet_length(p_state::text) > 2097152 or
     not (p_state ?& array['version', 'credentials', 'content', 'accounts', 'sessions', 'attempts']) then return false; end if;
  if jsonb_typeof(p_state->'content') is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(p_state->'content')) <> 2 or
     jsonb_typeof(p_state->'content'->'captions') is distinct from 'array' or
     jsonb_typeof(p_state->'content'->'frames') is distinct from 'array' or
     jsonb_typeof(p_state->'accounts') is distinct from 'array' then return false; end if;
  if jsonb_typeof(p_state->'sessions') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_state->'sessions') > 10000 then return false; end if;
  if p_state->'credentials' <> 'null'::jsonb then
    if jsonb_typeof(p_state->'credentials') is distinct from 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(p_state->'credentials')) <> 2 or
       not (p_state->'credentials' ?& array['salt', 'hash']) or
       jsonb_typeof(p_state->'credentials'->'salt') is distinct from 'string' or
       jsonb_typeof(p_state->'credentials'->'hash') is distinct from 'string' or
       not coalesce((p_state->'credentials'->>'salt') ~ '^[a-f0-9]{64}$', false) or
       not coalesce((p_state->'credentials'->>'hash') ~ '^[a-f0-9]{128}$', false) then return false; end if;
  end if;
  for session_item in select value from jsonb_array_elements(p_state->'sessions') as item(value) loop
    if jsonb_typeof(session_item) is distinct from 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(session_item)) <> 4 or not (session_item ?& array['id', 'csrfToken', 'authenticated', 'expiresAt']) or
       jsonb_typeof(session_item->'id') is distinct from 'string' or
       jsonb_typeof(session_item->'csrfToken') is distinct from 'string' or
       not coalesce((session_item->>'id') ~ '^[a-f0-9]{64}$', false) or
       not coalesce((session_item->>'csrfToken') ~ '^[a-f0-9]{64}$', false) or
       jsonb_typeof(session_item->'authenticated') is distinct from 'boolean' or
       jsonb_typeof(session_item->'expiresAt') is distinct from 'number' or
       not coalesce((session_item->>'expiresAt') ~ '^(0|[1-9][0-9]{0,15})$', false) or
       (session_item->>'expiresAt')::numeric > 9007199254740991 then return false; end if;
    session_id := session_item->>'id';
    if session_id = any(session_ids) then return false; end if;
    session_ids := array_append(session_ids, session_id);
  end loop;
  if jsonb_typeof(p_state->'attempts') is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_state->'attempts') > 2000 then return false; end if;
  for attempt_item in select value from jsonb_array_elements(p_state->'attempts') as item(value) loop
    if jsonb_typeof(attempt_item) is distinct from 'object' then return false; end if;
    if (select count(*) from jsonb_object_keys(attempt_item)) <> 2 or not (attempt_item ?& array['address', 'timestamps']) or
       jsonb_typeof(attempt_item->'address') is distinct from 'string' or
       length(trim(attempt_item->>'address')) = 0 or length(attempt_item->>'address') > 128 or
       jsonb_typeof(attempt_item->'timestamps') is distinct from 'array' then return false; end if;
    if jsonb_array_length(attempt_item->'timestamps') > 5 then return false; end if;
    attempt_address := attempt_item->>'address';
    if attempt_address = any(attempt_addresses) then return false; end if;
    attempt_addresses := array_append(attempt_addresses, attempt_address);
    for attempt_timestamp in select value from jsonb_array_elements(attempt_item->'timestamps') as item(value) loop
      if jsonb_typeof(attempt_timestamp) is distinct from 'number' or
         not coalesce((attempt_timestamp #>> '{}') ~ '^(0|[1-9][0-9]{0,15})$', false) or
         (attempt_timestamp #>> '{}')::numeric > 9007199254740991 then return false; end if;
    end loop;
  end loop;
  update public.luma_admin_state set payload = p_state, lease_owner = null, lease_until = null
    where id = 1 and lease_owner = p_owner and lease_until > clock_timestamp();
  return found;
end;
$$;

revoke all on function public.luma_admin_open(uuid), public.luma_admin_finish(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.luma_admin_open(uuid), public.luma_admin_finish(uuid, jsonb)
  to service_role;

commit;
