import { ChiefStrategy } from "./ChiefStrategy";
import { useEffect, useRef, useState } from "react";
import { api, enc, errText } from "../api";
import { useStore } from "../store";

type Member = {id:string;name:string;label:string;departmentId:string|null;roles:string[];paused:boolean;lanes:{running:number;waiting:number;limit:number};work:{boardWaiting:number;boardActive:number;boardBlocked:number;boardReview:number;urgentWaiting:number;chantierActive:number;chantierBlocked:number;incidents:number}};
type Department = {id:string;name:string;paused:boolean;leadId:string|null;memberIds:string[]};
type Organization = {chiefId:string|null;departments:Department[];members:Member[];unassigned:number;resourceGuardian:{status:"not-connected"}};
const copy={
 fr:{title:"Chief of Staff — Organisation",chief:"Direction centrale",none:"Non affecté",departments:"Départements",unassigned:"Tâches sans agent",lead:"Responsable",active:"Travaux actifs",waiting:"En attente",blocked:"Bloqués",incidents:"Incidents",lanes:"Sessions",urgent:"Urgences en attente",paused:"En pause",outside:"Sans département",refresh:"Actualiser",loading:"Chargement…",empty:"Crée tes départements dans les sections de l'équipe.",resource:"Resource Guardian : connexion non établie.",roleNote:"Le responsable organise l'équipe ; ce rôle ne donne aucune autorisation d'exécution.",retry:"Réessayer"},
 en:{title:"Chief of Staff — Organization",chief:"Central lead",none:"Unassigned",departments:"Departments",unassigned:"Unassigned tasks",lead:"Department lead",active:"Active work",waiting:"Waiting",blocked:"Blocked",incidents:"Incidents",lanes:"Sessions",urgent:"Urgent waiting",paused:"Paused",outside:"No department",refresh:"Refresh",loading:"Loading…",empty:"Create departments in your team's sections.",resource:"Resource Guardian: not connected.",roleNote:"A lead organizes the team; this role grants no execution permissions.",retry:"Retry"}
};
export function ChiefOfStaff(){
 const userId=useStore(s=>s.user?.id);
 return userId?<ChiefPanel key={userId} userId={userId}/>:null;
}
function ChiefPanel({userId}:{userId:string}){
 const locale=useStore(s=>s.locale),t=locale==="fr"?copy.fr:copy.en;
 const [open,setOpen]=useState(false),[view,setView]=useState<Organization|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const flight=useRef<AbortController|null>(null);
 async function request(department?:string,botId?:string|null){
  flight.current?.abort();const ctl=new AbortController();flight.current=ctl;
  setBusy(true);setError("");
  try{
   const next=department===undefined?await api<Organization>("GET","/command/chief-of-staff",undefined,ctl.signal,userId):await api<Organization>("PUT","/command/departments/"+enc(department)+"/lead",{botId},ctl.signal,userId);
   if(!ctl.signal.aborted&&useStore.getState().user?.id===userId)setView(next);
  }catch(e){if(!ctl.signal.aborted&&useStore.getState().user?.id===userId)setError(errText(e));}
  finally{if(flight.current===ctl&&!ctl.signal.aborted){flight.current=null;setBusy(false);}}
 }
 useEffect(()=>()=>flight.current?.abort(),[]);
 function toggle(next:boolean){setOpen(next);if(next)void request();else{flight.current?.abort();flight.current=null;setBusy(false);setView(null);setError("");}}
 const member=(m:Member)=><li key={m.id} style={{padding:"8px 0",overflowWrap:"anywhere"}}>
  <strong>{m.name}</strong> {m.label&&<span>· {m.label}</span>} {m.paused&&<span className="chip">{t.paused}</span>}
  {m.roles.length>0&&<div>{m.roles.join(" · ")}</div>}
  <div>{t.lanes}: {m.lanes.running}/{m.lanes.limit} · {t.active}: {m.work.boardActive+m.work.chantierActive} · {t.waiting}: {m.work.boardWaiting} · {t.blocked}: {m.work.boardBlocked+m.work.chantierBlocked} · {t.incidents}: {m.work.incidents}</div>
  {m.work.urgentWaiting>0&&<div>{t.urgent}: {m.work.urgentWaiting}</div>}
 </li>;
 return <section className="cmd-lane" aria-label={t.title}>
  <h2 className="cmd-lane-head"><button type="button" className="btn btn-small" aria-expanded={open} onClick={()=>toggle(!open)}>{t.title} {open?"−":"+"}</button></h2>
  {open&&<div style={{padding:"12px",display:"grid",gap:"12px"}}>
   <button type="button" className="btn btn-small" disabled={busy} onClick={()=>void request()}>{error?t.retry:t.refresh}</button>
   {error&&<p role="alert">{error}</p>}
   {busy&&!view&&<p role="status">{t.loading}</p>}
   {view&&<>
    <div><strong>{t.chief}: </strong>{view.members.find(m=>m.id===view.chiefId)?.name??t.none}</div>
    <div>{t.departments}: {view.departments.length} · {t.unassigned}: {view.unassigned}</div>
    <p>{t.roleNote}</p>
    {!view.departments.length&&<p>{t.empty}</p>}
    {view.departments.map(d=><section key={d.id} className="cmd-lane" aria-label={d.name}>
     <h3>{d.name} {d.paused&&<span className="chip">{t.paused}</span>}</h3>
     <label style={{display:"grid",gap:4}}>{t.lead}<select className="input" value={d.leadId??""} disabled={busy} onChange={e=>void request(d.id,e.target.value||null)}>
      <option value="">{t.none}</option>
      {view.members.filter(m=>d.memberIds.includes(m.id)).map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
     </select></label>
     <ul style={{listStyle:"none",padding:0,margin:0}}>{view.members.filter(m=>d.memberIds.includes(m.id)).map(member)}</ul>
    </section>)}
    {view.members.some(m=>!m.departmentId)&&<section><h3>{t.outside}</h3><ul style={{listStyle:"none",padding:0,margin:0}}>{view.members.filter(m=>!m.departmentId).map(member)}</ul></section>}
    <p>{t.resource}</p>
    <ChiefStrategy team={view} userId={userId} />
   </>}
  </div>}
 </section>;
}
