-- SQD STUDIO: private projects and audio asset metadata.
-- Apply with Supabase CLI after linking your own Supabase project.
create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Nouveau projet' check (char_length(name) between 1 and 120),
  bpm integer not null default 120 check (bpm between 40 and 240),
  time_signature text not null default '4/4',
  timeline_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);
create index if not exists projects_user_updated_idx on public.projects(user_id, updated_at desc);

create table if not exists public.project_assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default timezone('utc', now()),
  constraint project_assets_owner_path check (storage_path like user_id::text || '/' || project_id::text || '/%')
);
create index if not exists project_assets_project_idx on public.project_assets(project_id);

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at before update on public.projects
for each row execute function public.set_updated_at();
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_assets enable row level security;

drop policy if exists "profile owner reads own profile" on public.profiles;
create policy "profile owner reads own profile" on public.profiles
for select to authenticated using (id = (select auth.uid()));
drop policy if exists "profile owner inserts own profile" on public.profiles;
create policy "profile owner inserts own profile" on public.profiles
for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "profile owner updates own profile" on public.profiles;
create policy "profile owner updates own profile" on public.profiles
for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "owners read projects" on public.projects;
create policy "owners read projects" on public.projects
for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "owners create projects" on public.projects;
create policy "owners create projects" on public.projects
for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "owners update projects" on public.projects;
create policy "owners update projects" on public.projects
for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "owners delete projects" on public.projects;
create policy "owners delete projects" on public.projects
for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "owners read project assets" on public.project_assets;
create policy "owners read project assets" on public.project_assets
for select to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners create project assets" on public.project_assets;
create policy "owners create project assets" on public.project_assets
for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners update project assets" on public.project_assets;
create policy "owners update project assets" on public.project_assets
for update to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners delete project assets" on public.project_assets;
create policy "owners delete project assets" on public.project_assets
for delete to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())
  )
);

-- Private bucket: object path must be <auth.uid>/<project_id>/<filename>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-audio', 'project-audio', false, 524288000)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "owners read private project audio" on storage.objects;
create policy "owners read private project audio" on storage.objects
for select to authenticated using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners upload private project audio" on storage.objects;
create policy "owners upload private project audio" on storage.objects
for insert to authenticated with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners update private project audio" on storage.objects;
create policy "owners update private project audio" on storage.objects
for update to authenticated using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
) with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);
drop policy if exists "owners delete private project audio" on storage.objects;
create policy "owners delete private project audio" on storage.objects
for delete to authenticated using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and p.user_id = (select auth.uid())
  )
);
