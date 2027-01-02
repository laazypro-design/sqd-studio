-- Qualify storage.objects.name explicitly: inside the EXISTS subquery,
-- an unqualified "name" resolves to projects.name instead of the object path.
drop policy if exists "owners and editors upload private project audio" on storage.objects;
drop policy if exists "owners and editors update private project audio" on storage.objects;
drop policy if exists "owners and editors delete private project audio" on storage.objects;

create policy "owners and editors upload private project audio"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = auth.uid()::text
  and (storage.foldername(storage.objects.name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2]
        and p.user_id = auth.uid()
    )
    or private.project_member_role(((storage.foldername(storage.objects.name))[2])::uuid) = 'editor'
  )
);

create policy "owners and editors update private project audio"
on storage.objects for update to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = auth.uid()::text
  and (storage.foldername(storage.objects.name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2]
        and p.user_id = auth.uid()
    )
    or private.project_member_role(((storage.foldername(storage.objects.name))[2])::uuid) = 'editor'
  )
)
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = auth.uid()::text
  and (storage.foldername(storage.objects.name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2]
        and p.user_id = auth.uid()
    )
    or private.project_member_role(((storage.foldername(storage.objects.name))[2])::uuid) = 'editor'
  )
);

create policy "owners and editors delete private project audio"
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = auth.uid()::text
  and (storage.foldername(storage.objects.name))[2] is not null
  and (
    exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2]
        and p.user_id = auth.uid()
    )
    or private.project_member_role(((storage.foldername(storage.objects.name))[2])::uuid) = 'editor'
  )
);
