import { useEffect,useState } from "react";
import { api,errText } from "../api";
type Routine={id:string;name:string;trigger:string;enabled:boolean};
type Binding={mode:string;target:string};
type Run={id:string;status:string;note?:string;startedAt?:number};
export function WorkflowRoutineBinding({accountId,agentIds,reference,disabled}:{accountId:string;agentIds:string[];reference:string;disabled:boolean}){
 const [agent,setAgent]=useState("");
 const [items,setItems]=useState<Routine[]>([]);
 const [id,setId]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [binding,setBinding]=useState<Binding|null>(null);
 const [history,setHistory]=useState<Run[]|null>(null);
 useEffect(()=>{
  setItems([]);setId("");setBinding(null);setNotice("");setError("");
  if(!agent||!agentIds.includes(agent))return;
  const controller=new AbortController();
  api<{routines:Routine[]}>("GET","/bots/"+encodeURIComponent(agent)+"/routines",undefined,controller.signal,accountId).then(r=>{if(!controller.signal.aborted)setItems(r.routines.filter(x=>["cron","once"].includes(x.trigger)));}).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[agent,accountId,agentIds.join("|")]);
 useEffect(()=>{
  setBinding(null);setHistory(null);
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
 async function toggle(enabled:boolean){
  if(disabled||busy||!routine||!bound||!agentIds.includes(agent))return;
  if(!window.confirm(enabled?"Activer cette routine et autoriser ses prochaines exécutions horaires ?":"Mettre cette routine en pause ?"))return;
  setBusy(true);setError("");setNotice("");
  try{
   const fresh=await api<{automation:Binding}>("GET","/routines/"+encodeURIComponent(id)+"/automation",undefined,undefined,accountId);
   if(fresh.automation.mode!=="workflow"||fresh.automation.target!==binding?.target)throw Error("Association modifiée. Recharge la routine.");
   const r=await api<{routine:Routine}>("PATCH","/routines/"+encodeURIComponent(id),{enabled},undefined,accountId);
   if(r.routine.id!==id||r.routine.enabled!==enabled)throw Error("État non confirmé.");
   setItems(prev=>prev.map(x=>x.id===id?{...x,enabled:r.routine.enabled}:x));
   setNotice(enabled?"Routine activée.":"Routine en pause. Une exécution déjà commencée peut continuer.");
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function loadHistory(){
  if(disabled||busy||!routine||!bound)return;
  setBusy(true);setError("");
  try{
   const r=await api<{runs:Run[]}>("GET","/routines/"+encodeURIComponent(id)+"/runs",undefined,undefined,accountId);
   setHistory(r.runs);
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 return <div className="wf-connection-controls">
  <label>Agent (identifiant)<select className="input" disabled={disabled||busy} value={agent} onChange={e=>setAgent(e.target.value)}><option value="">Choisir</option>{agentIds.map(x=><option key={x} value={x}>{x}</option>)}</select></label>
  <label>Routine existante<select className="input" disabled={disabled||busy||!agent} value={id} onChange={e=>{setId(e.target.value);setBinding(null);setNotice("");}}><option value="">Choisir</option>{items.map(r=><option key={r.id} value={r.id}>{r.name} · {r.enabled?"active":"en pause"}</option>)}</select></label>
  <button type="button" className="btn" disabled={disabled||busy||!routine||routine.enabled||!binding||bound} onClick={()=>void bind()}>Associer la version</button>
  {bound&&<p role="status">Version associée à la routine native.</p>}
  {bound&&routine&&<><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void toggle(!routine.enabled)}>{routine.enabled?"Mettre en pause":"Activer la routine"}</button><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void loadHistory()}>Historique des exécutions</button></>}
  {routine?.enabled&&!bound&&<p>Routine active non associée à cette version : utilise les automatisations natives.</p>}
  {history!==null&&<section aria-label="Historique de la routine"><h4>Historique natif de la routine</h4><p>Peut inclure des exécutions de configurations antérieures.</p>{history.length===0?<p>Aucune exécution enregistrée.</p>:<ul>{history.map(run=><li key={run.id}>{run.status} · {typeof run.startedAt==="number"?new Date(run.startedAt).toLocaleString():""} {run.note??""}</li>)}</ul>}</section>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </div>;
}
