import {useId,useRef,useState} from "react";
import {FieldView} from "./FormView";
import type {Answer} from "./form-contract";
import {fieldFromBlock,validateStandaloneValue,validateLocalSelection,type StandaloneFieldBlock} from "./standalone-fields";
export function StandaloneFieldView({spec}:{spec:StandaloneFieldBlock}){
 return <FieldSession key={JSON.stringify(spec)} spec={spec}/>;
}
function FieldSession({spec}:{spec:StandaloneFieldBlock}){
 const id=useId(),[value,setValue]=useState<Answer|undefined>(undefined),[attempted,setAttempted]=useState(false),[selection,setSelection]=useState<{count:number;bytes:number}|null>(null),[error,setError]=useState("");
 const file=useRef<HTMLInputElement>(null),password=useRef<HTMLInputElement>(null);
 if(spec.type==="password-input")return <section style={{display:"grid",gap:6,minWidth:0}}>
  <p>{spec.label}</p><p><strong>Password field demonstration only.</strong> Never enter a real password, API key or recovery phrase here.</p>
  <label htmlFor={id}>Synthetic test value</label><input ref={password} id={id} type="password" autoComplete="off" maxLength={128} spellCheck={false} autoCapitalize="off" onBlur={e=>{e.currentTarget.value="";}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.currentTarget.value="";}}}/>
  <button type="button" onClick={()=>{if(password.current)password.current.value="";}}>Clear</button><small>No value is collected, checked, copied, exported or submitted by this component. Cleared on blur.</small></section>;
 if(spec.type==="file-input")return <section style={{display:"grid",gap:6,minWidth:0}}>
  <p>{spec.label}</p><label htmlFor={id}>Select local test files</label><input ref={file} id={id} type="file" multiple onChange={e=>{try{setSelection(validateLocalSelection(Array.from(e.target.files??[])));setError("");}catch(e){setSelection(null);setError(e instanceof Error?e.message:"Invalid selection");}finally{if(file.current)file.current.value="";}}}/>
  <p role="status">{selection?selection.count+" files · "+selection.bytes.toLocaleString()+" bytes selected for size check.":"No selection."}</p>{error&&<p role="alert">{error}</p>}
  <button type="button" onClick={()=>{if(file.current)file.current.value="";setSelection(null);setError("");}}>Clear selection</button><small>Up to 5 files, 20 MB per file and 50 MB total. Only count and byte sizes are checked; no contents are read, no files retained or uploaded.</small></section>;
 const field=fieldFromBlock(spec),issue=validateStandaloneValue(field,value);
 return <section style={{display:"grid",gap:6,minWidth:0}}>
  <FieldView field={field} inputId={id} value={value} error={attempted?issue:undefined} change={v=>{setValue(v);setAttempted(false);}}/>
  <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" onClick={()=>setAttempted(true)}>Check locally</button><button type="button" onClick={()=>{setValue(undefined);setAttempted(false);}}>Reset</button></div>
  {attempted&&!issue&&<p role="status">Local validation passed. Nothing was submitted.</p>}
  <small>Independent local field. Entered values are not part of the portable definition.</small>
 </section>;
}
