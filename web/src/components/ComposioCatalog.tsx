import {useEffect,useRef,useState} from "react";
import {api,ApiError} from "../api";
import {useT} from "../i18n";
import {useStore} from "../store";
import {parseToolkitPage,toolkitPath,validToolkitQuery,type ToolkitPage} from "../lib/composioCatalog";

// Query only after a deliberate user action. A successful catalogue response is not a connection.
export function ComposioCatalog({online,connectAvailable}:{online:boolean;connectAvailable:boolean}){
 const account=useStore(s=>s.user?.id??null);
 return account&&online?<ToolkitPanel key={account} account={account} connectAvailable={connectAvailable}/>:null;
}
function ToolkitPanel({account,connectAvailable}:{account:string;connectAvailable:boolean}){
 const t=useT(),[q,setQ]=useState(""),[category,setCategory]=useState(""),[categories,setCategories]=useState<{id:string;name:string}[]>([]),[page,setPage]=useState<ToolkitPage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 const pending=useRef<AbortController|null>(null);
 function cancel(){pending.current?.abort();pending.current=null;setBusy(false);}
 useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
 function reset(){cancel();setPage(null);setError(null);}
 async function search(cursor?:string){
  if(!validToolkitQuery(q)||useStore.getState().user?.id!==account)return;
  pending.current?.abort();const controller=new AbortController();pending.current=controller;setBusy(true);setError(null);setPage(null);
  const current=()=>pending.current===controller&&!controller.signal.aborted&&useStore.getState().user?.id===account;
  try{const result=parseToolkitPage(await api("GET",toolkitPath(q,category,cursor),undefined,controller.signal,account));if(!current())return;if(!result)throw new Error("invalid_metadata");setPage(result);
   if(!result.enabled){setCategories([]);setCategory("");}else setCategories(old=>[...new Map([...old,...result.results.flatMap(r=>r.categories)].map(c=>[c.id,c])).values()].sort((a,b)=>a.name.localeCompare(b.name)));
  }catch(e){if(current())setError(t(e instanceof ApiError&&e.status===429?"apps.discover.rate":"apps.discover.error"));}
  finally{if(current()){pending.current=null;setBusy(false);}}
 }
 return <section className="apps-discovery" aria-labelledby="apps-composio-title">
  <h2 id="apps-composio-title">{t("apps.composio.title")}</h2><p className="muted">{t("apps.composio.lead")}</p>
  <form className="apps-discovery-form" onSubmit={e=>{e.preventDefault();void search();}}>
   <label htmlFor="apps-composio-query" className="sr-only">{t("apps.composio.query")}</label>
   <input id="apps-composio-query" className="input" type="search" value={q} maxLength={80} placeholder={t("apps.composio.query")} aria-describedby="apps-composio-rule" onChange={e=>{reset();setQ(e.target.value);}}/>
   {categories.length>0&&<><label htmlFor="apps-composio-category" className="sr-only">{t("apps.filterBy")}</label><select className="input" id="apps-composio-category" value={category} onChange={e=>{reset();setCategory(e.target.value);}}><option value="">{t("ownerUI.all")}</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></>}
   <button type="submit" className="btn btn-small btn-primary" disabled={busy||!validToolkitQuery(q)}>{t("apps.composio.search")}</button>
   {busy&&<button type="button" className="btn btn-small" onClick={cancel}>{t("apps.discover.cancel")}</button>}
  </form>
  <small id="apps-composio-rule" className="muted">{t("apps.composio.rule")}</small>
  <p role="status" className="muted small">{busy?t("apps.discover.loading"):error??(page?.enabled===false?t("apps.composio.disabled"):page?t("apps.discover.results",{n:page.results.length,skipped:page.skipped}):t("apps.composio.initial"))}</p>
  {page?.enabled&&<>
   <ul className="app-grid apps-market-grid">{page.results.map(r=><li key={r.slug} data-composio-slug={r.slug} className="app-card apps-market-card">
    <h3 className="app-card-name">{r.name}</h3><span className="muted small">{r.slug}</span><strong className="apps-discovery-unverified">{t("apps.composio.unqualified")}</strong>
    {r.description&&<p>{r.description}</p>}{r.categories.length>0&&<small>{r.categories.map(c=>c.name).join(" · ")}</small>}
    <details><summary>{t("apps.discover.details")}</summary><p>{t("apps.composio.metadata")}</p>{r.version&&<p>{t("apps.discover.version",{version:r.version})}</p>}
     {r.toolsCount!==null&&<p>{t("apps.composio.actions",{n:r.toolsCount})}</p>}{r.triggersCount!==null&&<p>{t("apps.composio.triggers",{n:r.triggersCount})}</p>}
     {r.authSchemes?.length? <p>{t("apps.composio.auth",{schemes:r.authSchemes.join(", ")})}</p>:null}
    </details>
   </li>)}</ul>{page.nextCursor&&<button type="button" className="btn btn-small" onClick={()=>void search(page.nextCursor!)}>{t("apps.discover.next")}</button>}
  </>}
  {connectAvailable&&<div><p className="muted small">{t("apps.composio.connectLead")}</p><button className="btn btn-small" type="button" onClick={()=>{if(useStore.getState().user?.id===account)useStore.getState().openModal({kind:"connectors",catalogId:"composio-connect"});}}>{t("apps.composio.connect")}</button></div>}
 </section>;
}
