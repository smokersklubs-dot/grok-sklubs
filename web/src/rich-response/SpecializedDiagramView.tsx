import {useId,useState} from "react";
import {parseSequence,parseDatabase} from "./diagram-specialized";
export function SequenceView({payload}:{payload:unknown}){
 const marker=useId().replace(/[^a-zA-Z0-9_-]/g,"_")+"sequence";
 let s;try{s=parseSequence(payload);}catch{return <p>Invalid sequence diagram</p>;}
 const width=s.participants.length*180+40,height=100+s.messages.length*48,positions=new Map(s.participants.map((p,i)=>[p.id,110+i*180]));
 return <section><h3>{s.title}</h3><div style={{overflow:"auto",maxHeight:600}}><svg role="img" aria-label={s.title} width={width} height={height} viewBox={`0 0 ${width} ${height}`}><defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0L8 4L0 8Z" fill="#64748b"/></marker></defs>
 {s.participants.map(p=>{const x=positions.get(p.id)!;return <g key={p.id}><rect x={x-76} y="12" width="152" height="38" rx="6" fill="#eaf2ff" stroke="#64748b"/><text x={x} y="36" textAnchor="middle" fill="#172033" fontSize="12">{p.label.slice(0,20)}</text><line x1={x} x2={x} y1="50" y2={height-15} stroke="#64748b" strokeDasharray="5 5"/></g>;})}
 {s.messages.map((m,i)=>{const a=positions.get(m.from)!,b=positions.get(m.to)!,y=85+i*48;return <g key={i}><title>{m.label} ({m.kind})</title><line x1={a} x2={b} y1={y} y2={y} stroke="#64748b" strokeDasharray={m.kind==="return"?"5 4":undefined} markerEnd={`url(#${marker})`}/><text x={(a+b)/2} y={y-8} fill="currentColor" textAnchor="middle" fontSize="11">{i+1}. {m.label.slice(0,40)}{m.kind==="async"?" [async]":""}</text></g>;})}</svg></div>
 <ol>{s.messages.map((m,i)=><li key={i}>{s.participants.find(p=>p.id===m.from)?.label} → {s.participants.find(p=>p.id===m.to)?.label}: {m.label} ({m.kind})</li>)}</ol></section>;
}
export function DatabaseView({payload}:{payload:unknown}){
 const [selected,setSelected]=useState("");
 let s;try{s=parseDatabase(payload);}catch{return <p>Invalid database diagram</p>;}
 const slots=3,cellW=260,cellH=Math.max(...s.entities.map(e=>e.attributes.length))*23+90,width=slots*cellW+20,height=Math.ceil(s.entities.length/slots)*cellH+20;
 const pos=new Map(s.entities.map((e,i)=>[e.id,{x:20+i%slots*cellW,y:20+Math.floor(i/slots)*cellH}]));
 const attributePoint=(entity:string,attribute:string)=>{const p=pos.get(entity)!,e=s.entities.find(e=>e.id===entity)!;return {x:p.x+115,y:p.y+49+e.attributes.findIndex(a=>a.id===attribute)*23};};
 return <section><h3>{s.title}</h3><label>Highlight entity <select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">All</option>{s.entities.map(e=><option key={e.id} value={e.id}>{e.label}</option>)}</select></label><div style={{overflow:"auto",maxHeight:600}}><svg role="img" aria-label={s.title} width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
 {s.relations.map((r,i)=>{const a=attributePoint(r.fromEntity,r.fromAttribute),b=attributePoint(r.toEntity,r.toAttribute),visible=!selected||selected===r.fromEntity||selected===r.toEntity;return <g key={i} opacity={visible?1:.15}><line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#528ad1" strokeWidth="2"/><text x={(a.x+b.x)/2} y={(a.y+b.y)/2-5} fill="currentColor" fontSize="11">{r.cardinality}</text></g>;})}
 {s.entities.map(e=>{const p=pos.get(e.id)!;return <g key={e.id} opacity={!selected||selected===e.id?1:.65}><rect x={p.x} y={p.y} width="230" height={40+23*e.attributes.length} rx="6" fill="#eaf2ff" stroke="#64748b"/><text x={p.x+12} y={p.y+23} fontWeight="bold" fill="#172033">{e.label.slice(0,26)}</text>{e.attributes.map((a,i)=><g key={a.id}><line x1={p.x} x2={p.x+230} y1={p.y+36+i*23} y2={p.y+36+i*23} stroke="#64748b" opacity=".3"/><text x={p.x+8} y={p.y+51+i*23} fill="#172033" fontSize="11">{a.key==="primary"?"PK ":a.key==="foreign"?"FK ":""}{a.label.slice(0,17)} : {a.dataType.slice(0,15)}</text><title>{a.label}: {a.dataType} ({a.key})</title></g>)}</g>;})}</svg></div>
 <details><summary>Relations</summary><ul>{s.relations.map((r,i)=><li key={i}>{r.fromEntity}.{r.fromAttribute} → {r.toEntity}.{r.toAttribute} ({r.cardinality})</li>)}</ul></details></section>;
}
