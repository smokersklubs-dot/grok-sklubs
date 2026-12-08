import {useId,useState} from "react";
import {visibleFields,validateAnswers,type FormBlock,type Answers,type Field,type Answer} from "./form-contract";
export function FormView({form,onComplete}:{form:FormBlock;onComplete?:(answers:Answers)=>void}){return <FormSession key={JSON.stringify(form)} form={form} onComplete={onComplete}/>;}
function FormSession({form,onComplete}:{form:FormBlock;onComplete?:(answers:Answers)=>void}){
 const prefix=useId();
 const [answers,setAnswers]=useState<Answers>(()=>Object.create(null)),[step,setStep]=useState(0),[attempted,setAttempted]=useState(false),[result,setResult]=useState<Answers|null>(null);
 const visible=visibleFields(form,answers),checked=validateAnswers(form,answers);
 const fields=form.steps[step].fields.filter(f=>visible.has(f.id));
 function update(id:string,value:Answer|undefined){setAnswers(old=>{const next=Object.assign(Object.create(null),old) as Answers;if(value===undefined)delete next[id];else next[id]=value;const shown=visibleFields(form,next);for(const key of Object.keys(next))if(!shown.has(key))delete next[key];return next;});setResult(null);}
 function advance(){setAttempted(true);if(fields.some(f=>checked.errors[f.id]))return;if(step<form.steps.length-1){setStep(step+1);setAttempted(false);return;}const first=form.steps.findIndex(s=>s.fields.some(f=>checked.errors[f.id]));if(first>=0){setStep(first);return;}setResult(checked.values);onComplete?.(checked.values);}
 return <section style={{minWidth:0}}><h3>{form.title}</h3><p style={{whiteSpace:"pre-wrap"}}>{form.description}</p><p aria-live="polite">Step {step+1} / {form.steps.length}</p><progress value={step+1} max={form.steps.length}/><h4>{form.steps[step].title}</h4>
 <form noValidate onSubmit={e=>{e.preventDefault();advance();}} style={{display:"grid",gap:12}}>
 {fields.map(f=><FieldView key={f.id} field={f} inputId={prefix+"-"+f.id} value={Object.hasOwn(answers,f.id)?answers[f.id]:undefined} error={attempted?checked.errors[f.id]:undefined} change={v=>update(f.id,v)}/>)}
 <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button type="button" disabled={step===0} onClick={()=>{setStep(s=>s-1);setAttempted(false);}}>Back</button><button type="submit">{step<form.steps.length-1?"Next":"Review answers"}</button><button type="button" onClick={()=>{setAnswers(Object.create(null));setStep(0);setAttempted(false);setResult(null);}}>Reset</button></div></form>
 {result&&<section aria-live="polite"><h4>Local answer summary</h4><p>Answers have not been sent to an external service.</p><dl>{form.steps.flatMap(s=>s.fields).filter(f=>Object.hasOwn(result,f.id)).map(f=><div key={f.id}><dt>{f.label}</dt><dd>{Array.isArray(result[f.id])?(result[f.id] as string[]).join(", "):String(result[f.id])}</dd></div>)}</dl></section>}
 </section>;
}
export function FieldView({field:f,inputId:id,value,error,change}:{field:Field;inputId:string;value:Answer|undefined;error?:string;change:(v:Answer|undefined)=>void}){
 const props={id, "aria-invalid":!!error,"aria-describedby":error?id+"-error":undefined,"aria-required":f.required};
 const text=typeof value==="string"?value:"";
 const label=<>{f.label}{f.required?" *":""}</>;
 let control;
 if(f.kind==="checkbox")control=<label><input {...props} type="checkbox" checked={value===true} onChange={e=>change(e.target.checked)}/>{label}</label>;
 else if(f.kind==="radio"||f.kind==="multiselect"){const selected=Array.isArray(value)?value:[];control=<fieldset aria-describedby={props["aria-describedby"]}><legend>{label}</legend>{f.options.map((o,i)=><label key={o} style={{display:"block"}}><input id={id+"-"+i} name={f.kind==="radio"?id:undefined} type={f.kind==="radio"?"radio":"checkbox"} checked={f.kind==="radio"?value===o:selected.includes(o)} onChange={e=>change(f.kind==="radio"?o:e.target.checked?[...selected,o]:selected.filter(v=>v!==o))}/>{o}</label>)}</fieldset>;}
 else if(f.kind==="select")control=<><label htmlFor={id}>{label}</label><select {...props} value={text} onChange={e=>change(e.target.value||undefined)}><option value="">Select…</option>{f.options.map(o=><option key={o}>{o}</option>)}</select></>;
 else if(f.kind==="textarea")control=<><label htmlFor={id}>{label}</label><textarea {...props} maxLength={4000} value={text} onChange={e=>change(e.target.value)}/></>;
 else if(f.kind==="number-input"||f.kind==="range-input")control=<><label htmlFor={id}>{label}</label><input {...props} type={f.kind==="range-input"?"range":"number"} min={f.min??undefined} max={f.max??undefined} step="any" value={typeof value==="number"?value:f.kind==="range-input"?(f.min??0):""} onChange={e=>change(e.target.value===""?undefined:e.target.valueAsNumber)}/>{f.kind==="range-input"&&<><output>{typeof value==="number"?value:"Not selected"}</output><button type="button" onClick={()=>change(typeof value==="number"?value:f.min??0)}>Use value</button></>}</>;
 else {const type=f.kind==="email-input"?"email":f.kind==="date-input"?"date":f.kind==="time-input"?"time":f.kind==="color-input"?"color":"text";control=<><label htmlFor={id}>{label}</label><input {...props} type={type} maxLength={4000} value={type==="color"?(text||"#000000"):text} onChange={e=>change(e.target.value)}/>{type==="color"&&!text&&<button type="button" onClick={()=>change("#000000")}>Use black</button>}</>;}
 return <div style={{display:"grid",gap:4,minWidth:0}}>{control}{error&&<span id={id+"-error"} role="alert">{error}</span>}</div>;
}
