import { useCallback,useEffect,useRef,useState } from "react";
import { api,errText } from "../api";
type Receipt={id:string;status:"running"|"done"|"failed"|"uncertain";executionId:string|null;taskKey:string;attempt:number;tool:string;startedAt:number;finishedAt:number|null;hasResult:boolean};
type History={captureEnabled:boolean;receipts:Receipt[]};
const labels={running:"En cours",done:"Terminé",failed:"Échec",uncertain:"Incertain"};
/** Explicit owner control; no result body is fetched automatically. */
export function WorkflowResultHistory({accountId,workflowId,revision,canEnable}:{accountId:string;workflowId:string;revision:number;canEnable:boolean}){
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
 function toggle(enabled:boolean){
  if(enabled&&!canEnable)return;
  if(!window.confirm(enabled?"Conserver pendant 24 h les réponses JSON de ce chantier dans ton compte privé ? Elles peuvent contenir des informations sensibles. Ne pas activer pour des données que tu ne souhaites pas conserver.":"Désactiver la conservation et supprimer les résultats conservés dans le stockage actif ?"))return;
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
 return <section className="wf-runtime wf-result-history" aria-label="Historique des appels">
  <h3>Historique des appels natifs</h3>
  <p>Les métadonnées sont conservées jusqu’à 30 jours. Les réponses JSON ne sont conservées que sur activation explicite (24 h maximum d’accès, dans le stockage privé). Elles ne constituent pas une autorisation de relance.</p>
  {error&&<p role="alert">{error}</p>}
  {history&&<p>Conservation JSON : <strong>{history.captureEnabled?"activée":"désactivée"}</strong></p>}
  <div className="wf-actions">
   <button className="btn btn-small" type="button" disabled={busy} onClick={()=>void perform(async signal=>{setSelected(null);await load(signal);})}>Actualiser l’historique</button>
   {history&&<button className="btn btn-small" type="button" disabled={busy||(!history.captureEnabled&&!canEnable)} onClick={()=>toggle(!history.captureEnabled)}>{history.captureEnabled?"Désactiver et effacer les résultats":"Activer la conservation JSON"}</button>}
  </div>
  {history&&<p>{history.receipts.length===0?"Aucun appel enregistré.":history.receipts.length+" dernier(s) appel(s) enregistré(s)."}</p>}
  {!!history?.receipts.length&&<ul className="wf-result-list">{history.receipts.map(row=><li key={row.id}><strong>{row.tool}</strong> · {labels[row.status]} · {row.taskKey} · tentative {row.attempt} · {new Date(row.startedAt).toLocaleString()}
    {row.hasResult&&<button className="btn btn-small" type="button" disabled={busy} onClick={()=>show(row.id)}>Afficher le JSON</button>}
  </li>)}</ul>}
  {selected&&<div className="wf-result-payload"><button className="btn btn-small" type="button" onClick={()=>setSelected(null)}>Masquer le résultat</button><pre>{JSON.stringify(selected.value,null,2)}</pre></div>}
 </section>;
}
