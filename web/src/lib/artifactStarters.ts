/** Ordinary editable source shipped with the portable project. No server URLs or credentials. */
export const controls = `
function DataActions({items, replace, valid}) {
 const api = (window as any).sklubot;
 const [scope,setScope] = useState("personal");
 const [revision,setRevision] = useState(0);
 const [busy,wait] = useState(false);
 const [status,notify] = useState("");
 if(!api) return <small>Session only. Open the saved preview in SKLUBOT to load or save.</small>;
 async function submit(load:boolean){
  if(busy)return;
  wait(true);notify("Review the request above the preview.");
  try {
   const data=await (load ? api.load(scope) : api.save(items,revision,scope));
   if(load){
    const value=data.value??[];
    if(!Array.isArray(value)||!valid(value))throw new Error("format");
    replace(value);
   }
   setRevision(data.revision);
   notify((load?"Loaded":"Saved")+" · "+scope+" · "+data.revision);
  }catch(e){
   notify(e.message==="conflict"?"Data changed. Reload before saving.":e.message==="format"?"Unexpected format. No change made.":"Request declined or unavailable.");
  }finally{wait(false)}
 }
 return <fieldset disabled={busy}><legend>Storage</legend>
  <select aria-label="Storage" value={scope} onChange={e=>{setScope(e.target.value);setRevision(0);notify("Scope changed. Load to replace the current items.")}}>
   <option value="personal">Personal</option><option value="shared">Shared with invited members</option>
  </select>
  <button type="button" onClick={()=>submit(true)}>Load &amp; replace</button>
  <button type="button" onClick={()=>submit(false)}>Save</button>
  <p role="status">{status}</p>
 </fieldset>;
}`;

export const whiteboard = `import {useState,useRef} from "react";
import "./style.css";
export default function App(){
 const [lines,draw]=useState<string[]>([]),pointer=useRef<number|null>(null);
 const point=e=>{
  const r=e.currentTarget.getBoundingClientRect();
  const x=Math.round(640*(e.clientX-r.left)/r.width),y=Math.round(360*(e.clientY-r.top)/r.height);
  return Math.min(640,Math.max(0,x))+","+Math.min(360,Math.max(0,y));
 };
 return <main><h1>Whiteboard</h1>
 <svg role="img" aria-label="Draw here" viewBox="0 0 640 360" style={{width:"100%",background:"white",touchAction:"none"}}
  onPointerDown={e=>{if(pointer.current!==null||lines.length>=200)return;pointer.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);draw([...lines,point(e)])}}
  onPointerMove={e=>{if(e.pointerId!==pointer.current)return;const p=point(e);draw(old=>old.length&&old[old.length-1].length<5000?[...old.slice(0,-1),old[old.length-1]+" "+p]:old)}}
  onLostPointerCapture={()=>{pointer.current=null}}>
  {lines.map((l,i)=><polyline key={i} points={l} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
 </svg>
 <button onClick={()=>draw(lines.slice(0,-1))}>Undo</button><button onClick={()=>draw([])}>Clear</button>
 <DataActions items={lines} replace={draw} valid={a=>a.length<=200&&a.every(l=>typeof l==="string"&&l.length<=5010&&/^[0-9 ,]+$/.test(l))}/>
 </main>;
}`+controls;

export const assistant = `import {useState} from "react";
import "./style.css";
export default function App(){
 const api=(window as any).sklubot;
 const [text,T]=useState(""),[app,A]=useState(""),[answer,S]=useState(""),[busy,B]=useState(false);
 async function send(){
  if(!api||busy||!text.trim())return;
  B(true);S("Review the request in SKLUBOT and choose a reply.");
  try{S(await (app.trim()?api.connect(app.trim(),text.trim()):api.ask(text.trim())))}
  catch{S("Request declined or unavailable. Check your chat before trying again.")}
  finally{B(false)}
 }
 return <main><h1>Assistant</h1>
 <label>Question<textarea style={{width:"100%"}} rows={5} value={text} onChange={e=>T(e.target.value)} maxLength={4000}/></label>
 <label>Connected app, optional<input value={app} onChange={e=>A(e.target.value)} maxLength={80}/></label>
 <button disabled={!api||!text.trim()||busy} onClick={send}>Review request</button>
 <p role="status" style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{api?answer:"Open your current signed preview in SKLUBOT to ask your bot."}</p>
 </main>
}`;
