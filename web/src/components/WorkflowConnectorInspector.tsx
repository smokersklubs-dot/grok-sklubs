import { useEffect,useRef,useState } from "react";
import { api,errText } from "../api";
import { sideText,useLocale,useT } from "../i18n";
import { TEXT as FORM_TEXT } from "../lib/workflowConnectorText";
import { canBindConnector,connectorAccess,connectorArgumentIssues,connectorConnectionKey,connectorFieldValue,connectorScope,currentConnectorVerification,editConnectorField,filterConnectorCapabilities,groupConnectorCapabilities,matchesConnectorContract,normalizedConnectorArgs,parseConnectorArgs,validConnectorCatalogue,validConnectorFields,type ConnectorField,type ConnectorCapability,type ConnectorCatalogue,type ConnectorFilter,type VerifiedConnector } from "../lib/workflowConnectorForm";
import { badgeColor,badgeLetters } from "../lib/appBadge";
import "./WorkflowConnectorInspector.css";
type Agent={id:string;name:string};
type OperationContract={capability:ConnectorCapability;fields:ConnectorField[];executionAuthorized:false};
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
 const [agent,setAgent]=useState(agents.length===1?agents[0].id:"");
 const [catalogueResult,setCatalogueResult]=useState<{context:string;value:ConnectorCatalogue}|null>(null);
 const [search,setSearch]=useState("");
 const [connection,setConnection]=useState("all");
 const [filter,setFilter]=useState<ConnectorFilter>("all");
 const contextKey=JSON.stringify([accountId,agent,preferredTarget]);
 const catalogue=catalogueResult?.context===contextKey&&agents.some(a=>a.id===agent)?catalogueResult.value:null;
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
  setCatalogueResult(null);setError("");setNotice("");setVerified(null);setContract(null);setContractError("");
  if(changed){setSearch("");setConnection("all");setFilter("all");setSelected("");setArgs("{}");setFieldDraft({});setFieldErrors({});setTarget(preferredTarget);}
  if(!agent||!agents.some(a=>a.id===agent))return;
  const controller=new AbortController();
  api<ConnectorCatalogue>("GET","/workflow-capabilities?botId="+encodeURIComponent(agent),undefined,controller.signal,accountId).then(r=>{
   if(controller.signal.aborted)return;
   if(!validConnectorCatalogue(r)){setError(t("workflow.connectors.unverified"));return;}
   setCatalogueResult({context,value:r});
  }).catch(e=>{if(!controller.signal.aborted)setError(errText(e));});
  return()=>controller.abort();
 },[accountId,agent,agents.map(a=>a.id).join("|"),epoch,preferredTarget]);
 const operations=catalogue?.operations??[];
 const groups=groupConnectorCapabilities(operations);
 const filtered=filterConnectorCapabilities(operations,search,filter,connection);
 const matches=groupConnectorCapabilities(filtered);
 const cap=filtered.find(x=>x.id===selected);
 const access=connectorAccess(cap);
 const adapterLabel=(adapter:string)=>adapter==="native"?d.adapterNative:adapter==="mcp-remote"?d.adapterRemote:adapter==="mcp-local"?d.adapterLocal:d.adapterHttp;
 const stateLabel=(state:string)=>state==="connected"?d.connected:state==="configured"?d.configured:state==="approved-not-tested"?d.approved:state==="pending"?d.pending:state==="disconnected"?d.disconnected:d.unknownState;
 const effectLabel=(effect:string)=>effect==="read-declared"?d.effectRead:effect==="write-declared"?d.effectWrite:effect==="destructive-declared"?d.effectDestructive:d.effectUnknown;
 const accessLabel=(item:ConnectorCapability)=>{const a=connectorAccess(item);return a==="read"?d.read:a==="pilot-write"?d.pilot:a==="disabled-write"?d.writeOff:d.action;};
 const scopeKey=connectorScope(accountId,agent,cap);
 currentScope.current=scopeKey;currentArgs.current=args;
 const activeContract=contract?.scope===scopeKey?contract:null;
 const bindingReady=canBindConnector(cap);
 const verifiedCurrent=!!activeContract&&currentConnectorVerification(verified,scopeKey,args);
 const argumentIssues=activeContract?connectorArgumentIssues(args,activeContract.fields):null;
 const invalidFields=Object.values(fieldErrors).some(Boolean)||!!argumentIssues&&(argumentIssues.invalidJson||argumentIssues.missing.length>0||argumentIssues.unknown.length>0||argumentIssues.invalid.length>0);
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
 function clearOperation(){setSelected("");changeArgs("{}");setContract(null);setContractError("");}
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
 return <section className="wf-runtime wf-connector-inspector" aria-label={t("workflow.connectors.aria")}>
  <h3>{t("workflow.connectors.title")}</h3>
  <p>{t("workflow.connectors.text")}</p>
  <div className="wf-connection-controls">
   <label>{t("workflow.connectors.agent")}<select className="input" aria-label={t("workflow.connectors.agent")} value={agent} disabled={disabled||busy} onChange={e=>setAgent(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
   <button type="button" className="btn btn-small" disabled={disabled||busy||!agent} onClick={()=>refresh(x=>x+1)}>{t("workflow.connectors.refresh")}</button>
  </div>
  {catalogue&&<div className="wf-connector-catalogue">
   <p className="wf-connector-registry-note">{d.registry}</p>
   <div className="wf-connector-counts" aria-label={d.catalogStatus}><span><strong>{groups.length}</strong> {d.connections}</span><span><strong>{operations.length}</strong> {d.operations}</span><span><strong>{operations.filter(canBindConnector).length}</strong> {d.eligible}</span></div>
   <label>{d.search}<input className="input" type="search" aria-label={d.search} value={search} disabled={disabled||busy} maxLength={200} onChange={e=>{setSearch(e.target.value);clearOperation();}}/></label>
   <div className="wf-connector-filters">
    <label>{d.connection}<select className="input" aria-label={d.connection} value={connection} disabled={disabled||busy} onChange={e=>{setConnection(e.target.value);clearOperation();}}><option value="all">{d.allConnections}</option>{groups.map(g=><option key={g.key} value={g.key}>{g.name} · {adapterLabel(g.adapter)} ({g.operations.length})</option>)}</select></label>
    <label>{d.filter}<select className="input" aria-label={d.filter} value={filter} disabled={disabled||busy} onChange={e=>{setFilter(e.target.value as ConnectorFilter);clearOperation();}}><option value="all">{d.all}</option><option value="reads">{d.reads}</option><option value="unavailable">{d.blocked}</option></select></label>
   </div>
   {matches.length>0&&<div className="wf-connector-library" aria-label={d.connection}>
    {matches.slice(0,6).map(g=><button type="button" className="wf-connector-row" key={g.key} aria-pressed={connection===g.key} disabled={disabled||busy} onClick={()=>{setConnection(g.key);clearOperation();}}>
     <span className="wf-connector-badge" aria-hidden="true" style={{backgroundColor:badgeColor(g.key)}}>{badgeLetters(g.name)}</span><span className="wf-connector-row-main"><strong>{g.name}</strong><small>{adapterLabel(g.adapter)} · {g.operations.length} {d.operations}</small></span><span className="wf-connector-row-count">{g.operations.filter(canBindConnector).length} / {g.operations.length}</span>
    </button>)}
    {matches.length>6&&<p className="wf-connector-registry-note">{d.moreConnections}</p>}
   </div>}
   <label>{t("workflow.connectors.capability")}<select className="input" aria-label={t("workflow.connectors.capability")} value={selected} disabled={disabled||busy||!filtered.length} onChange={e=>{setSelected(e.target.value);changeArgs("{}");setContract(null);setContractError("");}}><option value="">{t("workflow.common.choose")}</option>{matches.map(g=><optgroup key={g.key} label={g.name+" · "+adapterLabel(g.adapter)}>{g.operations.map(x=><option key={x.id} value={x.id}>{x.operation} · {accessLabel(x)}</option>)}</optgroup>)}</select></label>
   {operations.length>0&&!filtered.length&&<p role="status">{d.noMatch}</p>}
   {filtered.length>0&&!cap&&<p className="wf-connector-registry-note">{d.chooseConnection}</p>}
  </div>}
  {agent&&!catalogue&&!error&&<p role="status">{t("workflow.connectors.reading")}</p>}
  {catalogue?.operations.length===0&&<p>{t("workflow.connectors.none")} {d.noSetup}</p>}
  {catalogue?.truncated&&<p>{t("workflow.connectors.partial")}</p>}
  {cap&&<div className="wf-connections wf-connector-detail">
   <div className="wf-connector-identity">
    <span className="wf-connector-badge" aria-hidden="true" style={{backgroundColor:badgeColor(connectorConnectionKey(cap))}}>{badgeLetters(cap.connectionName)}</span>
    <div><strong>{cap.connectionName}</strong><small>{adapterLabel(cap.adapter)} · {stateLabel(cap.connectionState)}</small><code>{cap.operation}</code></div>
   </div>
   <div className="wf-connector-access"><span>{d.declared}: <strong>{effectLabel(cap.effect)}</strong></span><strong>{accessLabel(cap)}</strong></div>
   <p className="wf-connector-registry-note">{d.catalogStatus}</p>
   {bindingReady?<p role="note">{d.readGuard}</p>:<p role="note">{d.unavailable}</p>}
   {(access==="pilot-write"||access==="disabled-write")&&<div className="wf-connector-pilot"><strong>{accessLabel(cap)}</strong><p>{cap.workflowWrite?.restriction==="gmail-user-label-add-only"?d.gmailRestriction:d.sheetsRestriction}</p><p>{d.pilotNote}</p><ul>{cap.workflowWrite?.fields.map(f=><li key={f.name}><code>{f.name}</code> · {f.type} ({f.required?d.required:d.optional})</li>)}</ul></div>}
   {cap.schemaHash&&!activeContract&&!contractError&&<p role="status">{d.contractLoading}</p>}
   {contractError&&<p role="alert">{contractError}</p>}
   {activeContract&&<fieldset disabled={disabled||busy||!bindingReady}>
    <legend>{d.guided}</legend>
    {activeContract.fields.length===0&&<p>{d.noFields}</p>}
    {activeContract.fields.map(field=>{
     const value=fieldDraft[field.name]??connectorFieldValue(args,field);
     return <div key={field.name} className="wf-ndv-field">
      <label>{field.name} <small>({field.required?d.required:d.optional} · {field.type})</small>
       {field.type==="boolean"?<select className="input" aria-required={field.required} aria-invalid={!!fieldErrors[field.name]||argumentIssues?.invalid.includes(field.name)} value={value} onChange={e=>changeField(field,e.target.value)}><option value=""></option><option value="true">true</option><option value="false">false</option></select>:
        ["object","array"].includes(field.type)?<textarea className="input" aria-required={field.required} aria-invalid={!!fieldErrors[field.name]||argumentIssues?.invalid.includes(field.name)} rows={2} value={value} maxLength={32000} onChange={e=>changeField(field,e.target.value)}/>:
        <input className="input" aria-required={field.required} aria-invalid={!!fieldErrors[field.name]||argumentIssues?.invalid.includes(field.name)} type="text" inputMode={["integer","number"].includes(field.type)?"decimal":"text"} value={value} maxLength={32000} onChange={e=>changeField(field,e.target.value)}/>}
      </label>
      {(fieldErrors[field.name]||argumentIssues?.invalid.includes(field.name))&&<p role="alert">{d.fieldError}</p>}
     </div>;
    })}
    {!!activeContract.fields.length&&<p className="wf-http-note">{d.noDefault}</p>}
    {bindingReady&&activeContract.fields.some(f=>f.type==="string")&&<p className="wf-http-note">{d.refNote}</p>}
    <details><summary>{d.raw}</summary><label>{t("workflow.connectors.args")}<textarea className="input" rows={4} maxLength={32000} value={args} disabled={disabled||busy} onChange={e=>changeArgs(e.target.value)}/></label></details>
   </fieldset>}
   {bindingReady&&argumentIssues&&<div className="wf-connector-arg-check" role="status">
    {argumentIssues.invalidJson&&<p>{d.invalidJson}</p>}
    {!!argumentIssues.missing.length&&<p>{d.requiredMissing} {argumentIssues.missing.join(", ")}</p>}
    {!!argumentIssues.unknown.length&&<p>{d.unknownFields} {argumentIssues.unknown.length}</p>}
    {!!argumentIssues.invalid.length&&<p>{d.invalidFields} {argumentIssues.invalid.join(", ")}</p>}
   </div>}
   {bindingReady&&<p className="wf-connector-registry-note">{d.preflightNote}</p>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!bindingReady||!activeContract||invalidFields} onClick={()=>void verify()}>{t("workflow.connectors.verify")}</button>
   {!cap.schemaHash&&<p>{t("workflow.connectors.noContract")}</p>}
  </div>}
  {cap&&bindingReady&&onBind&&<div className="wf-connections">
   <p>{t("workflow.connectors.readText")}</p>
   {!verifiedCurrent?<p>{t("workflow.connectors.verifyFirst")}</p>:null}
   {fixedTarget?<p>{t("workflow.connectors.actionStep")} : <strong>{fixedTarget.label||fixedTarget.id}</strong></p>:<label>{t("workflow.connectors.actionStep")}<select className="input" aria-label={t("workflow.connectors.actionStep")} value={target} disabled={disabled||busy||!actions.length} onChange={e=>setTarget(e.target.value)}><option value="">{t("workflow.common.choose")}</option>{actions.map(a=><option key={a.id} value={a.id}>{a.label||a.id}</option>)}</select></label>}
   {!actions.length&&<p>{t("workflow.connectors.addActionFirst")}</p>}
   <button type="button" className="btn btn-small" disabled={disabled||busy||!actions.some(a=>a.id===target)||!verifiedCurrent} onClick={()=>{
    if(disabled||busy||invalidFields||!bindingReady||!verified||!verifiedCurrent||!cap.schemaHash||currentScope.current!==scopeKey||!actions.some(a=>a.id===target))return;
    onBind(target,{operation:{kind:"connector_read",bot_id:agent,capability_id:cap.id,schema_hash:cap.schemaHash,input:JSON.parse(verified.args)}});
    setNotice(t("workflow.connectors.pinned"));setTarget(preferredTarget);
   }}>{t("workflow.connectors.pin")}</button>
  </div>}
  {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
 </section>;
}
