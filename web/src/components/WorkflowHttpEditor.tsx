import { useState } from "react";
import type { UpstreamFields } from "./WorkflowDataEditor";
import { mapHttpJson, mapHttpQuery, observedHttpFields, staticHttpsAddress, workflowHttpMappingText } from "../lib/workflowHttpMapping";
import { useLocale, useT } from "../i18n";
import { parseHttpPagination, type HttpPagination } from "../../../server/src/workflow-http-pagination.ts";
import { parseRequiredFields, type RequiredField } from "../../../server/src/workflow-http-write-validation.ts";
import { workflowHttpAdvancedText } from "../lib/workflowHttpAdvancedText";

export type WorkflowKey = { location?: "header" | "query"; id: string; name: string; host: string; header: string; prefix: string; createdAt: number; lastUsedAt: number | null };
type Props = { config?: Record<string, unknown>; keys: WorkflowKey[]; disabled: boolean; upstream?: UpstreamFields; mappingAvailable?:boolean; onApply: (config: Record<string, unknown>) => void };
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const num = (v: unknown, d: number) => typeof v === "number" && Number.isFinite(v) ? v : d;

/** Default operation of a new « Appel à un service » block. */
export const NEW_HTTP_OPERATION = { kind: "http", method: "GET", url: "https://", retries: 2, retryDelayMs: 1000, timeoutMs: 15000 };

/**
 * Settings of the « Appel à un service » block: the call is made by the server, for real, when the workflow runs.
 * The address and the JSON body may use {{/champ}} to insert a value of the data the block receives.
 * A key is never typed here: it is chosen among the keys saved on the server, each bound to one site.
 */
export function WorkflowHttpEditor({ config, keys, disabled, upstream = [], mappingAvailable = true, onApply }: Props) {
  const t = useT();
  const locale=useLocale();
  const mapping = workflowHttpMappingText(locale);
  const advanced=workflowHttpAdvancedText(locale);
  const op = (config?.operation ?? NEW_HTTP_OPERATION) as Record<string, unknown>;
  const body = (op.body ?? { mode: "none" }) as Record<string, unknown>;
  const [method, setMethod] = useState(String(op.method ?? "GET"));
  const [url, setUrl] = useState(String(op.url ?? "https://"));
  const [headers, setHeaders] = useState(Object.entries((op.headers ?? {}) as Record<string, string>).map(([k, v]) => `${k}: ${v}`).join("\n"));
  const [mode, setMode] = useState(String(body.mode ?? "none"));
  const [json, setJson] = useState(body.mode === "json" ? JSON.stringify(body.value ?? {}, null, 2) : "{\n  \n}");
  const [keyId, setKeyId] = useState(typeof op.credentialId === "string" ? op.credentialId : "");
  const [timeout, setTimeoutS] = useState(num(op.timeoutMs, 15000) / 1000);
  const [retries, setRetries] = useState(num(op.retries, 2));
  const [delay, setDelay] = useState(num(op.retryDelayMs, 1000) / 1000);
  const [goOn, setGoOn] = useState(op.continueOnFail === true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [mapReference,setMapReference] = useState("");
  const [mapDestination,setMapDestination] = useState<"query"|"json">("query");
  const [mapKey,setMapKey] = useState("");
  const [inserted,setInserted] = useState<string[]>([]);
  const defaultPaging:HttpPagination={cursorParam:"cursor",nextCursorPath:"/next",itemsPath:"/items",maxPages:10};
  const [paging,setPaging]=useState<{enabled:boolean;invalid:boolean;value:HttpPagination}>(()=>{
    try{return {enabled:op.pagination!==undefined,invalid:false,value:op.pagination===undefined?defaultPaging:parseHttpPagination(op.pagination)};}
    catch{return {enabled:true,invalid:true,value:defaultPaging};}
  });
  const [requirements,setRequirements]=useState<{invalid:boolean;rows:RequiredField[]}>(()=>{
    try{return {invalid:false,rows:parseRequiredFields(op.requiredFields)};}catch{return {invalid:true,rows:[]};}
  });
  const [verifyMapped,setVerifyMapped]=useState(true);
  const editPaging= (patch:Partial<HttpPagination>)=>setPaging(v=>({...v,value:{...v.value,...patch}}));
  const editRequired=(index:number,patch:Partial<RequiredField>)=>setRequirements(v=>({...v,rows:v.rows.map((r,i)=>i===index?{...r,...patch}:r)}));
  const requiredTypes:Record<string,RequiredField["type"]>={texte:"string",nombre:"number",liste:"array",objet:"object","oui/non":"boolean"};
  const mappedFields=mappingAvailable?observedHttpFields(upstream):[];
  const selectedField=mappedFields.find(f=>f.reference===mapReference);
  const duplicateSource=(label:string)=>new Set(mappedFields.filter(f=>f.label===label).map(f=>f.nodeId)).size>1;
  const typeNames:Record<string,string>={texte:t("workflow.type.text"),nombre:t("workflow.type.number"),liste:t("workflow.type.list"),objet:t("workflow.type.object"),"oui/non":t("workflow.type.boolean"),vide:t("workflow.type.empty")};
  function insertMapping() {
    if(disabled||!selectedField)return;
    setError("");setNotice("");
    try {
      if(!staticHttpsAddress(url))throw Error("mapping");
      if(mapDestination==="query")setUrl(mapHttpQuery(url,mapKey,selectedField.reference));
      else {
        if(method==="GET"||mode==="input")throw Error("mapping");
        const next=mapHttpJson(mode==="none"?"{}":json,mapKey,selectedField.reference);
        const path="/"+mapKey.trim().replace(/~/g,"~0").replace(/\//g,"~1");
        if(verifyMapped){
          if(requirements.invalid||(!requirements.rows.some(r=>r.path===path)&&requirements.rows.length>=40))throw Error(advanced.invalid);
          const type=requiredTypes[selectedField.type];
          setRequirements(v=>({...v,rows:v.rows.some(r=>r.path===path)?v.rows:[...v.rows,{path,...(type?{type}:{}),...(selectedField.type==="vide"?{nullable:true}:{})}]}));
        }
        setJson(next);
        setMode("json");
      }
      setInserted(list=>[...new Set([...list,selectedField.reference])]);
      setMapKey("");
    } catch {setError(mapping.error);}
  }
  const host = (() => { try { return new URL(url.replace(/\{\{[^}]*\}\}/g, "x")).hostname.toLowerCase(); } catch { return ""; } })();
  const key = keys.find((k) => k.id === keyId);

  function apply() {
    setError(""); setNotice("");
    try {
      // Only references inserted by this picker must still have a current observed producer.
      // Advanced pre-existing templates retain the original server validation path.
      const currentInserted=inserted.filter(ref=>url.includes(ref)||(mode==="json"&&json.includes(JSON.stringify(ref))));
      if(currentInserted.some(ref=>!mappedFields.some(f=>f.reference===ref))||
         currentInserted.length>0&&!staticHttpsAddress(url))throw Error(mapping.error);
      if (!/^(https:\/\/.|\{\{)/i.test(url.trim())) throw Error(t("workflow.http.urlHttps"));
      const h: Record<string, string> = {};
      for (const line of headers.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const at = line.indexOf(":");
        if (at < 1) throw Error(t("workflow.http.badHeader", { line: line.slice(0, 40) }));
        const name = line.slice(0, at).trim();
        if (/^(authorization|cookie|host|proxy-authorization)$/i.test(name)) throw Error(t("workflow.http.forbiddenHeader", { name }));
        h[name] = line.slice(at + 1).trim();
      }
      if (mode !== "none" && method === "GET") throw Error(t("workflow.http.getBody"));
      let value: unknown;
      if (mode === "json") { if (json.length > 32000) throw Error(t("workflow.http.bodyTooBig")); value = JSON.parse(json); }
      if (key && host && key.host !== host) throw Error(t("workflow.http.keyHost", { name: key.name, keyHost: key.host, host }));
      if(paging.invalid||requirements.invalid)throw Error(advanced.invalid);
      if(paging.enabled&&(method!=="GET"||goOn||!!config?.each))throw Error(advanced.paginationRule);
      if(requirements.rows.length&&(method==="GET"||mode==="none"))throw Error(advanced.requiredRule);
      let pagination:HttpPagination|undefined,requiredFields:RequiredField[];
      try{pagination=paging.enabled?parseHttpPagination(paging.value):undefined;requiredFields=parseRequiredFields(requirements.rows);}
      catch{throw Error(advanced.invalid);}
      const operation: Record<string, unknown> = {
        kind: "http", method, url: url.trim(), retries, retryDelayMs: Math.round(delay * 1000), timeoutMs: Math.round(timeout * 1000),
        ...(Object.keys(h).length ? { headers: h } : {}),
        ...(mode === "none" ? {} : { body: mode === "json" ? { mode, value } : { mode } }),
        ...(keyId ? { credentialId: keyId } : {}),
        ...(goOn ? { continueOnFail: true } : {}),
        ...(pagination?{pagination}:{}),
        ...(requiredFields.length?{requiredFields}:{}),
      };
      onApply({ ...(config ?? {}), operation });
      setNotice(t("workflow.common.applied"));
    } catch (e) { setError(e instanceof SyntaxError ? t("workflow.http.bodyInvalid") : e instanceof Error ? e.message : t("workflow.http.invalid")); }
  }

  return <fieldset className="wf-agent-picker wf-connections wf-http" disabled={disabled}>
    <legend>{t("workflow.http.legend")}</legend>
    <p>{t("workflow.http.intro")} <code>{"{{/" + t("workflow.ph.fieldName") + "}}"}</code> · <code>{"{{/" + t("workflow.ph.cityName") + "}}"}</code></p>
    <div className="wf-connection-controls">
      <label>{t("workflow.http.method")}<select className="input" value={method} onChange={(e) => { setMethod(e.target.value); setNotice(""); }}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
      <label className="wf-http-url">{t("workflow.http.url")}<input className="input" value={url} maxLength={2000} inputMode="url" spellCheck={false} onChange={(e) => { setUrl(e.target.value); setNotice(""); }}/></label>
    </div>
    <div className="wf-connection-controls">
      <label>{t("workflow.http.key")}<select className="input" value={keyId} onChange={(e) => { setKeyId(e.target.value); setNotice(""); }}>
        <option value="">{t("workflow.http.noKey")}</option>
        {keys.map((k) => <option key={k.id} value={k.id} disabled={!!host && k.host !== host}>{k.name} · {k.host}</option>)}
        {keyId && !key && <option value={keyId} disabled>{t("workflow.http.keyDeleted")}</option>}
      </select></label>
      <label>{t("workflow.http.body")}<select className="input" value={mode} onChange={(e) => { setMode(e.target.value); setNotice(""); }}>
        <option value="none">{t("workflow.http.bodyNone")}</option><option value="input">{t("workflow.http.bodyInput")}</option><option value="json">{t("workflow.http.bodyJson")}</option>
      </select></label>
    </div>
    {mode === "json" && <label className="wf-connection-controls">{t("workflow.http.jsonBody")}<textarea className="input" rows={4} maxLength={32000} spellCheck={false} value={json} onChange={(e) => { setJson(e.target.value); setNotice(""); }}/></label>}
    <section className="wf-http-mapping" aria-label={mapping.title}>
      <h4>{mapping.title}</h4>
      {!mappingAvailable ? <p className="wf-http-note">{mapping.unavailable}</p> : !mappedFields.length ? <p className="wf-http-note">{mapping.empty}</p> : <>
        <label>{mapping.source}<select className="input" value={selectedField?.reference??""} onChange={e=>setMapReference(e.target.value)}>
          <option value="">{t("workflow.common.unassigned")}</option>
          {mappedFields.map(f=><option key={f.reference} value={f.reference}>{f.label}{duplicateSource(f.label)?" · "+f.nodeId:""} · {f.path||t("workflow.data.all")} · {typeNames[f.type]??f.type}</option>)}
        </select></label>
        {selectedField&&<><p className="wf-http-note">{mapping.sample}: <code>{selectedField.sample}</code></p><p className="wf-http-note">{mapping.hint}</p></>}
        <div className="wf-connection-controls">
          <label>{mapping.target}<select className="input" value={mapDestination} onChange={e=>setMapDestination(e.target.value==="json"?"json":"query")}>
            <option value="query">{mapping.query}</option><option value="json" disabled={method==="GET"||mode==="input"}>{mapping.json}</option>
          </select></label>
          <label>{mapping.name}<input className="input" value={mapKey} maxLength={120} onChange={e=>setMapKey(e.target.value)}/></label>
          {mapDestination==="json"&&<label className="wf-check"><input type="checkbox" checked={verifyMapped} onChange={e=>setVerifyMapped(e.target.checked)}/> {advanced.verifyMapped}</label>}
          <button type="button" className="btn btn-small" disabled={disabled||!selectedField||!mapKey.trim()||(mapDestination==="json"&&(method==="GET"||mode==="input"))} onClick={insertMapping}>{mapping.add}</button>
        </div>
      </>}
    </section>
    <label className="wf-connection-controls">{t("workflow.http.headers")}<textarea className="input" rows={2} maxLength={4000} spellCheck={false} placeholder="Accept: application/json" value={headers} onChange={(e) => { setHeaders(e.target.value); setNotice(""); }}/></label>
    <div className="wf-connection-controls">
      <label>{t("workflow.http.timeout")}<input className="input" type="number" min={1} max={30} value={timeout} onChange={(e) => setTimeoutS(Math.min(30, Math.max(1, Number(e.target.value) || 15)))}/></label>
      <label>{t("workflow.http.retries")}<input className="input" type="number" min={0} max={5} value={retries} onChange={(e) => setRetries(Math.min(5, Math.max(0, Math.round(Number(e.target.value) || 0))))}/></label>
      <label>{t("workflow.http.delay")}<input className="input" type="number" min={0.1} max={30} step={0.1} value={delay} onChange={(e) => setDelay(Math.min(30, Math.max(0.1, Number(e.target.value) || 1)))}/></label>
    </div>
    <details className="wf-http-mapping" open={paging.enabled||requirements.rows.length>0||paging.invalid||requirements.invalid?true:undefined}>
      <summary>{advanced.title}{paging.enabled?" · "+advanced.pagination:""}{requirements.rows.length?" · "+requirements.rows.length+" "+advanced.required:""}</summary>
      {paging.invalid?<p role="alert">{advanced.invalid} <button type="button" className="btn btn-small" onClick={()=>setPaging({enabled:false,invalid:false,value:defaultPaging})}>{t("workflow.common.remove")}</button></p>:<>
        <label className="wf-check"><input type="checkbox" checked={paging.enabled} disabled={!paging.enabled&&(method!=="GET"||goOn||!!config?.each)} onChange={e=>setPaging(v=>({...v,enabled:e.target.checked}))}/> {advanced.pagination}</label>
        {paging.enabled&&<div className="wf-connection-controls">
          <label>{advanced.cursor}<input className="input" value={paging.value.cursorParam} maxLength={60} onChange={e=>editPaging({cursorParam:e.target.value})}/></label>
          <label>{advanced.next}<input className="input" value={paging.value.nextCursorPath} maxLength={500} onChange={e=>editPaging({nextCursorPath:e.target.value})}/></label>
          <label>{advanced.items}<input className="input" value={paging.value.itemsPath} maxLength={500} onChange={e=>editPaging({itemsPath:e.target.value})}/></label>
          <label>{advanced.pages}<input className="input" type="number" min={1} max={20} value={paging.value.maxPages} onChange={e=>editPaging({maxPages:Number(e.target.value)})}/></label>
        </div>}
        {paging.enabled&&(method!=="GET"||goOn||!!config?.each)&&<p role="alert">{advanced.paginationRule}</p>}
      </>}
      {requirements.invalid?<p role="alert">{advanced.invalid} <button type="button" className="btn btn-small" onClick={()=>setRequirements({rows:[],invalid:false})}>{t("workflow.common.remove")}</button></p>:<>
        <h4>{advanced.required}</h4>
        {requirements.rows.length>0&&(method==="GET"||mode==="none")&&<p role="alert">{advanced.requiredRule}</p>}
        {requirements.rows.map((r,i)=><div key={i} className="wf-connection-controls">
          <label>{advanced.path}<input className="input" value={r.path} maxLength={1000} placeholder="/quantity" onChange={e=>editRequired(i,{path:e.target.value})}/></label>
          <label>{advanced.type}<select className="input" value={r.type??""} onChange={e=>editRequired(i,{type:(e.target.value||undefined) as RequiredField["type"]})}><option value="">{t("workflow.common.unassigned")}</option><option value="string">{t("workflow.type.text")}</option><option value="number">{t("workflow.type.number")}</option><option value="boolean">{t("workflow.type.boolean")}</option><option value="object">{t("workflow.type.object")}</option><option value="array">{t("workflow.type.list")}</option></select></label>
          <label className="wf-check"><input type="checkbox" checked={r.nullable===true} onChange={e=>editRequired(i,{nullable:e.target.checked})}/> {advanced.nullable}</label>
          <button type="button" className="btn btn-small" onClick={()=>setRequirements(v=>({...v,rows:v.rows.filter((_,n)=>n!==i)}))}>{t("workflow.common.remove")}</button>
        </div>)}
        <button type="button" className="btn btn-small" disabled={method==="GET"||mode==="none"||requirements.rows.length>=40} onClick={()=>setRequirements(v=>({...v,rows:[...v.rows,{path:""}]}))}>{advanced.add}</button>
      </>}
    </details>
    <p className="wf-http-note">{t("workflow.http.retryNote")}</p>
    <label className="wf-check"><input type="checkbox" checked={goOn} onChange={(e) => setGoOn(e.target.checked)}/> {t("workflow.http.continueOnFail")}</label>
    <button type="button" className="btn btn-small" onClick={apply}>{t("workflow.http.apply")}</button>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
  </fieldset>;
}
