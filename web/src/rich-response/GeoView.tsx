import {useMemo,useState} from "react";
import {type GeoBlock,type Position} from "./geo-contract";
import {createProjection,clusterPoints,routeLengthKm,compareZones} from "./geo-math";
import {exportGeoJSON,importGeoJSON} from "./geo-io";
export function GeoView({geo}:{geo:GeoBlock}){return <Session key={JSON.stringify(geo)} initial={geo}/>;}
function Session({initial}:{initial:GeoBlock}){
 const [geo,setGeo]=useState(initial),[zoom,setZoom]=useState(1),[panX,setPanX]=useState(0),[panY,setPanY]=useState(0),[filter,setFilter]=useState(""),[density,setDensity]=useState(false),[selected,setSelected]=useState(""),[error,setError]=useState(""),[source,setSource]=useState(""),[attribution,setAttribution]=useState("");
 const project=useMemo(()=>createProjection(geo),[geo]),territories=useMemo(()=>compareZones(geo),[geo]);
 const visible=geo.points.filter(p=>(p.label+" "+p.category).toLowerCase().includes(filter.toLowerCase())),clusters=clusterPoints(visible,project,42/zoom);
 const values=geo.zones.flatMap(z=>z.value===null?[]:[z.value]),lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):0;
 const w=720/zoom,h=420/zoom,x=(720-w)*(panX+1)/2,y=(420-h)*(panY+1)/2;
 const line=(coords:Position[])=>coords.map((p,i)=>(i?"L":"M")+project(p).join(" ")).join(" ");
 function download(){const url=URL.createObjectURL(new Blob([exportGeoJSON(geo)],{type:"application/geo+json"}));const a=document.createElement("a");a.href=url;a.download="map.geojson";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 function load(){try{const next=importGeoJSON(source,"Imported geometry",attribution);setGeo(next);setSelected("");setZoom(1);setPanX(0);setPanY(0);setFilter("");setError("");}catch{setError("Invalid or unsupported GeoJSON or missing attribution");}}
 return <section style={{minWidth:0}}><h3>{geo.title}</h3><p>Local geometry only. No live basemap, routing or traffic service.</p>
 <label>Filter markers <input value={filter} maxLength={200} onChange={e=>setFilter(e.target.value)}/></label>
 <label><input type="checkbox" checked={density} onChange={e=>setDensity(e.target.checked)}/> Marker density</label>
 <svg role="img" aria-label={geo.title} viewBox={`${x} ${y} ${w} ${h}`} style={{width:"100%",maxHeight:500,border:"1px solid #64748b55"}}>
 {geo.zones.map(z=><path key={z.id} d={z.polygons.flatMap(p=>p.map(r=>line(r)+" Z")).join(" ")} fillRule="evenodd" fill={z.value===null?"#9ca3af":`hsl(215 70% ${85-(lo===hi?.5:(z.value-lo)/(hi-lo))*50}%)`} fillOpacity=".85" stroke="#64748b"><title>{z.label}: {z.value??"No data"}</title></path>)}
 {geo.routes.map(r=><path key={r.id} d={line(r.coordinates)} fill="none" stroke="#d97706" strokeWidth={2/zoom} strokeDasharray={r.kind==="straight"?"5 4":undefined}><title>{r.label}: {routeLengthKm(r.coordinates).toFixed(2)} km along coordinates ({r.kind})</title></path>)}
 {clusters.map((c,i)=><g key={i}><circle cx={c.x} cy={c.y} r={(density?Math.min(28,5+Math.sqrt(c.points.length)*6):c.points.length>1?12:5)/zoom} fill="#2563eb" opacity={density?.3:.85} stroke="white" strokeWidth={1/zoom}><title>{c.points.map(p=>p.label).join(", ")}</title></circle>{c.points.length>1&&!density&&<text x={c.x} y={c.y+3/zoom} fontSize={10/zoom} textAnchor="middle" fill="white">{c.points.length}</text>}</g>)}
 {visible.filter(p=>p.id===selected).map(p=>{const [cx,cy]=project(p.position);return <circle key={p.id} cx={cx} cy={cy} r={10/zoom} fill="none" stroke="#dc2626" strokeWidth={2/zoom}/>;})}
 </svg>
 <p>{values.length?("Zone value scale: "+lo+" – "+hi+". Gray = no data."):"No zone values."} {density?"Circles encode clustered marker counts, not a continuous heatmap.":""}</p>
 <label>Zoom <input type="range" min="1" max="8" step=".25" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label><label>Horizontal <input type="range" min="-1" max="1" step=".05" value={panX} onChange={e=>setPanX(Number(e.target.value))}/></label><label>Vertical <input type="range" min="-1" max="1" step=".05" value={panY} onChange={e=>setPanY(Number(e.target.value))}/></label>
 <button type="button" onClick={()=>{setZoom(1);setPanX(0);setPanY(0);}}>Reset view</button><button type="button" onClick={download}>Export GeoJSON</button>
 <label>Marker <select value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Select</option>{visible.map(p=><option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
 <details><summary>Territory comparison (all markers)</summary><div style={{overflowX:"auto"}}><table><thead><tr><th>Zone</th><th>Value</th><th>Markers</th><th>Sum of marker values</th></tr></thead><tbody>{territories.map(t=><tr key={t.id}><td>{t.label}</td><td>{t.value??"—"}</td><td>{t.count}</td><td>{t.sum??"—"}</td></tr>)}</tbody></table></div></details>
 <details><summary>Route lengths</summary>{geo.routes.map(r=><p key={r.id}>{r.label}: {routeLengthKm(r.coordinates).toFixed(2)} km — {r.kind==="straight"?"straight segments":"supplied geometry, not verified routing"}</p>)}</details>
 <details><summary>Import local GeoJSON</summary><label>Attribution <input value={attribution} maxLength={500} onChange={e=>setAttribution(e.target.value)}/></label><label>GeoJSON <textarea value={source} maxLength={2000000} onChange={e=>setSource(e.target.value)}/></label><button type="button" disabled={!source||!attribution.trim()} onClick={load}>Replace local map</button></details>
 <p role="status">{error}</p><small>{geo.attribution}</small></section>;
}
