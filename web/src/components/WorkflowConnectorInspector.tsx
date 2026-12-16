import { useEffect,useState } from "react";
import { api,errText } from "../api";
import { useT } from "../i18n";
type Agent={id:string;name:string};
type Capability={id:string;adapter:string;connectionName:string;connectionState:string;operation:string;schemaHash:string|null;effect:string;executionAuthorized:false};
type Catalogue={operations:Capability[];executionAuthorized:false;truncated:boolean};
type ActionStep={id:string;label:string};
export function WorkflowConnectorInspector({accountId,agents,disabled,actions=[],onBind}:{accountId:string;agents:Agent[];disabled:boolean;actions?:ActionStep[];onBind?:(nodeId:string,config:Record<string,unknown>)=>void}){
 const t=useT();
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
   if(r.executionAuthorized!==false||!Array.isArray(r.operations)){setError(t("workflow.connectors.unverified"));return;}
   setCatalogue(r);
  }).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[accountId,agent,agents.map(a=>a.id).join("|"),epoch]);
 const cap=catalogue?.operations.find(x=>x.id===selected);
 async function verify(){
  if(disabled||busy||!cap?.schemaHash||!agents.some(a=>a.id===agent))return;
  setBusy(true);setError("");setNotice("");
  try{
   if(args.length>32000)throw Error(t("workflow.connectors.argsTooBig"));
   const parsed:unknown=JSON.parse(args);
   const r=await api<{capabilityId:string;schemaHash:string;valid:boolean;executionAuthorized:boolean}>("POST","/universal-capabilities/"+encodeURIComponent(cap.id)+"/preflight",{botId:agent,schemaHash:cap.schemaHash,args:parsed},undefined,accountId);
   if(r.capabilityId!==cap.id||r.schemaHash!==cap.schemaHash||r.valid!==true||r.executionAuthorized!==false)throw Error(t("workflow.connectors.unconfirmed"));
   setVerified({id:cap.id,hash:cap.schemaHash,args:JSON.stringify(parsed)});
   setNotice(t("workflow.connectors.validated"));
  }catch(e){setError(errText(e));}finally{setBusy(false);}
 }
 return <section className="wf-runtime" aria-label={t("workflow.connectors.aria")}>
  <h3>{t("workflow.connectors.title")}</h3>
  <p>{t("workflow.connectors.text")}</p>
  <div className="wf-connection-controls">
   <label>{t("workflow.connectors.agent")}<select className="input" value={agent} disabled={disabled||busy} onChange={e=>setAgent(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!agent} onClick={()=>refresh(x=>x+1)}>{t("workflow.connectors.refresh")}</button>
   <label>{t("workflow.connectors.capability")}<select className="input" value={selected} disabled={disabled||busy||!catalogue} onChange={e=>{setSelected(e.target.value);setNotice("");setVerified(null);}}><option value="">{t("workflow.common.choose")}</option>{catalogue?.operations.map(x=><option key={x.id} value={x.id}>{x.connectionName} · {x.operation} ({x.effect})</option>)}</select></label>
  </div>
  {agent&&!catalogue&&!error&&<p role="status">{t("workflow.connectors.reading")}</p>}
  {catalogue?.operations.length===0&&<p>{t("workflow.connectors.none")}</p>}
  {catalogue?.truncated&&<p>{t("workflow.connectors.partial")}</p>}
  {cap&&<div className="wf-connections"><p>{cap.connectionState} · {cap.effect} · {cap.adapter}</p>
   <label>{t("workflow.connectors.args")}<textarea className="input" rows={4} maxLength={32000} value={args} disabled={disabled||busy} onChange={e=>{setArgs(e.target.value);setNotice("");setVerified(null);}}/></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!cap.schemaHash} onClick={()=>void verify()}>{t("workflow.connectors.verify")}</button>
   {!cap.schemaHash&&<p>{t("workflow.connectors.noContract")}</p>}
  </div>}
  {cap&&cap.effect==="read-declared"&&onBind&&<div className="wf-connections">
   <p>{t("workflow.connectors.readText")}</p>
   {!verified||verified.id!==cap.id?<p>{t("workflow.connectors.verifyFirst")}</p>:null}
   <label>{t("workflow.connectors.actionStep")}<select className="input" value={target} disabled={disabled||busy||!actions.length} onChange={e=>setTarget(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{actions.map(a=><option key={a.id} value={a.id}>{a.label||a.id}</option>)}</select></label>
   {!actions.length&&<p>{t("workflow.connectors.addActionFirst")}</p>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!target||!verified||verified.id!==cap.id||verified.hash!==cap.schemaHash} onClick={()=>{
    if(!verified||!target)return;
    onBind(target,{operation:{kind:"connector_read",bot_id:agent,capability_id:verified.id,schema_hash:verified.hash,input:JSON.parse(verified.args)}});
    setNotice(t("workflow.connectors.pinned"));setTarget("");
   }}>{t("workflow.connectors.pin")}</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
