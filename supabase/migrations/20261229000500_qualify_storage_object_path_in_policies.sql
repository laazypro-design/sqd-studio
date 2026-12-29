-- Qualify storage.objects.name explicitly to avoid resolving "name" to projects.name.
drop policy if exists "owners upload private project audio" on storage.objects;
create policy "owners upload private project audio"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(storage.objects.name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "owners update private project audio" on storage.objects;
create policy "owners update private project audio"
on storage.objects for update to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(storage.objects.name))[2]
      and p.user_id = (select auth.uid())
  )
)
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(storage.objects.name))[2]
      and p.user_id = (select auth.uid())
  )
);

drop policy if exists "owners delete private project audio" on storage.objects;
create policy "owners delete private project audio"
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(storage.objects.name))[1] = (select auth.uid())::text
  and exists (
    select 1 from public.projects p
    where p.id::text = (storage.foldername(storage.objects.name))[2]
      and p.user_id = (select auth.uid())
  )
);
