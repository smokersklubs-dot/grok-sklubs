import { useEffect,useRef,useState } from "react";
import { api,errText } from "../api";
import { sideText,useLocale,useT } from "../i18n";
import { TEXT as FORM_TEXT } from "../lib/workflowConnectorText";
import { canBindConnector,connectorFieldValue,connectorScope,currentConnectorVerification,editConnectorField,matchesConnectorContract,normalizedConnectorArgs,parseConnectorArgs,validConnectorFields,type ConnectorField,type ConnectorIdentity,type VerifiedConnector } from "../lib/workflowConnectorForm";
type Agent={id:string;name:string};
type Capability=ConnectorIdentity&{connectionName:string};
type OperationContract={capability:Capability;fields:ConnectorField[];executionAuthorized:false};
type Catalogue={operations:Capability[];executionAuthorized:false;truncated:boolean};
type ActionStep={id:string;label:string};
export function WorkflowConnectorInspector({accountId,agents,disabled,actions=[],preferredTarget="",onBind}:{accountId:string;agents:Agent[];disabled:boolean;actions?:ActionStep[];preferredTarget?:string;onBind?:(nodeId:string,config:Record<string,unknown>)=>void}){
 const t=useT();
 const d=sideText("workflowConnector",FORM_TEXT,useLocale());
 const [verified,setVerified]=useState<VerifiedConnector|null>(null);
 const [contract,setContract]=useState<{scope:string;fields:ConnectorField[]}|null>(null);
 const [contractError,setContractError]=useState("");
 const [fieldDraft,setFieldDraft]=useState<Record<string,string>>({});
 const [fieldErrors,setFieldErrors]=useState<Record<string,boolean>>({});
 const verifyRequest=useRef<AbortController|null>(null);
 const currentScope=useRef("");
 const currentArgs=useRef("{}");
 const draftContext=useRef("");
 const [target,setTarget]=useState(preferredTarget);
 const fixedTarget=actions.length===1&&actions[0].id===preferredTarget?actions[0]:null;
 const [agent,setAgent]=useState("");
 const [catalogue,setCatalogue]=useState<Catalogue|null>(null);
 const [selected,setSelected]=useState("");
 const [args,setArgs]=useState("{}");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [epoch,refresh]=useState(0);
 useEffect(()=>{
  verifyRequest.current?.abort();verifyRequest.current=null;setBusy(false);
  const context=JSON.stringify([accountId,agent,preferredTarget]);
  const changed=draftContext.current!==context;draftContext.current=context;
  setCatalogue(null);setError("");setNotice("");setVerified(null);setContract(null);setContractError("");
  if(changed){setSelected("");setArgs("{}");setFieldDraft({});setFieldErrors({});setTarget(preferredTarget);}
  if(!agent||!agents.some(a=>a.id===agent))return;
  const controller=new AbortController();
  api<Catalogue>("GET","/workflow-capabilities?botId="+encodeURIComponent(agent),undefined,controller.signal,accountId).then(r=>{
   if(controller.signal.aborted)return;
   if(r.executionAuthorized!==false||!Array.isArray(r.operations)){setError(t("workflow.connectors.unverified"));return;}
   setCatalogue(r);
  }).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[accountId,agent,agents.map(a=>a.id).join("|"),epoch,preferredTarget]);
 const cap=catalogue?.operations.find(x=>x.id===selected);
 const scopeKey=connectorScope(accountId,agent,cap);
 currentScope.current=scopeKey;currentArgs.current=args;
 const activeContract=contract?.scope===scopeKey?contract:null;
 const bindingReady=canBindConnector(cap);
 const verifiedCurrent=!!activeContract&&currentConnectorVerification(verified,scopeKey,args);
 const invalidFields=Object.values(fieldErrors).some(Boolean);
 useEffect(()=>{
  setContract(null);setContractError("");setVerified(null);
  verifyRequest.current?.abort();verifyRequest.current=null;setBusy(false);
  if(!cap?.schemaHash||!scopeKey||!agents.some(a=>a.id===agent))return;
  const controller=new AbortController();
  api<OperationContract>("GET","/universal-capabilities/"+encodeURIComponent(cap.id)+"/contract?botId="+encodeURIComponent(agent),undefined,controller.signal,accountId).then(r=>{
   if(controller.signal.aborted||currentScope.current!==scopeKey)return;
   if(r.executionAuthorized!==false||!r.capability||!matchesConnectorContract(accountId,agent,cap,r.capability)||!validConnectorFields(r.fields)){setContractError(d.contractError);return;}
   setContract({scope:scopeKey,fields:r.fields});
  }).catch(()=>{if(!controller.signal.aborted&&currentScope.current===scopeKey)setContractError(d.contractError);});
  return()=>{controller.abort();verifyRequest.current?.abort();verifyRequest.current=null;};
 },[scopeKey]); // the scope includes every connection identity field and the account/agent
 function changeArgs(text:string){setArgs(text);setFieldDraft({});setFieldErrors({});setNotice("");setVerified(null);}
 function changeField(field:ConnectorField,raw:string){
  setFieldDraft(prev=>({...prev,[field.name]:raw}));setNotice("");setVerified(null);
  try{const next=editConnectorField(args,field,raw);setArgs(next);setFieldErrors(prev=>({...prev,[field.name]:false}));}
  catch{setFieldErrors(prev=>({...prev,[field.name]:true}));}
 }
 async function verify(){
  if(disabled||busy||!cap?.schemaHash||!bindingReady||!activeContract||invalidFields||!agents.some(a=>a.id===agent))return;
  const controller=new AbortController();verifyRequest.current?.abort();verifyRequest.current=controller;
  setBusy(true);setError("");setNotice("");setVerified(null);
  try{
   if(args.length>32000)throw Error(t("workflow.connectors.argsTooBig"));
   const parsed=parseConnectorArgs(args);const serialized=JSON.stringify(parsed);
   const r=await api<{capabilityId:string;schemaHash:string;valid:boolean;executionAuthorized:boolean}>("POST","/universal-capabilities/"+encodeURIComponent(cap.id)+"/preflight",{botId:agent,schemaHash:cap.schemaHash,args:parsed},controller.signal,accountId);
   if(controller.signal.aborted||currentScope.current!==scopeKey||normalizedConnectorArgs(currentArgs.current)!==serialized)return;
   if(r.capabilityId!==cap.id||r.schemaHash!==cap.schemaHash||r.valid!==true||r.executionAuthorized!==false)throw Error(t("workflow.connectors.unconfirmed"));
   setVerified({scope:scopeKey,args:serialized});
   setNotice(t("workflow.connectors.validated"));
  }catch(e){if(!controller.signal.aborted&&currentScope.current===scopeKey)setError(errText(e));}
  finally{if(verifyRequest.current===controller){verifyRequest.current=null;setBusy(false);}}
 }
 return <section className="wf-runtime" aria-label={t("workflow.connectors.aria")}>
  <h3>{t("workflow.connectors.title")}</h3>
  <p>{t("workflow.connectors.text")}</p>
  <div className="wf-connection-controls">
   <label>{t("workflow.connectors.agent")}<select className="input" aria-label={t("workflow.connectors.agent")} value={agent} disabled={disabled||busy} onChange={e=>setAgent(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!agent} onClick={()=>refresh(x=>x+1)}>{t("workflow.connectors.refresh")}</button>
   <label>{t("workflow.connectors.capability")}<select className="input" aria-label={t("workflow.connectors.capability")} value={selected} disabled={disabled||busy||!catalogue} onChange={e=>{setSelected(e.target.value);changeArgs("{}");setContract(null);setContractError("");}}><option value="">{t("workflow.common.choose")}</option>{catalogue?.operations.map(x=><option key={x.id} value={x.id}>{x.connectionName} · {x.operation} ({x.effect})</option>)}</select></label>
  </div>
  {agent&&!catalogue&&!error&&<p role="status">{t("workflow.connectors.reading")}</p>}
  {catalogue?.operations.length===0&&<p>{t("workflow.connectors.none")}</p>}
  {catalogue?.truncated&&<p>{t("workflow.connectors.partial")}</p>}
  {cap&&<div className="wf-connections"><p>{cap.connectionName} · {cap.connectionState} · {cap.adapter} · {bindingReady?d.read:d.action}</p>
   {!bindingReady&&<p role="note">{d.unavailable}</p>}
   {cap.schemaHash&&!activeContract&&!contractError&&<p role="status">{d.contractLoading}</p>}
   {contractError&&<p role="alert">{contractError}</p>}
   {activeContract&&<fieldset disabled={disabled||busy||!bindingReady}>
    <legend>{d.guided}</legend>
    {activeContract.fields.length===0&&<p>{d.noFields}</p>}
    {activeContract.fields.map(field=>{
     const value=fieldDraft[field.name]??connectorFieldValue(args,field);
     return <div key={field.name} className="wf-ndv-field">
      <label>{field.name} <small>({field.required?d.required:d.optional})</small>
       {field.type==="boolean"?<select className="input" value={value} onChange={e=>changeField(field,e.target.value)}><option value=""></option><option value="true">true</option><option value="false">false</option></select>:
        ["object","array"].includes(field.type)?<textarea className="input" rows={2} value={value} maxLength={32000} onChange={e=>changeField(field,e.target.value)}/>:
        <input className="input" type="text" inputMode={["integer","number"].includes(field.type)?"decimal":"text"} value={value} maxLength={32000} onChange={e=>changeField(field,e.target.value)}/>}
      </label>
      {fieldErrors[field.name]&&<p role="alert">{d.fieldError}</p>}
     </div>;
    })}
    {!!activeContract.fields.length&&<p className="wf-http-note">{d.noDefault}</p>}
    <details><summary>{d.raw}</summary><label>{t("workflow.connectors.args")}<textarea className="input" rows={4} maxLength={32000} value={args} disabled={disabled||busy} onChange={e=>changeArgs(e.target.value)}/></label></details>
   </fieldset>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!bindingReady||!activeContract||invalidFields} onClick={()=>void verify()}>{t("workflow.connectors.verify")}</button>
   {!cap.schemaHash&&<p>{t("workflow.connectors.noContract")}</p>}
  </div>}
  {cap&&bindingReady&&onBind&&<div className="wf-connections">
   <p>{t("workflow.connectors.readText")}</p>
   {!verifiedCurrent?<p>{t("workflow.connectors.verifyFirst")}</p>:null}
   {fixedTarget?<p>{t("workflow.connectors.actionStep")} : <strong>{fixedTarget.label||fixedTarget.id}</strong></p>:<label>{t("workflow.connectors.actionStep")}<select className="input" aria-label={t("workflow.connectors.actionStep")} value={target} disabled={disabled||busy||!actions.length} onChange={e=>setTarget(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{actions.map(a=><option key={a.id} value={a.id}>{a.label||a.id}</option>)}</select></label>}
   {!actions.length&&<p>{t("workflow.connectors.addActionFirst")}</p>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!actions.some(a=>a.id===target)||!verifiedCurrent} onClick={()=>{
    if(!verified||!verifiedCurrent||!cap.schemaHash||currentScope.current!==scopeKey||!actions.some(a=>a.id===target))return;
    onBind(target,{operation:{kind:"connector_read",bot_id:agent,capability_id:cap.id,schema_hash:cap.schemaHash,input:JSON.parse(verified.args)}});
    setNotice(t("workflow.connectors.pinned"));setTarget(preferredTarget);
   }}>{t("workflow.connectors.pin")}</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
