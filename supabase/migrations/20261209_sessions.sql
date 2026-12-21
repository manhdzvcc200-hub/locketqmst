-- Server-only sessions shared by every Vercel instance. Apply in the dedicated Locket project.
create table if not exists public.luma_sessions (
  id text primary key check (id ~ '^[a-f0-9]{64}$'),
  record jsonb not null,
  expires_at timestamptz not null,
  lease_owner uuid,
  lease_until timestamptz,
  check (record->>'id' = id),
  check (record->>'csrfToken' ~ '^[a-f0-9]{64}$')
);
create index if not exists luma_sessions_expiry on public.luma_sessions (expires_at);
alter table public.luma_sessions enable row level security;
revoke all on public.luma_sessions from public, anon, authenticated;

create or replace function public.luma_session_create(p_record jsonb, p_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.luma_sessions where id in (
    select id from public.luma_sessions where expires_at <= now()
    order by expires_at limit 100 for update skip locked
  );
  if (p_record->>'expiresAt')::double precision / 1000 <= extract(epoch from now()) then return false; end if;
  insert into public.luma_sessions (id, record, expires_at, lease_owner, lease_until)
  values (p_record->>'id', p_record, to_timestamp((p_record->>'expiresAt')::double precision / 1000), p_owner, now() + interval '150 seconds');
  return true;
end;
$$;

create or replace function public.luma_session_open(p_id text, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved jsonb;
begin
  delete from public.luma_sessions where id in (
    select id from public.luma_sessions where expires_at <= now()
    order by expires_at limit 100 for update skip locked
  );
  update public.luma_sessions set lease_owner = p_owner, lease_until = now() + interval '150 seconds'
  where id = p_id and expires_at > now() and (lease_until is null or lease_until <= now())
  returning record into saved;
  if found then return jsonb_build_object('state', 'ok', 'record', saved); end if;
  if exists (select 1 from public.luma_sessions where id = p_id and expires_at > now()) then
    return jsonb_build_object('state', 'busy');
  end if;
  return jsonb_build_object('state', 'missing');
end;
$$;

create or replace function public.luma_session_finish(p_id text, p_owner uuid, p_record jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_record->>'id' is distinct from p_id then return false; end if;
  update public.luma_sessions set record = p_record,
    expires_at = to_timestamp((p_record->>'expiresAt')::double precision / 1000), lease_owner = null, lease_until = null
  where id = p_id and lease_owner = p_owner and lease_until > now() and expires_at > now();
  return found;
end;
$$;

create or replace function public.luma_session_rotate(p_id text, p_owner uuid, p_record jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_record->>'id' = p_id or (p_record->>'expiresAt')::double precision / 1000 <= extract(epoch from now()) then return false; end if;
  delete from public.luma_sessions where id = p_id and lease_owner = p_owner and lease_until > now() and expires_at > now();
  if not found then return false; end if;
  insert into public.luma_sessions (id, record, expires_at)
  values (p_record->>'id', p_record, to_timestamp((p_record->>'expiresAt')::double precision / 1000));
  return true;
end;
$$;

create or replace function public.luma_session_remove(p_id text, p_owner uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from public.luma_sessions where id = p_id and lease_owner = p_owner and lease_until > now() and expires_at > now();
  return found;
end;
$$;

create or replace function public.luma_session_list()
returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(record), '[]'::jsonb) from public.luma_sessions where expires_at > now();
$$;

create or replace function public.luma_session_revoke(p_account_id text)
returns integer language plpgsql security definer set search_path = '' as $$
declare removed integer;
begin
  delete from public.luma_sessions where record->'auth'->>'localId' = p_account_id or record->'auth'->'profile'->>'uid' = p_account_id;
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.luma_session_create(jsonb, uuid), public.luma_session_open(text, uuid),
  public.luma_session_finish(text, uuid, jsonb), public.luma_session_rotate(text, uuid, jsonb),
  public.luma_session_remove(text, uuid), public.luma_session_list(), public.luma_session_revoke(text)
  from public, anon, authenticated;
grant execute on function public.luma_session_create(jsonb, uuid), public.luma_session_open(text, uuid),
  public.luma_session_finish(text, uuid, jsonb), public.luma_session_rotate(text, uuid, jsonb),
  public.luma_session_remove(text, uuid), public.luma_session_list(), public.luma_session_revoke(text)
  to service_role;
