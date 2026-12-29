-- Keep the audio bucket private and isolate each user's files by the first path segment.
-- Project ownership remains enforced by public.projects and project_assets RLS.
drop policy if exists "owners read private project audio" on storage.objects;
create policy "owners read private project audio"
on storage.objects for select to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "owners upload private project audio" on storage.objects;
create policy "owners upload private project audio"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "owners update private project audio" on storage.objects;
create policy "owners update private project audio"
on storage.objects for update to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "owners delete private project audio" on storage.objects;
create policy "owners delete private project audio"
on storage.objects for delete to authenticated
using (
  bucket_id = 'project-audio'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);
