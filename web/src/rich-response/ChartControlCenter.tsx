import {useState,useRef} from "react";
import {chartColors,defaultPreferences,normalizePreferences,parseComparison,selectRows,viewportBox,type ChartPreferences,type ComparisonChart} from "./chart-controls";
import {toCsv} from "./advanced-math";
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export function ChartControlCenter({payload,initialPreferences,onPreferences}:{payload:unknown;initialPreferences?:unknown;onPreferences?:(p:ChartPreferences)=>void}){
 let chart:ComparisonChart;
 try{chart=parseComparison(payload);}catch{return <p>Invalid chart data</p>;}
 return <ComparisonView key={JSON.stringify(chart)} chart={chart} initialPreferences={initialPreferences} onPreferences={onPreferences}/>;
}
function ComparisonView({chart,initialPreferences,onPreferences}:{chart:ComparisonChart;initialPreferences?:unknown;onPreferences?:(p:ChartPreferences)=>void}){
 const ids=chart.series.map(s=>s.id);
 const [p,setP]=useState(()=>normalizePreferences(initialPreferences,ids));
 const [notice,setNotice]=useState("");
 const container=useRef<HTMLElement>(null),svg=useRef<SVGSVGElement>(null);
 function change(patch:Partial<ChartPreferences>){const next=normalizePreferences({...p,...patch},ids);setP(next);onPreferences?.(next);}
 const {indices,series}=selectRows(chart,p),W=480,H=260,L=48,R=16,T=18,B=34;
 const values=series.flatMap(s=>indices.map(i=>s.values[i])),lo=Math.min(0,...values),hi=Math.max(0,...values);
 const y=(v:number)=>T+(hi-v)/(hi-lo||1)*(H-T-B);
 const step=(W-L-R)/Math.max(1,indices.length),x=(j:number)=>L+(j+.5)*step;
 const color=(id:string)=>p.colors[id]??chartColors[ids.indexOf(id)%chartColors.length];
 function csv(){download(new Blob([toCsv([["Label",...series.map(s=>s.label+(chart.unit?" ("+chart.unit+")":""))],...indices.map(i=>[chart.labels[i],...series.map(s=>s.values[i])])])],{type:"text/csv;charset=utf-8"}),"chart.csv");}
 function svgExport(){if(!svg.current)return;const node=svg.current.cloneNode(true) as SVGSVGElement;node.setAttribute("xmlns","http://www.w3.org/2000/svg");node.setAttribute("width",String(W));node.setAttribute("height",String(H));download(new Blob([new XMLSerializer().serializeToString(node)],{type:"image/svg+xml"}),"chart.svg");}
 async function full(){try{if(document.fullscreenElement===container.current)await document.exitFullscreen();else if(container.current?.requestFullscreen)await container.current.requestFullscreen();else setNotice("Fullscreen unavailable");}catch{setNotice("Fullscreen unavailable");}}
 return <section ref={container} style={{padding:8,minWidth:0,overflow:"auto",background:"var(--chart-background, Canvas)",color:"CanvasText"}}>
 <h3>{chart.title}</h3>
 <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
 <button type="button" onClick={full}>Fullscreen</button><button type="button" onClick={()=>change(defaultPreferences())}>Reset</button><button type="button" onClick={csv}>CSV</button><button type="button" onClick={svgExport}>SVG</button>
 <button type="button" onClick={()=>download(new Blob([JSON.stringify({chart,preferences:p},null,2)],{type:"application/json"}),"chart.json")}>JSON</button>
 </div><p role="status">{notice}</p>
 <label>Filter <input value={p.filter} onChange={e=>change({filter:e.target.value})}/></label>
 <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
 {chart.series.map(s=><div key={s.id}><label><input type="checkbox" checked={!p.hidden.includes(s.id)} onChange={e=>change({hidden:e.target.checked?p.hidden.filter(id=>id!==s.id):[...p.hidden,s.id]})}/>{s.label}</label><input type="color" aria-label={"Color: "+s.label} value={color(s.id)} onChange={e=>change({colors:{...p.colors,[s.id]:e.target.value}})}/></div>)}
 </div>
 <svg ref={svg} role="img" aria-label={chart.title} viewBox={viewportBox(p,W,H)} style={{width:"100%",maxHeight:520}}>
 <path d={`M${L} ${T} V${H-B} H${W-R} M${L} ${y(0)} H${W-R}`} fill="none" stroke="currentColor" opacity=".4"/>
 <text x="2" y={T+8} fontSize="10" fill="currentColor">{hi.toPrecision(3)}</text><text x="2" y={H-B} fontSize="10" fill="currentColor">{lo.toPrecision(3)}</text>
 {indices.filter((_,j)=>j%Math.max(1,Math.ceil(indices.length/6))===0).map(i=>{const j=indices.indexOf(i);return <text key={i} x={x(j)} y={H-10} textAnchor="middle" fontSize="9" fill="currentColor">{chart.labels[i].slice(0,12)}</text>})}
 {series.map((s,k)=>chart.kind==="line"?<g key={s.id}><polyline points={indices.map((i,j)=>x(j)+","+y(s.values[i])).join(" ")} fill="none" stroke={color(s.id)} strokeWidth="2"/>{indices.map((i,j)=><circle key={i} cx={x(j)} cy={y(s.values[i])} r="3" fill={color(s.id)}><title>{s.label}: {chart.labels[i]} — {s.values[i]} {chart.unit}</title></circle>)}</g>:<g key={s.id}>{indices.map((i,j)=>{const bw=step*.8/series.length;return <rect key={i} x={x(j)-step*.4+k*bw} y={Math.min(y(0),y(s.values[i]))} width={bw} height={Math.abs(y(0)-y(s.values[i]))} fill={color(s.id)}><title>{s.label}: {s.values[i]} {chart.unit}</title></rect>})}</g>)}
 </svg>
 {(!indices.length||!series.length)&&<p>No visible data</p>}
 <label>Zoom <input type="range" min="1" max="8" step=".25" value={p.zoom} onChange={e=>change({zoom:Number(e.target.value)})}/></label>
 <label>Horizontal <input type="range" min="-1" max="1" step=".05" value={p.panX} onChange={e=>change({panX:Number(e.target.value)})}/></label>
 <label>Vertical <input type="range" min="-1" max="1" step=".05" value={p.panY} onChange={e=>change({panY:Number(e.target.value)})}/></label>
 <details><summary>Data {chart.unit}</summary><div style={{overflowX:"auto"}}><table><thead><tr><th scope="col">Label</th>{series.map(s=><th key={s.id} scope="col">{s.label}</th>)}</tr></thead><tbody>{indices.map(i=><tr key={i}><td>{chart.labels[i]}</td>{series.map(s=><td key={s.id}>{s.values[i]}</td>)}</tr>)}</tbody></table></div></details>
 </section>;
}
