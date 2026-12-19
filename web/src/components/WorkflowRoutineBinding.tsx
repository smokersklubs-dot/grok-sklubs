import { useEffect,useState } from "react";
import { api,errText } from "../api";
import { intlLocale,useT } from "../i18n";
import { askConfirm } from "./AskDialog";
type Routine={id:string;name:string;trigger:string;enabled:boolean};
type Binding={mode:string;target:string};
type Run={id:string;status:string;note?:string;at?:number};
const EVENTS=[["routine.run_failed","workflow.event.routineFailed"],["routine.run_ok","workflow.event.routineOk"],["board.task_done","workflow.event.taskDone"],["board.task_blocked","workflow.event.taskBlocked"],["idea.resolved","workflow.event.ideaResolved"],["flow.page_changed","workflow.event.pageChanged"],["flow.run_failed","workflow.event.flowFailed"]] as const;
type Result={runId:string;target:string;reconstructed:boolean;steps:number;sha256:string;result:unknown};
export function WorkflowRoutineBinding({accountId,agentIds,agentNames,reference,disabled}:{accountId:string;agentIds:string[];agentNames?:Record<string,string>;reference:string;disabled:boolean}){
 const t=useT();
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
 const [name,setName]=useState(()=>t("workflow.routine.defaultName"));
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
  if(!await askConfirm(t("workflow.routine.bindConfirm")))return;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await api<{automation:Binding}>("PUT","/routines/"+encodeURIComponent(id)+"/automation",{mode:"workflow",target:reference},undefined,accountId);
   if(r.automation.mode!=="workflow"||!r.automation.target.startsWith(reference+"@"))throw Error(t("workflow.routine.bindUnconfirmed"));
   setBinding(r.automation);setNotice(t("workflow.routine.bound"));
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function createRoutine(){
  if(disabled||busy||!agentIds.includes(agent)||!name.trim()||(start==="cron"&&(!cron.trim()||!timezone.trim())))return;
  setBusy(true);setError("");setNotice("");setHookUrl("");
  try{
   const settings=start==="cron"?{schedule:cron.trim(),timezone:timezone.trim()}:start==="event"?{trigger:"event",event}:{trigger:"webhook"};
   const r=await api<{routine:Routine;automation:Binding;hookUrl:string|null}>("POST","/bots/"+encodeURIComponent(agent)+"/workflow-routine",{name:name.trim(),target:reference,...settings},undefined,accountId);
   if(r.routine.enabled||r.automation.mode!=="workflow"||!r.automation.target.startsWith(reference+"@"))throw Error(t("workflow.routine.createUnconfirmed"));
   setItems(prev=>[...prev.filter(x=>x.id!==r.routine.id),r.routine]);setId(r.routine.id);
   if(r.hookUrl)setHookUrl(r.hookUrl);
   setNotice(t(start==="webhook"?"workflow.routine.createdWebhook":start==="event"?"workflow.routine.createdEvent":"workflow.routine.createdCron")+(start==="webhook"?" "+t("workflow.routine.webhookSecurity"):""));
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 async function toggle(enabled:boolean){
  if(disabled||busy||!routine||!bound||!agentIds.includes(agent))return;
  if(!await askConfirm(t(enabled?"workflow.routine.enableConfirm":"workflow.routine.pauseConfirm")))return;
  setBusy(true);setError("");setNotice("");
  try{
   const r=await api<{routine:Routine}>("PATCH","/routines/"+encodeURIComponent(id)+"/automation/enabled",{enabled,expectedTarget:binding?.target},undefined,accountId);
   if(r.routine.id!==id||r.routine.enabled!==enabled)throw Error(t("workflow.routine.stateUnconfirmed"));
   setItems(prev=>prev.map(x=>x.id===id?{...x,enabled:r.routine.enabled}:x));
   setNotice(t(enabled?"workflow.routine.enabled":"workflow.routine.paused"));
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
   if(r.runId!==run.id||r.target!==binding?.target||r.reconstructed!==true)throw Error(t("workflow.routine.resultUnconfirmed"));
   setResult(r);
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 return <div className="wf-connection-controls">
  <label>{t("workflow.routine.agent")}<select className="input" disabled={disabled||busy} value={agent} onChange={e=>setAgent(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{agentIds.map(x=><option key={x} value={x}>{agentNames?.[x]??x}</option>)}</select></label>
  <fieldset className="wf-connections" disabled={disabled||busy||!agent||!agentIds.includes(agent)}>
   <legend>{t("workflow.routine.new")}</legend>
   <div className="wf-connection-controls">
    <label>{t("workflow.routine.start")}<select className="input" value={start} onChange={e=>{setStart(e.target.value as typeof start);setHookUrl("");}}><option value="cron">{t("workflow.routine.startCron")}</option><option value="webhook">{t("workflow.routine.startWebhook")}</option><option value="event">{t("workflow.routine.startEvent")}</option></select></label>
    <label>{t("workflow.common.name")}<input className="input" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
    {start==="event"&&<label>{t("workflow.source.event")}<select className="input" value={event} onChange={e=>setEvent(e.target.value)}>{EVENTS.map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}</select></label>}
    {start==="cron"&&<><label>{t("workflow.routine.frequency")}<select className="input" value={["*/15 * * * *","0 * * * *","0 8 * * *"].includes(cron)?cron:"custom"} onChange={e=>setCron(e.target.value==="custom"?"0 9 * * 1-5":e.target.value)}><option value="*/15 * * * *">{t("workflow.routine.every15")}</option><option value="0 * * * *">{t("workflow.routine.hourly")}</option><option value="0 8 * * *">{t("workflow.routine.daily8")}</option><option value="custom">{t("workflow.routine.custom")}</option></select></label>
    <label>{t("workflow.routine.cron")}<input className="input" value={cron} maxLength={120} onChange={e=>setCron(e.target.value)}/></label>
    <label>{t("workflow.routine.timezone")}<input className="input" value={timezone} maxLength={80} onChange={e=>setTimezone(e.target.value)}/></label></>}
    <button type="button" className="btn btn-small" onClick={()=>void createRoutine()}>{t("workflow.routine.create")}</button>
   </div>
  </fieldset>
  <label>{t("workflow.routine.existing")}<select className="input" disabled={disabled||busy||!agent} value={id} onChange={e=>{setId(e.target.value);setBinding(null);setNotice("");}}><option value="">{t("workflow.common.choose")}</option>{items.map(r=><option key={r.id} value={r.id}>{r.name} · {t(r.enabled?"workflow.routine.active":"workflow.routine.inPause")}</option>)}</select></label>
  <button type="button" className="btn" disabled={disabled||busy||!routine||routine.enabled||!binding||bound} onClick={()=>void bind()}>{t("workflow.routine.bind")}</button>
  {hookUrl&&<label className="wf-hook-url">{t("workflow.routine.hookUrl")}<input className="input" readOnly value={hookUrl} onFocus={e=>e.currentTarget.select()}/><button type="button" className="btn btn-small" onClick={()=>void navigator.clipboard?.writeText(hookUrl).then(()=>setNotice(t("workflow.routine.copied")),()=>setNotice(t("workflow.routine.copyFailed")))}>{t("workflow.routine.copy")}</button></label>}
  {bound&&<p role="status">{t("workflow.routine.boundStatus")}</p>}
  {bound&&routine&&<><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void toggle(!routine.enabled)}>{t(routine.enabled?"workflow.routine.pause":"workflow.routine.enable")}</button><button type="button" className="btn" disabled={disabled||busy} onClick={()=>void loadHistory()}>{t("workflow.routine.history")}</button></>}
  {routine?.enabled&&!bound&&<p>{t("workflow.routine.activeUnbound")}</p>}
  {history!==null&&<section aria-label={t("workflow.routine.historyAria")}><h4>{t("workflow.routine.historyTitle")}</h4><p>{t("workflow.routine.historyNote")}</p>{history.length===0?<p>{t("workflow.routine.historyNone")}</p>:<ul>{history.map(run=><li key={run.id}>{run.status} · {typeof run.at==="number"?new Date(run.at).toLocaleString(intlLocale()):""} {run.note??""} · {t(exactReceipt(run)?"workflow.routine.versionConfirmed":logged(run)?"workflow.routine.detailInRun":"workflow.routine.versionUnknown")} {exactReceipt(run)&&<button type="button" className="btn btn-small" disabled={disabled||busy} onClick={()=>void loadResult(run)}>{t("workflow.routine.showResult")}</button>}</li>)}</ul>}</section>}
  {result&&<section aria-label={t("workflow.routine.resultAria")}><h4>{t("workflow.routine.resultTitle")}</h4><p>{t("workflow.routine.resultText")}</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:320,overflow:"auto"}}>{JSON.stringify(result.result,null,2)}</pre><small>{t("workflow.routine.sha", { hash: result.sha256 })}</small></section>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </div>;
}
