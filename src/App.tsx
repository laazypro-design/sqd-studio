import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { AudioLines, CircleHelp, Disc3, Download, FileAudio, Headphones, Import, Layers3, Mic, MoreHorizontal, Pause, Play, Plus, Radio, Settings2, SlidersHorizontal, Sparkles, Square, Volume2, VolumeX, X, Zap, Copy, Trash2, FolderOpen, ZoomIn, ZoomOut, Scissors } from 'lucide-react'
import { deleteProject, listProjects, listProjectBackups, newProject, saveProject, type ProjectBackup, type StoredProject, type StoredTrack } from './persistence'
import { deleteProjectFromCloud, listCloudProjects, loadCloudProject, saveProjectToCloud } from './cloudPersistence'
import { exportWav, splitAudioBlob } from './audioEngine'
import { supabase } from './lib/supabase'
import { connectTrackEffects, updateTrackEffects, type TrackEffectNodes } from './liveEffects'
import { createStarterSample } from './sampleLibrary'
import { MidiStudio } from './MidiStudio'
import { ProdCrate } from './ProdCrate'
import { joinProjectRealtime, type CollaborationPresence } from './collaborationRealtime'
import { acceptProjectInvitation, createProjectInvitation, listProjectCollaborators, listProjectInvitations, removeProjectCollaborator, revokeProjectInvitation, type ProjectCollaborator, type ProjectInvitation } from './collaboration'

type Track = StoredTrack & { url: string }
type YouTubeResult = {
  videoId: string
  title: string
  channelTitle: string
  thumbnail: string
  publishedAt: string
}
const defaultEffects = { tone: 100, echo: 0, reverb: 0, pan: 0 }
const palette = ['#9b7bff', '#ff9d59', '#5ed7c1', '#ed7cb5', '#78a8ff']
const bars = Array.from({ length: 180 }, (_, i) => 12 + ((i * 37 + i * i * 13) % 70))
const clipStart = (t:StoredTrack) => Math.max(0,Math.min(t.duration,t.trimStart||0))
const clipEnd = (t:StoredTrack) => Math.max(clipStart(t),Math.min(t.duration,t.trimEnd??t.duration))
const clipDuration = (t:StoredTrack) => Math.max(0,clipEnd(t)-clipStart(t))
const fmt = (v:number) => { const s=Math.max(0,Math.floor(v)); return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0') }
const makeTrack = (blob:Blob,name:string,index:number,offset=0):Track => ({id:crypto.randomUUID(),name,blob,url:URL.createObjectURL(blob),duration:0,color:palette[index%palette.length],volume:100,muted:false,solo:false,offset})
const getYouTubeVideoId = (value:string):string|null => {
  try {
    const url = new URL(value.trim())
    const host = url.hostname.replace(/^www\./,'').toLowerCase()
    let id = ''
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || ''
    else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (url.pathname === '/watch') id = url.searchParams.get('v') || ''
      else if (/^\/(embed|shorts|live)\//.test(url.pathname)) id = url.pathname.split('/')[2] || ''
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
  } catch { return null }
}

export function StudioApp() {
  const [project,setProject]=useState<StoredProject>(()=>newProject())
  const [projects,setProjects]=useState<StoredProject[]>([])
  const [cloudUserId,setCloudUserId]=useState<string|null>(null)
  const [tracks,setTracks]=useState<Track[]>([]),[waveforms,setWaveforms]=useState<Record<string,number[]>>({})
  const [playing,setPlaying]=useState(false),[recording,setRecording]=useState(false)
  const [position,setPosition]=useState(0),[zoom,setZoom]=useState(1),[master,setMaster]=useState(82)
  const [tab,setTab]=useState('Pistes'),[notice,setNotice]=useState('Bienvenue dans ton studio.')
  const [saving,setSaving]=useState('Sauvegarde locale'),[renaming,setRenaming]=useState(false)
  const [showProjects,setShowProjects]=useState(false),[backupProject,setBackupProject]=useState<string|null>(null),[projectBackups,setProjectBackups]=useState<ProjectBackup[]>([]),[showYoutube,setShowYoutube]=useState(false),[showLibrary,setShowLibrary]=useState(false),[youtube,setYoutube]=useState('')
  const [youtubeQuery,setYoutubeQuery]=useState('')
  const [youtubeResults,setYoutubeResults]=useState<YouTubeResult[]>([])
  const [youtubeSearchBusy,setYoutubeSearchBusy]=useState(false)
  const [youtubeSearchError,setYoutubeSearchError]=useState('')
  const [selectedYoutubeId,setSelectedYoutubeId]=useState<string|null>(null)
  const [bpm,setBpm]=useState(120),[selected,setSelected]=useState<string|null>(null)
  const [snapEnabled,setSnapEnabled]=useState(true),[snapSubdivision,setSnapSubdivision]=useState(4)
  const [mastering,setMastering]=useState<import('./persistence').MasteringSettings>(()=>project.mastering||{preset:'clean',intensity:35,bass:0,presence:1,loudness:75})
  const [inviteEmail,setInviteEmail]=useState(''),[inviteRole,setInviteRole]=useState<'editor'|'recorder'|'listener'>('editor'),[inviteUrl,setInviteUrl]=useState(''),[collaborators,setCollaborators]=useState<ProjectCollaborator[]>([]),[invitations,setInvitations]=useState<ProjectInvitation[]>([]),[collabBusy,setCollabBusy]=useState(false),[onlineMembers,setOnlineMembers]=useState<CollaborationPresence[]>([])
  const audioContext=useRef<AudioContext|null>(null),effectNodes=useRef<Record<string,TrackEffectNodes>>({})
  const audio=useRef<Record<string,HTMLAudioElement|null>>({}),fileInput=useRef<HTMLInputElement>(null),removeRef=useRef<(id:string)=>void>(()=>{}),tracksRef=useRef<Track[]>([]),cloudVersions=useRef<Record<string,string>>({})
  const recorder=useRef<MediaRecorder|null>(null),chunks=useRef<Blob[]>([]),stream=useRef<MediaStream|null>(null)
  type EditSnapshot={projectId:string;tracks:Track[];bpm:number;master:number;mastering:import('./persistence').MasteringSettings}
  const history=useRef<{past:EditSnapshot[];future:EditSnapshot[];timer:number|null;restoring:boolean;lastKey:string}>({past:[],future:[],timer:null,restoring:false,lastKey:''})
  const [historyCount,setHistoryCount]=useState({undo:0,redo:0})
  const makeSnapshot=():EditSnapshot=>({projectId:project.id,tracks,bpm,master,mastering})
  const snapshotKey=(s:EditSnapshot)=>JSON.stringify({projectId:s.projectId,bpm:s.bpm,master:s.master,mastering:s.mastering,tracks:s.tracks.map(t=>({id:t.id,name:t.name,duration:t.duration,offset:t.offset,trimStart:t.trimStart,trimEnd:t.trimEnd,volume:t.volume,muted:t.muted,solo:t.solo,fadeIn:t.fadeIn,fadeOut:t.fadeOut,effects:t.effects,volumeAutomation:t.volumeAutomation,effectAutomation:t.effectAutomation,pitchCorrection:t.pitchCorrection,midiNotes:t.midiNotes,blobSize:t.blob.size,blobType:t.blob.type}))})
  const applySnapshot=(s:EditSnapshot)=>{
    history.current.restoring=true
    Object.values(audio.current).forEach(element=>element?.pause())
    tracks.forEach(track=>URL.revokeObjectURL(track.url))
    setTracks(s.tracks.map(track=>({...track,url:URL.createObjectURL(track.blob)})))
    setBpm(s.bpm);setMaster(s.master);setMastering(s.mastering)
    setSelected(current=>s.tracks.some(t=>t.id===current)?current:null)
    setNotice('Modification restaurée.')
  }
  const undo=()=>{
    const h=history.current
    if(h.timer!==null){window.clearTimeout(h.timer);h.timer=null}
    if(h.past.length<2)return
    const current=h.past.pop()!,previous=h.past[h.past.length-1]
    h.future.push(current);applySnapshot(previous)
    h.lastKey=snapshotKey(previous);setHistoryCount({undo:h.past.length-1,redo:h.future.length})
  }
  const redo=()=>{
    const h=history.current
    if(h.timer!==null){window.clearTimeout(h.timer);h.timer=null}
    if(!h.future.length)return
    const current=makeSnapshot(),next=h.future.pop()!
    h.past.push(current);applySnapshot(next)
    h.lastKey=snapshotKey(next);setHistoryCount({undo:h.past.length,redo:h.future.length})
  }

  const timer=useRef<number|null>(null),saveTimer=useRef<number|null>(null),dragging=useRef(false)
  const trimDrag=useRef<{id:string;edge:'start'|'end';pointerId:number;startX:number;initial:number;secondsPerPixel:number}|null>(null)
  const clipDrag=useRef<{id:string;pointerId:number;startX:number;initialOffset:number;secondsPerPixel:number}|null>(null)
  const snapTime=(time:number)=>{
    if(!snapEnabled)return Math.max(0,time)
    const grid=(60/Math.max(40,Math.min(240,bpm)))/snapSubdivision
    return Math.max(0,Math.round(time/grid)*grid)
  }
  const beginClipDrag=(event:React.PointerEvent<HTMLDivElement>,track:Track)=>{
    if((event.target as HTMLElement).closest('[role="slider"]'))return
    event.preventDefault();event.stopPropagation()
    const area=event.currentTarget.parentElement
    if(!area)return
    clipDrag.current={id:track.id,pointerId:event.pointerId,startX:event.clientX,initialOffset:track.offset,secondsPerPixel:(40/zoom)/Math.max(1,area.getBoundingClientRect().width)}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveClipDrag=(event:React.PointerEvent<HTMLDivElement>)=>{
    const drag=clipDrag.current
    if(!drag||drag.pointerId!==event.pointerId)return
    const next=snapTime(drag.initialOffset+(event.clientX-drag.startX)*drag.secondsPerPixel)
    setTracks(current=>current.map(item=>item.id===drag.id?{...item,offset:next}:item))
  }
  const endClipDrag=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(clipDrag.current?.pointerId===event.pointerId)clipDrag.current=null
  }
  const beginTrimDrag=(event:React.PointerEvent<HTMLSpanElement>,track:Track,edge:'start'|'end')=>{
    event.preventDefault();event.stopPropagation()
    const area=event.currentTarget.parentElement?.parentElement
    if(!area)return
    trimDrag.current={id:track.id,edge,pointerId:event.pointerId,startX:event.clientX,initial:edge==='start'?clipStart(track):clipEnd(track),secondsPerPixel:(40/zoom)/Math.max(1,area.getBoundingClientRect().width)}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveTrimDrag=(event:React.PointerEvent<HTMLSpanElement>)=>{
    const drag=trimDrag.current
    if(!drag||drag.pointerId!==event.pointerId)return
    const track=tracks.find(item=>item.id===drag.id)
    if(!track)return
    const delta=(event.clientX-drag.startX)*drag.secondsPerPixel
    const next=drag.edge==='start'
      ?Math.max(0,Math.min(clipEnd(track)-.05,drag.initial+delta))
      :Math.max(clipStart(track)+.05,Math.min(track.duration,drag.initial+delta))
    setTracks(current=>current.map(item=>item.id===drag.id?{...item,...(drag.edge==='start'?{trimStart:next}:{trimEnd:next})}:item))
  }
  const endTrimDrag=(event:React.PointerEvent<HTMLSpanElement>)=>{
    if(trimDrag.current?.pointerId===event.pointerId)trimDrag.current=null
  }
  const realtime=useRef<ReturnType<typeof joinProjectRealtime>|null>(null),remoteSync=useRef(false),seekRef=useRef<(value:number)=>void>(()=>{}),lastRealtimeBroadcast=useRef(0)
  useEffect(()=>{tracksRef.current=tracks},[tracks])
  const duration=Math.max(40,...tracks.map(t=>t.offset+clipDuration(t)))
  const soloExists=tracks.some(t=>t.solo)
  const activeTracks=useMemo(()=>tracks.filter(t=>!t.muted&&(!soloExists||t.solo)),[tracks,soloExists])

  const refreshCollaboration=useCallback(async()=>{
    if(!supabase||!cloudUserId)return
    try{
      const [members,pending]=await Promise.all([listProjectCollaborators(supabase,project.id),listProjectInvitations(supabase,project.id)])
      setCollaborators(members);setInvitations(pending)
    }catch{setNotice('Impossible de charger les collaborateurs. Vérifie que la migration de collaboration est appliquée et que tu es propriétaire du projet.')}
  },[cloudUserId,project.id])
  useEffect(()=>{if(tab==='Collaboration')void refreshCollaboration()},[tab,refreshCollaboration])
  useEffect(()=>{
    if(!supabase||!cloudUserId)return
    const client=supabase
    let active=true
    let leave:(()=>Promise<unknown>)|undefined
    void client.auth.getUser().then(({data})=>{
      if(!active||!data.user)return
      const session=joinProjectRealtime(client,project.id,{id:data.user.id,displayName:data.user.user_metadata?.display_name||data.user.email},members=>setOnlineMembers(members),signal=>{
        remoteSync.current=true
        seekRef.current(signal.time)
        if(signal.type==='project-updated'){
          void loadCloudProject(client,project.id,tracksRef.current).then(async latest=>{
            if(!latest)return
            remoteSync.current=true
            const currentById=new Map(tracksRef.current.map(track=>[track.id,track]))
            const nextTracks=latest.tracks.map(track=>{
              const current=currentById.get(track.id)
              return {...track,url:current&&current.blob===track.blob?current.url:URL.createObjectURL(track.blob)}
            })
            const retainedUrls=new Set(nextTracks.map(track=>track.url))
            tracksRef.current.forEach(track=>{if(!retainedUrls.has(track.url))URL.revokeObjectURL(track.url)})
            cloudVersions.current[latest.id]=new Date(latest.updatedAt).toISOString()
            setProject(latest)
            setTracks(nextTracks)
            setBpm(latest.bpm||120)
            setMastering(latest.mastering||{preset:'clean',intensity:35,bass:0,presence:1,loudness:75})
            window.setTimeout(()=>{remoteSync.current=false},1200)
            setNotice('Modifications reçues ; seules les pistes modifiées ont été rechargées.')
          }).catch(()=>setNotice('Mise à jour du collaborateur reçue, mais le rechargement cloud a échoué.'))
          return
        }
        if(signal.type==='transport'){
          setPlaying(Boolean(signal.playing))
          if(!signal.playing)Object.values(audio.current).forEach(element=>element?.pause())
        }
        window.setTimeout(()=>{remoteSync.current=false},400)
      })
      realtime.current=session
      leave=session.leave
    }).catch(()=>setNotice('Présence en direct indisponible pour le moment.'))
    return ()=>{active=false;realtime.current=null;setOnlineMembers([]);if(leave)void leave()}
  },[cloudUserId,project.id])

  useEffect(()=>{
    if(!tracks.length)return
    const context=audioContext.current || new AudioContext()
    audioContext.current=context
    const currentIds = new Set(tracks.map(track=>track.id))
    Object.entries(effectNodes.current).forEach(([id,nodes])=>{
      if(!currentIds.has(id)){
        nodes.source.disconnect()
        nodes.filter.disconnect()
        nodes.delay.disconnect()
        nodes.echoWet.disconnect()
        nodes.feedback.disconnect()
        nodes.panner.disconnect()
        nodes.convolver.disconnect()
        nodes.reverbWet.disconnect()
        delete effectNodes.current[id]
      }
    })
    tracks.forEach(track=>{
      const element=audio.current[track.id]
      if(element&&!effectNodes.current[track.id]){
        try{effectNodes.current[track.id]=connectTrackEffects(element,context)}catch{/* browser may already own this media element source */}
      }
    })
    tracks.forEach(track=>{const nodes=effectNodes.current[track.id];if(nodes)updateTrackEffects(nodes,track.effects||defaultEffects)})
  },[tracks])
  useEffect(()=>()=> {
    Object.values(effectNodes.current).forEach(nodes=>{
      nodes.source.disconnect()
      nodes.filter.disconnect()
      nodes.delay.disconnect()
      nodes.echoWet.disconnect()
      nodes.feedback.disconnect()
      nodes.panner.disconnect()
      nodes.convolver.disconnect()
      nodes.reverbWet.disconnect()
    })
    effectNodes.current={}
    if(audioContext.current){void audioContext.current.close();audioContext.current=null}
  },[])
  const waveformKey=tracks.map(t=>t.id+':'+t.blob.size).join('|')
  useEffect(()=>{
    let cancelled=false
    const context=new AudioContext()
    Promise.all(tracks.map(async track=>{
      try{
        const buffer=await context.decodeAudioData(await track.blob.arrayBuffer())
        const channel=buffer.getChannelData(0), peaks:number[]=[], bucket=Math.max(1,Math.floor(channel.length/180))
        for(let i=0;i<180;i++){let peak=0;for(let j=i*bucket;j<Math.min(channel.length,(i+1)*bucket);j++)peak=Math.max(peak,Math.abs(channel[j]));peaks.push(Math.max(5,Math.round(peak*100)))}
        return [track.id,peaks] as const
      }catch{return [track.id,bars] as const}
    })).then(entries=>{if(!cancelled)setWaveforms(Object.fromEntries(entries))}).finally(()=>{void context.close()})
    return()=>{cancelled=true}
  },[waveformKey])
  const refreshProjects=useCallback(async()=>{
    if (supabase && cloudUserId) {
      try {
        const cloud = await listCloudProjects(supabase)
        setProjects(cloud.sort((a,b)=>b.updatedAt-a.updatedAt))
        cloud.forEach(item=>{cloudVersions.current[item.id]=new Date(item.updatedAt).toISOString()})
        for (const item of cloud) await saveProject(item)
        setSaving('Projets chargés depuis le cloud')
      } catch (error) {
        setNotice('Impossible de charger les projets du cloud : '+(error instanceof Error?error.message:'erreur inconnue')+'. Vérifie ta connexion.')
        setProjects([])
      }
      return
    }
    try { setProjects(await listProjects()) }
    catch { setNotice('Connexion au cloud nécessaire pour accéder aux projets.') }
  },[cloudUserId])
  useEffect(()=>{
    if (!supabase) { void refreshProjects(); return }
    void supabase.auth.getSession().then(({data})=>setCloudUserId(data.session?.user.id||null))
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>setCloudUserId(session?.user.id||null))
    void refreshProjects()
    return ()=>{subscription.unsubscribe();tracks.forEach(t=>URL.revokeObjectURL(t.url));stream.current?.getTracks().forEach(t=>t.stop())}
  },[])
  useEffect(()=>{if(cloudUserId)void refreshProjects()},[cloudUserId,refreshProjects])
  useEffect(()=>{
    if(!cloudUserId||!supabase)return
    const client=supabase
    const token=new URLSearchParams(window.location.search).get('invite')
    if(!token)return
    void acceptProjectInvitation(client,token).then(async projectId=>{
      const sharedProjects=await listCloudProjects(client)
      const shared=sharedProjects.find(item=>item.id===projectId)
      if(!shared)throw new Error('Invitation acceptée, mais le projet partagé est introuvable. Demande au propriétaire de vérifier le partage.')
      await saveProject(shared)
      const url=new URL(window.location.href);url.searchParams.delete('invite');window.history.replaceState({},'',url.toString())
      setProject(shared)
      setTracks(shared.tracks.map(track=>({...track,url:URL.createObjectURL(track.blob)})))
      setBpm(shared.bpm||120)
      setProjects(current=>[shared,...current.filter(item=>item.id!==shared.id)])
      setNotice('Invitation acceptée. Le projet partagé est ouvert.')
    }).catch(error=>{
      const message=error&&typeof error==='object'&&'message' in error?String(error.message):'Erreur inconnue'
      setNotice('Impossible d’accepter cette invitation : '+message)
    })
  },[cloudUserId,refreshProjects])
  useEffect(()=>{
    if(remoteSync.current)return
    if(saveTimer.current) window.clearTimeout(saveTimer.current)
    setSaving('Enregistrement…')
    saveTimer.current=window.setTimeout(async()=>{
      const snapshot={...project, name:project.name.trim()||'Sans titre', bpm, mastering, tracks:tracks.map(({url,...t})=>t)}
      try {
        await saveProject(snapshot)
        setProjects(await listProjects())
        if (supabase && cloudUserId) {
          setSaving('Synchronisation cloud…')
          try { const version=await saveProjectToCloud(supabase,snapshot,cloudUserId,cloudVersions.current[project.id]); cloudVersions.current[project.id]=version; setSaving('Sauvegardé dans le cloud'); if(realtime.current&&!remoteSync.current)void realtime.current.send({type:'project-updated',time:position,playing}) }
          catch (error) { const detail=error&&typeof error==='object'&&'message' in error?String(error.message):typeof error==='string'?error:JSON.stringify(error); setSaving('Sauvegardé localement'); setNotice((detail||'Erreur inconnue')+'. Ta copie locale est conservée. Recharge le projet avant de réessayer si un collaborateur l’a modifié.') }
        } else setSaving('Sauvegardé localement')
      } catch { setSaving('Échec de sauvegarde'); setNotice('Échec de sauvegarde : exporte tes fichiers audio pour éviter toute perte.') }
    },500)
    return()=>{if(saveTimer.current)window.clearTimeout(saveTimer.current)}
  },[project,tracks,bpm,mastering,cloudUserId])

  useEffect(()=>{
    if(!playing)return
    let previousTime=performance.now()
    let accumulated=0
    const tick=(now:number)=>{
      const elapsed=Math.max(0,(now-previousTime)/1000)
      previousTime=now
      accumulated+=elapsed
      if(accumulated>=1/30){
        const advance=accumulated
        accumulated=0
        setPosition(p=>{
          const next=p+advance
          if(next>=duration){
            setPlaying(false)
            Object.values(audio.current).forEach(a=>a?.pause())
            return duration
          }
          return next
        })
      }
      timer.current=window.requestAnimationFrame(tick)
    }
    timer.current=window.requestAnimationFrame(tick)
    return()=>{if(timer.current!==null)window.cancelAnimationFrame(timer.current)}
  },[playing,duration])
  // Keep audio playback independent from the visual playhead.
  // Updating React state at 30 FPS must never seek the media elements repeatedly.
  useEffect(()=>{
    tracks.forEach(t=>{
      const el=audio.current[t.id]
      if(!el)return
      const points=[...(t.volumeAutomation||[])].sort((a,b)=>a.time-b.time)
      let automated=t.volume
      if(points.length){
        if(position<=points[0].time)automated=points[0].value
        else if(position>=points[points.length-1].time)automated=points[points.length-1].value
        else {
          const right=points.findIndex(point=>point.time>=position)
          const left=points[right-1], next=points[right]
          const ratio=(position-left.time)/Math.max(0.0001,next.time-left.time)
          automated=left.value+(next.value-left.value)*ratio
        }
      }
      const localTime=position-t.offset
      const visibleDuration=clipDuration(t)
      const fadeIn=Math.max(0,t.fadeIn||0),fadeOut=Math.max(0,t.fadeOut||0)
      const fadeInGain=fadeIn>0?Math.max(0,Math.min(1,localTime/fadeIn)):1
      const fadeOutGain=fadeOut>0?Math.max(0,Math.min(1,(visibleDuration-localTime)/fadeOut)):1
      el.volume=Math.max(0,Math.min(1,master/100*automated/100*fadeInGain*fadeOutGain))
    })
  },[tracks,master,position])

  useEffect(()=>{
    tracks.forEach(t=>{
      const el=audio.current[t.id]
      if(!el)return
      if(playing&&activeTracks.some(a=>a.id===t.id)){
        const local=position-t.offset
        if(local>=0&&local<clipDuration(t)){
          const sourceTime=clipStart(t)+local
          if(Math.abs(el.currentTime-sourceTime)>0.08)el.currentTime=sourceTime
          if(el.paused)void el.play().catch(()=>setNotice('Lecture impossible. Vérifie le format du fichier audio.'))
        }else if(!el.paused)el.pause()
      }else if(!el.paused)el.pause()
    })
  },[playing,tracks,activeTracks])

  const seek=(v:number)=>{
    const p=Math.max(0,Math.min(duration,v))
    setPosition(p)
    if(!remoteSync.current&&realtime.current)void realtime.current.send({type:'playhead',time:p})
    tracks.forEach(t=>{
      const el=audio.current[t.id]
      if(!el)return
      if(p>=t.offset&&p<t.offset+clipDuration(t)){
        el.currentTime=clipStart(t)+p-t.offset
        if(playing&&activeTracks.some(a=>a.id===t.id))void el.play().catch(()=>{})
      }else if(!el.paused)el.pause()
    })
  }
  seekRef.current=seek
  useEffect(()=>{
    if(!playing||!realtime.current||remoteSync.current)return
    const now=performance.now()
    if(now-lastRealtimeBroadcast.current<250)return
    lastRealtimeBroadcast.current=now
    void realtime.current.send({type:'playhead',time:position})
  },[playing,position])
  const importFiles=(files:FileList|File[])=>{
    const accepted=Array.from(files).filter(f=>f.type.startsWith('audio/')||/\.(mp3|wav|m4a|ogg|flac|aac|webm)$/i.test(f.name))
    if(!accepted.length){setNotice('Format non reconnu. Choisis un fichier audio.');return}
    const additions=accepted.map((f,i)=>makeTrack(f,f.name.replace(/\.[^.]+$/,''),tracks.length+i,position))
    setTracks(t=>[...t,...additions]);setNotice(accepted.length+' fichier(s) ajouté(s) à '+fmt(position)+'.')
  }
  const togglePlay=async()=>{
    if(audioContext.current?.state==='suspended')await audioContext.current.resume()
    if(playing){Object.values(audio.current).forEach(a=>a?.pause());setPlaying(false);if(realtime.current)void realtime.current.send({type:'transport',time:position,playing:false});return}
    if(!activeTracks.length){setNotice('Importe une piste audio pour commencer.');return}
    if(position>=duration)seek(0)
    setPlaying(true)
    if(realtime.current)void realtime.current.send({type:'transport',time:position>=duration?0:position,playing:true})
  }
  const startRec=async()=>{
    try{
      const s=await navigator.mediaDevices.getUserMedia({audio:true});stream.current=s;chunks.current=[]
      const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'
      const mr=new MediaRecorder(s,{mimeType:mime});recorder.current=mr
      const startAt=position
      mr.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data)}
      mr.onstop=()=>{const blob=new Blob(chunks.current,{type:mr.mimeType||'audio/webm'});const tr=makeTrack(blob,'Prise '+(tracks.length+1),tracks.length,startAt);setTracks(t=>[...t,tr]);s.getTracks().forEach(t=>t.stop());stream.current=null;setNotice('Prise enregistrée à '+fmt(startAt)+' et sauvegardée dans le projet.')}
      mr.start(250);setRecording(true);setNotice('REC — prise en cours depuis '+fmt(startAt)+'.')
    }catch{setNotice('Micro inaccessible. Vérifie les autorisations du navigateur.')}
  }
  const stopRec=()=>{if(recorder.current?.state==='recording')recorder.current.stop();setRecording(false)}
  useEffect(()=>{
    const h=history.current
    const snapshot=makeSnapshot()
    const key=snapshotKey(snapshot)
    if(h.restoring){h.restoring=false;h.lastKey=key;setHistoryCount({undo:Math.max(0,h.past.length-1),redo:h.future.length});return}
    if(!h.lastKey){h.lastKey=key;h.past=[snapshot];return}
    if(key===h.lastKey)return
    if(h.timer!==null)window.clearTimeout(h.timer)
    h.timer=window.setTimeout(()=>{
      const latest=makeSnapshot(),latestKey=snapshotKey(latest)
      if(latestKey!==h.lastKey){
        h.past.push(snapshot)
        if(h.past.length>60)h.past.shift()
        h.future=[]
        h.lastKey=latestKey
        setHistoryCount({undo:h.past.length-1,redo:0})
      }
      h.timer=null
    },250)
    return()=>{if(h.timer!==null){window.clearTimeout(h.timer);h.timer=null}}
  },[project.id,tracks,bpm,master,mastering])
  useEffect(()=>{
    const h=history.current
    h.past=[];h.future=[];h.lastKey='';h.restoring=false
    setHistoryCount({undo:0,redo:0})
  },[project.id])

  useEffect(()=>{
    const onKeyDown=(event:KeyboardEvent)=>{
      if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey)return
      const target=event.target
      if(target instanceof HTMLElement&&(
        target.isContentEditable||
        target.closest('input,textarea,select,[contenteditable="true"],button,[role="button"],[role="slider"]')
      ))return
      if(event.code==='Space'){
        event.preventDefault()
        void togglePlay()
        return
      }
      if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
        event.preventDefault()
        const step=event.shiftKey?5:1
        seek(position+(event.key==='ArrowLeft'?-step:step))
        return
      }
      if(event.key==='Home'){
        event.preventDefault();seek(0);return
      }
      if(event.key==='End'){
        event.preventDefault();seek(duration);return
      }
      if(event.key==='Delete'||event.key==='Backspace'){
        if(!selected)return
        event.preventDefault()
        removeRef.current(selected)
      }
    }
    window.addEventListener('keydown',onKeyDown)
    return()=>window.removeEventListener('keydown',onKeyDown)
  },[togglePlay,seek,position,duration,selected])

  const splitTrack=async(id:string)=>{
    const source=tracks.find(track=>track.id===id)
    if(!source)return
    const localTime=position-source.offset
    if(localTime<=0||localTime>=clipDuration(source)){
      setNotice('Place la tête de lecture à l’intérieur du clip pour le couper.')
      return
    }
    try{
      setNotice('Découpage du clip en cours…')
      const [left,right]=await splitAudioBlob(source.blob,clipStart(source)+localTime)
      const firstUrl=URL.createObjectURL(left),secondUrl=URL.createObjectURL(right)
      const first={...source,blob:left,url:firstUrl,duration:localTime,trimStart:0,trimEnd:localTime,name:source.name+' — partie 1'}
      const second={...source,id:crypto.randomUUID(),blob:right,url:secondUrl,offset:position,duration:source.duration-clipStart(source)-localTime,trimStart:0,trimEnd:undefined,name:source.name+' — partie 2'}
      URL.revokeObjectURL(source.url)
      setTracks(current=>current.flatMap(track=>track.id===id?[first,second]:[track]))
      setSelected(second.id)
      delete audio.current[id]
      setNotice('Clip coupé à '+fmt(position)+'. Les deux parties sont indépendantes.')
    }catch(error){
      setNotice(error instanceof Error?'Découpage impossible : '+error.message:'Découpage impossible.')
    }
  }
  const duplicateTrack=(id:string)=>{
    const source=tracks.find(t=>t.id===id);if(!source)return
    const copy={...source,id:crypto.randomUUID(),name:source.name+' — copie',url:URL.createObjectURL(source.blob),offset:source.offset+Math.max(source.duration,1)}
    setTracks(ts=>[...ts,copy]);setSelected(copy.id);setNotice('Clip dupliqué après la piste originale.')
  }
  const renameTrack=(id:string)=>{
    const source=tracks.find(t=>t.id===id);if(!source)return
    const name=window.prompt('Nom de la piste',source.name)
    if(name?.trim())updateTrack(id,{name:name.trim()})
  }
  const remove=(id:string)=>{const t=tracks.find(x=>x.id===id);if(t)URL.revokeObjectURL(t.url);delete audio.current[id];setTracks(x=>x.filter(y=>y.id!==id));setNotice('Piste supprimée.')}
  removeRef.current=remove
  const loadProject=async(p:StoredProject)=>{
    try {
      let source=p
      if(supabase&&cloudUserId){
        setNotice('Chargement du projet depuis le cloud…')
        const cloudProjects=await listCloudProjects(supabase)
        const cloudProject=cloudProjects.find(item=>item.id===p.id)
        if(!cloudProject)throw new Error('Ce projet est introuvable dans ton espace cloud ou tu n’as pas accès à ses fichiers.')
        source=cloudProject
        await saveProject(source)
      }
      Object.values(audio.current).forEach(a=>a?.pause())
      tracks.forEach(t=>URL.revokeObjectURL(t.url))
      setTracks(source.tracks.map(t=>({...t,url:URL.createObjectURL(t.blob)})))
      cloudVersions.current[source.id]=new Date(source.updatedAt).toISOString()
      setProject(source);setBpm(source.bpm||120)
      setMastering(source.mastering||{preset:'clean',intensity:35,bass:0,presence:1,loudness:75})
      setPosition(0);setPlaying(false);setShowProjects(false)
      setNotice('Projet « '+source.name+' » ouvert depuis le cloud.')
    } catch(error) {
      setNotice('Ouverture impossible : '+(error instanceof Error?error.message:'erreur inconnue'))
    }
  }
  const createProject=()=>{Object.values(audio.current).forEach(a=>a?.pause());tracks.forEach(t=>URL.revokeObjectURL(t.url));const p=newProject('Nouveau projet');setProject(p);setTracks([]);setBpm(120);setMastering({preset:'clean',intensity:35,bass:0,presence:1,loudness:75});setPosition(0);setPlaying(false);setShowProjects(false);setNotice('Nouveau projet créé.')}
  const openProjectBackups=async(projectId:string)=>{
    try{setBackupProject(projectId);setProjectBackups(await listProjectBackups(projectId))}
    catch(error){setNotice('Impossible de lire les sauvegardes : '+(error instanceof Error?error.message:'erreur inconnue'))}
  }
  const restoreBackup=async(backup:ProjectBackup)=>{
    if(!window.confirm('Restaurer la sauvegarde du '+new Date(backup.createdAt).toLocaleString('fr-FR')+' ? La version actuelle sera sauvegardée avant restauration.'))return
    try{
      const current=await listProjects()
      const currentProject=current.find(item=>item.id===backup.projectId)
      if(currentProject)await saveProject({...currentProject,updatedAt:Date.now()})
      await saveProject({...backup.project,updatedAt:Date.now()})
      await refreshProjects()
      if(project.id===backup.projectId)await loadProject({...backup.project,updatedAt:Date.now()})
      await openProjectBackups(backup.projectId)
      setNotice('Sauvegarde restaurée. La version précédente est conservée dans les points de restauration.')
    }catch(error){setNotice('Restauration impossible : '+(error instanceof Error?error.message:'erreur inconnue'))}
  }
  const duplicateProject=async(p:StoredProject)=>{try{const copy={...p,id:crypto.randomUUID(),name:p.name+' — copie',updatedAt:Date.now()};if(supabase&&cloudUserId)await saveProjectToCloud(supabase,copy,cloudUserId);await saveProject(copy);await refreshProjects();setNotice('Projet dupliqué et synchronisé'+(cloudUserId?' dans le cloud':' localement')+'.')}catch(error){setNotice('Duplication impossible : '+(error instanceof Error?error.message:'erreur inconnue'))}}
  const removeProject=async(p:StoredProject)=>{if(!window.confirm('Supprimer définitivement « '+p.name+' » et ses fichiers audio ?'))return;try{if(supabase&&cloudUserId)await deleteProjectFromCloud(supabase,p.id,cloudUserId);await deleteProject(p.id);await refreshProjects();if(project.id===p.id)createProject();setNotice('Projet supprimé'+(cloudUserId?' du cloud et de cet appareil.':' de cet appareil.'))}catch(error){setNotice('Suppression impossible : '+(error instanceof Error?error.message:'erreur inconnue'))}}
  const exportMix=async()=>{try{setNotice('Rendu du mixage WAV…');const blob=await exportWav(tracks,master/100,mastering);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=(project.name||'SQD-STUDIO')+'.wav';a.click();URL.revokeObjectURL(url);setNotice('Mixage WAV exporté.')}catch(e){setNotice(e instanceof Error?e.message:'Échec de l’export WAV.')}}

  useEffect(()=>{
    const onKeyDown=(event:KeyboardEvent)=>{
      const target=event.target as HTMLElement|null
      if(target && (['INPUT','TEXTAREA','SELECT'].includes(target.tagName)||target.isContentEditable))return
      if(event.code==='Space'){event.preventDefault();void togglePlay()}
      else if(event.key.toLowerCase()==='r'&&!event.ctrlKey&&!event.metaKey){event.preventDefault();if(recording)stopRec();else void startRec()}
      else if((event.key==='Delete'||event.key==='Backspace')&&selected){event.preventDefault();remove(selected)}
      else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'&&!event.shiftKey){event.preventDefault();undo()}
      else if((event.ctrlKey||event.metaKey)&&(event.key.toLowerCase()==='y'||(event.key.toLowerCase()==='z'&&event.shiftKey))){event.preventDefault();redo()}
      else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='d'&&selected){event.preventDefault();duplicateTrack(selected)}
      else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){
        event.preventDefault()
        if(saveTimer.current!==null){window.clearTimeout(saveTimer.current);saveTimer.current=null}
        const snapshot={...project,name:project.name.trim()||'Sans titre',bpm,mastering,tracks:tracks.map(({url,...t})=>t)}
        void (async()=>{
          try{
            await saveProject(snapshot)
            setProjects(await listProjects())
            if(supabase&&cloudUserId){
              setSaving('Synchronisation cloud…')
              try{
                const version=await saveProjectToCloud(supabase,snapshot,cloudUserId,cloudVersions.current[project.id])
                cloudVersions.current[project.id]=version
                setSaving('Sauvegardé dans le cloud')
              }catch{
                setSaving('Sauvegardé localement')
                setNotice('Cloud non synchronisé. Vérifie ta connexion ; ta copie locale est conservée.')
              }
            }else setSaving('Sauvegardé localement')
          }catch{
            setSaving('Échec de sauvegarde')
            setNotice('Échec de sauvegarde : vérifie ton stockage local.')
          }
        })()
      }
    }
    window.addEventListener('keydown',onKeyDown)
    return()=>window.removeEventListener('keydown',onKeyDown)
  },[playing,recording,selected,tracks,project,bpm,master,cloudUserId])
  const timelineTimeAt=(clientX:number,element:HTMLDivElement)=>{
    const rect=element.getBoundingClientRect()
    if(rect.width>0)seek(((clientX-rect.left)/rect.width)*(40/zoom))
  }
  const timelineClick=(e:MouseEvent<HTMLDivElement>)=>{if(dragging.current)return;timelineTimeAt(e.clientX,e.currentTarget)}
  const updateTrack=(id:string,patch:Partial<Track>)=>setTracks(ts=>ts.map(t=>t.id===id?{...t,...patch}:t))
  const addStarterSample=async(kind:'kick'|'snare'|'hat'|'bass')=>{
    try{
      const blob=await createStarterSample(kind)
      const names={kick:'Kick synthétique',snare:'Snare synthétique',hat:'Hi-hat synthétique',bass:'Basse synthétique'}
      const track=makeTrack(blob,names[kind],tracks.length,position)
      setTracks(current=>[...current,track])
      setShowLibrary(false)
      setNotice(names[kind]+' ajouté à la timeline.')
    }catch{setNotice('Impossible de générer ce sample dans ce navigateur.')}
  }
  const searchYouTube=async()=>{
    const query=youtubeQuery.trim()
    if(!query)return
    const apiKey=import.meta.env.VITE_YOUTUBE_API_KEY
    if(!apiKey){setYoutubeSearchError('La recherche YouTube n’est pas encore configurée. Ajoute la clé API dans les secrets GitHub puis relance le déploiement.');return}
    setYoutubeSearchBusy(true)
    setYoutubeSearchError('')
    setYoutubeResults([])
    try{
      const params=new URLSearchParams({part:'snippet',type:'video',maxResults:'10',q:query,safeSearch:'moderate',order:'relevance',key:apiKey})
      const response=await fetch('https://www.googleapis.com/youtube/v3/search?'+params.toString())
      const payload=await response.json() as {error?:{message?:string};items?:Array<{id?:{videoId?:string};snippet?:{title?:string;channelTitle?:string;publishedAt?:string;thumbnails?:{medium?:{url?:string};default?:{url?:string};high?:{url?:string}}}}>}
      if(!response.ok)throw new Error(payload.error?.message||'La recherche YouTube a échoué. Vérifie la clé API et ses restrictions.')
      const results=(payload.items||[]).flatMap(item=>{
        const videoId=item.id?.videoId
        if(!videoId)return []
        return [{
          videoId,
          title:item.snippet?.title||'Vidéo sans titre',
          channelTitle:item.snippet?.channelTitle||'Chaîne YouTube',
          thumbnail:item.snippet?.thumbnails?.medium?.url||item.snippet?.thumbnails?.high?.url||item.snippet?.thumbnails?.default?.url||'',
          publishedAt:item.snippet?.publishedAt||''
        }]
      })
      setYoutubeResults(results)
      if(!results.length)setYoutubeSearchError('Aucune vidéo trouvée. Essaie d’autres mots-clés.')
    }catch(error){
      setYoutubeSearchError(error instanceof Error?error.message:'Impossible de contacter YouTube. Réessaie dans un instant.')
    }finally{setYoutubeSearchBusy(false)}
  }
  const addBeatViaFile=()=>{setShowYoutube(false);fileInput.current?.click();setNotice('Récupère légalement le beat auprès de son créateur, puis importe le fichier audio ici. SQD STUDIO ne télécharge pas les vidéos YouTube.')}

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#" aria-label="SQD Studio accueil"><span className="brand-mark"><AudioLines size={21}/></span><span>SQD<span className="brand-light">STUDIO</span></span></a><div className="top-divider"/>
      <div className="project-title">{renaming?<input autoFocus value={project.name} onChange={e=>setProject(p=>({...p,name:e.target.value}))} onBlur={()=>setRenaming(false)} onKeyDown={e=>e.key==='Enter'&&setRenaming(false)}/>:<button className="project-name" onClick={()=>setRenaming(true)}>{project.name}<span className="tiny-dot"/></button>}<span className="saved"><span/> {saving}</span></div>
      <div className="top-actions"><button className="icon-btn" title="Aide" onClick={()=>setNotice('Astuce : clique sur la règle pour déplacer la tête de lecture.') }><CircleHelp size={17}/></button><button className="share-btn" onClick={()=>setShowProjects(true)}>Projets <span className="soon">LOCAL</span></button><button className="avatar" title="Déconnexion" onClick={()=>void supabase?.auth.signOut()}>S</button></div>
    </header>
    <aside className="sidebar"><div className="side-label">ESPACE DE TRAVAIL</div><button className="side-item selected"><Layers3 size={17}/> Studio</button><button className="side-item" onClick={()=>{void refreshProjects();setShowProjects(true)}}><Disc3 size={17}/> Mes projets</button><button className="side-item" onClick={()=>setShowLibrary(true)}><Radio size={17}/> Bibliothèque</button><button className="side-item" onClick={()=>setTab('Crate')}><Disc3 size={17}/> SQD Crate</button><div className="side-separator"/><div className="side-label">OUTILS CRÉATIFS</div><button className="side-item" onClick={()=>setTab('Effets')}><SlidersHorizontal size={17}/> Effets audio</button><button className="side-item" onClick={()=>setTab('AutoPitch')} ><Mic size={17}/> AutoPitch</button><button className="side-item" onClick={()=>setNotice('Assistant IA : prépare une piste et indique le style recherché. La connexion à un service IA sera ajoutée ensuite.')}><Sparkles size={17}/> Assistant IA</button><div className="sidebar-bottom"><div className="upgrade-card"><div className="upgrade-icon"><Zap size={16}/></div><strong>Le son de demain.</strong><p>Crée, enregistre et donne vie à tes idées.</p><span>V1 · EARLY ACCESS</span></div><button className="side-item muted-side" onClick={()=>setNotice('Paramètres à développer.')}><Settings2 size={17}/> Paramètres</button></div></aside>
    <main className="main-content"><div className="welcome-row"><div><div className="eyebrow"><span className="live-dot"/> TON ESPACE DE CRÉATION</div><h1>Make some <em>noise.</em></h1><p className="subtitle">Chaque idée mérite son propre studio.</p></div><div className="welcome-actions"><button className="outline-btn" onClick={()=>{setTab("Crate");setNotice("SQD Crate ouverte.")}}><Disc3 size={15}/> SQD Crate</button><button className="outline-btn" onClick={()=>setShowYoutube(true)}>YouTube / Beat</button><button className="primary-btn" onClick={()=>fileInput.current?.click()}><Import size={16}/> Importer audio</button></div></div>
      <section className="studio-panel"><div className="panel-head"><div className="panel-tabs">{['Pistes','Mixeur','Effets','MIDI','AutoPitch','Mastering','Collaboration','Crate'].map(t=><button key={t} className={tab===t?'panel-tab active':'panel-tab'} onClick={()=>setTab(t)}>{t}</button>)}</div><div className="panel-tools"><span className="project-meta"><button type="button" className="mini-icon" title="Annuler (Ctrl+Z)" aria-label="Annuler" disabled={historyCount.undo===0} onClick={undo}>↶</button><button type="button" className="mini-icon" title="Rétablir (Ctrl+Y)" aria-label="Rétablir" disabled={historyCount.redo===0} onClick={redo}>↷</button><span title="Raccourcis : Espace lecture/pause · ←/→ ±1 s · Maj+←/→ ±5 s · Début/Fin · Suppr supprimer le clip sélectionné" style={{fontSize:10,color:'#a69caf',whiteSpace:'nowrap'}}>⌨ ESPACE · ← → · SUPPR</span><label style={{display:"inline-flex",alignItems:"center",gap:4,cursor:"pointer"}} title="Activer ou désactiver le magnétisme"><input aria-label="Magnétisme de la grille" type="checkbox" checked={snapEnabled} onChange={e=>setSnapEnabled(e.target.checked)}/> SNAP</label><select aria-label="Subdivision de la grille" value={snapSubdivision} onChange={e=>setSnapSubdivision(Number(e.target.value))} disabled={!snapEnabled} style={{width:58,background:"#211d2b",color:"inherit",border:"1px solid #494052",borderRadius:5}}><option value={1}>1/4</option><option value={2}>1/8</option><option value={4}>1/16</option><option value={8}>1/32</option></select><span className="tiny-dot"/> <input aria-label="BPM" type="number" min="40" max="240" value={bpm} onChange={e=>setBpm(Math.max(40,Math.min(240,Number(e.target.value)||120)))} style={{width:34,background:'transparent',border:0,color:'inherit',font:'inherit'}}/> BPM <i/> 4/4</span><button className="icon-btn" title="Zoom arrière" onClick={()=>setZoom(z=>Math.max(.5,z/1.25))}><ZoomOut size={16}/></button><button className="icon-btn" title="Zoom avant" onClick={()=>setZoom(z=>Math.min(4,z*1.25))}><ZoomIn size={16}/></button><button className="icon-btn" title="Plus" onClick={()=>setShowProjects(true)}><MoreHorizontal size={19}/></button></div></div>
      <div className="timeline"><div className="track-gutter"><span>PISTES</span><button title="Ajouter une piste" onClick={()=>fileInput.current?.click()}><Plus size={15}/></button></div><div className="ruler" onClick={timelineClick} onPointerDown={e=>{dragging.current=true;e.currentTarget.setPointerCapture(e.pointerId);timelineTimeAt(e.clientX,e.currentTarget)}} onPointerMove={e=>{if(dragging.current)timelineTimeAt(e.clientX,e.currentTarget)}} onPointerUp={()=>{dragging.current=false}} onPointerCancel={()=>{dragging.current=false}} style={{cursor:'crosshair',touchAction:'pan-y'}}><div className="ruler-labels">{Array.from({length:8},(_,i)=><span key={i}>{fmt(i*5/zoom)}</span>)}</div><div className="playhead" style={{left:(position/(40/zoom)*100)+'%',bottom:-650,pointerEvents:'none'}}/></div></div>
      {project.youtubeVideoId&&<div className="project-youtube-reference"><div className="project-youtube-heading"><strong>Référence YouTube du projet</strong><button className="mini-icon remove" title="Retirer la référence" onClick={()=>setProject(current=>({...current,youtubeVideoId:undefined}))}><X size={14}/></button></div><iframe title="Référence YouTube du projet" src={'https://www.youtube-nocookie.com/embed/'+project.youtubeVideoId} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/></div>}
      {tab==='Crate'?<ProdCrate/>:tab==='MIDI'?<MidiStudio bpm={bpm} onCreate={(blob,notes)=>{const track=makeTrack(blob,'Instrument MIDI',tracks.length,position);track.midiNotes=notes;setTracks(current=>[...current,track]);setTab('Pistes');setNotice('Mélodie MIDI rendue en audio et ajoutée à la timeline.')}}/>:tab==='Collaboration'?<div className="mixer-view collaboration-view"><h2>Collaboration · travailler à plusieurs</h2><p className="modal-note">Invitations par e-mail avec lien sécurisé à durée limitée. Le destinataire doit se connecter avec cette adresse e-mail. Copie le lien et envoie-le toi-même : l'envoi automatique d'e-mails n'est pas activé. Tant que le projet partagé est ouvert, la présence, la lecture/pause, la position et les modifications enregistrées dans le cloud se synchronisent entre les membres. Les pistes audio inchangées ne sont pas retéléchargées lors d'une mise à jour ; les conflits de sauvegarde restent signalés pour éviter d'écraser le travail d'un autre membre.</p>{!cloudUserId?<p className="auth-error">Connecte-toi à ton compte pour gérer les invitations cloud.</p>:<><div className="mixer-channel" style={{display:'grid',gridTemplateColumns:'minmax(160px,1fr) 140px auto',gap:12,alignItems:'end'}}><label>Adresse e-mail<input type="email" value={inviteEmail} onChange={e=>setInviteEmail(e.target.value)} placeholder="artiste@exemple.com"/></label><label>Permission<select value={inviteRole} onChange={e=>setInviteRole(e.target.value as 'editor'|'recorder'|'listener')}><option value="editor">Éditeur · modifier</option><option value="recorder">Enregistreur · accès projet (enregistrement à venir)</option><option value="listener">Auditeur · écouter</option></select></label><button className="primary-btn" disabled={collabBusy||!inviteEmail.trim()} onClick={()=>{setCollabBusy(true);void (async()=>{try{if(!supabase||!cloudUserId)throw new Error('Connecte-toi pour inviter un collaborateur.');const snapshot={...project,name:project.name.trim()||'Sans titre',bpm,mastering,tracks:tracks.map(({url,...track})=>track)};const version=await saveProjectToCloud(supabase,snapshot,cloudUserId,cloudVersions.current[project.id]);cloudVersions.current[project.id]=version;const result=await createProjectInvitation(supabase,project.id,inviteEmail,inviteRole);setInviteUrl(result.url);setInviteEmail('');setNotice('Invitation créée. Copie le lien et envoie-le au collaborateur.');await refreshCollaboration()}catch(error){setNotice(error instanceof Error?'Invitation impossible : '+error.message:'Création de l’invitation impossible.')}finally{setCollabBusy(false)}})()}}>＋ Inviter</button></div>{inviteUrl&&<div className="mixer-channel"><strong>Lien d’invitation</strong><input readOnly value={inviteUrl}/><button className="outline-btn" onClick={()=>{void navigator.clipboard.writeText(inviteUrl).then(()=>setNotice('Lien copié.')).catch(()=>setNotice('Copie impossible dans ce navigateur.'))}}>Copier le lien</button></div>}<h3>En ligne maintenant</h3>{onlineMembers.length===0?<p className="modal-note">Tu es connecté seul pour le moment, ou les autres membres ne sont pas encore connectés.</p>:onlineMembers.map(member=><div className="mixer-channel" key={member.userId}><span><i className="status-dot" /> {member.displayName}</span></div>)}<h3>Collaborateurs</h3>{collaborators.length===0?<p className="modal-note">Aucun collaborateur pour le moment.</p>:collaborators.map(member=><div className="mixer-channel" key={member.user_id} style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><span>{member.user_id.slice(0,8)}… · {member.role}</span><button className="mini-icon remove" title="Retirer ce collaborateur" onClick={()=>{void removeProjectCollaborator(supabase!,project.id,member.user_id).then(refreshCollaboration).catch(()=>setNotice('Suppression impossible.'))}}>Retirer</button></div>)}<h3>Invitations en attente</h3>{invitations.length===0?<p className="modal-note">Aucune invitation en attente.</p>:invitations.map(invite=><div className="mixer-channel" key={invite.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><span>{invite.email} · {invite.role} · expire le {new Date(invite.expires_at).toLocaleDateString('fr-FR')}</span><button className="mini-icon remove" onClick={()=>{void revokeProjectInvitation(supabase!,invite.id).then(refreshCollaboration).catch(()=>setNotice('Révocation impossible.'))}}>Révoquer</button></div>)}</>}</div>:tab==='Mastering'?<div className="mixer-view mastering-view"><h2>Mastering · bus de sortie</h2><p className="modal-note">Traitement appliqué au mixage WAV exporté : égalisation, compression et limiteur de crête. Les réglages de mastering sont sauvegardés avec le projet. Le monitoring en direct n'est pas encore connecté.</p><label>Preset <select value={mastering.preset} onChange={e=>{const preset=e.target.value as 'clean'|'warm'|'loud';const values={clean:{intensity:25,bass:0,presence:1,loudness:72},warm:{intensity:42,bass:2,presence:-1,loudness:78},loud:{intensity:82,bass:1,presence:2,loudness:92}}[preset];setMastering({preset,...values})}}><option value="clean">Clean · équilibré</option><option value="warm">Warm · chaleureux</option><option value="loud">Loud · dense</option><option value="custom">Personnalisé</option></select></label><div className="mixer-channel"><label>Compression · {mastering.intensity}%<input type="range" min="0" max="100" value={mastering.intensity} onChange={e=>setMastering({...mastering,preset:'custom',intensity:Number(e.target.value)})}/></label><label>Graves · {mastering.bass.toFixed(1)} dB<input type="range" min="-6" max="6" step=".5" value={mastering.bass} onChange={e=>setMastering({...mastering,preset:'custom',bass:Number(e.target.value)})}/></label><label>Présence · {mastering.presence.toFixed(1)} dB<input type="range" min="-6" max="6" step=".5" value={mastering.presence} onChange={e=>setMastering({...mastering,preset:'custom',presence:Number(e.target.value)})}/></label></div><p className="modal-note">La chaîne d'export utilise un filtre passe-haut à 28 Hz, un shelf grave, une présence à 3,2 kHz, un compresseur et un limiteur de sécurité. Le niveau final reste dépendant du mixage source : vérifie toujours le rendu à l'écoute.</p><button className="primary-btn" onClick={()=>void exportMix()}><Download size={15}/> Exporter le master WAV</button></div>:tab==='AutoPitch'?<div className="mixer-view autopitch-view"><h2>AutoPitch · réglages vocaux</h2><p className="modal-note">Prépare la correction de justesse piste par piste. Ces paramètres sont sauvegardés avec le projet. Le moteur de correction audio temps réel et son rendu exporté restent à intégrer : aucun effet de correction n'est appliqué pour le moment.</p>{tracks.length===0?<p className="modal-note">Importe ou enregistre une piste vocale pour configurer AutoPitch.</p>:tracks.map(t=>{const pitch=t.pitchCorrection||{enabled:false,key:'C',scale:'major' as const,amount:75,speed:50,preset:'natural'};return <div className="mixer-channel" key={'pitch-'+t.id} style={{display:'grid',gridTemplateColumns:'minmax(120px,1fr) repeat(3,minmax(100px,1fr))',gap:12,alignItems:'center',marginBottom:12}}><div><strong>{t.name}</strong><label style={{display:'flex',gap:6,alignItems:'center',marginTop:8}}><input type="checkbox" checked={pitch.enabled} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,enabled:e.target.checked}})}/> Activer les réglages (moteur à venir)</label></div><label>Tonalité<select value={pitch.key} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,key:e.target.value}})}>{['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'].map(k=><option key={k} value={k}>{k}</option>)}</select></label><label>Gamme<select value={pitch.scale} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,scale:e.target.value as 'major'|'minor'|'chromatic'}})}><option value="major">Majeure</option><option value="minor">Mineure</option><option value="chromatic">Chromatique</option></select></label><label>Preset<select value={pitch.preset} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,preset:e.target.value}})}><option value="natural">Naturel</option><option value="rap">Rap mélodique</option><option value="pop">Pop moderne</option><option value="hard">Hard Tune</option></select></label><label>Intensité · {pitch.amount}%<input type="range" min="0" max="100" value={pitch.amount} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,amount:Number(e.target.value)}})}/></label><label>Vitesse · {pitch.speed}%<input type="range" min="0" max="100" value={pitch.speed} onChange={e=>updateTrack(t.id,{pitchCorrection:{...pitch,speed:Number(e.target.value)}})}/></label><span className="modal-note" style={{gridColumn:'1/-1'}}>Configuration enregistrée · traitement audio non encore actif</span></div>})}<p className="modal-note">Conseil : choisis la tonalité du morceau avant de régler l’intensité. Une vitesse faible conserve davantage les transitions naturelles ; une vitesse élevée vise un effet plus marqué une fois le moteur audio disponible.</p></div>:tab==='Effets'?<div className="mixer-view effects-view">{tracks.length===0?<p className="modal-note">Ajoute une piste audio pour régler ses effets.</p>:tracks.map(t=>{const fx=t.effects||defaultEffects;return <div className="mixer-channel" key={t.id} style={{display:'grid',gridTemplateColumns:'minmax(110px,1fr) repeat(4,minmax(90px,1fr))',gap:12,alignItems:'center'}}><strong>{t.name}</strong><label>Filtre <input aria-label={'Filtre '+t.name} type="range" min="0" max="100" value={fx.tone} onChange={e=>updateTrack(t.id,{effects:{...fx,tone:Number(e.target.value)}})}/></label><label>Écho <input aria-label={'Écho '+t.name} type="range" min="0" max="100" value={fx.echo} onChange={e=>updateTrack(t.id,{effects:{...fx,echo:Number(e.target.value)}})}/></label><label>Réverb. <input aria-label={'Réverbération '+t.name} type="range" min="0" max="100" value={fx.reverb} onChange={e=>updateTrack(t.id,{effects:{...fx,reverb:Number(e.target.value)}})}/></label><label>Pan <input aria-label={'Panoramique '+t.name} type="range" min="-100" max="100" value={fx.pan} onChange={e=>updateTrack(t.id,{effects:{...fx,pan:Number(e.target.value)}})}/></label></div>})}<p className="modal-note">Effets indépendants par piste : filtre, écho, réverbération et panoramique stéréo. Les réglages sont enregistrés avec le projet.</p><h3>Automation du volume</h3>{tracks.map(t=>{const points=t.volumeAutomation||[];return <div className="mixer-channel" key={'auto-'+t.id} style={{display:'grid',gridTemplateColumns:'minmax(120px,1fr) 1fr auto',gap:12,alignItems:'center'}}><strong>{t.name}</strong><span>{points.length?points.map(p=>fmt(p.time)+' · '+p.value+'%').join('  →  '):'Aucun point d’automation'}</span><button className="outline-btn" onClick={()=>{const next=[...points.filter(p=>Math.abs(p.time-position)>0.05),{time:Number(position.toFixed(2)),value:t.volume}].sort((x,y)=>x.time-y.time);updateTrack(t.id,{volumeAutomation:next});setNotice('Point d’automation ajouté à '+fmt(position)+'.')}}>＋ Point à {fmt(position)}</button>{points.length>0&&<button className="mini-icon remove" title="Effacer l’automation" onClick={()=>updateTrack(t.id,{volumeAutomation:[]})}>Effacer</button>}</div>})}<p className="modal-note">Déplace la tête de lecture, règle le volume de la piste dans le mixeur, puis ajoute un point. Pendant la lecture, le volume évolue progressivement entre les points.</p></div>:tab==='Pistes'?tracks.length===0?<div className="empty-workspace"><div className="empty-visual"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="empty-disc"><AudioLines size={34}/></div></div><h2>Ton prochain hit commence ici.</h2><p>Importe un son ou branche ton micro. Le reste, c’est toi qui le crées.</p><div className="empty-actions"><button className="primary-btn" onClick={()=>fileInput.current?.click()}><Import size={16}/> Importer un audio</button><button className="record-btn" onClick={()=>void startRec()}><Mic size={16}/> Enregistrer au micro</button></div><span className="format-hint">WAV · MP3 · M4A · OGG · WEBM</span></div>:<div className="track-list">{tracks.map((t,i)=><div className="track-row" key={t.id} style={{outline:selected===t.id?'1px solid #8063c9':undefined}} onClick={()=>setSelected(t.id)}><div className="track-info"><div className="track-color" style={{background:t.color}}/><div className="track-text"><strong>{t.name}</strong><span>AUDIO · {fmt(clipDuration(t))}</span></div><button className="mini-icon" title="Renommer la piste" onClick={e=>{e.stopPropagation();renameTrack(t.id)}}>Aa</button><button className="mini-icon" title="Dupliquer le clip" onClick={e=>{e.stopPropagation();duplicateTrack(t.id)}}><Copy size={13}/></button><button className="mini-icon" title="Couper au niveau de la tête de lecture" onClick={e=>{e.stopPropagation();void splitTrack(t.id)}}>✂</button><button className="mini-icon" title="Muet" onClick={e=>{e.stopPropagation();updateTrack(t.id,{muted:!t.muted})}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button><button className="mini-icon" title="Solo" onClick={e=>{e.stopPropagation();updateTrack(t.id,{solo:!t.solo})}}>S</button><button className="mini-icon remove" title="Supprimer" onClick={e=>{e.stopPropagation();remove(t.id)}}><X size={14}/></button></div><div className="wave-area" style={{minWidth:0,overflow:'hidden'}}><div className="waveform" onPointerDown={e=>beginClipDrag(e,t)} onPointerMove={moveClipDrag} onPointerUp={endClipDrag} onPointerCancel={endClipDrag} style={{opacity:t.muted ? .25 : 1,marginLeft:(t.offset/(40/zoom)*100)+'%',width:Math.max(12,clipDuration(t)/(40/zoom)*100)+'%',minWidth:12,position:'relative',touchAction:'none',cursor:'grab',userSelect:'none'}}>
        <span role="slider" aria-label={'Rogner le début de '+t.name} aria-valuemin={0} aria-valuemax={t.duration} aria-valuenow={clipStart(t)} onPointerDown={e=>beginTrimDrag(e,t,'start')} onPointerMove={moveTrimDrag} onPointerUp={endTrimDrag} onPointerCancel={endTrimDrag} style={{position:'absolute',zIndex:3,left:0,top:0,bottom:0,width:10,background:'#fff',border:'2px solid #8063c9',borderRadius:4,cursor:'ew-resize',touchAction:'none',boxShadow:'0 0 8px #000'}}/>
        <span role="slider" aria-label={'Rogner la fin de '+t.name} aria-valuemin={0} aria-valuemax={t.duration} aria-valuenow={clipEnd(t)} onPointerDown={e=>beginTrimDrag(e,t,'end')} onPointerMove={moveTrimDrag} onPointerUp={endTrimDrag} onPointerCancel={endTrimDrag} style={{position:'absolute',zIndex:3,right:0,top:0,bottom:0,width:10,background:'#fff',border:'2px solid #8063c9',borderRadius:4,cursor:'ew-resize',touchAction:'none',boxShadow:'0 0 8px #000'}}/>{(waveforms[t.id]||bars).map((h,j)=><span key={j} style={{height:h+'%',background:t.color}}/>)}</div><div className="clip-label">{t.name} · {fmt(t.offset)}</div><div className="clip-fades" style={{display:'flex',gap:12,alignItems:'center',padding:'4px 8px',fontSize:11,color:'#aaa3b8',background:'#17151e',borderRadius:6,marginTop:5}}>
        <label style={{display:'flex',alignItems:'center',gap:6,flex:'1 1 0'}}>Fade in · {(t.fadeIn||0).toFixed(1)} s<input aria-label={'Fade in '+t.name} type="range" min="0" max={Math.max(.1,Math.min(10,clipDuration(t)||10))} step=".1" value={Math.min(t.fadeIn||0,Math.max(.1,Math.min(10,t.duration||10)))} onChange={e=>updateTrack(t.id,{fadeIn:Number(e.target.value)})} style={{width:'100%',minWidth:50}}/></label>
        <label style={{display:'flex',alignItems:'center',gap:6,flex:'1 1 0'}}>Fade out · {(t.fadeOut||0).toFixed(1)} s<input aria-label={'Fade out '+t.name} type="range" min="0" max={Math.max(.1,Math.min(10,t.duration||10))} step=".1" value={Math.min(t.fadeOut||0,Math.max(.1,Math.min(10,t.duration||10)))} onChange={e=>updateTrack(t.id,{fadeOut:Number(e.target.value)})} style={{width:'100%',minWidth:50}}/></label>
      </div><div className="clip-trim-controls" style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12,padding:'6px 8px',marginTop:5,background:'#201d29',borderRadius:6,fontSize:11,color:'#c4bdd1'}}>
        <label>Début · {clipStart(t).toFixed(2)} s<input aria-label={'Début du clip '+t.name} type="range" min="0" max={Math.max(0,(t.trimEnd??t.duration)-.05)} step=".01" value={clipStart(t)} onChange={e=>updateTrack(t.id,{trimStart:Math.min(Number(e.target.value),clipEnd(t)-.05)})}/></label>
        <label>Fin · {clipEnd(t).toFixed(2)} s<input aria-label={'Fin du clip '+t.name} type="range" min={Math.min(t.duration,clipStart(t)+.05)} max={Math.max(.05,t.duration)} step=".01" value={clipEnd(t)} onChange={e=>updateTrack(t.id,{trimEnd:Math.max(Number(e.target.value),clipStart(t)+.05)})}/></label>
      </div><button className="mini-icon" title="Décaler -1 seconde" onClick={()=>updateTrack(t.id,{offset:Math.max(0,t.offset-1)})} style={{position:'absolute',right:35,top:8}}>−</button><button className="mini-icon" title="Décaler +1 seconde" onClick={()=>updateTrack(t.id,{offset:t.offset+1})} style={{position:'absolute',right:8,top:8}}>+</button></div><audio ref={el=>{audio.current[t.id]=el}} src={t.url} onLoadedMetadata={e=>updateTrack(t.id,{duration:e.currentTarget.duration})}/></div>)}<button className="add-track-row" onClick={()=>fileInput.current?.click()}><Plus size={15}/> Ajouter une piste audio</button></div>:<div className="mixer-view"><div className="mixer-channel"><span>MASTER</span><div className="meter">{Array.from({length:8},(_,i)=><i key={i}/>)}</div><Volume2/><input type="range" min="0" max="100" value={master} onChange={e=>setMaster(Number(e.target.value))}/><b>{master}%</b></div>{tracks.map(t=><div className="mixer-channel" key={t.id}><span>{t.name.toUpperCase()}</span><div className="meter">{Array.from({length:6},(_,i)=><i key={i}/>)}</div><Volume2/><input type="range" min="0" max="100" value={t.volume} onChange={e=>updateTrack(t.id,{volume:Number(e.target.value)})}/><b>{t.volume}%</b></div>)}</div>}
      <div className="transport"><div className="transport-left"><button className="transport-icon" title="Retour au début" onClick={()=>seek(0)}>↤</button><button className="play-button" onClick={()=>void togglePlay()} title={playing?'Pause':'Lecture'}>{playing?<Pause size={19} fill="currentColor"/>:<Play size={19} fill="currentColor"/>}</button><button className={recording?'record-control recording':'record-control'} title={recording?'Arrêter':'Enregistrer'} onClick={recording?stopRec:()=>void startRec()}>{recording?<Square size={13} fill="currentColor"/>:<span/>}</button><div className="time-display">{fmt(position)} <span>/</span> {fmt(duration)}</div></div><div className="transport-center"><span className="transport-label">TEMPO</span><strong>{bpm}</strong><span className="transport-label">BPM</span><span className="transport-divider"/><span className="transport-label">MESURE</span><strong>4/4</strong></div><div className="transport-right"><Headphones size={16}/><input aria-label="Volume général" type="range" min="0" max="100" value={master} onChange={e=>setMaster(Number(e.target.value))}/><button className="export-btn" onClick={()=>void exportMix()}><Download size={15}/> Exporter WAV</button></div></div></section>
      <div className="bottom-grid"><div className="tip-card"><div className="tip-icon"><Sparkles size={17}/></div><div><strong>Un conseil pour commencer</strong><p>Raccourcis : Espace lecture/pause · R enregistrer · Ctrl+D dupliquer · Suppr supprimer · Ctrl+S sauvegarder.</p></div><span className="tip-number">V1.1</span></div><div className="status-card"><span className="status-pulse"/><div><strong>{saving}</strong><p>{cloudUserId ? 'Copie locale et synchronisation cloud activée.' : 'Projets et fichiers stockés dans ce navigateur.'}</p></div><span className="version-pill">V1.1</span></div></div>
      <footer><span>© 2026 SQD STUDIO</span><span>FAIT POUR LES CRÉATEURS, PAR LES CRÉATEURS.</span><button onClick={()=>setNotice('SQD STUDIO — version locale améliorée.')}><CircleHelp size={13}/> Besoin d’aide ?</button></footer>
    </main>
    <input ref={fileInput} className="hidden-input" type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac" multiple onChange={e=>{if(e.target.files)importFiles(e.target.files);e.currentTarget.value=''}}/>
    {showProjects&&<div className="modal-backdrop" onClick={()=>setShowProjects(false)}><div className="modal-card" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>Mes projets</h2><button className="icon-btn" onClick={()=>setShowProjects(false)}><X/></button></div><button className="primary-btn" onClick={createProject}><Plus size={16}/> Nouveau projet</button><div className="project-list">{projects.map(p=><div className="project-entry" key={p.id}><button className="project-open" onClick={()=>void loadProject(p)}><FolderOpen size={17}/><span><b>{p.name}</b><small>{p.tracks.length} piste(s) · modifié le {new Date(p.updatedAt).toLocaleString('fr-FR')}</small></span></button><button className="mini-icon" title="Points de restauration" onClick={()=>void openProjectBackups(p.id)}>⟲</button><button className="mini-icon" title="Dupliquer" onClick={()=>void duplicateProject(p)}><Copy size={15}/></button><button className="mini-icon remove" title="Supprimer" onClick={()=>void removeProject(p)}><Trash2 size={15}/></button></div>)}</div>{backupProject&&<div className="backup-list" style={{marginTop:16,padding:12,border:'1px solid #494052',borderRadius:8}}><div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><b>Points de restauration</b><button className="mini-icon" onClick={()=>setBackupProject(null)}>✕</button></div>{projectBackups.length?projectBackups.map(backup=><div key={backup.backupId} className="project-entry"><span><b>{new Date(backup.createdAt).toLocaleString('fr-FR')}</b><small>{backup.project.tracks.length} piste(s) · {backup.project.name}</small></span><button className="mini-icon" title="Restaurer cette version" onClick={()=>void restoreBackup(backup)}>Restaurer</button></div>):<p className="modal-note">Aucune ancienne version pour ce projet. Une sauvegarde sera créée automatiquement lors d'une prochaine modification enregistrée.</p>}</div>}<p className="modal-note">{cloudUserId?'Ton compte est connecté. La synchronisation cloud est activée ; son état est indiqué en haut.':'Connecte-toi pour synchroniser tes projets et fichiers audio dans ton espace cloud.'}</p></div></div>}
    {showLibrary&&<div className="modal-backdrop" onClick={()=>setShowLibrary(false)}><div className="modal-card" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>Bibliothèque de sons</h2><button className="icon-btn" onClick={()=>setShowLibrary(false)}><X/></button></div><p className="modal-note">Sons synthétiques générés directement dans ton navigateur, libres de droits car créés à la demande.</p><div className="project-list"><button className="primary-btn" onClick={()=>void addStarterSample('kick')}>＋ Kick</button><button className="primary-btn" onClick={()=>void addStarterSample('snare')}>＋ Snare</button><button className="primary-btn" onClick={()=>void addStarterSample('hat')}>＋ Hi-hat</button><button className="primary-btn" onClick={()=>void addStarterSample('bass')}>＋ Basse</button></div></div></div>}
    {showYoutube&&<div className="modal-backdrop" onClick={()=>setShowYoutube(false)}><div className="modal-card" style={{width:'min(760px,94vw)',maxHeight:'90vh',overflowY:'auto'}} onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>Découvrir des beats sur YouTube</h2><button className="icon-btn" onClick={()=>setShowYoutube(false)}><X/></button></div>
      <p className="modal-note">Recherche des instrumentales, type beats et références par artiste ou par style.</p>
      <label className="modal-label" htmlFor="youtube-keyword-search">Mots-clés</label><div style={{display:'flex',gap:8,alignItems:'center'}}><input id="youtube-keyword-search" className="modal-input" style={{flex:1,minWidth:0}} value={youtubeQuery} onChange={e=>setYoutubeQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void searchYouTube()}} placeholder="Ex. Tiakola type beat, Gazo drill instrumental…"/><button className="primary-btn" disabled={youtubeSearchBusy||!youtubeQuery.trim()} onClick={()=>void searchYouTube()}>{youtubeSearchBusy?'Recherche…':'Rechercher'}</button></div>
      {youtubeSearchError&&<p className="auth-error" role="status">{youtubeSearchError}</p>}
      {youtubeSearchBusy&&<p className="modal-note" role="status">Recherche des vidéos YouTube…</p>}
      {youtubeResults.length>0&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(210px,1fr))',gap:12,marginTop:16}}>{youtubeResults.map(video=><button key={video.videoId} type="button" onClick={()=>{setSelectedYoutubeId(video.videoId);setYoutube('');}} style={{display:'flex',flexDirection:'column',gap:8,padding:8,textAlign:'left',border:'1px solid #34313f',borderRadius:10,background:'#17151e',color:'inherit',cursor:'pointer',minWidth:0}}>{video.thumbnail&&<img src={video.thumbnail} alt="" loading="lazy" style={{width:'100%',aspectRatio:'16/9',objectFit:'cover',borderRadius:6}}/>}<strong style={{fontSize:13,lineHeight:1.35}}>{video.title}</strong><span style={{fontSize:12,color:'#aaa3b8'}}>{video.channelTitle}</span></button>)}</div>}
      <div style={{marginTop:18,paddingTop:14,borderTop:'1px solid #34313f'}}><label className="modal-label">Ou colle directement un lien YouTube</label><input className="modal-input" value={youtube} onChange={e=>{setYoutube(e.target.value);setSelectedYoutubeId(null)}} placeholder="https://youtube.com/watch?v=…"/>{youtube.trim()&&!getYouTubeVideoId(youtube)&&<p className="auth-error">Lien YouTube non reconnu. Utilise un lien youtube.com/watch, youtu.be, /shorts ou /live.</p>}</div>
      {(selectedYoutubeId||getYouTubeVideoId(youtube))&&<div style={{position:'relative',width:'100%',paddingTop:'56.25%',marginTop:14,background:'#08080c',borderRadius:8,overflow:'hidden'}}><iframe title="Lecteur YouTube" src={'https://www.youtube-nocookie.com/embed/'+(selectedYoutubeId||getYouTubeVideoId(youtube))} style={{position:'absolute',inset:0,width:'100%',height:'100%',border:0}} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/></div>}
      <p className="modal-note">Tu peux écouter la référence avec le lecteur YouTube officiel. YouTube ne fournit pas directement le fichier audio à mixer : importe séparément un fichier que tu as le droit d'utiliser.</p><div className="modal-actions">{(selectedYoutubeId||getYouTubeVideoId(youtube))&&<button className="outline-btn" onClick={()=>{const videoId=selectedYoutubeId||getYouTubeVideoId(youtube);if(videoId){setProject(current=>({...current,youtubeVideoId:videoId}));setShowYoutube(false);setNotice("Référence YouTube ajoutée au projet et sauvegardée avec celui-ci.")}}}>Ajouter au projet</button>}<button className="outline-btn" onClick={()=>setShowYoutube(false)}>Fermer</button><button className="primary-btn" onClick={addBeatViaFile}><Import size={15}/> Importer un fichier audio autorisé</button></div></div></div>}
    <div className="toast" role="status"><span className="toast-mark"><AudioLines size={14}/></span>{notice}</div>
  </div>
}
