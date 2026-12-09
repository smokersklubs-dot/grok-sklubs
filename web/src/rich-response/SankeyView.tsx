import {useState} from "react";
import type {AdvancedBlock} from "./advanced-chart";
import {layoutSankey,normalizeViewport} from "./professional-math";
import {toCsv} from "./advanced-math";
export function SankeyView({chart}:{chart:Extract<AdvancedBlock,{type:"sankey"}>}){
 const [zoom,setZoom]=useState(1),[pan,setPan]=useState(0),[filter,setFilter]=useState("");
 const edges=chart.edges.filter(e=>(e.from+" "+e.to).toLowerCase().includes(filter.toLowerCase()));
 const {nodes,links}=layoutSankey(chart.data.map(d=>d.label),edges);
 const v=normalizeViewport(zoom,pan,0),w=340/v.zoom,h=220/v.zoom;
 const exportData=()=>{const url=URL.createObjectURL(new Blob([toCsv([["Source","Target","Weight"],...edges.map(e=>[e.from,e.to,e.weight])])],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="sankey.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <figure style={{margin:0,minWidth:0}}>
 <figcaption>{chart.title}</figcaption>
 <label>Filter <input value={filter} onChange={e=>setFilter(e.target.value)}/></label>
 <svg role="img" aria-label={chart.title} viewBox={`${(340-w)*(v.x+1)/2} ${(220-h)/2} ${w} ${h}`} style={{width:"100%",maxHeight:400}}>
 {links.map((e,i)=><path key={i} d={e.path} stroke="#2563eb" strokeOpacity=".35" strokeWidth={e.w} fill="none"><title>{e.from} → {e.to}: {e.weight}</title></path>)}
 {nodes.map(n=><g key={n.id}><rect x={n.x} y={n.y} width={n.w} height={n.h} fill="currentColor"><title>{n.id}</title></rect></g>)}
 </svg><p>Flow width represents weight.</p>
 <label>Zoom <input type="range" min="1" max="8" step=".25" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>
 <label>Pan <input type="range" min="-1" max="1" step=".05" value={pan} onChange={e=>setPan(Number(e.target.value))}/></label>
 <button type="button" onClick={()=>{setZoom(1);setPan(0);setFilter("");}}>Reset</button>
 <button type="button" onClick={exportData}>CSV</button>
 <details><summary>Data</summary><table><thead><tr><th>Source</th><th>Target</th><th>Weight</th></tr></thead><tbody>{edges.map((e,i)=><tr key={i}><td>{e.from}</td><td>{e.to}</td><td>{e.weight}</td></tr>)}</tbody></table></details></figure>;
}
