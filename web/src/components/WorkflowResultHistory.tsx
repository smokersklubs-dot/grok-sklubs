import { useCallback,useEffect,useRef,useState } from "react";
import { api,errText } from "../api";
import { intlLocale,useT } from "../i18n";
import { askConfirm } from "./AskDialog";
type Receipt={id:string;status:"running"|"done"|"failed"|"uncertain";executionId:string|null;taskKey:string;attempt:number;tool:string;startedAt:number;finishedAt:number|null;hasResult:boolean};
type History={captureEnabled:boolean;receipts:Receipt[]};
const labels={running:"workflow.status.running",done:"workflow.results.done",failed:"workflow.status.error",uncertain:"workflow.status.uncertain"} as const;
/** Explicit owner control; no result body is fetched automatically. */
export function WorkflowResultHistory({accountId,workflowId,revision,canEnable}:{accountId:string;workflowId:string;revision:number;canEnable:boolean}){
 const t=useT();
 const [history,setHistory]=useState<History|null>(null);
 const [selected,setSelected]=useState<{id:string;value:unknown}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 const controller=useRef<AbortController|null>(null);
 const root="/workflow-drafts/"+encodeURIComponent(workflowId)+"/tool-results";
 const suffix="?revision="+revision;
 const load=useCallback(async(signal:AbortSignal)=>{
  const data=await api<History>("GET",root+suffix,undefined,signal,accountId);
  if(!signal.aborted)setHistory(data);
 },[root,suffix,accountId]);
 useEffect(()=>{
  const c=new AbortController();controller.current=c;
  setHistory(null);setSelected(null);setError("");setBusy(true);
  load(c.signal).catch(e=>{if(!c.signal.aborted)setError(errText(e));}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
  return()=>{c.abort();if(controller.current===c)controller.current=null;};
 },[load]);
 async function perform(action:(signal:AbortSignal)=>Promise<void>){
  const c=controller.current;if(busy||!c||c.signal.aborted)return;
  setBusy(true);setError("");
  try{await action(c.signal);}catch(e){if(!c.signal.aborted){setSelected(null);setError(errText(e));}}
  finally{if(!c.signal.aborted)setBusy(false);}
 }
 async function toggle(enabled:boolean){
  if(enabled&&!canEnable)return;
  if(!await askConfirm(t(enabled?"workflow.results.enableConfirm":"workflow.results.disableConfirm")))return;
  void perform(async signal=>{
   setSelected(null);
   await api("PUT",root+"/policy"+suffix,{enabled},signal,accountId);
   if(!signal.aborted)await load(signal);
  });
 }
 function show(id:string){
  void perform(async signal=>{
   setSelected(null);
   const data=await api<{result:unknown}>("GET",root+"/"+encodeURIComponent(id)+suffix,undefined,signal,accountId);
   if(!signal.aborted)setSelected({id,value:data.result});
  });
 }
 return <section className="wf-runtime wf-result-history" aria-label={t("workflow.results.aria")}>
  <h3>{t("workflow.results.title")}</h3>
  <p>{t("workflow.results.text")}</p>
  {error&&<p role="alert">{error}</p>}
  {history&&<p>{t("workflow.results.capture")} <strong>{t(history.captureEnabled?"workflow.results.on":"workflow.results.off")}</strong></p>}
  <div className="wf-actions">
   <button className="btn btn-small" type="button" disabled={busy} onClick={()=>void perform(async signal=>{setSelected(null);await load(signal);})}>{t("workflow.results.refresh")}</button>
   {history&&<button className="btn btn-small" type="button" disabled={busy||(!history.captureEnabled&&!canEnable)} onClick={()=>toggle(!history.captureEnabled)}>{t(history.captureEnabled?"workflow.results.disable":"workflow.results.enable")}</button>}
  </div>
  {history&&<p>{history.receipts.length===0?t("workflow.results.none"):t("workflow.results.count",{n:history.receipts.length})}</p>}
  {!!history?.receipts.length&&<ul className="wf-result-list">{history.receipts.map(row=><li key={row.id}><strong>{row.tool}</strong> · {t(labels[row.status])} · {row.taskKey} · {t("workflow.common.attempt",{n:row.attempt})} · {new Date(row.startedAt).toLocaleString(intlLocale())}
    {row.hasResult&&<button className="btn btn-small" type="button" disabled={busy} onClick={()=>show(row.id)}>{t("workflow.results.showJson")}</button>}
  </li>)}</ul>}
  {selected&&<div className="wf-result-payload"><button className="btn btn-small" type="button" onClick={()=>setSelected(null)}>{t("workflow.results.hide")}</button><pre>{JSON.stringify(selected.value,null,2)}</pre></div>}
 </section>;
}
