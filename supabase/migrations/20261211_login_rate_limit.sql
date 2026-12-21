-- Shared fixed-window Locket login protection; only server RPCs can access it.
create table if not exists public.luma_login_attempts (
  address_hash text primary key check (address_hash ~ '^[a-f0-9]{64}$'),
  attempts integer not null check (attempts between 1 and 9),
  expires_at timestamptz not null
);
create index if not exists luma_login_attempts_expiry on public.luma_login_attempts (expires_at);
alter table public.luma_login_attempts enable row level security;
revoke all on public.luma_login_attempts from public, anon, authenticated, service_role;

create or replace function public.luma_session_check_login_attempt(p_address_hash text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  rate_now timestamptz := clock_timestamp();
  attempt_count integer;
begin
  if p_address_hash is null or p_address_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  delete from public.luma_login_attempts where address_hash in (
    select address_hash from public.luma_login_attempts where expires_at <= rate_now
    order by expires_at limit 100 for update skip locked
  );
  -- The unique row lock makes simultaneous attempts from different instances atomic.
  -- Saturate at 9 and retain expiry so rejected attempts cannot extend a lockout.
  insert into public.luma_login_attempts as saved (address_hash, attempts, expires_at)
  values (p_address_hash, 1, rate_now + interval '15 minutes')
  on conflict (address_hash) do update set
    attempts = case when saved.expires_at <= rate_now then 1 else least(saved.attempts + 1, 9) end,
    expires_at = case when saved.expires_at <= rate_now then rate_now + interval '15 minutes' else saved.expires_at end
  returning attempts into attempt_count;
  return attempt_count <= 8;
end;
$$;

revoke all on function public.luma_session_check_login_attempt(text) from public, anon, authenticated;
grant execute on function public.luma_session_check_login_attempt(text) to service_role;
