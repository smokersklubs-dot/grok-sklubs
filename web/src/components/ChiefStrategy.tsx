import { useT, intlTag } from "../i18n";
import { useCallback,useEffect,useRef,useState } from "react";
import { api,enc,errText } from "../api";
import { useStore } from "../store";
import { openChantiers } from "../lib/chantiers";

type Team={chiefId:string|null;departments:{id:string;name:string;leadId:string|null}[];members:{id:string;name:string}[]};
type Objective={id:string;title:string;brief:string;priority:number;deadline:number|null;sectionId:string|null;chantierId:string|null;status:string;overdue:boolean;progress:{accepted:number;total:number;blocked:number;decisions:number}|null;history:{action:string;at:number}[]};
type Report={objectives:Objective[];report:{total:number;overdue:number;done:number;unavailable:number;waitingOwner:number}};

export function ChiefStrategy({team,userId}:{team:Team;userId:string}){
 const locale=useStore(s=>s.locale); const translate=useT();
 const t={title:translate("finStrategy.title"),name:translate("finStrategy.name"),brief:translate("finStrategy.brief"),department:translate("finStrategy.department"),central:translate("finStrategy.central"),priority:translate("finStrategy.priority"),deadline:translate("finStrategy.deadline"),create:translate("finStrategy.create"),draft:translate("finStrategy.draft"),open:translate("finStrategy.open"),leadMissing:translate("finStrategy.leadMissing"),overdue:translate("finStrategy.overdue"),refresh:translate("finStrategy.refresh"),done:translate("finStrategy.done"),waiting:translate("finStrategy.waiting"),history:translate("finStrategy.history"),none:translate("finStrategy.none"),unavailable:translate("finStrategy.unavailable"),unavailableHint:translate("finStrategy.unavailableHint"),hint:translate("finStrategy.hint"),blocked:translate("finStrategy.blocked"),created:translate("finStrategy.created"),updated:translate("finStrategy.updated"),draftCreated:translate("finStrategy.draftCreated"),states:{draft:translate("finStrategy.states.draft"),proposed:translate("finStrategy.states.proposed"),planning:translate("finStrategy.states.planning"),running:translate("finStrategy.states.running"),waiting_owner:translate("finStrategy.states.waiting_owner"),done:translate("finStrategy.states.done"),stopped:translate("finStrategy.states.stopped"),unavailable:translate("finStrategy.states.unavailable")}};
 const [data,setData]=useState<Report|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [title,setTitle]=useState(""),[brief,setBrief]=useState(""),[department,setDepartment]=useState(""),[priority,setPriority]=useState(3),[deadline,setDeadline]=useState("");
 const flight=useRef<AbortController|null>(null);
 const run=useCallback(async(method="GET",path="",body?:unknown)=>{
  if(flight.current)return false;
  const ctl=new AbortController();flight.current=ctl;setBusy(true);setError("");
  try{
   if(method!=="GET")await api(method,"/command/objectives"+path,body,ctl.signal,userId);
   const report=await api<Report>("GET","/command/objectives",undefined,ctl.signal,userId);
   if(ctl.signal.aborted||useStore.getState().user?.id!==userId)return false;
   setData(report);return true;
  }catch(e){if(!ctl.signal.aborted)setError(errText(e));return false;}
  finally{if(flight.current===ctl){flight.current=null;if(!ctl.signal.aborted)setBusy(false);}}
 },[userId]);
 useEffect(()=>{void run();return()=>{flight.current?.abort();flight.current=null;};},[run]);
 return <section aria-label={t.title} className="cmd-lane">
  <h3>{t.title}</h3>
  <button type="button" className="btn btn-small" disabled={busy} onClick={()=>void run()}>{t.refresh}</button>
  {error&&<p role="alert">{error}</p>}
  <form style={{display:"grid",gap:8}} onSubmit={async e=>{
   e.preventDefault();
   const timestamp=deadline?new Date(deadline).getTime():null;
   if(await run("POST","",{title,brief,priority,deadline:timestamp,sectionId:department||null})){setTitle("");setBrief("");}
  }}>
   <label>{t.name}<input className="input" required maxLength={160} value={title} onChange={e=>setTitle(e.target.value)}/></label>
   <label>{t.brief}<textarea className="input" required maxLength={10000} rows={3} value={brief} onChange={e=>setBrief(e.target.value)}/></label>
   <label>{t.department}<select className="input" value={department} onChange={e=>setDepartment(e.target.value)}><option value="">{t.central}</option>{team.departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
   <label>{t.priority}<select className="input" value={priority} onChange={e=>setPriority(Number(e.target.value))}>{[1,2,3,4,5].map(n=><option key={n}>{n}</option>)}</select></label>
   <label>{t.deadline}<input className="input" type="datetime-local" value={deadline} onChange={e=>setDeadline(e.target.value)}/></label>
   <button type="submit" className="btn btn-primary" disabled={busy||!title.trim()||!brief.trim()}>{t.create}</button>
  </form>
  <p>{t.hint}</p>
  {data&&<div>{t.done}: {data.report.done} / {data.report.total} · {t.overdue}: {data.report.overdue} · {t.waiting}: {data.report.waitingOwner} · {t.unavailable}: {data.report.unavailable}</div>}
  {data?.objectives.length===0&&<p>{t.none}</p>}
  {data?.objectives.map(o=>{
   const lead=o.sectionId?team.departments.find(d=>d.id===o.sectionId)?.leadId:team.chiefId;
   return <article key={o.id} className="cmd-lane" style={{padding:12,overflowWrap:"anywhere"}}>
    <h4>{o.title}</h4>
    <p>{t.states[o.status as keyof typeof t.states]??o.status} · P{o.priority} {o.overdue&&<strong>· {t.overdue}</strong>}</p>
    {o.status==="unavailable"&&<p>{t.unavailableHint}</p>}
    {o.deadline!==null&&<p>{t.deadline}: {new Date(o.deadline).toLocaleString(intlTag(locale))}</p>}
    {o.progress&&<p>{o.progress.accepted}/{o.progress.total} · {t.blocked}: {o.progress.blocked} · {t.waiting}: {o.progress.decisions}</p>}
    {o.chantierId?<button type="button" className="btn btn-small" onClick={()=>openChantiers({kind:"page",id:o.chantierId!})}>{t.open}</button>:o.status==="draft"?<button type="button" className="btn btn-small" disabled={busy||!lead} onClick={()=>void run("POST","/"+enc(o.id)+"/draft",{plannerBotId:lead})}>{lead?t.draft:t.leadMissing}</button>:null}
    <details><summary>{t.history}</summary><ul>{o.history.map((h,i)=><li key={h.at+":"+i}>{h.action==="created"?t.created:h.action==="updated"?t.updated:h.action==="native-draft-created"?t.draftCreated:h.action} · {new Date(h.at).toLocaleString()}</li>)}</ul></details>
   </article>;
  })}
 </section>;
}
