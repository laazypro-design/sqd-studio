import { useEffect, useRef, useState } from 'react'
import {
  AudioLines, CircleHelp, Disc3, Download, FileAudio, Headphones, Import,
  Layers3, Mic, MoreHorizontal, Pause, Play, Plus, Radio, Settings2,
  SlidersHorizontal, Sparkles, Square, Volume2, VolumeX, WandSparkles,
  X, Zap
} from 'lucide-react'

type Track = {
  id: string
  name: string
  url: string
  duration: number
  color: string
  volume: number
  muted: boolean
}

const palette = ['#9b7bff', '#ff9d59', '#5ed7c1', '#ed7cb5', '#78a8ff']
const bars = Array.from({ length: 92 }, (_, i) => 12 + ((i * 37 + i * i * 13) % 70))

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '00:00'
  const m = Math.floor(seconds / 60).toString().padStart(2, '0')
  const s = Math.floor(seconds % 60).toString().padStart(2, '0')
  return m + ':' + s
}

export default function App() {
  const [tracks, setTracks] = useState<Track[]>([])
  const [playing, setPlaying] = useState(false)
  const [recording, setRecording] = useState(false)
  const [position, setPosition] = useState(0)
  const [projectName, setProjectName] = useState('Nouveau projet')
  const [renaming, setRenaming] = useState(false)
  const [masterVolume, setMasterVolume] = useState(82)
  const [notice, setNotice] = useState('Bienvenue dans ton studio.')
  const [activeTab, setActiveTab] = useState('Pistes')
  const [micReady, setMicReady] = useState(false)
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({})
  const fileInput = useRef<HTMLInputElement>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const streamRef = useRef<MediaStream | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    if (!playing) return
    timer.current = window.setInterval(() => setPosition(p => p + 0.25), 250)
    return () => { if (timer.current) window.clearInterval(timer.current) }
  }, [playing])

  useEffect(() => {
    Object.values(audioRefs.current).forEach(audio => {
      if (audio) { const track = tracks.find(item => item.id === audio.dataset.trackId); audio.volume = (masterVolume / 100) * ((track?.volume ?? 100) / 100) }
    })
  }, [masterVolume, tracks])

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach(track => track.stop())
    tracks.forEach(track => URL.revokeObjectURL(track.url))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const addFiles = (files: FileList | File[]) => {
    const accepted = Array.from(files).filter(file => file.type.startsWith('audio/'))
    if (!accepted.length) { setNotice('Choisis un fichier audio (WAV, MP3, M4A…).'); return }
    const additions = accepted.map((file, index) => ({
      id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, ''),
      url: URL.createObjectURL(file), duration: 0,
      color: palette[(tracks.length + index) % palette.length], volume: 100, muted: false,
    }))
    setTracks(current => [...current, ...additions])
    setNotice(accepted.length + ' piste(s) importée(s).')
  }

  const togglePlayback = async () => {
    if (playing) {
      Object.values(audioRefs.current).forEach(audio => audio?.pause())
      setPlaying(false)
      return
    }
    const available = tracks.filter(track => !track.muted)
    if (!available.length) { setNotice('Importe un fichier audio pour commencer.'); return }
    await Promise.all(available.map(track => {
      const audio = audioRefs.current[track.id]
      if (!audio) return Promise.resolve()
      audio.currentTime = position
      return audio.play().catch(() => undefined)
    }))
    setPlaying(true)
  }

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunks.current = []
      const mediaRecorder = new MediaRecorder(stream)
      recorder.current = mediaRecorder
      mediaRecorder.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data) }
      mediaRecorder.onstop = () => {
        const blob = new Blob(chunks.current, { type: mediaRecorder.mimeType || 'audio/webm' })
        const url = URL.createObjectURL(blob)
        setTracks(current => [...current, {
          id: crypto.randomUUID(), name: 'Enregistrement ' + (current.length + 1),
          url, duration: 0, color: palette[current.length % palette.length], volume: 100, muted: false,
        }])
        stream.getTracks().forEach(track => track.stop())
        streamRef.current = null
        setNotice('Enregistrement ajouté à tes pistes.')
      }
      mediaRecorder.start()
      setRecording(true)
      setNotice('Enregistrement en cours… parle ou chante dans ton micro.')
    } catch {
      setNotice('Micro inaccessible. Vérifie les autorisations du navigateur et réessaie.')
    }
  }

  const stopRecording = () => {
    recorder.current?.stop()
    setRecording(false)
  }

  const removeTrack = (id: string) => {
    const track = tracks.find(item => item.id === id)
    if (track) URL.revokeObjectURL(track.url)
    delete audioRefs.current[id]
    setTracks(current => current.filter(item => item.id !== id))
    setNotice('Piste supprimée.')
  }

  const exportMix = async () => {
    if (tracks.length === 1) {
      const link = document.createElement('a')
      link.href = tracks[0].url
      link.download = tracks[0].name + '.webm'
      link.click()
      setNotice('Fichier téléchargé. Le mixage multipiste WAV arrive dans une prochaine version.')
    } else {
      setNotice('L’export du mixage multipiste sera ajouté dans la prochaine version.')
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="SQD Studio accueil"><span className="brand-mark"><AudioLines size={21}/></span><span>SQD<span className="brand-light">STUDIO</span></span></a>
        <div className="top-divider" />
        <div className="project-title">
          {renaming ? <input autoFocus value={projectName} onChange={e => setProjectName(e.target.value)} onBlur={() => setRenaming(false)} onKeyDown={e => e.key === 'Enter' && setRenaming(false)} /> : <button className="project-name" onClick={() => setRenaming(true)}>{projectName}<span className="tiny-dot" /></button>}
          <span className="saved"><span /> Sauvegarde locale</span>
        </div>
        <div className="top-actions">
          <button className="icon-btn help-btn" title="Aide"><CircleHelp size={17}/></button>
          <button className="share-btn" onClick={() => setNotice('Le partage collaboratif arrive bientôt.')}>Partager <span className="soon">BIENTÔT</span></button>
          <button className="avatar">S</button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="side-label">ESPACE DE TRAVAIL</div>
        <button className="side-item selected"><Layers3 size={17}/> Studio <span className="side-indicator"/></button>
        <button className="side-item" onClick={() => setNotice('Tes projets seront disponibles ici bientôt.')}><Disc3 size={17}/> Mes projets</button>
        <button className="side-item" onClick={() => setNotice('La bibliothèque de samples arrive bientôt.')}><Radio size={17}/> Bibliothèque <span className="new-tag">NEW</span></button>
        <div className="side-separator"/>
        <div className="side-label">OUTILS CRÉATIFS</div>
        <button className="side-item" onClick={() => setNotice('Les effets seront ajoutés dans une prochaine version.')}><WandSparkles size={17}/> Effets audio</button>
        <button className="side-item" onClick={() => setNotice('L’assistant IA arrive bientôt.')}><Sparkles size={17}/> Assistant IA <span className="soon-side">SOON</span></button>
        <div className="sidebar-bottom">
          <div className="upgrade-card"><div className="upgrade-icon"><Zap size={16}/></div><strong>Le son de demain.</strong><p>Crée, enregistre et donne vie à tes idées.</p><span>V1 · EARLY ACCESS</span></div>
          <button className="side-item muted-side" onClick={() => setNotice('Paramètres bientôt disponibles.')}><Settings2 size={17}/> Paramètres</button>
        </div>
      </aside>

      <main className="main-content">
        <div className="welcome-row">
          <div><div className="eyebrow"><span className="live-dot"/> TON ESPACE DE CRÉATION</div><h1>Make some <em>noise.</em></h1><p className="subtitle">Chaque idée mérite son propre studio.</p></div>
          <div className="welcome-actions"><button className="outline-btn" onClick={() => fileInput.current?.click()}><Import size={16}/> Importer audio</button><button className="primary-btn" onClick={() => fileInput.current?.click()}><Plus size={17}/> Ajouter une piste</button></div>
        </div>

        <section className="studio-panel">
          <div className="panel-head">
            <div className="panel-tabs">{['Pistes', 'Mixeur'].map(tab => <button key={tab} className={activeTab === tab ? 'panel-tab active' : 'panel-tab'} onClick={() => setActiveTab(tab)}>{tab}</button>)}</div>
            <div className="panel-tools"><span className="project-meta"><span className="tiny-dot"/> 120 BPM <i/> 4/4 <i/> C Maj</span><button className="icon-btn" title="Réglages" onClick={() => setNotice('Réglages du projet bientôt disponibles.')}><SlidersHorizontal size={17}/></button><button className="icon-btn" title="Plus"><MoreHorizontal size={19}/></button></div>
          </div>

          {activeTab === 'Pistes' ? <>
            <div className="timeline">
              <div className="track-gutter"><span>PISTES</span><button title="Ajouter une piste" onClick={() => fileInput.current?.click()}><Plus size={15}/></button></div>
              <div className="ruler"><div className="ruler-labels">{['00:00','00:05','00:10','00:15','00:20','00:25','00:30','00:35'].map(label => <span key={label}>{label}</span>)}</div><div className="playhead" style={{left: `calc(180px + ${Math.min(position / 40 * 100, 100)}% )`}}/></div>
            </div>
            {tracks.length === 0 ? <div className="empty-workspace">
              <div className="empty-visual"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="empty-disc"><AudioLines size={34}/></div><span className="spark spark-a">✳</span><span className="spark spark-b">✦</span></div>
              <h2>Ton prochain hit commence ici.</h2><p>Importe un son ou branche ton micro. Le reste, c’est toi qui le crées.</p>
              <div className="empty-actions"><button className="primary-btn" onClick={() => fileInput.current?.click()}><Import size={16}/> Importer un audio</button><button className="record-btn" onClick={startRecording} disabled={recording}><Mic size={16}/> Enregistrer au micro</button></div>
              <span className="format-hint">WAV · MP3 · M4A · OGG · WEBM</span>
            </div> : <div className="track-list">
              {tracks.map((track, index) => <div className="track-row" key={track.id}>
                <div className="track-info"><div className="track-color" style={{background:track.color}}/><div className="track-text"><strong>{track.name}</strong><span>AUDIO · {track.duration ? formatTime(track.duration) : 'Piste importée'}</span></div><button className="mini-icon" title={track.muted ? 'Activer' : 'Muet'} onClick={() => setTracks(current => current.map(t => t.id === track.id ? {...t, muted:!t.muted} : t))}>{track.muted ? <VolumeX size={14}/> : <Volume2 size={14}/>}</button><button className="mini-icon remove" title="Supprimer" onClick={() => removeTrack(track.id)}><X size={14}/></button></div>
                <div className="wave-area"><div className="waveform" style={{opacity:track.muted ? .25 : 1}}>{bars.map((height, i) => <span key={i} style={{height: (height * (0.65 + ((index + 1) % 3) * .12)) + '%', background:track.color}}/>)}</div><div className="clip-label">{track.name}</div></div>
                <audio ref={node => {audioRefs.current[track.id] = node}} src={track.url} data-track-id={track.id} onTimeUpdate={e => { if (playing && index === 0) setPosition(e.currentTarget.currentTime) }} onEnded={() => {if (tracks.every(t => !audioRefs.current[t.id] || audioRefs.current[t.id]?.ended)) setPlaying(false)}} onLoadedMetadata={e => {const duration = e.currentTarget.duration; setTracks(current => current.map(t => t.id === track.id ? {...t,duration} : t))}} />
              </div>)}
              <button className="add-track-row" onClick={() => fileInput.current?.click()}><Plus size={15}/> Ajouter une piste audio</button>
            </div>}
          </> : <div className="mixer-view"><div className="mixer-channel"><span>MASTER</span><div className="meter"><i/><i/><i/><i/><i/><i/><i/><i/></div><Volume2/><input type="range" min="0" max="100" value={masterVolume} onChange={e => setMasterVolume(Number(e.target.value))}/><b>{masterVolume}%</b></div>{tracks.map(track => <div className="mixer-channel" key={track.id}><span>{track.name.toUpperCase()}</span><div className="meter"><i/><i/><i/><i/><i/></div><Volume2/><input type="range" min="0" max="100" value={track.volume} onChange={e => setTracks(current => current.map(t => t.id === track.id ? {...t,volume:Number(e.target.value)} : t))}/><b>{track.volume}%</b></div>)}</div>}

          <div className="transport">
            <div className="transport-left"><button className="transport-icon" title="Retour au début" onClick={() => {setPosition(0); Object.values(audioRefs.current).forEach(a => {if(a) a.currentTime=0})}}>↤</button><button className="play-button" onClick={togglePlayback} title={playing ? 'Pause' : 'Lecture'}>{playing ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}</button><button className={recording ? 'record-control recording' : 'record-control'} title={recording ? 'Arrêter' : 'Enregistrer'} onClick={recording ? stopRecording : startRecording}>{recording ? <Square size={13} fill="currentColor"/> : <span/>}</button><div className="time-display">{formatTime(position)} <span>/</span> {formatTime(Math.max(40, ...tracks.map(t => t.duration)))}</div></div>
            <div className="transport-center"><span className="transport-label">TEMPO</span><strong>120</strong><span className="transport-label">BPM</span><span className="transport-divider"/><span className="transport-label">MESURE</span><strong>4/4</strong></div>
            <div className="transport-right"><Headphones size={16}/><input aria-label="Volume général" type="range" min="0" max="100" value={masterVolume} onChange={e => setMasterVolume(Number(e.target.value))}/><button className="export-btn" onClick={exportMix}><Download size={15}/> Exporter</button></div>
          </div>
        </section>

        <div className="bottom-grid">
          <div className="tip-card"><div className="tip-icon"><Sparkles size={17}/></div><div><strong>Un conseil pour commencer</strong><p>Enregistre une idée au micro, puis importe une instru pour construire ton premier morceau.</p></div><span className="tip-number">01 / 03</span></div>
          <div className="status-card"><span className="status-pulse"/><div><strong>Tout est prêt.</strong><p>Ton studio tourne dans ton navigateur.</p></div><span className="version-pill">V1.0</span></div>
        </div>
        <footer><span>© 2026 SQD STUDIO</span><span>FAIT POUR LES CRÉATEURS, PAR LES CRÉATEURS.</span><button onClick={() => setNotice('Merci de faire partie de l’aventure SQD.')}><CircleHelp size={13}/> Besoin d’aide ?</button></footer>
      </main>
      <input ref={fileInput} className="hidden-input" type="file" accept="audio/*" multiple onChange={e => {if(e.target.files) addFiles(e.target.files); e.currentTarget.value=''}}/>
      <div className="toast" role="status"><span className="toast-mark"><AudioLines size={14}/></span>{notice}</div>
    </div>
  )
}