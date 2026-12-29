import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import { AudioLines, LockKeyhole, Mail, Music2 } from 'lucide-react'

export default function AuthGate({ children }: { children: ReactNode }) {
  const [session,setSession]=useState<Session|null>(null)
  const [loading,setLoading]=useState(true)
  const [mode,setMode]=useState<'login'|'signup'|'forgot'|'reset'>('login')
  const [email,setEmail]=useState('')
  const [password,setPassword]=useState('')
  const [confirm,setConfirm]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')

  useEffect(()=>{
    if(!supabase){setLoading(false);return}
    let alive=true
    supabase.auth.getSession().then(({data,error})=>{
      if(!alive)return
      if(error)setError(error.message)
      setSession(data.session);setLoading(false)
    })
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
      if(!alive)return
      setSession(next)
      if(event==='PASSWORD_RECOVERY')setMode('reset')
    })
    return()=>{alive=false;subscription.unsubscribe()}
  },[])

  const submit=async(e:FormEvent)=>{
    e.preventDefault();setError('');setMessage('')
    if(!supabase)return
    if(mode==='reset'&&password!==confirm){setError('Les mots de passe ne correspondent pas.');return}
    setBusy(true)
    try{
      if(mode==='signup'){
        const {data,error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+import.meta.env.BASE_URL}})
        if(error)throw error
        if(!data.session)setMessage('Compte créé. Vérifie ta boîte mail pour confirmer ton adresse.')
      }else if(mode==='login'){
        const {error}=await supabase.auth.signInWithPassword({email,password});if(error)throw error
      }else if(mode==='forgot'){
        const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+import.meta.env.BASE_URL});if(error)throw error
        setMessage('Lien de réinitialisation envoyé si cette adresse possède un compte.')
      }else{
        const {error}=await supabase.auth.updateUser({password});if(error)throw error
        setMode('login');setPassword('');setConfirm('');setMessage('Mot de passe modifié. Connecte-toi.')
      }
    }catch(err){setError(err instanceof Error?err.message:'Une erreur est survenue.')}
    finally{setBusy(false)}
  }

  if(loading)return <div className="auth-screen"><div className="auth-card">Chargement de ta session…</div></div>
  if(!isSupabaseConfigured)return <div className="auth-screen"><div className="auth-card"><div className="auth-brand"><AudioLines/> SQD STUDIO</div><h1>Connexion cloud non configurée</h1><p>Le backend Supabase est créé, mais les variables publiques doivent être ajoutées aux secrets GitHub Actions avant d'activer les comptes.</p><p className="auth-hint">Ajoute VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY dans Settings → Secrets and variables → Actions, puis relance le déploiement.</p></div></div>
  if(session&&mode!=='reset')return <>{children}</>
  return <div className="auth-screen"><div className="auth-card">
    <div className="auth-brand"><span><AudioLines size={21}/></span> SQD STUDIO</div>
    <div className="auth-icon"><Music2 size={22}/></div>
    <h1>{mode==='login'?'Ravi de te revoir.':mode==='signup'?'Crée ton espace.':mode==='forgot'?'Mot de passe oublié ?':'Nouveau mot de passe'}</h1>
    <p>{mode==='login'?'Connecte-toi pour retrouver tes projets musicaux.':mode==='signup'?'Crée ton compte personnel SQD STUDIO.':mode==='forgot'?'Nous t’enverrons un lien de réinitialisation.':'Choisis un nouveau mot de passe sécurisé.'}</p>
    <form onSubmit={submit}>
      {mode!=='reset'&&<label className="auth-label">Adresse e-mail<div className="auth-field"><Mail size={16}/><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="toi@exemple.com"/></div></label>}
      {mode!=='forgot'&&<label className="auth-label">Mot de passe<div className="auth-field"><LockKeyhole size={16}/><input type="password" minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='login'?'current-password':'new-password'} placeholder="8 caractères minimum"/></div></label>}
      {mode==='reset'&&<label className="auth-label">Confirmer le mot de passe<div className="auth-field"><LockKeyhole size={16}/><input type="password" minLength={8} required value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password" placeholder="Répète le mot de passe"/></div></label>}
      {error&&<div className="auth-error" role="alert">{error}</div>}{message&&<div className="auth-message" role="status">{message}</div>}
      <button className="auth-submit" disabled={busy}>{busy?'Patiente…':mode==='login'?'Se connecter':mode==='signup'?'Créer mon compte':mode==='forgot'?'Envoyer le lien':'Enregistrer le mot de passe'}</button>
    </form>
    <div className="auth-links">
      {mode==='login'&&<><button onClick={()=>setMode('forgot')}>Mot de passe oublié ?</button><button onClick={()=>setMode('signup')}>Créer un compte</button></>}
      {mode==='signup'&&<button onClick={()=>setMode('login')}>Déjà inscrit ? Se connecter</button>}
      {mode==='forgot'&&<button onClick={()=>setMode('login')}>Retour à la connexion</button>}
      {mode==='reset'&&<button onClick={()=>setMode('login')}>Retour à la connexion</button>}
    </div>
    <small>Connexion sécurisée · Chaque compte accède uniquement à ses données protégées.</small>
  </div></div>
}
