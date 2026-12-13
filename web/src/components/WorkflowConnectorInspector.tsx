import { useEffect,useState } from "react";
import { api,errText } from "../api";
type Agent={id:string;name:string};
type Capability={id:string;adapter:string;connectionName:string;connectionState:string;operation:string;schemaHash:string|null;effect:string;executionAuthorized:false};
type Catalogue={operations:Capability[];executionAuthorized:false;truncated:boolean};
type ActionStep={id:string;label:string};
export function WorkflowConnectorInspector({accountId,agents,disabled,actions=[],onBind}:{accountId:string;agents:Agent[];disabled:boolean;actions?:ActionStep[];onBind?:(nodeId:string,config:Record<string,unknown>)=>void}){
 const [verified,setVerified]=useState<{id:string;hash:string;args:string}|null>(null);
 const [target,setTarget]=useState("");
 const [agent,setAgent]=useState("");
 const [catalogue,setCatalogue]=useState<Catalogue|null>(null);
 const [selected,setSelected]=useState("");
 const [args,setArgs]=useState("{}");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [epoch,refresh]=useState(0);
 useEffect(()=>{
  setCatalogue(null);setSelected("");setError("");setNotice("");setVerified(null);
  if(!agent||!agents.some(a=>a.id===agent))return;
  const controller=new AbortController();
  api<Catalogue>("GET","/workflow-capabilities?botId="+encodeURIComponent(agent),undefined,controller.signal,accountId).then(r=>{
   if(controller.signal.aborted)return;
   if(r.executionAuthorized!==false||!Array.isArray(r.operations)){setError("Catalogue non vérifié.");return;}
   setCatalogue(r);
  }).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[accountId,agent,agents.map(a=>a.id).join("|"),epoch]);
 const cap=catalogue?.operations.find(x=>x.id===selected);
 async function verify(){
  if(disabled||busy||!cap?.schemaHash||!agents.some(a=>a.id===agent))return;
  setBusy(true);setError("");setNotice("");
  try{
   if(args.length>32000)throw Error("Arguments trop volumineux.");
   const parsed:unknown=JSON.parse(args);
   const r=await api<{capabilityId:string;schemaHash:string;valid:boolean;executionAuthorized:boolean}>("POST","/universal-capabilities/"+encodeURIComponent(cap.id)+"/preflight",{botId:agent,schemaHash:cap.schemaHash,args:parsed},undefined,accountId);
   if(r.capabilityId!==cap.id||r.schemaHash!==cap.schemaHash||r.valid!==true||r.executionAuthorized!==false)throw Error("Contrat non confirmé.");
   setVerified({id:cap.id,hash:cap.schemaHash,args:JSON.stringify(parsed)});
   setNotice("Paramètres validés par le serveur. Aucune exécution autorisée ni déclenchée.");
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 return <section className="wf-runtime" aria-label="Connecteurs natifs">
  <h3>Connecteurs natifs · validation</h3>
  <p>Consulte les capacités de cet agent et valide un contrat avant raccordement. Aucun appel de service externe ni lancement de workflow dans ce panneau.</p>
  <div className="wf-connection-controls">
   <label>Agent<select className="input" value={agent} disabled={disabled||busy} onChange={e=>setAgent(e.target.value)}><option value="">Choisir</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!agent} onClick={()=>refresh(x=>x+1)}>Actualiser le catalogue</button>
   <label>Capacité<select className="input" value={selected} disabled={disabled||busy||!catalogue} onChange={e=>{setSelected(e.target.value);setNotice("");setVerified(null);}}><option value="">Choisir</option>{catalogue?.operations.map(x=><option key={x.id} value={x.id}>{x.connectionName} · {x.operation} ({x.effect})</option>)}</select></label>
  </div>
  {agent&&!catalogue&&!error&&<p role="status">Lecture du catalogue…</p>}
  {catalogue?.operations.length===0&&<p>Aucune capacité disponible.</p>}
  {catalogue?.truncated&&<p>Catalogue partiel.</p>}
  {cap&&<div className="wf-connections"><p>{cap.connectionState} · {cap.effect} · {cap.adapter}</p>
   <label>Arguments JSON<textarea className="input" rows={4} maxLength={32000} value={args} disabled={disabled||busy} onChange={e=>{setArgs(e.target.value);setNotice("");setVerified(null);}}/></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!cap.schemaHash} onClick={()=>void verify()}>Vérifier le contrat</button>
   {!cap.schemaHash&&<p>Contrat indisponible.</p>}
  </div>}
  {cap&&cap.effect==="read-declared"&&onBind&&<div className="wf-connections">
   <p>Lecture seule déclarée. Une fois validée, elle peut être épinglée dans une étape Action : exécutée par la routine native uniquement, avec les droits de l’agent, jamais depuis ce panneau.</p>
   {!verified||verified.id!==cap.id?<p>Valide d’abord le contrat pour pouvoir l’épingler.</p>:null}
   <label>Étape Action<select className="input" value={target} disabled={disabled||busy||!actions.length} onChange={e=>setTarget(e.target.value)}><option value="">Choisir</option>{actions.map(a=><option key={a.id} value={a.id}>{a.label||a.id}</option>)}</select></label>
   {!actions.length&&<p>Ajoute d’abord une étape Action au workflow.</p>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!target||!verified||verified.id!==cap.id||verified.hash!==cap.schemaHash} onClick={()=>{
    if(!verified||!target)return;
    onBind(target,{operation:{kind:"connector_read",capability_id:verified.id,schema_hash:verified.hash,input:JSON.parse(verified.args)}});
    setNotice("Lecture épinglée dans l’étape. Enregistre le workflow : le contrat est revérifié à l’activation et à chaque exécution.");setTarget("");
   }}>Épingler dans l’étape</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
