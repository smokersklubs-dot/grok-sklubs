import {useState} from "react";
import {joinRegions,type Region,type RegionValue} from "./choropleth";
export function ChoroplethView({regions,values,title,attribution}:{regions:Region[];values:RegionValue[];title:string;attribution:string}){
 const [selected,setSelected]=useState<string|null>(null);
 let joined;
 try{joined=joinRegions(regions,values);}catch{return <p>Invalid region data</p>;}
 if(!attribution.trim())return <p>Missing geographic attribution</p>;
 return <figure style={{margin:0}}><figcaption>{title}</figcaption>
 <svg role="img" aria-label={title} viewBox="0 0 1000 1000" style={{width:"100%",maxHeight:420}}>
 {joined.regions.map(r=><path key={r.id} d={r.rings.map(ring=>ring.map(([x,y],i)=>(i?"L":"M")+x+" "+y).join(" ")+" Z").join(" ")} fillRule="evenodd" fill={r.intensity===null?"#9ca3af":`hsl(215 70% ${85-r.intensity*50}%)`} stroke="currentColor" strokeWidth={selected===r.id?5:1}><title>{r.label}: {r.value??"No data"}</title></path>)}
 </svg><div style={{display:"flex",gap:8,alignItems:"center"}}><span>{joined.min}</span><span style={{height:12,width:100,background:"linear-gradient(90deg,hsl(215 70% 85%),hsl(215 70% 35%))"}}/><span>{joined.max}</span><span>Gray: no data</span></div>
 <label>Region <select value={selected??""} onChange={e=>setSelected(e.target.value||null)}><option value="">All</option>{joined.regions.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>
 <table><thead><tr><th scope="col">Region</th><th scope="col">Value</th></tr></thead><tbody>{joined.regions.filter(r=>!selected||r.id===selected).map(r=><tr key={r.id}><td>{r.label}</td><td>{r.value??"No data"}</td></tr>)}</tbody></table><small>{attribution}</small></figure>;
}
