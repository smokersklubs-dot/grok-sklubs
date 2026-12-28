import {useEffect,useRef,useState} from "react";
import {api,ApiError} from "../api";
import {useT} from "../i18n";
import {useStore} from "../store";
import {discoveryPath,parseDiscoveryPage,validDiscoveryQuery,type DiscoveryPage} from "../lib/mcpDiscovery";

// Deliberate searches only; no registry calls on opening Applications. Mount
// per account and cancel on disconnect, account change, navigation or new query.
export function McpDiscovery({online}:{online:boolean}){
 const account=useStore(s=>s.user?.id??null);
 return account&&online?<DiscoveryPanel key={account} account={account}/>:null;
}
function DiscoveryPanel({account}:{account:string}){
 const t=useT(),[q,setQ]=useState(""),[searched,setSearched]=useState(""),[page,setPage]=useState<DiscoveryPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const pending=useRef<AbortController|null>(null);
 function cancel(){pending.current?.abort();pending.current=null;setBusy(false);}
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 function change(value:string){cancel();setQ(value);setPage(null);setSearched("");setError(null);}
 async function search(cursor?:string){
  const query=q.trim();if(!validDiscoveryQuery(query)||useStore.getState().user?.id!==account)return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;setBusy(true);setError(null);setSearched(query);setPage(null);
  const current=()=>pending.current===controller&&!controller.signal.aborted&&useStore.getState().user?.id===account;
  try{const result=parseDiscoveryPage(await api("GET",discoveryPath(query,cursor),undefined,controller.signal,account));if(!current())return;if(!result)throw new Error("invalid_metadata");setPage(result);}
  catch(e){if(current())setError(t(e instanceof ApiError&&e.status===429?"apps.discover.rate":"apps.discover.error"));}
  finally{if(current()){pending.current=null;setBusy(false);}}
 }
 return <section className="apps-discovery" aria-labelledby="apps-discovery-title">
  <h2 id="apps-discovery-title">{t("apps.discover.title")}</h2><p className="muted">{t("apps.discover.lead")}</p>
  <form className="apps-discovery-form" onSubmit={e=>{e.preventDefault();void search();}}>
   <label htmlFor="apps-discovery-query" className="sr-only">{t("apps.discover.query")}</label>
   <input id="apps-discovery-query" className="input" type="search" value={q} maxLength={100} aria-describedby="apps-discovery-rule" placeholder={t("apps.discover.query")} onChange={e=>change(e.target.value)}/>
   <button type="submit" className="btn btn-small btn-primary" disabled={busy||!validDiscoveryQuery(q)}>{t("apps.discover.search")}</button>
   {busy&&<button type="button" className="btn btn-small" onClick={cancel}>{t("apps.discover.cancel")}</button>}
  </form>
  <small id="apps-discovery-rule" className="muted">{t("apps.discover.rule")}</small>
  <p role="status" className="muted small">{busy?t("apps.discover.loading"):page?t("apps.discover.results",{n:page.results.length,skipped:page.skipped}):error??""}</p>
  {page&&searched===q.trim()&&<>
   <ul className="app-grid apps-market-grid">{page.results.map(r=><li key={r.name} data-discovery-name={r.name} className="app-card apps-market-card">
    <h3 className="app-card-name">{r.title}</h3><span className="muted small">{r.name}</span>
    <strong className="apps-discovery-unverified">{t("apps.discover.unverified")}</strong><p>{r.description}</p>
    <details><summary>{t("apps.discover.details")}</summary><p>{t("apps.discover.source")}</p><p>{t("apps.discover.version",{version:r.version})}</p>
     <ul className="apps-discovery-remotes">{r.remotes.map(remote=><li key={`${remote.type}:${remote.url}`}><span>{remote.type}</span><code>{remote.url}</code>{remote.requiresSetup&&<small>{t("apps.discover.setup")}</small>}</li>)}</ul>
    </details>
   </li>)}</ul>
   {page.nextCursor&&<button type="button" className="btn btn-small" onClick={()=>void search(page.nextCursor!)}>{t("apps.discover.next")}</button>}
  </>}
 </section>;
}
