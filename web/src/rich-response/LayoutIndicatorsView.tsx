import {useId,useState,type ReactNode} from "react";
import type {Block} from "./contract";
import type {LayoutBlock,IndicatorBlock} from "./layout-indicators";
export function LayoutView({spec,render}:{spec:LayoutBlock;render:(b:Block)=>ReactNode}){
 const [active,setActive]=useState(0),uid=useId();
 const children=(items:Block[])=>items.map((b,i)=><div key={i} style={{minWidth:0}}>{render(b)}</div>);
 if(spec.type==="divider")return <div>{spec.label&&<small>{spec.label}</small>}<hr/></div>;
 if(spec.type==="spacer")return <div aria-hidden="true" style={{height:spec.size}}/>;
 if(spec.type==="accordion")return <div>{spec.items.map((item,i)=><details key={i}><summary>{item.label}</summary>{children(item.children)}</details>)}</div>;
 if(spec.type==="tabs")return <div><div role="tablist" aria-label="Views" style={{display:"flex",flexWrap:"wrap",gap:6}}>{spec.items.map((item,i)=><button type="button" key={i} id={uid+"-tab-"+i} role="tab" aria-selected={active===i} aria-controls={uid+"-panel-"+i} onClick={()=>setActive(i)}>{item.label}</button>)}</div>{spec.items.map((item,i)=><div key={i} role="tabpanel" hidden={active!==i} id={uid+"-panel-"+i} aria-labelledby={uid+"-tab-"+i}>{children(item.children)}</div>)}</div>;
 const style=spec.type==="row"?{display:"flex",flexWrap:"wrap" as const,gap:12}:spec.type==="grid"||spec.type==="split"?{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,240px),1fr))",gap:12}:spec.type==="stack"?{display:"flex",flexDirection:"column" as const,gap:4}:{display:"flex",flexDirection:"column" as const,gap:12};
 return <section style={{minWidth:0,...(spec.type==="card"?{border:"1px solid #8794aa66",borderRadius:10,padding:12}:{})}}>{spec.title&&<h3>{spec.title}</h3>}<div style={style}>{children(spec.children)}</div></section>;
}
const tones={neutral:"#64748b",success:"#16834b",warning:"#a16207",danger:"#b91c1c"};
export function IndicatorView({spec}:{spec:IndicatorBlock}){
 if(spec.type==="stat-card")return <div style={{border:"1px solid #8794aa66",borderRadius:10,padding:12}}><small>{spec.label}</small><div style={{fontSize:24,fontWeight:700}}>{spec.value}</div><small>{spec.detail}</small></div>;
 if(spec.type==="trend"){const min=Math.min(...spec.values),max=Math.max(...spec.values),span=max-min||1;return <figure style={{margin:0}}><figcaption>{spec.label}</figcaption><svg viewBox="0 0 200 60" width="100%" role="img" aria-label={spec.label+": "+spec.values.join(", ")}><polyline fill="none" stroke="currentColor" strokeWidth="2" points={spec.values.map((v,i)=>[5+i*190/(spec.values.length-1),55-50*(v-min)/span].join(",")).join(" ")}/></svg><small>{spec.values[0]} → {spec.values.at(-1)}</small></figure>;}
 if(spec.type==="delta")return <div>{spec.label}: <strong>{spec.value>0?"+":""}{spec.value} {spec.unit}</strong></div>;
 if("tone" in spec)return <div style={{borderLeft:"3px solid "+tones[spec.tone],padding:"4px 8px",...(spec.type==="badge"?{display:"inline-block",borderRadius:8}:{})}}><small>{spec.tone}</small> {spec.label}</div>;
 if(spec.type==="progress")return <label>{spec.label} — {spec.value}/{spec.max}<progress style={{display:"block",width:"100%"}} value={spec.value} max={spec.max}/></label>;
 if(spec.type==="rating"||spec.type==="score")return <div>{spec.label}: <strong>{spec.value}/{spec.max}</strong><meter style={{display:"block",width:"100%"}} min={0} max={spec.max} value={spec.value}/></div>;
 return <div>{spec.label}: <strong>{spec.value}</strong> / {spec.max}</div>;
}
