-- Read-only security assertions: run as database owner after all migrations.
-- Any exception means deployment must stop until grants/RLS are corrected.
do $$
declare target text; browser_role text; field text; routine regprocedure;
begin
  foreach target in array array['user_profiles', 'luma_sessions', 'luma_admin_state', 'luma_login_attempts', 'profiles', 'gift_codes', 'system_settings', 'gift_code_redemptions', 'successful_upload_events', 'gold_redemption_attempts', 'tier_change_history', 'community_moments', 'streak_shield_uses', 'luma_scheduled_posts','luma_schedule_uploads','community_pending_media'] loop
    if not (select relrowsecurity from pg_class where oid = format('public.%I', target)::regclass) then
      raise exception 'RLS disabled on %', target;
    end if;
    if not exists (select 1 from pg_policy where polrelid = format('public.%I', target)::regclass
      and polname in ('luma_deny_browser_access','luma_browser_deny') and not polpermissive) then
      raise exception 'Missing restrictive browser policy on %', target;
    end if;
    foreach browser_role in array array['anon', 'authenticated'] loop
      if has_table_privilege(browser_role, format('public.%I', target), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
        raise exception 'Browser role % has table privilege on %', browser_role, target;
      end if;
      for field in select attname from pg_attribute where attrelid = format('public.%I', target)::regclass and attnum > 0 and not attisdropped loop
        if has_column_privilege(browser_role, format('public.%I', target), field, 'SELECT,INSERT,UPDATE,REFERENCES') then
          raise exception 'Browser role % has column privilege on %.%', browser_role, target, field;
        end if;
      end loop;
    end loop;
  end loop;
  if exists(select 1 from information_schema.columns where table_schema='public'
    and table_name in ('community_moments','luma_scheduled_posts','luma_schedule_uploads','community_pending_media')
    and (column_name in ('image','preview','image_base64','jpeg','base64','image_data','file_data') or data_type='bytea')) then
    raise exception 'Media schema must contain only metadata';
  end if;
  if (select count(*) from information_schema.columns where table_schema='public'
    and table_name='luma_scheduled_posts' and column_name in ('storage_path','download_url')) <> 2
    or (select count(*) from information_schema.columns where table_schema='public'
    and table_name='community_moments' and column_name in ('storage_path','encrypted_download_url')) <> 2 then
    raise exception 'Missing Storage metadata';
  end if;
  for routine in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and (left(p.proname, 13) = 'luma_session_' or left(p.proname, 11) = 'luma_admin_' or left(p.proname,14) = 'luma_schedule_' or p.proname like 'luma_engagement%' or p.proname like 'luma_community%' or p.proname='luma_profile_preferences_upsert') loop
    foreach browser_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(browser_role, routine, 'EXECUTE') then
        raise exception 'Browser role % can execute %', browser_role, routine;
      end if;
    end loop;
    if not has_function_privilege('service_role', routine, 'EXECUTE') then
      raise exception 'Server role cannot execute %', routine;
    end if;
  end loop;
end;
$$;
