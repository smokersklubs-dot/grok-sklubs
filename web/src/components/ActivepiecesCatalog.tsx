import {useEffect,useRef,useState} from "react";
import {api} from "../api";
import {useT} from "../i18n";
import {useStore} from "../store";
import {communityPath,COMMUNITY_PAGE_SIZE,parseCommunityPage,validCommunityQuery,type CommunityPage} from "../lib/activepiecesCatalog";

// A source-reference rail within Applications, separate from configured apps and capabilities.
export function ActivepiecesCatalog({online}:{online:boolean}){
 const account=useStore(s=>s.user?.id??null);
 return account&&online?<CommunityPanel key={account} account={account}/>:null;
}
function CommunityPanel({account}:{account:string}){
 const t=useT(),[q,setQ]=useState(""),[offset,setOffset]=useState(0),[page,setPage]=useState<CommunityPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(false);
 const pending=useRef<AbortController|null>(null);
 function cancel(){pending.current?.abort();pending.current=null;setBusy(false);}
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 function change(value:string){cancel();setQ(value);setOffset(0);setPage(null);setError(false);}
 async function search(start=0){
  if(!validCommunityQuery(q)||useStore.getState().user?.id!==account)return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;setBusy(true);setError(false);setPage(null);setOffset(start);
  const current=()=>pending.current===controller&&!controller.signal.aborted&&useStore.getState().user?.id===account;
  try{const result=parseCommunityPage(await api("GET",communityPath(q,start),undefined,controller.signal,account),start);if(!current())return;if(!result)throw new Error("invalid_metadata");setPage(result);}
  catch{if(current())setError(true);}
  finally{if(current()){pending.current=null;setBusy(false);}}
 }
 return <section className="apps-discovery" aria-labelledby="apps-community-title">
  <h2 id="apps-community-title">{t("apps.community.title")}</h2><p className="muted">{t("apps.community.lead")}</p>
  <form className="apps-discovery-form" onSubmit={e=>{e.preventDefault();void search();}}>
   <label htmlFor="apps-community-query" className="sr-only">{t("apps.community.query")}</label>
   <input id="apps-community-query" className="input" type="search" value={q} maxLength={80} aria-describedby="apps-community-rule" placeholder={t("apps.community.query")} onChange={e=>change(e.target.value)}/>
   <button type="submit" className="btn btn-small btn-primary" disabled={busy||!validCommunityQuery(q)}>{t("apps.community.search")}</button>
   {busy&&<button type="button" className="btn btn-small" onClick={cancel}>{t("apps.discover.cancel")}</button>}
  </form>
  <small id="apps-community-rule" className="muted">{t("apps.composio.rule")}</small>
  <p role="status" className="muted small">{busy?t("apps.community.loading"):error?t("apps.community.error"):page?t("apps.community.results",{shown:page.results.length,total:page.total}):""}</p>
  {page&&<>
   <details><summary>{t("apps.community.license")}</summary><p>{t("apps.community.licenseScope")}</p><p>{t("apps.community.cost")}</p><p>{t("apps.community.commit")} <code>{page.sourceCommit}</code></p><p><a href={page.licenseUrl} target="_blank" rel="noopener noreferrer">{t("apps.community.licenseFile")}</a> · <a href={page.sourceCatalogUrl} target="_blank" rel="noopener noreferrer">{t("apps.community.upstream")}</a></p></details>
   <ul className="app-grid apps-market-grid">{page.results.map(r=><li data-community-slug={r.slug} key={r.slug} className="app-card apps-market-card">
    <h3 className="app-card-name">{r.name}</h3><span className="muted small">{r.slug}</span><strong className="apps-discovery-unverified">{t("apps.community.status")}</strong><p>{t("apps.discover.version",{version:r.version})}</p>
    <details><summary>{t("apps.discover.details")}</summary><p>{t("apps.community.license")}</p><p>{t("apps.community.cost")}</p><p><code>{r.packageName}</code></p><a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">{t("apps.community.source")}</a></details>
   </li>)}</ul>
   {(offset>0||page.nextOffset!==null)&&<div className="apps-discovery-form">{offset>0&&<button type="button" className="btn btn-small" onClick={()=>void search(Math.max(0,offset-COMMUNITY_PAGE_SIZE))}>{t("apps.community.prev")}</button>}{page.nextOffset!==null&&<button type="button" className="btn btn-small" onClick={()=>void search(page.nextOffset!)}>{t("apps.discover.next")}</button>}</div>}
  </>}
 </section>;
}
