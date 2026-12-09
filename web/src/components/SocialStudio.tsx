import { useCallback, useEffect, useState } from "react";
import { api, errText } from "../api";
import { useStore } from "../store";
import { Icon } from "./Icon";
import { PremiumXField } from "./PremiumXField";
import type { SocialDraft, SocialPlatform, StoredSocialDraft } from "../../../server/src/social-draft-store.js";
import "./SocialStudio.css";

const SOCIAL_PLATFORMS:SocialPlatform[] = ["instagram","facebook","linkedin","threads","x","tiktok","youtube","pinterest","bluesky","mastodon"];
type Tab = "drafts" | "calendar" | "accounts" | "campaigns" | "analytics";
type ProviderStatus = {publishingEnabled:boolean;connected:boolean;provider:string;message:string};
type Revision = {revision:number;savedAt:number;draft:SocialDraft};
const platformNames:Record<SocialPlatform,string> = {
  instagram:"Instagram",facebook:"Facebook",linkedin:"LinkedIn",threads:"Threads",x:"X",
  tiktok:"TikTok",youtube:"YouTube",pinterest:"Pinterest",bluesky:"Bluesky",mastodon:"Mastodon",
};
const tabs:{id:Tab;name:string}[] = [
  {id:"drafts",name:"Brouillons"},{id:"calendar",name:"Calendrier"},
  {id:"accounts",name:"Comptes"},{id:"campaigns",name:"Campagnes"},{id:"analytics",name:"Statistiques"},
];
const uuid = () => crypto.randomUUID().replace(/-/g,"");
const toLocalInput = (iso:string|null) => {
  if(!iso) return "";
  const d=new Date(iso);
  return new Date(d.getTime()-d.getTimezoneOffset()*60_000).toISOString().slice(0,16);
};
function fresh(ownerId:string): SocialDraft {
  return {id:"social_"+uuid(),ownerId,status:"draft",title:"Nouvelle publication",
    text:"À rédiger…",platforms:[],scheduledAt:null,altText:""};
}
export function SocialStudio() {
  const ownerId=useStore(s=>s.user?.id||"");
  const setMobileNav=useStore(s=>s.setMobileNav);
  const [tab,setTab]=useState<Tab>("drafts");
  const [drafts,setDrafts]=useState<StoredSocialDraft[]>([]);
  const [current,setCurrent]=useState<StoredSocialDraft|null>(null);
  const [editing,setEditing]=useState<SocialDraft|null>(null);
  const [dirty,setDirty]=useState(false);
  const [versions,setVersions]=useState<Revision[]>([]);
  const [provider,setProvider]=useState<ProviderStatus|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const reload=useCallback(async()=> {
    const data=await api<{drafts:StoredSocialDraft[]}>("GET","/social/drafts");
    setDrafts(data.drafts);
    return data.drafts;
  },[]);
  useEffect(()=>{
    let active=true;
    Promise.all([
      api<{drafts:StoredSocialDraft[]}>("GET","/social/drafts"),
      api<ProviderStatus>("GET","/social/status")
    ]).then(([data,status])=> {
      if(!active)return;
      setDrafts(data.drafts);setProvider(status);
    }).catch(e=>{if(active)setError(errText(e));});
    return ()=>{active=false;};
  },[]);
  const select=(item:StoredSocialDraft)=>{
    if(dirty&&!window.confirm("Abandonner les modifications non enregistrées ?"))return;
    setCurrent(item);setEditing(structuredClone(item.draft));setDirty(false);setVersions([]);setError("");setNotice("");
    setTab("drafts");
  };
  const change=(patch:Partial<SocialDraft>)=>{
    if(!editing)return;
    setEditing({...editing,...patch});setDirty(true);setError("");setNotice("");
  };
  const create=async()=>{
    if(!ownerId||busy)return;
    if(dirty&&!window.confirm("Abandonner les modifications non enregistrées ?"))return;
    setBusy(true);setError("");
    try{
      const data=await api<{item:StoredSocialDraft}>("POST","/social/drafts",fresh(ownerId));
      await reload();setCurrent(data.item);setEditing(structuredClone(data.item.draft));
      setDirty(false);setVersions([]);setTab("drafts");setNotice("Brouillon enregistré.");
    }catch(e){setError(errText(e));}
    finally{setBusy(false);}
  };
  const save=async()=>{
    if(!current||!editing||!dirty||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      const data=await api<{item:StoredSocialDraft}>("PUT","/social/drafts/"+encodeURIComponent(current.draft.id),
        {draft:editing,expectedRevision:current.revision});
      setCurrent(data.item);setEditing(structuredClone(data.item.draft));setDirty(false);setVersions([]);
      await reload();setNotice("Version "+data.item.revision+" enregistrée.");
    }catch(e){setError(errText(e));}finally{setBusy(false);}
  };
  const remove=async()=>{
    if(!current||busy||!window.confirm("Supprimer définitivement ce brouillon ?"))return;
    setBusy(true);setError("");
    try{
      await api("DELETE","/social/drafts/"+encodeURIComponent(current.draft.id)+"?revision="+current.revision);
      setCurrent(null);setEditing(null);setDirty(false);setVersions([]);await reload();
      setNotice("Brouillon supprimé.");
    }catch(e){setError(errText(e));}finally{setBusy(false);}
  };
  const history=async()=>{
    if(!current)return;
    try{
      const data=await api<{history:Revision[]}>("GET","/social/drafts/"+encodeURIComponent(current.draft.id)+"/history");
      setVersions(data.history);
    }catch(e){setError(errText(e));}
  };
  const planned=drafts.filter(x=>x.draft.scheduledAt).sort((a,b)=>
    new Date(a.draft.scheduledAt!).getTime()-new Date(b.draft.scheduledAt!).getTime());

  return <section className="main sm-studio" aria-labelledby="sm-title">
    <PremiumXField/>
    <header className="sm-head">
      <div>
        <button type="button" className="btn only-mobile" onClick={()=>setMobileNav(true)} aria-label="Ouvrir le menu"><Icon name="menu"/></button>
        <p className="sm-kicker">PRODUCTION · SM01</p>
        <h1 id="sm-title">Social Studio</h1>
        <p>Prépare tes publications avec ton équipe et retrouve tous tes brouillons au même endroit.</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={()=>void create()} disabled={!ownerId||busy}><Icon name="plus" size={16}/> Nouvelle publication</button>
    </header>
    <div className="sm-state" role="status">
      <Icon name="shield" size={18}/>
      <span>{provider?.connected?"Compte social connecté":"Publication externe non activée"} — les brouillons sont enregistrés dans SKLUBOT, pas envoyés sur les réseaux.</span>
    </div>
    {error&&<div className="sm-error" role="alert">{error}</div>}
    {notice&&<div className="sm-notice" role="status">{notice}</div>}
    <nav className="sm-tabs" aria-label="Sections Social Studio">
      {tabs.map(t=><button key={t.id} type="button" aria-current={tab===t.id?"page":undefined} className={tab===t.id?"sm-tab is-active":"sm-tab"} onClick={()=>setTab(t.id)}>{t.name}</button>)}
    </nav>
    {tab==="drafts"&&<div className="sm-columns">
      <aside className="sm-panel sm-drafts" aria-label="Brouillons enregistrés">
        <h2>Mes publications <span>{drafts.length}</span></h2>
        {!drafts.length&&<p>Aucun brouillon enregistré. Utilise « Nouvelle publication ».</p>}
        {drafts.map(item=><button type="button" key={item.draft.id} onClick={()=>select(item)}
          className={"sm-draft"+(current?.draft.id===item.draft.id?" is-selected":"")}
          aria-pressed={current?.draft.id===item.draft.id}>
          <strong>{item.draft.title}</strong>
          <small>V{item.revision} · {item.draft.platforms.map(p=>platformNames[p]).join(", ")||"Réseaux à choisir"}</small>
        </button>)}
      </aside>
      <div className="sm-panel sm-editor">
        {!editing?<div className="sm-placeholder"><h2>Prépare ta prochaine publication</h2><p>Choisis un brouillon ou crée une publication. Rien ne sera envoyé sans ton accord.</p></div>:
        <>
          <div className="sm-editor-head">
            <div><h2>Éditeur de publication</h2><p>Version {current?.revision}{dirty?" · Modifications non enregistrées":" · Enregistré"}</p></div>
            <div className="sm-buttons">
              <button type="button" className="btn" onClick={()=>void history()}>Versions</button>
              <button type="button" className="btn btn-primary" onClick={()=>void save()} disabled={!dirty||busy}>Enregistrer</button>
            </div>
          </div>
          <label className="sm-field">Titre interne
            <input className="input" value={editing.title} maxLength={100} onChange={e=>change({title:e.target.value})}/>
          </label>
          <label className="sm-field">Texte de publication
            <textarea className="input sm-textarea" value={editing.text} maxLength={4000} rows={7} onChange={e=>change({text:e.target.value})}/>
          </label>
          <div className="sm-help">{editing.text.length} / 4000 caractères — les limites de chaque réseau seront vérifiées avant publication réelle.</div>
          <fieldset className="sm-channels"><legend>Réseaux envisagés (pas encore connectés)</legend>
            {SOCIAL_PLATFORMS.map(p=><label key={p}><input type="checkbox" checked={editing.platforms.includes(p)} onChange={e=>{
              change({platforms:e.target.checked?[...editing.platforms,p]:editing.platforms.filter(x=>x!==p)});
            }}/>{platformNames[p]}</label>)}
          </fieldset>
          <div className="sm-fields-grid">
            <label className="sm-field">Horaire envisagé (non programmé)
              <input className="input" type="datetime-local" value={toLocalInput(editing.scheduledAt)} onChange={e=>{
                const v=e.target.value;change({scheduledAt:v?new Date(v).toISOString():null});
              }}/>
            </label>
            <label className="sm-field">Texte alternatif des médias
              <input className="input" value={editing.altText} maxLength={1500} placeholder="Décrire les images accessibles" onChange={e=>change({altText:e.target.value})}/>
            </label>
          </div>
          <div className="sm-preview"><strong>Aperçu du contenu</strong><p>{editing.text}</p>
            <small>Aperçu textuel seulement · publication impossible tant que Postiz et les comptes sociaux ne sont pas reliés.</small>
          </div>
          {versions.length>0&&<div className="sm-versions"><h3>Versions précédentes</h3>
            {versions.map(v=><p key={v.revision}>Version {v.revision} — {new Date(v.savedAt).toLocaleString("fr-FR")}</p>)}
          </div>}
          <div className="sm-footer">
            <button type="button" className="btn" onClick={()=>void remove()} disabled={busy}>Supprimer le brouillon</button>
            <button className="btn btn-primary" type="button" disabled title="Publication désactivée : comptes et autorisations Postiz à connecter">Programmer / publier — à connecter</button>
          </div>
        </>}
      </div>
    </div>}
    {tab==="calendar"&&<div className="sm-panel">
      <h2>Calendrier de préparation</h2><p>Les dates ci-dessous sont des intentions enregistrées, pas des publications programmées sur les réseaux.</p>
      {!planned.length?<p>Aucun brouillon avec date prévue.</p>:<ul className="sm-planned">{planned.map(item=><li key={item.draft.id}>
        <strong>{new Date(item.draft.scheduledAt!).toLocaleString("fr-FR")}</strong> — {item.draft.title}
        <button className="btn btn-small" type="button" onClick={()=>select(item)}>Modifier</button>
      </li>)}</ul>}
    </div>}
    {tab==="accounts"&&<div className="sm-panel"><h2>Comptes et connexions</h2><p>Aucun compte Postiz n'a été vérifié pour ce compte SKLUBOT. Les identifiants sociaux ne sont jamais demandés dans cet éditeur.</p>
      <p>Connexion sécurisée, vérification des permissions et liste réelle des comptes à intégrer avant la publication.</p>
    </div>}
    {tab==="campaigns"&&<div className="sm-panel"><h2>Campagnes</h2><p>Les groupes de campagnes et le circuit de validation seront disponibles après la qualification du moteur de publication.</p><p>Tes brouillons enregistrés restent disponibles dans l’onglet Brouillons.</p></div>}
    {tab==="analytics"&&<div className="sm-panel"><h2>Statistiques</h2><p>Aucune statistique n'est disponible sans réseau connecté et autorisation d'accès aux mesures. Aucun chiffre n'est inventé.</p></div>}
  </section>;
}
