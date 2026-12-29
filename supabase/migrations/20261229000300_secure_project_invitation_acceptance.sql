-- Harden invitation acceptance and perform the membership transition atomically.
-- The private SECURITY DEFINER function is restricted to authenticated callers
-- and verifies both the token and the signed-in account email.
create or replace function private.accept_project_invitation(invitation_token text)
returns uuid
language plpgsql
security definer
set search_path = public, auth, extensions, pg_temp
as $$
declare
  invitation public.project_invitations%rowtype;
  current_user_id uuid;
  current_email text;
begin
  current_user_id := auth.uid();
  if current_user_id is null then
    raise exception 'Connecte-toi avec le compte invité pour accepter cette invitation.';
  end if;

  current_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if current_email = '' then
    raise exception 'Impossible de vérifier l’adresse e-mail du compte connecté.';
  end if;

  select * into invitation
  from public.project_invitations
  where token_hash = encode(extensions.digest(invitation_token, 'sha256'), 'hex')
    and email = current_email
    and accepted_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invitation introuvable, déjà utilisée ou expirée. Vérifie le compte e-mail connecté.';
  end if;

  insert into public.project_collaborators(project_id, user_id, role, invited_by)
  values (invitation.project_id, current_user_id, invitation.role, invitation.invited_by)
  on conflict (project_id, user_id) do update set role = excluded.role;

  update public.project_invitations
  set accepted_at = now()
  where id = invitation.id;

  return invitation.project_id;
end;
$$;

revoke all on function private.accept_project_invitation(text) from public, anon;
grant execute on function private.accept_project_invitation(text) to authenticated;

create or replace function public.accept_project_invitation(invitation_token text)
returns uuid
language sql
security invoker
set search_path = public, pg_temp
as $$
  select private.accept_project_invitation(invitation_token);
$$;

revoke all on function public.accept_project_invitation(text) from public, anon;
grant execute on function public.accept_project_invitation(text) to authenticated;
