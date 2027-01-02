import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, Heart, Search, Trash2, Youtube } from 'lucide-react'
import { supabase } from './lib/supabase'

type Prod = {
  id:string; video_id:string; title:string; channel_title:string; thumbnail_url:string
  video_url:string; notes:string; tags:string[]; folder:string; favorite:boolean; created_at:string
}
const folders=['À écouter','Trap','Drill','R&B','Afro','Boom Bap','Autre']

export function ProdCrate(){
  const [rows,setRows]=useState<Prod[]>([])
  const [query,setQuery]=useState('')
  const [folder,setFolder]=useState('Toutes')
  const [busy,setBusy]=useState(true)
  const [error,setError]=useState('')
  const load=useCallback(async()=>{
    if(!supabase){setError('Connexion SQD indisponible.');setBusy(false);return}
    setBusy(true);setError('')
    const {data,error}=await supabase.from('prod_library').select('id,video_id,title,channel_title,thumbnail_url,video_url,notes,tags,folder,favorite,created_at').order('created_at',{ascending:false})
    if(error)setError(error.message);else setRows((data||[]) as Prod[])
    setBusy(false)
  },[])
  useEffect(()=>{void load()},[load])
  const visible=useMemo(()=>rows.filter(r=>(folder==='Toutes'||r.folder===folder)&&(r.title+' '+r.channel_title+' '+r.tags.join(' ')+' '+r.notes).toLowerCase().includes(query.toLowerCase())),[rows,folder,query])
  const update=async(id:string,patch:Partial<Prod>)=>{
    if(!supabase)return
    const {error}=await supabase.from('prod_library').update({...patch,updated_at:new Date().toISOString()}).eq('id',id)
    if(error){setError(error.message);return}
    setRows(old=>old.map(r=>r.id===id?{...r,...patch}:r))
  }
  const remove=async(id:string)=>{
    if(!supabase)return
    const {error}=await supabase.from('prod_library').delete().eq('id',id)
    if(error){setError(error.message);return}
    setRows(old=>old.filter(r=>r.id!==id))
  }
  return <div className="mixer-view" style={{display:'block',padding:20}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <div><h2 style={{display:'flex',alignItems:'center',gap:9}}><Youtube color="#ff6b72"/> SQD Crate</h2><p className="modal-note">Tes productions sauvegardées depuis YouTube et ton extension Chrome.</p></div>
      <button className="outline-btn" onClick={()=>void load()}>↻ Actualiser</button>
    </div>
    <div style={{display:'grid',gridTemplateColumns:'minmax(180px,1fr) 180px',gap:10,margin:'16px 0'}}>
      <label style={{margin:0}}>Rechercher<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Titre, producteur, tag…"/></label>
      <label style={{margin:0}}>Collection<select value={folder} onChange={e=>setFolder(e.target.value)}><option>Toutes</option>{folders.map(f=><option key={f}>{f}</option>)}</select></label>
    </div>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {busy?<p className="modal-note">Chargement de ta bibliothèque…</p>:visible.length===0?<div className="empty-workspace" style={{minHeight:220}}><div className="empty-disc"><Youtube/></div><h2>{rows.length?'Aucun résultat.':'Ta Crate est encore vide.'}</h2><p>Sur YouTube, clique sur l'icône SQD Crate dans Chrome pour enregistrer ta première production.</p></div>:
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(230px,1fr))',gap:14}}>
        {visible.map(r=><article key={r.id} style={{border:'1px solid #373240',background:'#17151e',borderRadius:12,overflow:'hidden',minWidth:0}}>
          <a href={r.video_url} target="_blank" rel="noreferrer"><img src={r.thumbnail_url} alt="" style={{width:'100%',aspectRatio:'16/9',objectFit:'cover',display:'block'}}/></a>
          <div style={{padding:12,display:'grid',gap:8}}>
            <strong style={{fontSize:13,lineHeight:1.4}}>{r.title}</strong><span style={{fontSize:11,color:'#aaa3b8'}}>{r.channel_title} · {r.folder}</span>
            <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{r.tags.map(tag=><span key={tag} style={{fontSize:10,padding:'3px 7px',borderRadius:20,background:'#30283f',color:'#c7b1f5'}}>{tag}</span>)}</div>
            <textarea aria-label={'Notes pour '+r.title} rows={2} value={r.notes||''} placeholder="Tes notes…" onChange={e=>setRows(old=>old.map(x=>x.id===r.id?{...x,notes:e.target.value}:x))} onBlur={e=>void update(r.id,{notes:e.target.value})}/>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
              <select aria-label="Collection" value={r.folder} onChange={e=>void update(r.id,{folder:e.target.value})} style={{maxWidth:145,margin:0}}>{folders.map(f=><option key={f}>{f}</option>)}</select>
              <div style={{display:'flex',gap:6}}><button className="mini-icon" title={r.favorite?'Retirer des favoris':'Ajouter aux favoris'} onClick={()=>void update(r.id,{favorite:!r.favorite})}><Heart size={15} fill={r.favorite?'#ed789d':'none'} color={r.favorite?'#ed789d':'currentColor'}/></button><a className="mini-icon" title="Ouvrir sur YouTube" href={r.video_url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a><button className="mini-icon remove" title="Supprimer" onClick={()=>void remove(r.id)}><Trash2 size={15}/></button></div>
            </div>
          </div>
        </article>)}
      </div>}
  </div>
}
