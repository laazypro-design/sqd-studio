-- Repair collaboration table privileges and make owner checks independent of nested RLS.
create or replace function private.is_project_owner(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = target_project
      and p.user_id = (select auth.uid())
  );
$$;

revoke all on function private.is_project_owner(uuid) from public, anon;
grant execute on function private.is_project_owner(uuid) to authenticated;
grant usage on schema private to authenticated;

-- Table privileges are separate from RLS policies and must be granted explicitly.
grant select, insert, update, delete on public.project_collaborators to authenticated;
grant select, insert, update, delete on public.project_invitations to authenticated;

drop policy if exists "project owners manage collaborators" on public.project_collaborators;
create policy "project owners manage collaborators"
on public.project_collaborators
for all to authenticated
using (private.is_project_owner(project_id))
with check (private.is_project_owner(project_id));

drop policy if exists "project owners manage invitations" on public.project_invitations;
create policy "project owners manage invitations"
on public.project_invitations
for all to authenticated
using (private.is_project_owner(project_id))
with check (private.is_project_owner(project_id));

drop policy if exists "project members read collaborator list" on public.project_collaborators;
create policy "project members read collaborator list"
on public.project_collaborators
for select to authenticated
using (private.is_project_member(project_id));

drop policy if exists "invitees join invited project" on public.project_collaborators;
create policy "invitees join invited project"
on public.project_collaborators
for insert to authenticated
with check (
  user_id = (select auth.uid())
  and exists (
    select 1
    from public.project_invitations i
    where i.project_id = project_collaborators.project_id
      and i.email = lower((select auth.jwt() ->> 'email'))
      and i.role = project_collaborators.role
      and i.invited_by = project_collaborators.invited_by
      and i.accepted_at is null
      and i.expires_at > now()
  )
);
