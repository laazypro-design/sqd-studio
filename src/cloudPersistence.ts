import type { SupabaseClient } from '@supabase/supabase-js'
import type { StoredProject, StoredTrack } from './persistence'

type CloudTrack = Omit<StoredTrack, 'blob'> & { storagePath: string; contentHash: string }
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

export class ProjectVersionConflictError extends Error {
  constructor() {
    super('Ce projet a été modifié par un autre collaborateur. Recharge la dernière version avant de réessayer.')
    this.name = 'ProjectVersionConflictError'
  }
}

export async function saveProjectToCloud(
  client: SupabaseClient,
  project: StoredProject,
  userId: string,
  expectedUpdatedAt?: string,
): Promise<string> {
  const { data: existingProject, error: lookupError } = await client
    .from('projects')
    .select('id,user_id,updated_at,timeline_state')
    .eq('id', project.id)
    .maybeSingle()
  if (lookupError) throw lookupError

  if (existingProject && existingProject.user_id == null) throw new Error('Propriétaire du projet introuvable.')
  if (existingProject && (!expectedUpdatedAt || new Date(expectedUpdatedAt).getTime() !== new Date(existingProject.updated_at).getTime())) {
    throw new ProjectVersionConflictError()
  }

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

  const saveId = crypto.randomUUID()
  const tracks: CloudTrack[] = []
  const uploadedPaths: string[] = []
  let committed = false
  try {
    const previousTracks = (existingProject?.timeline_state?.tracks || []) as CloudTrack[]
    for (const track of project.tracks) {
      // Hash the actual bytes so unchanged clips keep their cloud object and do not upload again.
      const digest = await crypto.subtle.digest('SHA-256', await track.blob.arrayBuffer())
      const contentHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      const previous = previousTracks.find(item => item.id === track.id)
      const { blob, ...metadata } = track
      if (previous?.contentHash === contentHash && previous.storagePath) {
        tracks.push({ ...metadata, storagePath: previous.storagePath, contentHash })
        continue
      }
      // Versioned object paths prevent an uncommitted concurrent save from overwriting live audio.
      const storagePath = userId + '/' + project.id + '/' + track.id + '/' + saveId + '.' + extensionFor(track)
      const { error: uploadError } = await client.storage.from('project-audio').upload(storagePath, track.blob, {
        upsert: false,
        contentType: track.blob.type || 'application/octet-stream',
      })
      if (uploadError) throw uploadError
      uploadedPaths.push(storagePath)
      tracks.push({ ...metadata, storagePath, contentHash })
    }

    const assets = tracks.map(track => ({
      project_id: project.id,
      user_id: userId,
      storage_path: track.storagePath,
      file_name: track.name,
      mime_type: project.tracks.find(item => item.id === track.id)?.blob.type || 'application/octet-stream',
      size_bytes: project.tracks.find(item => item.id === track.id)?.blob.size || 0,
    }))
    // Prepare asset metadata before committing the project pointer. If this fails,
    // the previous project snapshot continues to reference intact audio objects.
    if (assets.length) {
      const { error: assetError } = await client.from('project_assets').upsert(assets, { onConflict: 'storage_path' })
      if (assetError) throw assetError
    }

    const nextUpdatedAt = new Date(Math.max(Date.now(), existingProject ? new Date(existingProject.updated_at).getTime() + 1 : 0)).toISOString()
    const updateQuery = client.from('projects').update({
      name: project.name.trim().slice(0, 120) || 'Sans titre',
      bpm: project.bpm,
      time_signature: project.meter,
      timeline_state: { tracks, meter: project.meter, mastering: project.mastering, youtubeVideoId: project.youtubeVideoId },
      updated_at: nextUpdatedAt,
    }).eq('id', project.id)
    const conditionalUpdate = existingProject
      ? updateQuery.eq('updated_at', existingProject.updated_at)
      : updateQuery
    const { data: savedRows, error: finalProjectError } = await conditionalUpdate.select('id')
    if (finalProjectError) throw finalProjectError
    if (!savedRows?.length) throw new ProjectVersionConflictError()
    committed = true

    const { data: existingAssets, error: existingAssetsError } = await client
      .from('project_assets').select('storage_path').eq('project_id', project.id).eq('user_id', userId)
    if (existingAssetsError) throw existingAssetsError
    const currentPaths = new Set(tracks.map(track => track.storagePath))
    const stalePaths = (existingAssets || []).map(asset => asset.storage_path as string).filter(path => !currentPaths.has(path))
    if (stalePaths.length) {
      // The new snapshot is already committed. Cleanup is best-effort: a cleanup
      // failure must not make the caller believe the save failed or reuse an old version.
      const { error: removeError } = await client.storage.from('project-audio').remove(stalePaths)
      if (removeError) {
        console.warn('Cloud audio cleanup deferred:', removeError.message)
      } else {
        const { error: deleteAssetsError } = await client.from('project_assets').delete().eq('project_id', project.id).eq('user_id', userId).in('storage_path', stalePaths)
        if (deleteAssetsError) console.warn('Cloud asset metadata cleanup deferred:', deleteAssetsError.message)
      }
    }
    return nextUpdatedAt
  } catch (error) {
    if (!committed && uploadedPaths.length) {
      await client.from('project_assets').delete().eq('project_id', project.id).eq('user_id', userId).in('storage_path', uploadedPaths)
      await client.storage.from('project-audio').remove(uploadedPaths)
    }
    // A failed first save may have created an empty project row; keep it so the user can retry safely.
    throw error
  }
}

export async function loadCloudProject(
  client: SupabaseClient,
  projectId: string,
  currentTracks: StoredTrack[] = [],
): Promise<StoredProject | null> {
  const { data: row, error } = await client.from('projects')
    .select('id,name,bpm,time_signature,timeline_state,updated_at')
    .eq('id', projectId)
    .maybeSingle()
  if (error) throw error
  if (!row) return null

  const cloudRow = row as CloudProjectRow
  const tracks: StoredTrack[] = []
  for (const track of cloudRow.timeline_state?.tracks || []) {
    const current = currentTracks.find(item => item.id === track.id)
    let blob: Blob
    if (current && track.contentHash) {
      const digest = await crypto.subtle.digest('SHA-256', await current.blob.arrayBuffer())
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      if (hash === track.contentHash) {
        blob = current.blob
      } else {
        const { data, error: downloadError } = await client.storage.from('project-audio').download(track.storagePath)
        if (downloadError) throw downloadError
        blob = data
      }
    } else {
      const { data, error: downloadError } = await client.storage.from('project-audio').download(track.storagePath)
      if (downloadError) throw downloadError
      blob = data
    }
    const { storagePath, contentHash, ...metadata } = track
    tracks.push({ ...metadata, blob })
  }
  return {
    id: cloudRow.id,
    name: cloudRow.name,
    updatedAt: new Date(cloudRow.updated_at).getTime(),
    tracks,
    bpm: cloudRow.bpm,
    meter: cloudRow.time_signature || cloudRow.timeline_state?.meter || '4/4',
    mastering: cloudRow.timeline_state?.mastering,
    youtubeVideoId: cloudRow.timeline_state?.youtubeVideoId,
  }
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
      const { storagePath, contentHash, ...metadata } = track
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
