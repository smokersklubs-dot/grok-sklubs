import { useEffect,useId,useRef,useState } from "react";
import { api,enc } from "../api";
import { useLocale,useT } from "../i18n";
import { useStore } from "../store";
import { openCreation } from "../lib/workRoute";
import { listedStaticProjects,verifiedStaticPreviewGrant,type StaticPreviewProject,type StaticPreviewGrant } from "../lib/developerStaticPreview";
import { staticPreviewWords } from "../../../server/src/clientshared/developerpreview";
const keyOf=(p:StaticPreviewProject)=>p.kind+":"+p.projectId+":"+p.version;
export function DeveloperStaticPreviewPanel({botId,account}:{botId:string;account:string}){
 const words=staticPreviewWords(useLocale()),t=useT(),base="/bots/"+enc(botId)+"/developer/previews";
 const frameName="developer-preview-"+useId().replace(/[^a-zA-Z0-9_-]/g,""),submitted=useRef<string|null>(null);
 const active=useRef(false),pending=useRef<AbortController|null>(null),grant=useRef<StaticPreviewGrant|null>(null),inFlight=useRef(false);
 const [projects,setProjects]=useState<StaticPreviewProject[]>([]),[chosen,setChosen]=useState(""),[busy,setBusy]=useState(true),[error,setError]=useState(false),[preview,setPreview]=useState<StaticPreviewGrant|null>(null);
 const current=()=>active.current&&useStore.getState().user?.id===account;
 const revoke=(g:StaticPreviewGrant|null)=>{if(g)void api("POST",base+"/revoke",{ticket:g.ticket},undefined,account).catch(()=>undefined);};
 const clear=()=>{const old=grant.current;grant.current=null;setPreview(null);revoke(old);};
 const refresh=async()=>{
  pending.current?.abort();const ctl=pending.current=new AbortController();setBusy(true);setError(false);clear();
  try{
   const r=await api<unknown>("GET",base,undefined,ctl.signal,account);if(!current()||ctl.signal.aborted)return;
   const items=listedStaticProjects(r);setProjects(items);setChosen(items[0]?keyOf(items[0]):"");
  }catch{if(current()&&!ctl.signal.aborted)setError(true);}
  finally{if(current()&&!ctl.signal.aborted)setBusy(false);}
 };
 useEffect(()=>{active.current=true;void refresh();return()=>{active.current=false;pending.current?.abort();revoke(grant.current);grant.current=null;};},[botId,account]);
 useEffect(()=>{
  if(!preview||submitted.current===preview.ticket||!current())return;
  submitted.current=preview.ticket;
  const form=document.createElement("form");form.method="POST";form.action=preview.url;form.target=frameName;form.hidden=true;
  const input=document.createElement("input");input.type="hidden";input.name="ticket";input.value=preview.ticket;form.appendChild(input);
  document.body.appendChild(form);try{form.submit();}finally{form.remove();}
 },[preview,frameName]);
 const picked=projects.find(p=>keyOf(p)===chosen);
 const go=async()=>{
  if(!picked||busy||inFlight.current||!current())return;inFlight.current=true;clear();setBusy(true);setError(false);
  pending.current?.abort();const ctl=pending.current=new AbortController();
  try{
   const {kind,projectId,version}=picked;
   const r=await api<unknown>("POST",base,{kind,projectId,version},ctl.signal,account);
   const v=verifiedStaticPreviewGrant(r,window.location.origin);
   if(!v){if(current()&&!ctl.signal.aborted)setError(true);return;}
   if(!current()||ctl.signal.aborted){revoke(v);return;}
   grant.current=v;setPreview(v);
  }catch{if(current()&&!ctl.signal.aborted)setError(true);}
  finally{inFlight.current=false;if(current()&&!ctl.signal.aborted)setBusy(false);}
 };
 return <div className="dev-static-preview">
  <p>{words.hint}</p>
  <div className="row-gap">
   {projects.length>0&&<label className="field"><span className="field-label">{words.title}</span><select className="input" value={chosen} disabled={busy} onChange={e=>{clear();setChosen(e.target.value);}}>{projects.map(p=><option key={keyOf(p)} value={keyOf(p)}>{p.title}</option>)}</select></label>}
   <button type="button" className="btn btn-primary" disabled={busy||!picked} onClick={()=>void go()}>{busy?t("common.working"):words.open}</button>
   <button type="button" className="btn" disabled={busy} onClick={()=>void refresh()}>{words.refresh}</button>
   {picked?.kind==="creation"&&<button type="button" className="btn" disabled={busy} onClick={()=>{if(current())openCreation(picked.projectId,picked.version);}}>{words.atelier}</button>}
  </div>
  {!busy&&!projects.length&&!error&&<p>{words.empty}</p>}
  {error&&<p role="status">{words.error}</p>}
  {preview&&<iframe key={preview.ticket} name={frameName} title={words.title} sandbox="" referrerPolicy="no-referrer" tabIndex={-1}
    style={{width:"100%",height:500,border:"1px solid var(--border)",pointerEvents:"none"}} />}
 </div>;
}
