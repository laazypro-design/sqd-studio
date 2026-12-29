import type { SupabaseClient } from '@supabase/supabase-js'
import type { CollaboratorRole } from './persistence'

export type ProjectCollaborator = {
  project_id: string
  user_id: string
  role: Exclude<CollaboratorRole, 'owner'>
  created_at: string
}
export type ProjectInvitation = {
  id: string
  project_id: string
  email: string
  role: Exclude<CollaboratorRole, 'owner'>
  expires_at: string
  accepted_at: string | null
  created_at: string
}

const hashToken = async (token: string) => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('')
}

export async function createProjectInvitation(
  client: SupabaseClient,
  projectId: string,
  email: string,
  role: Exclude<CollaboratorRole, 'owner'>,
) {
  const normalizedEmail = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new Error('Adresse e-mail invalide.')
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32))
  const token = Array.from(tokenBytes, value => value.toString(16).padStart(2, '0')).join('')
  const tokenHash = await hashToken(token)
  const { data: user } = await client.auth.getUser()
  if (!user.user) throw new Error('Connecte-toi pour inviter un collaborateur.')
  const { error } = await client.from('project_invitations').insert({
    project_id: projectId,
    email: normalizedEmail,
    role,
    token_hash: tokenHash,
    invited_by: user.user.id,
  })
  if (error) throw error
  const url = new URL(window.location.href)
  url.searchParams.set('invite', token)
  return { url: url.toString(), email: normalizedEmail, role }
}

export async function listProjectCollaborators(client: SupabaseClient, projectId: string) {
  const { data, error } = await client.from('project_collaborators')
    .select('project_id,user_id,role,created_at').eq('project_id', projectId).order('created_at')
  if (error) throw error
  return (data || []) as ProjectCollaborator[]
}

export async function listProjectInvitations(client: SupabaseClient, projectId: string) {
  const { data, error } = await client.from('project_invitations')
    .select('id,project_id,email,role,expires_at,accepted_at,created_at')
    .eq('project_id', projectId).is('accepted_at', null).order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as ProjectInvitation[]
}

export async function revokeProjectInvitation(client: SupabaseClient, invitationId: string) {
  const { error } = await client.from('project_invitations').delete().eq('id', invitationId)
  if (error) throw error
}

export async function removeProjectCollaborator(client: SupabaseClient, projectId: string, userId: string) {
  const { error } = await client.from('project_collaborators').delete().eq('project_id', projectId).eq('user_id', userId)
  if (error) throw error
}

export async function acceptProjectInvitation(client: SupabaseClient, token: string) {
  const { data, error } = await client.schema('private').rpc('accept_project_invitation', { invitation_token: token })
  if (error) throw error
  return data as string
}
