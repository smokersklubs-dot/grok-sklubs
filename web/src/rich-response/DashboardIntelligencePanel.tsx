import {useState,useMemo} from "react";
import type {DashboardBlock,Aggregate} from "./dashboard-contract";
import type {DashboardFilter} from "./dashboard-engine";
import {sourceDiagnostics,comparePeriods,prepareSourceReplacement} from "./dashboard-intelligence";
export function DashboardIntelligencePanel({spec,filter,revision,onReplace}:{spec:DashboardBlock;filter:DashboardFilter;revision:number;onReplace:(expected:number,id:string,json:string)=>void}){
 const [id,setId]=useState(spec.sources[0]?.id??""),[reference,setReference]=useState(spec.sources[0]?.asOf??""),[operation,setOperation]=useState<Aggregate>("sum"),[json,setJson]=useState(""),[preview,setPreview]=useState<ReturnType<typeof prepareSourceReplacement>|null>(null),[error,setError]=useState("");
 const source=spec.sources.find(s=>s.id===id);
 const diagnostics=useMemo(()=>{try{return spec.sources.map(s=>({label:s.label,...sourceDiagnostics(s,filter,reference)}));}catch{return null;}},[spec,filter,reference]);
 const period=useMemo(()=>{try{return source?comparePeriods(source,filter,operation):null;}catch{return null;}},[source,filter,operation]);
 const fmt=(n:number|null)=>n===null?"Unavailable":n.toLocaleString(undefined,{maximumFractionDigits:2});
 function prepare(){try{setPreview(prepareSourceReplacement({revision,dashboard:spec},revision,id,json));setError("");}catch{setPreview(null);setError("Invalid source snapshot, unit, date or revision.");}}
 if(!spec.sources.length)return null;
 return <details><summary>Data intelligence and refresh</summary><p>Diagnostics are computed locally from supplied snapshots, not independently verified. No external connector is called.</p>
 <label>Reference date <input type="date" value={reference} onChange={e=>setReference(e.target.value)}/></label>
 {diagnostics?<div style={{overflowX:"auto"}}><table><thead><tr><th>Source</th><th>Age (days)</th><th>Measured / rows</th><th>Coverage</th><th>Flags</th></tr></thead><tbody>{diagnostics.map(d=><tr key={d.sourceId}><th>{d.label}</th><td>{d.ageDays}</td><td>{d.measured}/{d.rows}</td><td>{fmt(d.coverage)}{d.coverage!==null?"%":""}</td><td>{d.flags.join(", ")||"None"}</td></tr>)}</tbody></table></div>:<p>Check dates and filters.</p>}
 <label>Source <select value={id} onChange={e=>{setId(e.target.value);setPreview(null);setJson("");}}>{spec.sources.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
 <label>Measure <select value={operation} onChange={e=>setOperation(e.target.value as Aggregate)}>{["sum","mean","count"].map(x=><option key={x}>{x}</option>)}</select></label>
 {period?<section><h4>Equal-length previous period</h4><p>{period.previous.from} – {period.previous.to}</p><dl><dt>Current</dt><dd>{fmt(period.current)}</dd><dt>Previous</dt><dd>{fmt(period.prior)}</dd><dt>Change</dt><dd>{fmt(period.delta)}</dd><dt>Relative change (positive baseline only)</dt><dd>{fmt(period.percent)}{period.percent!==null?"%":""}</dd><dt>Measured coverage (current / prior)</dt><dd>{fmt(period.currentCoverage.coverage)} / {fmt(period.previousCoverage.coverage)}</dd></dl></section>:<p>Choose explicit start and end dates in the global filters to compare periods.</p>}
 <fieldset><legend>Replace local source snapshot</legend><p>Paste a complete source JSON object. The source identifier and unit must match; a snapshot cannot be older than the current one. Review provenance and changes before applying.</p>
 <button type="button" disabled={!source} onClick={()=>{setJson(JSON.stringify(source,null,2));setPreview(null);}}>Copy current source into editor</button>
 <textarea aria-label="Source JSON" maxLength={2000000} value={json} onChange={e=>{setJson(e.target.value);setPreview(null);}}/><button type="button" disabled={!id||!json} onClick={prepare}>Preview source replacement</button>
 {preview&&<section><p>{preview.oldRows} → {preview.newRows} rows; {preview.oldAsOf} → {preview.newAsOf}</p><button type="button" disabled={preview.expected!==revision} onClick={()=>{onReplace(preview.expected,id,json);setPreview(null);}}>Apply locally</button><button type="button" onClick={()=>setPreview(null)}>Cancel</button></section>}</fieldset><p role="status">{error}</p></details>;
}
