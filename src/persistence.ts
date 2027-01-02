export type AutomationPoint = { time: number; value: number }
export type TrackEffects = {
  tone: number
  echo: number
  reverb: number
  pan: number
}
export type StoredTrack = {
  id: string; name: string; blob: Blob; duration: number; color: string;
  volume: number; muted: boolean; solo: boolean; offset: number;
  fadeIn?: number
  fadeOut?: number
  trimStart?: number
  trimEnd?: number
  effects?: TrackEffects
  volumeAutomation?: AutomationPoint[]
  effectAutomation?: { time: number; tone?: number; echo?: number; reverb?: number }[]
  pitchCorrection?: { enabled: boolean; key: string; scale: 'major' | 'minor' | 'chromatic'; amount: number; speed: number; preset: string }
  midiNotes?: { id: string; note: number; start: number; duration: number; velocity: number }[]
}
export type CollaborationMode = 'invite_only' | 'link'
export type CollaboratorRole = 'owner' | 'editor' | 'recorder' | 'listener'
export type MasteringSettings = { preset: 'clean' | 'warm' | 'loud' | 'custom'; intensity: number; bass: number; presence: number; loudness: number }
export type StoredProject = {
  id: string; name: string; updatedAt: number; tracks: StoredTrack[]; bpm: number; meter: string;
  collaboration?: { mode: CollaborationMode; linkEnabled: boolean; linkToken?: string; }
  mastering?: MasteringSettings
  youtubeVideoId?: string
}
const DB_NAME = 'sqd-studio-v1', STORE = 'projects', BACKUPS = 'project-backups';
export type ProjectBackup = { backupId:string; projectId:string; createdAt:number; project:StoredProject }
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db=request.result
      if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'id'})
      if(!db.objectStoreNames.contains(BACKUPS))db.createObjectStore(BACKUPS,{keyPath:'backupId'})
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function listProjects(): Promise<StoredProject[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    req.onsuccess = () => resolve((req.result as StoredProject[]).sort((a,b) => b.updatedAt-a.updatedAt));
    req.onerror = () => reject(req.error);
  });
}
const backupSignature=(project:StoredProject)=>JSON.stringify({
  name:project.name,bpm:project.bpm,meter:project.meter,mastering:project.mastering,youtubeVideoId:project.youtubeVideoId,
  tracks:project.tracks.map(track=>({id:track.id,name:track.name,size:track.blob.size,type:track.blob.type,duration:track.duration,offset:track.offset,trimStart:track.trimStart,trimEnd:track.trimEnd,volume:track.volume,muted:track.muted,solo:track.solo,fadeIn:track.fadeIn,fadeOut:track.fadeOut,effects:track.effects,volumeAutomation:track.volumeAutomation,effectAutomation:track.effectAutomation,pitchCorrection:track.pitchCorrection,midiNotes:track.midiNotes}))
})
export async function saveProject(project: StoredProject): Promise<void> {
  const db=await openDb()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([STORE,BACKUPS],'readwrite')
    const projects=tx.objectStore(STORE),backups=tx.objectStore(BACKUPS)
    const request=projects.get(project.id)
    request.onsuccess=()=>{
      const previous=request.result as StoredProject|undefined
      if(previous&&backupSignature(previous)!==backupSignature(project)){
        const all=backups.getAll()
        all.onsuccess=()=>{
          const existing=(all.result as ProjectBackup[]).filter(item=>item.projectId===project.id).sort((a,b)=>b.createdAt-a.createdAt)
          backups.put({backupId:crypto.randomUUID(),projectId:project.id,createdAt:Date.now(),project:previous} satisfies ProjectBackup)
          existing.slice(4).forEach(item=>backups.delete(item.backupId))
        }
      }
      projects.put({...project,updatedAt:Date.now()})
    }
    tx.oncomplete=()=>resolve()
    tx.onerror=()=>reject(tx.error)
    tx.onabort=()=>reject(tx.error)
  })
}
export async function listProjectBackups(projectId:string):Promise<ProjectBackup[]>{
  const db=await openDb()
  return new Promise((resolve,reject)=>{
    const request=db.transaction(BACKUPS,'readonly').objectStore(BACKUPS).getAll()
    request.onsuccess=()=>resolve((request.result as ProjectBackup[]).filter(item=>item.projectId===projectId).sort((a,b)=>b.createdAt-a.createdAt))
    request.onerror=()=>reject(request.error)
  })
}
export async function restoreProjectBackup(backupId:string):Promise<StoredProject>{
  const db=await openDb()
  return new Promise((resolve,reject)=>{
    const request=db.transaction(BACKUPS,'readonly').objectStore(BACKUPS).get(backupId)
    request.onsuccess=()=>{const backup=request.result as ProjectBackup|undefined;if(!backup){reject(new Error('Sauvegarde introuvable.'));return}resolve(backup.project)}
    request.onerror=()=>reject(request.error)
  })
}
export async function deleteProject(id: string): Promise<void> {
  const db=await openDb()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([STORE,BACKUPS],'readwrite')
    tx.objectStore(STORE).delete(id)
    const backups=tx.objectStore(BACKUPS)
    const request=backups.getAll()
    request.onsuccess=()=>{(request.result as ProjectBackup[]).filter(item=>item.projectId===id).forEach(item=>backups.delete(item.backupId))}
    tx.oncomplete=()=>resolve()
    tx.onerror=()=>reject(tx.error)
    tx.onabort=()=>reject(tx.error)
  })
}
export const newProject = (name = 'Nouveau projet'): StoredProject => ({
  id: crypto.randomUUID(), name, updatedAt: Date.now(), tracks: [], bpm: 120, meter: '4/4'
});
