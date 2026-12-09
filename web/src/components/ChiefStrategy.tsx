import { useCallback,useEffect,useRef,useState } from "react";
import { api,enc,errText } from "../api";
import { useStore } from "../store";
import { openChantiers } from "../lib/chantiers";

type Team={chiefId:string|null;departments:{id:string;name:string;leadId:string|null}[];members:{id:string;name:string}[]};
type Objective={id:string;title:string;brief:string;priority:number;deadline:number|null;sectionId:string|null;chantierId:string|null;status:string;overdue:boolean;progress:{accepted:number;total:number;blocked:number;decisions:number}|null;history:{action:string;at:number}[]};
type Report={objectives:Objective[];report:{total:number;overdue:number;done:number;unavailable:number;waitingOwner:number}};
const strings={
 fr:{title:"Objectifs stratégiques",name:"Nom de l’objectif",brief:"Résultat attendu",department:"Département",central:"Direction centrale",priority:"Priorité (1 = urgente)",deadline:"Échéance",create:"Enregistrer l’objectif",draft:"Créer le chantier préparatoire",open:"Ouvrir le chantier",leadMissing:"Aucun responsable disponible",overdue:"En retard",refresh:"Actualiser",done:"Terminés",waiting:"À valider",history:"Historique",none:"Aucun objectif",unavailable:"Indisponibles",unavailableHint:"Le chantier lié est inaccessible ou a été supprimé. Aucun nouveau chantier ne sera créé automatiquement.",hint:"La création du brouillon ne lance aucun agent. Ouvre le chantier pour demander un plan IA, puis le vérifier et l'approuver.",blocked:"Bloqués",created:"Créé",updated:"Modifié",draftCreated:"Brouillon créé",states:{draft:"Brouillon",proposed:"Plan à valider",planning:"Planification",running:"En cours",waiting_owner:"Décision requise",done:"Terminé",stopped:"Arrêté",unavailable:"Indisponible"}},
 en:{title:"Strategic objectives",name:"Objective name",brief:"Expected outcome",department:"Department",central:"Central leadership",priority:"Priority (1 = urgent)",deadline:"Deadline",create:"Save objective",draft:"Create preparation project",open:"Open project",leadMissing:"No eligible lead",overdue:"Overdue",refresh:"Refresh",done:"Completed",waiting:"Awaiting approval",history:"History",none:"No objectives",unavailable:"Unavailable",unavailableHint:"The linked project is inaccessible or was deleted. No new project will be created automatically.",hint:"Creating a draft does not start an agent. Open the project to request an AI plan, review it and approve it.",blocked:"Blocked",created:"Created",updated:"Updated",draftCreated:"Draft created",states:{draft:"Draft",proposed:"Plan to approve",planning:"Planning",running:"Running",waiting_owner:"Decision required",done:"Completed",stopped:"Stopped",unavailable:"Unavailable"}}
};
export function ChiefStrategy({team,userId}:{team:Team;userId:string}){
 const locale=useStore(s=>s.locale),t=locale==="fr"?strings.fr:strings.en;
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
    {o.deadline!==null&&<p>{t.deadline}: {new Date(o.deadline).toLocaleString(locale==="fr"?"fr-FR":"en-US")}</p>}
    {o.progress&&<p>{o.progress.accepted}/{o.progress.total} · {t.blocked}: {o.progress.blocked} · {t.waiting}: {o.progress.decisions}</p>}
    {o.chantierId?<button type="button" className="btn btn-small" onClick={()=>openChantiers({kind:"page",id:o.chantierId!})}>{t.open}</button>:o.status==="draft"?<button type="button" className="btn btn-small" disabled={busy||!lead} onClick={()=>void run("POST","/"+enc(o.id)+"/draft",{plannerBotId:lead})}>{lead?t.draft:t.leadMissing}</button>:null}
    <details><summary>{t.history}</summary><ul>{o.history.map((h,i)=><li key={h.at+":"+i}>{h.action==="created"?t.created:h.action==="updated"?t.updated:h.action==="native-draft-created"?t.draftCreated:h.action} · {new Date(h.at).toLocaleString()}</li>)}</ul></details>
   </article>;
  })}
 </section>;
}
