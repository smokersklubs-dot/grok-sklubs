import {useId,useState} from "react";
import {countExportSecretMatches} from "../../../server/src/rich-export-secrets";
import {numericChange,queryControls,type ControlBlock,type NumericControl,type LocalSort} from "./control-contract";
export function ControlView({spec}:{spec:ControlBlock}){
 return <ControlSession key={JSON.stringify(spec)} spec={spec}/>;
}
function NumericView({spec}:{spec:NumericControl}){
 const id=useId(),[value,setValue]=useState(spec.initial);
 const change=(action:"increment"|"decrement"|"reset")=>setValue(v=>numericChange(spec,v,action));
 return <section style={{display:"grid",gap:6,minWidth:0}}>
  <label htmlFor={id}>{spec.label}</label>
  {spec.type==="slider"&&<input id={id} type="range" min={spec.min} max={spec.max} step={spec.step} value={value} onChange={e=>{const n=e.target.valueAsNumber;if(Number.isSafeInteger(n)&&n>=spec.min&&n<=spec.max&&(n-spec.min)%spec.step===0)setValue(n);}}/>}
  {spec.type!=="slider"&&<div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
   <button id={spec.type==="decrement"?id:undefined} type="button" disabled={value===spec.min} onClick={()=>change("decrement")}>Decrease</button>
   <button id={spec.type==="increment"?id:undefined} type="button" disabled={value===spec.max} onClick={()=>change("increment")}>Increase</button>
  </div>}
  <output aria-live="polite" aria-label={spec.label}>{value}</output>
  <button id={spec.type==="reset"?id:undefined} type="button" onClick={()=>change("reset")}>Reset to {spec.initial}</button>
 </section>;
}
function ListView({spec}:{spec:Extract<ControlBlock,{type:"search"|"filter"|"sort"|"refresh"}>}){
 const [query,setQuery]=useState(""),[category,setCategory]=useState<string|null>(null),[sort,setSort]=useState<LocalSort>("original"),[refreshed,setRefreshed]=useState(false);
 const categories=[...new Set(spec.items.map(i=>i.category))];
 const rows=queryControls(spec.items,query,category,sort);
 return <section style={{display:"grid",gap:6,minWidth:0}}><h4>{spec.label}</h4>
 {(spec.type==="search"||spec.type==="refresh")&&<label>Search <input type="search" maxLength={200} value={query} onChange={e=>{setQuery(e.target.value);setRefreshed(false);}}/></label>}
 {spec.type==="filter"&&<label>Category <select value={category===null?"":String(categories.indexOf(category)+1)} onChange={e=>setCategory(e.target.value===""?null:categories[Number(e.target.value)-1]??null)}><option value="">All</option>{categories.map((c,i)=><option key={c} value={i+1}>{c}</option>)}</select></label>}
 {spec.type==="sort"&&<label>Sort <select value={sort} onChange={e=>setSort(e.target.value as LocalSort)}><option value="original">Original</option><option value="label-asc">Label A–Z</option><option value="value-asc">Value ascending</option><option value="value-desc">Value descending</option></select></label>}
 {spec.type==="refresh"&&<><button type="button" onClick={()=>{setQuery("");setCategory(null);setSort("original");setRefreshed(true);}}>Reload local snapshot</button>{refreshed&&<p role="status">Original data restored. No network request.</p>}</>}
 <p role="status">{rows.length} / {spec.items.length} items</p><div style={{maxHeight:320,overflow:"auto"}}><table><thead><tr><th>Label</th><th>Category</th><th>Value</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.label}</td><td>{r.category}</td><td>{r.value}</td></tr>)}</tbody></table></div></section>;
}
function ControlSession({spec}:{spec:ControlBlock}){
 const [active,setActive]=useState(false),[toggled,setToggled]=useState(spec.type==="toggle"?spec.initial:false),[visible,setVisible]=useState(spec.type==="collapse"),[review,setReview]=useState(false),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 if(spec.type==="slider"||spec.type==="reset"||spec.type==="increment"||spec.type==="decrement")return <NumericView spec={spec}/>;
 if(spec.type==="search"||spec.type==="filter"||spec.type==="sort"||spec.type==="refresh")return <ListView spec={spec}/>;
 if(spec.type==="toggle")return <label><input type="checkbox" role="switch" checked={toggled} onChange={e=>setToggled(e.target.checked)}/>{spec.label}: {toggled?"On":"Off"}</label>;
 if(spec.type==="button")return <section><button type="button" aria-expanded={active} onClick={()=>setActive(v=>!v)}>{spec.label}</button>{active&&<p role="status" style={{whiteSpace:"pre-wrap"}}>{spec.text}</p>}</section>;
 if(spec.type==="expand"||spec.type==="collapse")return <section><button type="button" aria-expanded={visible} onClick={()=>setVisible(v=>!v)}>{spec.label} — {visible?"Collapse":"Expand"}</button>{visible&&<p style={{whiteSpace:"pre-wrap"}}>{spec.text}</p>}</section>;
 if(spec.type==="submit")return <section><button type="button" onClick={()=>{setReview(true);setStatus("");}}>{spec.label}</button>{review&&<div><p>{spec.confirmation}</p><p>Confirm local acknowledgement only; nothing is sent.</p><button type="button" onClick={()=>{setReview(false);setStatus("Acknowledged locally. No submission sent.");}}>Confirm locally</button> <button type="button" onClick={()=>setReview(false)}>Cancel</button></div>}<p role="status">{status}</p></section>;
 if(spec.type==="copy"||spec.type==="download"){
  const text=spec.text,kind=spec.type;
  async function perform(){
   if(busy)return;setBusy(true);setStatus("");
   try{
    if(countExportSecretMatches(text))throw new Error("Potential secret detected. Remove sensitive content first.");
    if(kind==="copy"){if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable.");await navigator.clipboard.writeText(text);setStatus("Copied.");}
    else{const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="sklubot-content.txt";document.body.appendChild(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}setStatus("Download requested.");}
    setReview(false);
   }catch(e){setStatus(e instanceof Error?e.message:"Action failed.");}finally{setBusy(false);}
  }
  return <section><button type="button" onClick={()=>{setReview(true);setStatus("");}}>{spec.label}</button>{review&&<div><p>Review supplied text before {kind==="copy"?"copying":"downloading"}. It may contain private information.</p><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:240,overflow:"auto"}}>{text}</pre><button type="button" disabled={busy} onClick={()=>void perform()}>{kind==="copy"?"Copy text":"Download TXT"}</button> <button type="button" disabled={busy} onClick={()=>setReview(false)}>Cancel</button></div>}<p role="status">{status}</p></section>;
 }
 return null;
}
