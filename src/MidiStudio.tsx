import { useRef, useState } from 'react'
import { Play, Square, Music2, Plus } from 'lucide-react'

type Note = { id:string; note:number; start:number; duration:number; velocity:number }
type Props = { bpm:number; onCreate:(blob:Blob,notes:Note[])=>void }
const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const frequency=(note:number)=>440*Math.pow(2,(note-69)/12)
const noteName=(note:number)=>names[note%12]+(Math.floor(note/12)-1)

async function renderNotes(notes:Note[],bpm:number):Promise<Blob>{
  const beat=60/bpm, end=Math.max(beat*4,...notes.map(n=>n.start+n.duration))*1.2
  const rate=44100, frames=Math.ceil(end*rate), ctx=new OfflineAudioContext(2,frames,rate)
  notes.forEach(n=>{
    const osc=ctx.createOscillator(), gain=ctx.createGain(), filter=ctx.createBiquadFilter()
    const start=n.start*beat, stop=(n.start+n.duration)*beat
    osc.type='triangle';osc.frequency.value=frequency(n.note);filter.type='lowpass';filter.frequency.value=5200
    gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(n.velocity/127*.22,start+.012);gain.gain.setValueAtTime(n.velocity/127*.22,Math.max(start+.013,stop-.035));gain.gain.linearRampToValueAtTime(0,stop)
    osc.connect(filter);filter.connect(gain);gain.connect(ctx.destination);osc.start(start);osc.stop(stop+.02)
  })
  const rendered=await ctx.startRendering(), data=new ArrayBuffer(44+frames*4), view=new DataView(data)
  const write=(o:number,s:string)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i))}
  write(0,'RIFF');view.setUint32(4,36+frames*4,true);write(8,'WAVE');write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,rate,true);view.setUint32(28,rate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);write(36,'data');view.setUint32(40,frames*4,true)
  const l=rendered.getChannelData(0),r=rendered.getChannelData(1);let p=44
  for(let i=0;i<frames;i++)for(const v of [l[i],r[i]]){const s=Math.max(-1,Math.min(1,v));view.setInt16(p,s<0?s*32768:s*32767,true);p+=2}
  return new Blob([data],{type:'audio/wav'})
}

export function MidiStudio({bpm,onCreate}:Props){
  const [notes,setNotes]=useState<Note[]>([]),[octave,setOctave]=useState(4),[duration,setDuration]=useState(1),[velocity,setVelocity]=useState(100),[playing,setPlaying]=useState<number|null>(null)
  const context=useRef<AudioContext|null>(null), active=useRef<OscillatorNode|null>(null)
  const preview=(note:number)=>{try{const c=context.current||(context.current=new AudioContext());if(c.state==='suspended')void c.resume();active.current?.stop();const o=c.createOscillator(),g=c.createGain();o.type='triangle';o.frequency.value=frequency(note);g.gain.value=.16;o.connect(g);g.connect(c.destination);o.start();active.current=o;setPlaying(note)}catch{}}
  const stop=()=>{try{active.current?.stop()}catch{}active.current=null;setPlaying(null)}
  const add=(note:number)=>setNotes(old=>[...old,{id:crypto.randomUUID(),note,start:old.length?Math.max(...old.map(n=>n.start+n.duration)):0,duration,velocity}])
  const keys=Array.from({length:25},(_,i)=>48+octave*12-48+i)
  return <div className="mixer-view" style={{display:'grid',gap:16}}>
    <div style={{display:'flex',alignItems:'center',gap:12,flexWrap:'wrap'}}><Music2 size={20}/><strong>Clavier MIDI · instrument synthétique</strong><label>Octave <select value={octave} onChange={e=>setOctave(Number(e.target.value))}><option value={2}>2</option><option value={3}>3</option><option value={4}>4</option><option value={5}>5</option><option value={6}>6</option></select></label><label>Durée <select value={duration} onChange={e=>setDuration(Number(e.target.value))}><option value={0.25}>1/4 temps</option><option value={0.5}>1/2 temps</option><option value={1}>1 temps</option><option value={2}>2 temps</option></select></label><label>Vélocité <input type="range" min="20" max="127" value={velocity} onChange={e=>setVelocity(Number(e.target.value))}/></label></div>
    <p className="modal-note">Clique sur une touche pour écouter la note, ou utilise « Ajouter » pour écrire une mélodie. Les notes sont ensuite rendues en piste audio WAV.</p>
    <div style={{display:'flex',gap:4,overflowX:'auto',padding:'8px 0'}}>{keys.map(note=>{const black=[1,3,6,8,10].includes(note%12);return <button key={note} onPointerDown={()=>preview(note)} onPointerUp={stop} onPointerLeave={stop} onClick={()=>add(note)} title={'Écouter '+noteName(note)+' · cliquer ajoute la note'} style={{minWidth:36,height:black?92:132,marginTop:black?0:40,background:black?'#252331':'#f1eef8',color:black?'white':'#201c2b',border:'1px solid #827a91',borderRadius:5,display:'flex',alignItems:'flex-end',justifyContent:'center',padding:5,fontSize:10}}>{noteName(note)}</button>})}</div>
    <div style={{display:'flex',gap:8,flexWrap:'wrap'}}><button className="outline-btn" onClick={stop}><Square size={14}/> Stopper aperçu</button><button className="outline-btn" onClick={()=>setNotes([])}>Effacer les notes</button><button className="primary-btn" disabled={!notes.length} onClick={async()=>{const blob=await renderNotes(notes,bpm);onCreate(blob,notes)}}><Plus size={15}/> Créer la piste audio</button></div>
    <div><strong>Partition · {notes.length} note(s)</strong>{notes.length===0?<p className="modal-note">Aucune note pour le moment.</p>:<div style={{display:'flex',gap:6,flexWrap:'wrap',marginTop:8}}>{notes.map(n=><span key={n.id} style={{padding:'6px 9px',background:'#282333',borderRadius:6,fontSize:12}}>{noteName(n.note)} · temps {n.start+1}</span>)}</div>}</div>
  </div>
}
