-- SQD STUDIO collaboration foundation.
-- Apply after 20261229000100_private_projects.sql using Supabase CLI.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.project_collaborators (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('editor','recorder','listener')),
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default timezone('utc', now()),
  primary key (project_id, user_id)
);
create index if not exists project_collaborators_user_idx on public.project_collaborators(user_id, project_id);

create table if not exists public.project_invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null check (email = lower(email)),
  role text not null check (role in ('editor','recorder','listener')),
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null default (timezone('utc', now()) + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);
create unique index if not exists project_invitations_pending_email_idx
  on public.project_invitations(project_id,email) where accepted_at is null;

alter table public.project_collaborators enable row level security;
alter table public.project_invitations enable row level security;

create or replace function private.is_project_member(target_project uuid)
returns boolean language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.projects p where p.id = target_project and p.user_id = (select auth.uid())
  ) or exists (
    select 1 from public.project_collaborators c where c.project_id = target_project and c.user_id = (select auth.uid())
  );
$$;

create or replace function private.project_member_role(target_project uuid)
returns text language sql stable security definer
set search_path = public, pg_temp
as $$
  select case when exists(select 1 from public.projects p where p.id=target_project and p.user_id=(select auth.uid())) then 'owner'
    else (select c.role from public.project_collaborators c where c.project_id=target_project and c.user_id=(select auth.uid()) limit 1)
  end;
$$;

drop policy if exists "owners read projects" on public.projects;
create policy "owners and collaborators read projects" on public.projects
for select to authenticated using (user_id = (select auth.uid()) or private.is_project_member(id));

drop policy if exists "owners update projects" on public.projects;
create policy "owners and editors update projects" on public.projects
for update to authenticated using (
  user_id = (select auth.uid()) or private.project_member_role(id) = 'editor'
) with check (
  user_id = (select auth.uid()) or private.project_member_role(id) = 'editor'
);

drop policy if exists "owners read project assets" on public.project_assets;
create policy "project members read assets" on public.project_assets
for select to authenticated using (private.is_project_member(project_id));

drop policy if exists "owners read private project audio" on storage.objects;
create policy "project members read private project audio" on storage.objects
for select to authenticated using (
  bucket_id = 'project-audio'
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(name))[2]
      and private.is_project_member(p.id)
  )
);

drop policy if exists "project owners manage collaborators" on public.project_collaborators;
create policy "project members read collaborator list" on public.project_collaborators
for select to authenticated using (private.is_project_member(project_id));
create policy "project owners manage collaborators" on public.project_collaborators
for all to authenticated using (
  exists(select 1 from public.projects p where p.id=project_id and p.user_id=(select auth.uid()))
) with check (
  exists(select 1 from public.projects p where p.id=project_id and p.user_id=(select auth.uid()))
);

drop policy if exists "project owners manage invitations" on public.project_invitations;
create policy "project owners manage invitations" on public.project_invitations
for all to authenticated using (
  exists(select 1 from public.projects p where p.id=project_id and p.user_id=(select auth.uid()))
) with check (
  exists(select 1 from public.projects p where p.id=project_id and p.user_id=(select auth.uid()))
);

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.accept_project_invitation(invitation_token text)
returns uuid language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare
  invitation public.project_invitations%rowtype;
  current_email text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select lower(email) into current_email from auth.users where id = auth.uid();
  select * into invitation
  from public.project_invitations
  where token_hash = encode(digest(invitation_token, 'sha256'), 'hex')
    and accepted_at is null and expires_at > timezone('utc', now())
  for update;
  if not found then raise exception 'Invitation is invalid or expired'; end if;
  if current_email is null or current_email <> invitation.email then
    raise exception 'Sign in with the invited email address';
  end if;
  insert into public.project_collaborators(project_id,user_id,role,invited_by)
  values(invitation.project_id,auth.uid(),invitation.role,invitation.invited_by)
  on conflict(project_id,user_id) do nothing;
  update public.project_invitations set accepted_at=timezone('utc',now()) where id=invitation.id;
  return invitation.project_id;
end;
$$;

revoke all on function private.accept_project_invitation(text) from public, anon;
grant execute on function private.accept_project_invitation(text) to authenticated;
revoke all on function private.is_project_member(uuid) from public, anon;
revoke all on function private.project_member_role(uuid) from public, anon;
grant execute on function private.is_project_member(uuid) to authenticated;
grant execute on function private.project_member_role(uuid) to authenticated;


-- Private Realtime channels: only project members can join, publish presence, or broadcast.
drop policy if exists "project members receive collaboration realtime" on realtime.messages;
create policy "project members receive collaboration realtime"
on realtime.messages for select to authenticated
using (
  extension in ('broadcast','presence')
  and exists (
    select 1 from public.projects p
    where realtime.topic() = 'project:' || p.id::text
      and private.is_project_member(p.id)
  )
);
drop policy if exists "project members publish collaboration realtime" on realtime.messages;
create policy "project members publish collaboration realtime"
on realtime.messages for insert to authenticated
with check (
  extension in ('broadcast','presence')
  and exists (
    select 1 from public.projects p
    where realtime.topic() = 'project:' || p.id::text
      and private.is_project_member(p.id)
  )
);


-- Invitees can only see their own pending invitation and accept it once.
drop policy if exists "invitees read their invitation" on public.project_invitations;
create policy "invitees read their invitation"
on public.project_invitations for select to authenticated
using (email = lower((select auth.jwt() ->> 'email')));

drop policy if exists "invitees accept their invitation" on public.project_invitations;
create policy "invitees accept their invitation"
on public.project_invitations for update to authenticated
using (
  email = lower((select auth.jwt() ->> 'email'))
  and accepted_at is null
  and expires_at > timezone('utc', now())
)
with check (
  email = lower((select auth.jwt() ->> 'email'))
  and accepted_at is not null
);

grant select on public.project_invitations to authenticated;
revoke update on public.project_invitations from authenticated;
grant update (accepted_at) on public.project_invitations to authenticated;

drop policy if exists "invitees join invited project" on public.project_collaborators;
create policy "invitees join invited project"
on public.project_collaborators for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.project_invitations i
    where i.project_id = project_collaborators.project_id
      and i.email = lower((select auth.jwt() ->> 'email'))
      and i.role = project_collaborators.role
      and i.invited_by = project_collaborators.invited_by
      and i.accepted_at is null
      and i.expires_at > timezone('utc', now())
  )
);
drop function if exists private.accept_project_invitation(text);


create or replace function public.accept_project_invitation(invitation_token text)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  invitation public.project_invitations%rowtype;
  current_email text;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  current_email := lower((select auth.jwt() ->> 'email'));
  select * into invitation
  from public.project_invitations
  where token_hash = encode(digest(invitation_token, 'sha256'), 'hex')
    and email = current_email
    and accepted_at is null
    and expires_at > timezone('utc', now())
  for update;
  if not found then raise exception 'Invitation is invalid or expired'; end if;
  insert into public.project_collaborators(project_id,user_id,role,invited_by)
  values(invitation.project_id,(select auth.uid()),invitation.role,invitation.invited_by)
  on conflict(project_id,user_id) do update set role=excluded.role;
  update public.project_invitations set accepted_at=timezone('utc',now()) where id=invitation.id;
  return invitation.project_id;
end;
$$;
revoke all on function public.accept_project_invitation(text) from public, anon;
grant execute on function public.accept_project_invitation(text) to authenticated;
