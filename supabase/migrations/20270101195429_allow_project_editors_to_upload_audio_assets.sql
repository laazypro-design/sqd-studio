-- Allow project editors to save their own uploaded audio assets without changing project ownership.
-- Each collaborator keeps audio under their own auth.uid()/project_id/ prefix.

drop policy if exists "owners create project assets" on public.project_assets;
drop policy if exists "owners update project assets" on public.project_assets;
drop policy if exists "owners delete project assets" on public.project_assets;

create policy "owners and editors create project assets"
on public.project_assets for insert to authenticated
with check (
  user_id = (select auth.uid())
  and storage_path like (select auth.uid())::text || '/' || project_id::text || '/%'
  and (
    exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    or private.project_member_role(project_id) = 'editor'
  )
);

create policy "owners and editors update own project assets"
on public.project_assets for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    or private.project_member_role(project_id) = 'editor'
  )
)
with check (
  user_id = (select auth.uid())
  and storage_path like (select auth.uid())::text || '/' || project_id::text || '/%'
  and (
    exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    or private.project_member_role(project_id) = 'editor'
  )
);

create policy "owners and editors delete own project assets"
on public.project_assets for delete to authenticated
using (
  user_id = (select auth.uid())
  and (
    exists(select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
    or private.project_member_role(project_id) = 'editor'
  )
);

drop policy if exists "owners upload private project audio" on storage.objects;
drop policy if exists "owners update private project audio" on storage.objects;
drop policy if exists "owners delete private project audio" on storage.objects;

create policy "owners and editors upload private project audio"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(name))[2]
        and p.user_id = (select auth.uid())
    )
    or private.project_member_role(((storage.foldername(name))[2])::uuid) = 'editor'
  )
);

create policy "owners and editors update private project audio"
on storage.objects for update to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(name))[2]
        and p.user_id = (select auth.uid())
    )
    or private.project_member_role(((storage.foldername(name))[2])::uuid) = 'editor'
  )
)
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(name))[2]
        and p.user_id = (select auth.uid())
    )
    or private.project_member_role(((storage.foldername(name))[2])::uuid) = 'editor'
  )
);

create policy "owners and editors delete private project audio"
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and (storage.foldername(name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(name))[2]
        and p.user_id = (select auth.uid())
    )
    or private.project_member_role(((storage.foldername(name))[2])::uuid) = 'editor'
  )
);
