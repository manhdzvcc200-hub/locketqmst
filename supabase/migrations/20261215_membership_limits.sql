-- The API derives tier from the active membership before calling this service-only RPC.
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
    if p_payload->>'tier'='gold' then
      select count(*) into recent_value from public.community_moments
        where owner_uid=p_uid and created_at >= (today::timestamp at time zone 'Asia/Ho_Chi_Minh');
      if recent_value>=3 then return jsonb_build_object('error','ENGAGEMENT_LIMIT'); end if;
    elsif (p_payload->>'tier') is distinct from 'diamond' then
      -- Keep pre-upgrade clients on their original limits during rolling deployments.
      select count(*),count(*) filter(where created_at>at_time-interval '1 day') into count_value,recent_value from public.community_moments where owner_uid=p_uid and created_at>=at_time-interval '30 days';
      if count_value>=20 or recent_value>=10 then return jsonb_build_object('error','ENGAGEMENT_LIMIT'); end if;
    end if;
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
    if p_payload ? 'emoji' and not(p_payload ? 'message') and (p_payload->>'emoji') in ('❤️','❤','😍','😂','🔥','🥰','😮','👏','💛','👍','🥳') then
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
