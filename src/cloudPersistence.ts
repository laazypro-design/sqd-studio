import type { SupabaseClient } from '@supabase/supabase-js'
import type { StoredProject, StoredTrack } from './persistence'

type CloudTrack = Omit<StoredTrack, 'blob'> & { storagePath: string }
type CloudProjectRow = {
  id: string
  name: string
  bpm: number
  time_signature: string
  timeline_state: { tracks?: CloudTrack[]; meter?: string }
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
  const { error: initialProjectError } = await client.from('projects').upsert({
    id: project.id,
    user_id: userId,
    name: project.name.trim().slice(0, 120) || 'Sans titre',
    bpm: project.bpm,
    time_signature: project.meter,
    timeline_state: { tracks: [], meter: project.meter },
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id' })
  if (initialProjectError) throw initialProjectError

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

  const { error: finalProjectError } = await client.from('projects').update({
    timeline_state: { tracks, meter: project.meter },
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
    })
  }
  return result
}
