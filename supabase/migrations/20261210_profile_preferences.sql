-- Server-only display preferences. Locket identity comes from the backend session,
-- not Supabase Auth or browser-supplied owner metadata.
begin;

create table if not exists public.user_profiles (
  user_id text primary key,
  username text,
  display_name text,
  show_gold_badge boolean default false,
  updated_at timestamptz default now()
);

alter table public.user_profiles alter column show_gold_badge set default false;
alter table public.user_profiles enable row level security;
revoke all on public.user_profiles from public, anon, authenticated;
grant select, insert, update on public.user_profiles to service_role;

commit;
