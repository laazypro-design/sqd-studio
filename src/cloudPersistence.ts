import type { SupabaseClient } from '@supabase/supabase-js'
import type { StoredProject, StoredTrack } from './persistence'

type CloudTrack = Omit<StoredTrack, 'blob'> & { storagePath: string }
type CloudProjectRow = {
  id: string
  name: string
  bpm: number
  time_signature: string
  timeline_state: { tracks?: CloudTrack[]; meter?: string; mastering?: StoredProject['mastering']; youtubeVideoId?: string }
  updated_at: string
}

const extensionFor = (track: StoredTrack) => {
  const name = track.name.toLowerCase()
  const match = name.match(/\.(mp3|wav|m4a|ogg|flac|aac|webm)$/)
  if (match) return match[1]
  if (track.blob.type.includes('wav')) return 'wav'
  if (track.blob.type.includes('mpeg')) return 'mp3'
  if (track.blob.type.includes('ogg')) return 'ogg'
  if (track.blob.type.includes('mp4')) return 'm4a'
  return 'webm'
}

export async function saveProjectToCloud(client: SupabaseClient, project: StoredProject, userId: string) {
  // Keep the original owner_id intact. Editors may update an existing project,
  // but must never upsert it with their own user_id (which attempts an INSERT).
  const { data: existingProject, error: lookupError } = await client
    .from('projects')
    .select('id,user_id')
    .eq('id', project.id)
    .maybeSingle()
  if (lookupError) throw lookupError

  if (!existingProject) {
    const { error: createError } = await client.from('projects').insert({
      id: project.id,
      user_id: userId,
      name: project.name.trim().slice(0, 120) || 'Sans titre',
      bpm: project.bpm,
      time_signature: project.meter,
      timeline_state: { tracks: [], meter: project.meter, mastering: project.mastering, youtubeVideoId: project.youtubeVideoId },
      updated_at: new Date().toISOString(),
    })
    if (createError) throw createError
  }

  const tracks: CloudTrack[] = []
  for (const track of project.tracks) {
    const storagePath = userId + '/' + project.id + '/' + track.id + '.' + extensionFor(track)
    const { error: uploadError } = await client.storage.from('project-audio').upload(storagePath, track.blob, {
      upsert: true,
      contentType: track.blob.type || 'application/octet-stream',
    })
    if (uploadError) throw uploadError
    const { blob, ...metadata } = track
    tracks.push({ ...metadata, storagePath })
  }

  if (tracks.length) {
    const assets = tracks.map(track => ({
      project_id: project.id,
      user_id: userId,
      storage_path: track.storagePath,
      file_name: track.name,
      mime_type: project.tracks.find(item => item.id === track.id)?.blob.type || 'application/octet-stream',
      size_bytes: project.tracks.find(item => item.id === track.id)?.blob.size || 0,
    }))
    const { error: assetError } = await client.from('project_assets').upsert(assets, { onConflict: 'storage_path' })
    if (assetError) throw assetError
  }

  // Remove storage objects and metadata for tracks deleted from the local project.
  const { data: existingAssets, error: existingAssetsError } = await client
    .from('project_assets')
    .select('storage_path')
    .eq('project_id', project.id)
    .eq('user_id', userId)
  if (existingAssetsError) throw existingAssetsError

  const currentPaths = new Set(tracks.map(track => track.storagePath))
  const stalePaths = (existingAssets || [])
    .map(asset => asset.storage_path as string)
    .filter(path => !currentPaths.has(path))

  if (stalePaths.length) {
    const { error: removeError } = await client.storage.from('project-audio').remove(stalePaths)
    if (removeError) throw removeError
    const { error: deleteAssetsError } = await client
      .from('project_assets')
      .delete()
      .eq('project_id', project.id)
      .eq('user_id', userId)
      .in('storage_path', stalePaths)
    if (deleteAssetsError) throw deleteAssetsError
  }

  const { error: finalProjectError } = await client.from('projects').update({
    name: project.name.trim().slice(0, 120) || 'Sans titre',
    bpm: project.bpm,
    time_signature: project.meter,
    timeline_state: { tracks, meter: project.meter, mastering: project.mastering, youtubeVideoId: project.youtubeVideoId },
    updated_at: new Date().toISOString(),
  }).eq('id', project.id)
  if (finalProjectError) throw finalProjectError
}

export async function listCloudProjects(client: SupabaseClient): Promise<StoredProject[]> {
  const { data: rows, error } = await client.from('projects')
    .select('id,name,bpm,time_signature,timeline_state,updated_at')
    .order('updated_at', { ascending: false })
  if (error) throw error

  const result: StoredProject[] = []
  for (const row of (rows || []) as CloudProjectRow[]) {
    const storedTracks: StoredTrack[] = []
    for (const track of row.timeline_state?.tracks || []) {
      const { data, error: downloadError } = await client.storage.from('project-audio').download(track.storagePath)
      if (downloadError) throw downloadError
      const { storagePath, ...metadata } = track
      storedTracks.push({ ...metadata, blob: data })
    }
    result.push({
      id: row.id,
      name: row.name,
      updatedAt: new Date(row.updated_at).getTime(),
      tracks: storedTracks,
      bpm: row.bpm,
      meter: row.time_signature || row.timeline_state?.meter || '4/4',
      mastering: row.timeline_state?.mastering,
      youtubeVideoId: row.timeline_state?.youtubeVideoId,
    })
  }
  return result
}

/**
 * Deletes a cloud project only when the signed-in user owns it.
 * Audio objects and their asset rows are removed before the project row.
 */
export async function deleteProjectFromCloud(client: SupabaseClient, projectId: string, userId: string) {
  const { data: project, error: projectError } = await client
    .from('projects')
    .select('id,user_id')
    .eq('id', projectId)
    .maybeSingle()
  if (projectError) throw projectError
  if (!project) throw new Error('Ce projet est introuvable dans le cloud.')
  if (project.user_id !== userId) {
    throw new Error('Seul le propriétaire peut supprimer définitivement ce projet partagé.')
  }

  const { data: assets, error: assetsError } = await client
    .from('project_assets')
    .select('storage_path')
    .eq('project_id', projectId)
  if (assetsError) throw assetsError

  const paths = (assets || []).map(asset => asset.storage_path as string)
  if (paths.length) {
    const { error: storageError } = await client.storage.from('project-audio').remove(paths)
    if (storageError) throw storageError
  }

  const { error: deleteAssetsError } = await client
    .from('project_assets')
    .delete()
    .eq('project_id', projectId)
  if (deleteAssetsError) throw deleteAssetsError

  const { error: deleteProjectError } = await client
    .from('projects')
    .delete()
    .eq('id', projectId)
    .eq('user_id', userId)
  if (deleteProjectError) throw deleteProjectError
}
