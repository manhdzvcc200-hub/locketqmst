-- Apply after the session, profile-preference and admin-state migrations.
-- Locket identity and Gold entitlement are verified by the server/operator;
-- Supabase browser roles must never update this project's server-owned data.
begin;

alter table public.user_profiles add column if not exists is_gold boolean not null default false;
alter table public.user_profiles alter column is_gold set default false;
update public.user_profiles set is_gold = false where is_gold is null;
alter table public.user_profiles alter column is_gold set not null;
-- A previous self-selected decorative badge is not proof of Gold entitlement.
update public.user_profiles set show_gold_badge = false where show_gold_badge is null or not is_gold;
alter table public.user_profiles alter column show_gold_badge set not null;
alter table public.user_profiles drop constraint if exists user_profiles_gold_badge_entitlement;
alter table public.user_profiles add constraint user_profiles_gold_badge_entitlement
  check (not show_gold_badge or is_gold);

-- REVOKE at table level does not remove older column-level grants. Remove both,
-- and add a restrictive policy so an old permissive owner policy cannot reopen
-- these tables if someone later accidentally grants a browser role access.
do $$
declare target text; column_list text;
begin
  foreach target in array array['user_profiles', 'luma_sessions', 'luma_admin_state', 'luma_login_attempts'] loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on table public.%I from public, anon, authenticated', target);
    select string_agg(quote_ident(attname), ', ' order by attnum) into column_list
      from pg_attribute where attrelid = format('public.%I', target)::regclass
      and attnum > 0 and not attisdropped;
    execute format('revoke all (%s) on table public.%I from public, anon, authenticated', column_list, target);
    execute format('drop policy if exists luma_deny_browser_access on public.%I', target);
    execute format('create policy luma_deny_browser_access on public.%I as restrictive for all to anon, authenticated using (false) with check (false)', target);
  end loop;
end;
$$;

grant select, insert, update on public.user_profiles to service_role;

create or replace function public.luma_profile_preferences_upsert(
  p_user_id text, p_username text, p_display_name text, p_show_gold_badge boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare entitled boolean; saved jsonb;
begin
  if p_user_id is null or p_user_id !~ '^[A-Za-z0-9_-]{1,128}$' or
     p_username is null or length(p_username) > 200 or
     p_display_name is null or length(p_display_name) > 200 or p_show_gold_badge is null then
    raise exception 'Invalid profile preference';
  end if;
  insert into public.user_profiles (user_id, username, display_name, show_gold_badge)
    values (p_user_id, p_username, p_display_name, false) on conflict (user_id) do nothing;
  select is_gold into entitled from public.user_profiles where user_id = p_user_id for update;
  if p_show_gold_badge and not entitled then return jsonb_build_object('state', 'gold_required'); end if;
  update public.user_profiles set username = p_username, display_name = p_display_name,
    show_gold_badge = p_show_gold_badge, updated_at = clock_timestamp()
    where user_id = p_user_id
    returning jsonb_build_object('user_id', user_id, 'show_gold_badge', show_gold_badge) into saved;
  return jsonb_build_object('state', 'ok', 'profile', saved);
end;
$$;

revoke all on function public.luma_profile_preferences_upsert(text, text, text, boolean)
  from public, anon, authenticated;
grant execute on function public.luma_profile_preferences_upsert(text, text, text, boolean) to service_role;

commit;
