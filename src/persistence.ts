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
const DB_NAME = 'sqd-studio-v1', STORE = 'projects';
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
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
export async function saveProject(project: StoredProject): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ ...project, updatedAt: Date.now() });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
export const newProject = (name = 'Nouveau projet'): StoredProject => ({
  id: crypto.randomUUID(), name, updatedAt: Date.now(), tracks: [], bpm: 120, meter: '4/4'
});
