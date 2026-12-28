import { useEffect, useState } from "react";
import { api } from "../api";
import { useT } from "../i18n";
import type { SharedPage } from "../../../server/src/shared.js";
export const NEW_ARTIFACT_RECORD = {kind:"artifact_record",mode:"get",pageToken:"",collection:"records",keyPath:"/id"};
type Props={accountId:string;operation:Record<string,unknown>;active:boolean;disabled:boolean;onApply:(op:Record<string,unknown>)=>void;onRemove:()=>void};
export function WorkflowArtifactRecordEditor({accountId,operation,active,disabled,onApply,onRemove}:Props){
 const t=useT();const [catalogue,setCatalogue]=useState<{accountId:string;pages:SharedPage[]|null;failed:boolean}|null>(null);
 const pages=catalogue?.accountId===accountId?catalogue.pages:null,failed=catalogue?.accountId===accountId&&catalogue.failed;
 useEffect(()=>{if(!active)return;const controller=new AbortController();setCatalogue({accountId,pages:null,failed:false});
  api<{pages:SharedPage[]}>("GET","/pages",undefined,controller.signal,accountId).then(r=>{if(!controller.signal.aborted)setCatalogue({accountId,pages:r.pages.filter(p=>p.artifact&&p.visibility==="private"),failed:false});},()=>{if(!controller.signal.aborted)setCatalogue({accountId,pages:null,failed:true});});return()=>controller.abort();},[accountId,active]);
 const upsert=operation.mode==="upsert";
 const put=(patch:Record<string,unknown>)=>onApply({...operation,...patch});
 const field=(label:string,key:string,placeholder:string)=><label className="wf-ndv-field">{label}<input className="input wf-mono" value={String(operation[key]??"")} maxLength={500} placeholder={placeholder} onChange={e=>put({[key]:e.target.value})}/></label>;
 const token=String(operation.pageToken??"");
 return <fieldset className="wf-agent-picker wf-connections" disabled={disabled}><legend>{t("workflow.artifactRecord.title")}</legend>
  <label className="wf-ndv-field">{t("workflow.artifactRecord.choose")}<select className="input" value={pages?.some(p=>p.token===token)?token:""} disabled={pages===null} onChange={e=>put({pageToken:e.target.value})}><option value="">{t("workflow.artifactRecord.choose")}</option>{pages?.map(p=><option key={p.token} value={p.token}>{p.title}</option>)}</select></label>
  {failed?<p role="alert" className="wf-ndv-warn">{t("workflow.artifactRecord.unavailable")}</p>:pages?.length===0?<p>{t("workflow.artifactRecord.empty")}</p>:null}
  <label className="wf-ndv-field"><select className="input" aria-label={t("workflow.artifactRecord.title")} value={upsert?"upsert":"get"} onChange={e=>{const {valuePath:_value,expectedRevisionPath:_revision,...base}=operation;onApply(e.target.value==="get"?{...base,mode:"get"}:{...base,mode:"upsert",valuePath:"/value"});}}><option value="get">{t("workflow.artifactRecord.read")}</option><option value="upsert">{t("workflow.artifactRecord.upsert")}</option></select></label>
  {field(t("workflow.artifactRecord.collection"),"collection","records")}{field(t("workflow.artifactRecord.keyField"),"keyPath","/id")}
  {upsert&&<>{field(t("workflow.artifactRecord.valueField"),"valuePath","/value")}<label className="wf-ndv-field">{t("workflow.artifactRecord.revisionField")}<input className="input wf-mono" placeholder="/revision" value={String(operation.expectedRevisionPath??"")} maxLength={500} onChange={e=>{const {expectedRevisionPath:_old,...base}=operation;onApply(e.target.value?{...base,expectedRevisionPath:e.target.value}:base);}}/></label><p className="wf-ndv-hint">{t("workflow.artifactRecord.revisionHint")}</p></>}
  <button type="button" className="btn btn-small" onClick={onRemove}>{t("workflow.artifactRecord.remove")}</button>
 </fieldset>;
}
