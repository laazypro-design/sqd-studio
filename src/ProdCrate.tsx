import { useCallback, useEffect, useMemo, useState } from 'react'
import { ExternalLink, Heart, Search, Trash2, Youtube, ShieldCheck, ShieldOff, Plus, RefreshCw } from 'lucide-react'
import { supabase } from './lib/supabase'

type Prod = {
  id:string; video_id:string; channel_id:string; title:string; channel_title:string; thumbnail_url:string
  video_url:string; notes:string; tags:string[]; folder:string; favorite:boolean; created_at:string
}
type Rule = { id:string; channel_id:string; channel_title:string; allowed:boolean }
type Mode = 'all'|'allowlist'
const folders=['À écouter','Trap','Drill','R&B','Afro','Boom Bap','Autre']
const channelIdPattern=/^UC[A-Za-z0-9_-]{20,}$/

export function ProdCrate(){
  const [rows,setRows]=useState<Prod[]>([])
  const [rules,setRules]=useState<Rule[]>([])
  const [mode,setMode]=useState<Mode>('all')
  const [query,setQuery]=useState('')
  const [folder,setFolder]=useState('Toutes')
  const [busy,setBusy]=useState(true)
  const [adminBusy,setAdminBusy]=useState(false)
  const [error,setError]=useState('')
  const [channelId,setChannelId]=useState('')
  const [channelTitle,setChannelTitle]=useState('')
  const load=useCallback(async()=>{
    if(!supabase){setError('Connexion SQD indisponible.');setBusy(false);return}
    setBusy(true);setError('')
    const [library,settings,channelRules]=await Promise.all([
      supabase.from('prod_library').select('id,video_id,channel_id,title,channel_title,thumbnail_url,video_url,notes,tags,folder,favorite,created_at').order('created_at',{ascending:false}),
      supabase.from('prod_channel_settings').select('mode').maybeSingle(),
      supabase.from('prod_channel_rules').select('id,channel_id,channel_title,allowed').order('channel_title')
    ])
    if(library.error)setError(library.error.message);else setRows((library.data||[]) as Prod[])
    if(settings.error)setError(settings.error.message);else setMode((settings.data?.mode||'all') as Mode)
    if(channelRules.error)setError(channelRules.error.message);else setRules((channelRules.data||[]) as Rule[])
    setBusy(false)
  },[])
  useEffect(()=>{void load()},[load])
  // Apply the admin channel policy to the visible library as well as to its controls.
  const visible=useMemo(()=>{
    const ruleByChannel=new Map(rules.map(rule=>[rule.channel_id,rule.allowed]))
    return rows.filter(r=>{
      const channelAllowed=mode==='allowlist'
        ? Boolean(r.channel_id&&ruleByChannel.get(r.channel_id)===true)
        : !r.channel_id||ruleByChannel.get(r.channel_id)!==false
      return channelAllowed&&(folder==='Toutes'||r.folder===folder)&&(r.title+' '+r.channel_title+' '+r.tags.join(' ')+' '+r.notes).toLowerCase().includes(query.toLowerCase())
    })
  },[rows,rules,mode,folder,query])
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
  const saveMode=async(next:Mode)=>{
    if(!supabase)return
    setAdminBusy(true);setError('')
    const {data:userData,error:userError}=await supabase.auth.getUser()
    if(userError||!userData.user){setError('Connecte-toi pour modifier les règles des chaînes.');setAdminBusy(false);return}
    const {error}=await supabase.from('prod_channel_settings').upsert({user_id:userData.user.id,mode:next,updated_at:new Date().toISOString()})
    if(error)setError(error.message);else setMode(next)
    setAdminBusy(false)
  }
  const addRule=async()=>{
    if(!supabase)return
    const id=channelId.trim()
    if(!channelIdPattern.test(id)){setError('ID de chaîne invalide. Il doit commencer par UC et contenir son identifiant complet.');return}
    setAdminBusy(true);setError('')
    const {data:userData,error:userError}=await supabase.auth.getUser()
    if(userError||!userData.user){setError('Connecte-toi pour modifier les règles des chaînes.');setAdminBusy(false);return}
    const {error}=await supabase.from('prod_channel_rules').upsert({user_id:userData.user.id,channel_id:id,channel_title:channelTitle.trim()||id,allowed:true},{onConflict:'user_id,channel_id'})
    if(error)setError(error.message);else{setChannelId('');setChannelTitle('');await load()}
    setAdminBusy(false)
  }
  const toggleRule=async(rule:Rule)=>{
    if(!supabase)return
    const {error}=await supabase.from('prod_channel_rules').update({allowed:!rule.allowed}).eq('id',rule.id)
    if(error)setError(error.message);else setRules(old=>old.map(r=>r.id===rule.id?{...r,allowed:!r.allowed}:r))
  }
  const deleteRule=async(rule:Rule)=>{
    if(!supabase)return
    const {error}=await supabase.from('prod_channel_rules').delete().eq('id',rule.id)
    if(error)setError(error.message);else setRules(old=>old.filter(r=>r.id!==rule.id))
  }
  const addSavedChannel=(row:Prod)=>{
    setChannelId(row.channel_id);setChannelTitle(row.channel_title)
    document.getElementById('sqd-channel-admin')?.scrollIntoView({behavior:'smooth',block:'center'})
  }
  return <div className="mixer-view" style={{display:'block',padding:20}}>
    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
      <div><h2 style={{display:'flex',alignItems:'center',gap:9}}><Youtube color="#ff6b72"/> SQD Crate</h2><p className="modal-note">Bibliothèque de références YouTube, toutes chaînes confondues. L’accès aux chaînes se règle dans ton panneau admin.</p></div>
      <button className="outline-btn" onClick={()=>void load()}><RefreshCw size={14}/> Actualiser</button>
    </div>
    <section id="sqd-channel-admin" style={{margin:'18px 0',padding:16,border:'1px solid #494052',borderRadius:12,background:'#191620'}}>
      <h3 style={{display:'flex',alignItems:'center',gap:8,marginTop:0}}><ShieldCheck size={18}/> Administration · chaînes YouTube</h3>
      <p className="modal-note">Ces règles s’appliquent uniquement à ta bibliothèque SQD Crate et à ton compte. Les autres membres gardent leurs propres réglages.</p>
      <label style={{display:'block',marginBottom:12}}>Accès aux chaînes
        <select value={mode} disabled={adminBusy} onChange={e=>void saveMode(e.target.value as Mode)}>
          <option value="all">Toutes les chaînes YouTube (sauf celles bloquées)</option>
          <option value="allowlist">Uniquement les chaînes autorisées ci-dessous</option>
        </select>
      </label>
      <div style={{display:'grid',gridTemplateColumns:'minmax(160px,1fr) minmax(150px,1fr) auto',gap:8,alignItems:'end'}}>
        <label style={{margin:0}}>ID de chaîne YouTube<input value={channelId} onChange={e=>setChannelId(e.target.value)} placeholder="UCxxxxxxxxxxxxxxxxxxxxxx"/></label>
        <label style={{margin:0}}>Nom de la chaîne<input value={channelTitle} onChange={e=>setChannelTitle(e.target.value)} placeholder="Nom de ma chaîne"/></label>
        <button className="primary-btn" disabled={adminBusy||!channelId.trim()} onClick={()=>void addRule()}><Plus size={15}/> Ajouter</button>
      </div>
      <p className="modal-note" style={{marginTop:8}}>Trouve l’ID dans YouTube Studio → Paramètres → Paramètres avancés. Les vidéos déjà enregistrées avec un ID de chaîne peuvent aussi être sélectionnées depuis leur fiche.</p>
      {rules.length===0?<p className="modal-note">Aucune règle ajoutée. En mode « toutes les chaînes », aucune chaîne n’est bloquée.</p>:<div style={{display:'grid',gap:8,marginTop:12}}>
        {rules.map(rule=><div key={rule.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,padding:10,borderRadius:8,background:'#24202d'}}>
          <div style={{minWidth:0}}><strong>{rule.channel_title||rule.channel_id}</strong><div className="modal-note" style={{overflowWrap:'anywhere'}}>{rule.channel_id}</div></div>
          <div style={{display:'flex',gap:6,alignItems:'center',flexShrink:0}}><button className="outline-btn" onClick={()=>void toggleRule(rule)}>{rule.allowed?<><ShieldCheck size={14}/> Autorisée</>:<><ShieldOff size={14}/> Bloquée</>}</button><button className="mini-icon remove" title="Supprimer la règle" onClick={()=>void deleteRule(rule)}>×</button></div>
        </div>)}
      </div>}
    </section>
    <div style={{display:'grid',gridTemplateColumns:'minmax(180px,1fr) 180px',gap:10,margin:'16px 0'}}>
      <label style={{margin:0}}>Rechercher<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Titre, producteur, tag…"/></label>
      <label style={{margin:0}}>Collection<select value={folder} onChange={e=>setFolder(e.target.value)}><option>Toutes</option>{folders.map(f=><option key={f}>{f}</option>)}</select></label>
    </div>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {busy?<p className="modal-note">Chargement de ta bibliothèque…</p>:visible.length===0?<div className="empty-workspace" style={{minHeight:220}}><div className="empty-disc"><Youtube/></div><h2>{rows.length?'Aucun résultat.':'Ta Crate est encore vide.'}</h2><p>Sur YouTube, clique sur l'icône SQD Crate dans Chrome pour enregistrer une production.</p></div>:
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(230px,1fr))',gap:14}}>
        {visible.map(r=><article key={r.id} style={{border:'1px solid #373240',background:'#17151e',borderRadius:12,overflow:'hidden',minWidth:0}}>
          <a href={r.video_url} target="_blank" rel="noreferrer"><img src={r.thumbnail_url} alt="" style={{width:'100%',aspectRatio:'16/9',objectFit:'cover',display:'block'}}/></a>
          <div style={{padding:12,display:'grid',gap:8}}>
            <strong style={{fontSize:13,lineHeight:1.4}}>{r.title}</strong><span style={{fontSize:11,color:'#aaa3b8'}}>{r.channel_title} · {r.folder}</span>
            <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{r.tags.map(tag=><span key={tag} style={{fontSize:10,padding:'3px 7px',borderRadius:20,background:'#30283f',color:'#c7b1f5'}}>{tag}</span>)}</div>
            <textarea aria-label={'Notes pour '+r.title} rows={2} value={r.notes||''} placeholder="Tes notes…" onChange={e=>setRows(old=>old.map(x=>x.id===r.id?{...x,notes:e.target.value}:x))} onBlur={e=>void update(r.id,{notes:e.target.value})}/>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
              <select aria-label="Collection" value={r.folder} onChange={e=>void update(r.id,{folder:e.target.value})} style={{maxWidth:145,margin:0}}>{folders.map(f=><option key={f}>{f}</option>)}</select>
              <div style={{display:'flex',gap:6}}>{r.channel_id&&<button className="mini-icon" title="Gérer cette chaîne" onClick={()=>addSavedChannel(r)}>⚙</button>}<button className="mini-icon" title={r.favorite?'Retirer des favoris':'Ajouter aux favoris'} onClick={()=>void update(r.id,{favorite:!r.favorite})}><Heart size={15} fill={r.favorite?'#ed789d':'none'} color={r.favorite?'#ed789d':'currentColor'}/></button><a className="mini-icon" title="Ouvrir sur YouTube" href={r.video_url} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a><button className="mini-icon remove" title="Supprimer" onClick={()=>void remove(r.id)}><Trash2 size={15}/></button></div>
            </div>
          </div>
        </article>)}
      </div>}
  </div>
}
