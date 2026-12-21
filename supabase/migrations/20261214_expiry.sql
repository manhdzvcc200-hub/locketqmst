begin;
-- The worker opens the selected owner's normal lease and rechecks the UID.
create or replace function public.luma_session_media_owner(p_uid text)
returns text language plpgsql security definer set search_path='' as $$
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
  return (select id from public.luma_sessions where expires_at > now()
    and record->'auth'->>'localId'=p_uid order by expires_at desc limit 1);
end;
$$;
create or replace function public.luma_session_cleanup_expired()
returns integer language plpgsql security definer set search_path='' as $$
declare n integer; total integer := 0;
begin
  if current_setting('role',true) is distinct from 'service_role' then raise insufficient_privilege; end if;
  delete from public.luma_sessions where expires_at <= now() and (lease_until is null or lease_until <= now());
  get diagnostics n = row_count; total := total + n;
  delete from public.luma_login_attempts where expires_at <= now();
  get diagnostics n = row_count; total := total + n;
  delete from public.gold_redemption_attempts where window_started_at <= now() - interval '15 minutes';
  get diagnostics n = row_count; return total + n;
end;
$$;
revoke all on function public.luma_session_media_owner(text), public.luma_session_cleanup_expired() from public,anon,authenticated;
grant execute on function public.luma_session_media_owner(text), public.luma_session_cleanup_expired() to service_role;
commit;
