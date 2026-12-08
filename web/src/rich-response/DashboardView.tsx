import {BIStudioPanel} from "./BIStudioPanel";
import {DashboardIntelligencePanel} from "./DashboardIntelligencePanel";
import {applySourceReplacement} from "./dashboard-intelligence";
import {useMemo,useState,type ReactNode} from "react";
import type {Block} from "./contract";
import type {DashboardBlock,DashboardWidget} from "./dashboard-contract";
import {dashboardSnapshot,emptyFilter,materializeWidget,moveWidget} from "./dashboard-engine";
export function DashboardView({spec,renderBlock}:{spec:DashboardBlock;renderBlock:(block:Block)=>ReactNode}){
 return <Session key={JSON.stringify(spec)} initial={spec} renderBlock={renderBlock}/>;
}
function Session({initial,renderBlock}:{initial:DashboardBlock;renderBlock:(block:Block)=>ReactNode}){
 const [widgets,setWidgets]=useState(initial.widgets),[filter,setFilter]=useState(emptyFilter),[hidden,setHidden]=useState<string[]>([]),[editing,setEditing]=useState(false),[columns,setColumns]=useState<1|2>(2);
 const [sourceState,setSourceState]=useState(()=>({revision:0,dashboard:initial})),[refreshError,setRefreshError]=useState("");
 const spec=useMemo(()=>({...sourceState.dashboard,widgets}),[sourceState.dashboard,widgets]);
 const categories=useMemo(()=>[...new Set(spec.sources.flatMap(s=>s.rows.map(r=>r.category)))].sort(),[spec.sources]);
 const result=useMemo(()=>{try{return {blocks:widgets.map(w=>({id:w.id,block:materializeWidget(spec,w,filter)})),error:""};}catch{return {blocks:[],error:"Invalid filter or data."};}},[widgets,spec,filter]);
 const blocks=new Map(result.blocks.map(b=>[b.id,b.block]));
 function download(){try{const snapshot={...dashboardSnapshot(spec,filter),layout:{hidden,columns}};const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="dashboard.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{}}
 function resize(w:DashboardWidget){setWidgets(old=>old.map(x=>x.id===w.id?{...x,span:x.span===1?2:1}:x));}
 return <section style={{minWidth:0}}><h3>{spec.title}</h3><p>{spec.description}</p>
 <p>Data snapshots only. Shared filters apply to bound widgets, not embedded tools.</p>
 {spec.sources.length>0&&<fieldset><legend>Global filters</legend><label>From <input type="date" value={filter.from} onChange={e=>setFilter(f=>({...f,from:e.target.value}))}/></label><label>To <input type="date" value={filter.to} onChange={e=>setFilter(f=>({...f,to:e.target.value}))}/></label><label>Category <select value={filter.category} onChange={e=>setFilter(f=>({...f,category:e.target.value}))}><option value="">All</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select></label><button type="button" onClick={()=>setFilter(emptyFilter())}>Reset filters</button></fieldset>}
 <div style={{display:"flex",flexWrap:"wrap",gap:6}}><button type="button" aria-pressed={editing} onClick={()=>setEditing(v=>!v)}>{editing?"Finish layout editing":"Customize layout"}</button><button type="button" onClick={()=>setColumns(c=>c===1?2:1)}>{columns===1?"Two columns":"One column"}</button><button type="button" disabled={!!result.error} onClick={download}>Export dashboard JSON</button></div>
 {editing&&<details open><summary>Manage widgets</summary>{widgets.map((w,i)=><div key={w.id} style={{display:"flex",flexWrap:"wrap",gap:5,alignItems:"center"}}><span>{w.title}</span><button type="button" disabled={i===0} onClick={()=>setWidgets(old=>moveWidget(old,w.id,-1))}>Up</button><button type="button" disabled={i===widgets.length-1} onClick={()=>setWidgets(old=>moveWidget(old,w.id,1))}>Down</button><button type="button" onClick={()=>resize(w)}>Width {w.span}</button><label><input type="checkbox" checked={!hidden.includes(w.id)} onChange={e=>setHidden(old=>e.target.checked?old.filter(id=>id!==w.id):[...old,w.id])}/>Visible</label></div>)}<button type="button" onClick={()=>{setWidgets(initial.widgets);setHidden([]);setColumns(2);}}>Reset layout</button></details>}
 {result.error&&<p role="alert">{result.error}</p>}
 <div style={{display:"grid",gridTemplateColumns:columns===1?"minmax(0,1fr)":"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12,minWidth:0}}>{widgets.filter(w=>!hidden.includes(w.id)).map(w=>{const b=blocks.get(w.id),source=w.kind==="embedded"?null:spec.sources.find(s=>s.id===w.sourceId);return <article key={w.id} style={{minWidth:0,gridColumn:columns===2&&w.span===2?"1 / -1":undefined,border:"1px solid #64748b44",borderRadius:10,padding:12}}><h4>{w.title}</h4>{source?<small>{source.label} · as of {source.asOf}</small>:<small>Independent widget</small>}{b?renderBlock(b):<p>Unavailable</p>}</article>;})}</div>
 <DashboardIntelligencePanel spec={spec} filter={filter} revision={sourceState.revision} onReplace={(expected,id,json)=>{try{setSourceState(applySourceReplacement({revision:sourceState.revision,dashboard:spec},expected,id,json));setRefreshError("");}catch{setRefreshError("Source replacement rejected; review the snapshot again.");}}}/><p role="status">{refreshError}</p>
 <BIStudioPanel spec={spec} filter={filter}/>
 <details><summary>Source provenance</summary>{spec.sources.map(s=><p key={s.id}>{s.label}: {s.attribution} · {s.asOf} · {s.rows.length} rows {s.unit&&"· "+s.unit}</p>)}</details>
 </section>;
}
