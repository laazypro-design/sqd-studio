alter table public.prod_library add column if not exists channel_id text not null default '';

create table if not exists public.prod_channel_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  mode text not null default 'all' check (mode in ('all','allowlist')),
  updated_at timestamptz not null default now()
);
create table if not exists public.prod_channel_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel_id text not null,
  channel_title text not null default '',
  allowed boolean not null default true,
  created_at timestamptz not null default now(),
  unique(user_id, channel_id),
  check (channel_id ~ '^UC[A-Za-z0-9_-]{20,}$')
);
create index if not exists prod_channel_rules_user_idx on public.prod_channel_rules(user_id);
alter table public.prod_channel_settings enable row level security;
alter table public.prod_channel_rules enable row level security;
grant select, insert, update, delete on public.prod_channel_settings to authenticated;
grant select, insert, update, delete on public.prod_channel_rules to authenticated;
drop policy if exists "users manage own channel settings" on public.prod_channel_settings;
create policy "users manage own channel settings" on public.prod_channel_settings
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "users manage own channel rules" on public.prod_channel_rules;
create policy "users manage own channel rules" on public.prod_channel_rules
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
