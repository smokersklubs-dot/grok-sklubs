import { useEffect,useState } from "react";
import { api,errText } from "../api";
type Routine={id:string;name:string;trigger:string;enabled:boolean};
type Binding={mode:string;target:string};
type Run={id:string;status:string;note?:string;at?:number};
const EVENTS:[string,string][]=[["routine.run_failed","Une routine échoue"],["routine.run_ok","Une routine réussit"],["board.task_done","Une tâche du tableau est terminée"],["board.task_blocked","Une tâche du tableau est bloquée"],["idea.resolved","Une idée est traitée"],["flow.page_changed","Une page surveillée change"],["flow.run_failed","Un parcours enregistré échoue"]];
type Result={runId:string;target:string;reconstructed:boolean;steps:number;sha256:string;result:unknown};
export function WorkflowRoutineBinding({accountId,agentIds,agentNames,reference,disabled}:{accountId:string;agentIds:string[];agentNames?:Record<string,string>;reference:string;disabled:boolean}){
 const [agent,setAgent]=useState(agentIds.length===1?agentIds[0]!:"");
 const [start,setStart]=useState<"cron"|"webhook"|"event">("cron");
 const [event,setEvent]=useState("routine.run_failed");
 const [hookUrl,setHookUrl]=useState("");
 const [items,setItems]=useState<Routine[]>([]);
 const [id,setId]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [binding,setBinding]=useState<Binding|null>(null);
 const [history,setHistory]=useState<Run[]|null>(null);
 const [result,setResult]=useState<Result|null>(null);
 const [name,setName]=useState("Workflow JSON");
 const [cron,setCron]=useState("0 * * * *");
 const [timezone,setTimezone]=useState(Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC");
 useEffect(()=>{
  setItems([]);setId("");setBinding(null);setNotice("");setError("");
  if(!agent||!agentIds.includes(agent))return;
  const controller=new AbortController();
  api<{routines:Routine[]}>("GET","/bots/"+encodeURIComponent(agent)+"/routines",undefined,controller.signal,accountId).then(r=>{if(!controller.signal.aborted)setItems(r.routines.filter(x=>["cron","once","webhook"].includes(x.trigger)));}).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[agent,accountId,agentIds.join("|")]);
 useEffect(()=>{
  setBinding(null);setHistory(null);setResult(null);
  if(!id)return;
  const controller=new AbortController();
  api<{automation:Binding}>("GET","/routines/"+encodeURIComponent(id)+"/automation",undefined,controller.signal,accountId).then(r=>{if(!controller.signal.aborted)setBinding(r.automation);}).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[id,accountId]);
 const routine=items.find(r=>r.id===id);
 const bound=binding?.mode==="workflow"&&binding.target.startsWith(reference+"@");
 async function bind(){
  if(disabled||busy||!routine||routine.enabled||!binding||!agentIds.includes(agent))return;
  if(!window.confirm("Remplacer le mode de cette routine en pause par ce workflow JSON enregistré ?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await api<{automation:Binding}>("PUT","/routines/"+encodeURIComponent(id)+"/automation",{mode:"workflow",target:reference},undefined,accountId);
   if(r.automation.mode!=="workflow"||!r.automation.target.startsWith(reference+"@"))throw Error("Association non confirmée.");
   setBinding(r.automation);setNotice("Version associée. La routine reste en pause.");
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function createRoutine(){
  if(disabled||busy||!agentIds.includes(agent)||!name.trim()||(start==="cron"&&(!cron.trim()||!timezone.trim())))return;
  setBusy(true);setError("");setNotice("");setHookUrl("");
  try{
   const settings=start==="cron"?{schedule:cron.trim(),timezone:timezone.trim()}:start==="event"?{trigger:"event",event}:{trigger:"webhook"};
   const r=await api<{routine:Routine;automation:Binding;hookUrl:string|null}>("POST","/bots/"+encodeURIComponent(agent)+"/workflow-routine",{name:name.trim(),target:reference,...settings},undefined,accountId);
   if(r.routine.enabled||r.automation.mode!=="workflow"||!r.automation.target.startsWith(reference+"@"))throw Error("Création non confirmée.");
   setItems(prev=>[...prev.filter(x=>x.id!==r.routine.id),r.routine]);setId(r.routine.id);
   if(r.hookUrl)setHookUrl(r.hookUrl);
   setNotice(start==="webhook"?"Routine créée en pause avec son adresse web. Active-la, puis envoie tes données en POST JSON à cette adresse. Pour la protéger (signature HMAC, doublons, plafond d’appels), ouvre les réglages de la routine dans la page de l’agent.":start==="event"?"Routine créée en pause, reliée à l’événement. Active-la pour qu’elle se déclenche.":"Routine créée en pause. Active-la uniquement après vérification.");
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function toggle(enabled:boolean){
  if(disabled||busy||!routine||!bound||!agentIds.includes(agent))return;
  if(!window.confirm(enabled?"Activer cette routine et autoriser ses prochaines exécutions ?":"Mettre cette routine en pause ?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await api<{routine:Routine}>("PATCH","/routines/"+encodeURIComponent(id)+"/automation/enabled",{enabled,expectedTarget:binding?.target},undefined,accountId);
   if(r.routine.id!==id||r.routine.enabled!==enabled)throw Error("État non confirmé.");
   setItems(prev=>prev.map(x=>x.id===id?{...x,enabled:r.routine.enabled}:x));
   setNotice(enabled?"Routine activée.":"Routine en pause. Une exécution déjà commencée peut continuer.");
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function loadHistory(){
  if(disabled||busy||!routine||!bound)return;
  setBusy(true);setError("");setResult(null);
  try{
   const r=await api<{runs:Run[]}>("GET","/routines/"+encodeURIComponent(id)+"/runs",undefined,undefined,accountId);
   setHistory(r.runs);
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 function exactReceipt(run:Run){return run.status==="done"&&!!binding&&!!run.note?.startsWith("Workflow JSON completed: ")&&run.note.endsWith("; revision "+binding.target);}
 const logged=(run:Run)=>!!run.note?.startsWith("Workflow run ");
 async function loadResult(run:Run){
  if(disabled||busy||!bound||!exactReceipt(run))return;
  setBusy(true);setError("");setResult(null);
  try{
   const r=await api<Result>("GET","/routines/"+encodeURIComponent(id)+"/automation/result/"+encodeURIComponent(run.id),undefined,undefined,accountId);
   if(r.runId!==run.id||r.target!==binding?.target||r.reconstructed!==true)throw Error("Résultat non confirmé.");
   setResult(r);
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 return <div className="wf-connection-controls">
  <label>Agent qui porte la routine<select className="input" disabled={disabled||busy} value={agent} onChange={e=>setAgent(e.target.value)}><option value="">Choisir</option>{agentIds.map(x=><option key={x} value={x}>{agentNames?.[x]??x}</option>)}</select></label>
  <fieldset className="wf-connections" disabled={disabled||busy||!agent||!agentIds.includes(agent)}>
   <legend>Nouvelle routine</legend>
   <div className="wf-connection-controls">
    <label>Démarrage<select className="input" value={start} onChange={e=>{setStart(e.target.value as typeof start);setHookUrl("");}}><option value="cron">À heure fixe</option><option value="webhook">Par une adresse web (webhook)</option><option value="event">Sur un événement</option></select></label>
    <label>Nom<input className="input" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
    {start==="event"&&<label>Événement<select className="input" value={event} onChange={e=>setEvent(e.target.value)}>{EVENTS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>}
    {start==="cron"&&<><label>Fréquence<select className="input" value={["*/15 * * * *","0 * * * *","0 8 * * *"].includes(cron)?cron:"custom"} onChange={e=>setCron(e.target.value==="custom"?"0 9 * * 1-5":e.target.value)}><option value="*/15 * * * *">Toutes les 15 minutes</option><option value="0 * * * *">Toutes les heures</option><option value="0 8 * * *">Tous les jours à 8 h</option><option value="custom">Personnalisée</option></select></label>
    <label>Expression cron<input className="input" value={cron} maxLength={120} onChange={e=>setCron(e.target.value)}/></label>
    <label>Fuseau horaire<input className="input" value={timezone} maxLength={80} onChange={e=>setTimezone(e.target.value)}/></label></>}
    <button type="button" className="btn btn-small" onClick={()=>void createRoutine()}>Créer et associer en pause</button>
   </div>
  </fieldset>
  <label>Routine existante<select className="input" disabled={disabled||busy||!agent} value={id} onChange={e=>{setId(e.target.value);setBinding(null);setNotice("");}}><option value="">Choisir</option>{items.map(r=><option key={r.id} value={r.id}>{r.name} · {r.enabled?"active":"en pause"}</option>)}</select></label>
  <button type="button" className="btn" disabled={disabled||busy||!routine||routine.enabled||!binding||bound} onClick={()=>void bind()}>Associer la version</button>
  {hookUrl&&<label className="wf-hook-url">Adresse web du workflow (garde-la secrète)<input className="input" readOnly value={hookUrl} onFocus={e=>e.currentTarget.select()}/><button type="button" className="btn btn-small" onClick={()=>void navigator.clipboard?.writeText(hookUrl).then(()=>setNotice("Adresse copiée."),()=>setNotice("Copie impossible : sélectionne l’adresse."))}>Copier l’adresse</button></label>}
  {bound&&<p role="status">Version associée à la routine native.</p>}
  {bound&&routine&&<><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void toggle(!routine.enabled)}>{routine.enabled?"Mettre en pause":"Activer la routine"}</button><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void loadHistory()}>Historique des exécutions</button></>}
  {routine?.enabled&&!bound&&<p>Routine active non associée à cette version : utilise les automatisations natives.</p>}
  {history!==null&&<section aria-label="Historique de la routine"><h4>Historique natif de la routine</h4><p>Peut inclure des exécutions de configurations antérieures.</p>{history.length===0?<p>Aucune exécution enregistrée.</p>:<ul>{history.map(run=><li key={run.id}>{run.status} · {typeof run.at==="number"?new Date(run.at).toLocaleString():""} {run.note??""} · {exactReceipt(run)?"Version confirmée":logged(run)?"Détail dans « Exécution réelle »":"Version non attribuée"} {exactReceipt(run)&&<button type="button" className="btn btn-small" disabled={disabled||busy} onClick={()=>void loadResult(run)}>Afficher le résultat</button>}</li>)}</ul>}</section>}
  {result&&<section aria-label="Résultat déterministe vérifié"><h4>Résultat reconstruit et vérifié</h4><p>Le calcul local a été reproduit à partir de la version originale et son empreinte correspond à celle du reçu. Aucun appel externe.</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:320,overflow:"auto"}}>{JSON.stringify(result.result,null,2)}</pre><small>SHA-256 : {result.sha256}</small></section>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </div>;
}
