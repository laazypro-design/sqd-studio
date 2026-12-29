-- Let authenticated project members download audio belonging to their shared project.
-- Upload/update/delete remain restricted to each user's own storage prefix.
drop policy if exists "owners read private project audio" on storage.objects;
create policy "owners and project members read private project audio"
on storage.objects for select to authenticated
using (
  bucket_id = 'project-audio'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or (
      (storage.foldername(name))[2] is not null
      and private.is_project_member(((storage.foldername(name))[2])::uuid)
    )
  )
);
