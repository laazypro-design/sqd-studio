create table if not exists public.prod_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null default 'Production YouTube',
  channel_title text not null default '',
  thumbnail_url text not null default '',
  video_url text not null,
  notes text not null default '',
  tags text[] not null default '{}',
  folder text not null default 'À écouter',
  favorite boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique(user_id, video_id)
);
create index if not exists prod_library_user_created_idx on public.prod_library(user_id, created_at desc);
create index if not exists prod_library_user_folder_idx on public.prod_library(user_id, folder);
alter table public.prod_library enable row level security;
grant select, insert, update, delete on public.prod_library to authenticated;
drop policy if exists "users read own prod crate" on public.prod_library;
create policy "users read own prod crate" on public.prod_library for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "users add own prod crate" on public.prod_library;
create policy "users add own prod crate" on public.prod_library for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "users update own prod crate" on public.prod_library;
create policy "users update own prod crate" on public.prod_library for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "users delete own prod crate" on public.prod_library;
create policy "users delete own prod crate" on public.prod_library for delete to authenticated using (user_id = (select auth.uid()));
