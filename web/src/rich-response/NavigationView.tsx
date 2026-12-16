import {useId,useState,useRef,type ReactNode} from "react";
import type {Block} from "./contract";
import {moveNavigation,searchNavigation,type NavigationBlock,type LocalNavigation} from "./navigation-contract";
export function NavigationView({spec,render}:{spec:NavigationBlock;render:(b:Block)=>ReactNode}){
 return spec.type==="link"?<ReviewedLink key={JSON.stringify(spec)} label={spec.label} url={spec.url}/>:<NavigationSession key={JSON.stringify(spec)} spec={spec} render={render}/>;
}
function ReviewedLink({label,url}:{label:string;url:string}){
 const [review,setReview]=useState(false);
 return <section><button type="button" onClick={()=>setReview(v=>!v)} aria-expanded={review}>{label}</button>{review&&<div><p>External destination, supplied by the response; not verified.</p><p style={{overflowWrap:"anywhere"}}>{url}</p><a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">Open external site</a> <button type="button" onClick={()=>setReview(false)}>Cancel</button></div>}</section>;
}
function NavigationSession({spec,render}:{spec:LocalNavigation;render:(b:Block)=>ReactNode}){
 const uid=useId(),[active,setActive]=useState(spec.initialId),[query,setQuery]=useState(""),[open,setOpen]=useState(false);
 const sections=useRef(new Map<string,HTMLElement>());
 const index=spec.items.findIndex(i=>i.id===active);
 function choose(id:string){if(!spec.items.some(i=>i.id===id))return;setActive(id);setOpen(false);if(spec.type==="anchor"){const el=sections.current.get(id);el?.scrollIntoView({block:"start"});el?.focus({preventScroll:true});}}
 const choices=spec.type==="breadcrumb"?spec.items.slice(0,index+1):spec.type==="command-menu"?searchNavigation(spec,query):spec.items;
 const buttons=choices.map((item,i)=><button type="button" key={item.id} aria-current={active===item.id?"page":undefined} aria-controls={uid+"-"+item.id} onClick={()=>choose(item.id)}>{spec.type==="stepper"?(i+1)+". ":""}{item.label}</button>);
 let controls:ReactNode;
 if(spec.type==="pagination")controls=<nav aria-label={spec.title} style={{display:"flex",gap:6,flexWrap:"wrap"}}><button type="button" disabled={index===0} onClick={()=>choose(moveNavigation(spec,active,-1))}>Previous</button><label>Page <select value={active} onChange={e=>choose(e.target.value)}>{spec.items.map((i,n)=><option key={i.id} value={i.id}>{n+1}. {i.label}</option>)}</select></label><span>{index+1}/{spec.items.length}</span><button type="button" disabled={index===spec.items.length-1} onClick={()=>choose(moveNavigation(spec,active,1))}>Next</button></nav>;
 else if(spec.type==="menu"||spec.type==="command-menu")controls=<div><button type="button" aria-expanded={open} aria-controls={uid+"-choices"} onClick={()=>setOpen(v=>!v)}>{spec.type==="command-menu"?"Find a view":"Menu"}: {spec.items[index].label}</button>{open&&<div id={uid+"-choices"}>{spec.type==="command-menu"&&<label>Search views <input maxLength={200} value={query} onChange={e=>setQuery(e.target.value)}/></label>}<nav aria-label={spec.title} style={{display:"flex",flexWrap:"wrap",gap:6}}>{buttons}</nav>{!choices.length&&<p>No matching view</p>}</div>}</div>;
 else controls=<nav aria-label={spec.title} style={{display:"flex",flexDirection:spec.type==="sidebar"?"column":"row",flexWrap:"wrap",gap:6}}>{buttons}{spec.type==="breadcrumb"&&index<spec.items.length-1&&<button type="button" onClick={()=>choose(moveNavigation(spec,active,1))}>Next level</button>}</nav>;
 return <section style={{minWidth:0,display:"grid",gap:8}}><h3>{spec.title}</h3>{controls}<p role="status">{spec.items[index].label} · {index+1}/{spec.items.length}</p>
 <div style={{minWidth:0}}>{spec.items.map(item=><section key={item.id} id={uid+"-"+item.id} aria-label={item.label} tabIndex={spec.type==="anchor"?-1:undefined} ref={el=>{if(el)sections.current.set(item.id,el);else sections.current.delete(item.id);}} hidden={spec.type!=="anchor"&&item.id!==active}>
 {spec.type==="anchor"&&<h4>{item.label}</h4>}{item.children.map((b,i)=><div key={i}>{render(b)}</div>)}</section>)}</div>
 <small>Local navigation only; no system commands, external API calls or application routing.</small></section>;
}
