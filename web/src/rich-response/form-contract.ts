export const fieldKinds=["text-input","number-input","email-input","textarea","select","multiselect","checkbox","radio","date-input","time-input","range-input","color-input"] as const;
export type FieldKind=typeof fieldKinds[number];
export type Answer=string|number|boolean|string[];
export type Answers=Record<string,Answer>;
export type Condition={fieldId:string;equals:string|number|boolean};
export type Field={id:string;kind:FieldKind;label:string;required:boolean;options:string[];min:number|null;max:number|null;when:Condition|null};
export type FormStep={title:string;fields:Field[]};
export type FormBlock={type:"form";title:string;description:string;steps:FormStep[]};
const invalid=():never=>{throw new Error("Invalid form");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)return invalid();return Array.from(v) as unknown[];}
const numeric=(kind:FieldKind)=>kind==="number-input"||kind==="range-input";
const choice=(kind:FieldKind)=>["select","multiselect","radio"].includes(kind);
export function parseForm(input:unknown,str:(v:unknown)=>string):FormBlock{
 const o=obj(input,["type","title","description","steps"]);if(o.type!=="form")return invalid();
 const prior=new Map<string,Field>();let count=0;
 const short=(v:unknown,max:number)=>{const s=str(v);if(s.length>max)return invalid();return s;};
 const steps=list(o.steps,10).map(raw=>{const s=obj(raw,["title","fields"]);
 const fields=list(s.fields,20).map(rawField=>{
  if(++count>50)return invalid();
  const f=obj(rawField,["id","kind","label","required","options","min","max","when"]);
  if(typeof f.id!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(f.id)||prior.has(f.id)||!fieldKinds.includes(f.kind as FieldKind)||typeof f.required!=="boolean")return invalid();
  const kind=f.kind as FieldKind,options=list(f.options,30).map(v=>short(v,120));
  if(new Set(options).size!==options.length||options.some(v=>!v)||choice(kind)!==!!options.length)return invalid();
  const bound=(v:unknown)=>v===null?null:typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e12?v:invalid();
  const min=bound(f.min),max=bound(f.max);
  if(!numeric(kind)&&(min!==null||max!==null)||min!==null&&max!==null&&min>max||kind==="range-input"&&(min===null||max===null||min>=max))return invalid();
  let when:Condition|null=null;
  if(f.when!==null){const c=obj(f.when,["fieldId","equals"]);if(typeof c.fieldId!=="string")return invalid();const p=prior.get(c.fieldId);if(!p||Array.isArray(c.equals)||!validValue(p,c.equals))return invalid();when={fieldId:c.fieldId,equals:c.equals as string|number|boolean};}
  const field:Field={id:f.id,kind,label:short(f.label,200),required:f.required,options,min,max,when};prior.set(field.id,field);return field;
 });if(!fields.length)return invalid();return {title:short(s.title,200),fields};});
 if(!steps.length)return invalid();
 return {type:"form",title:short(o.title,200),description:short(o.description,2000),steps};
}
export function validValue(f:Field,v:unknown):v is Answer{
 if(numeric(f.kind))return typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1e12&&(f.min===null||v>=f.min)&&(f.max===null||v<=f.max);
 if(f.kind==="checkbox")return typeof v==="boolean";
 if(f.kind==="multiselect")return Array.isArray(v)&&v.length<=f.options.length&&new Set(v).size===v.length&&v.every(x=>typeof x==="string"&&f.options.includes(x));
 if(typeof v!=="string"||v.length>4000)return false;
 if(f.kind==="select"||f.kind==="radio")return f.options.includes(v);
 if(f.kind==="email-input")return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)&&v.length<=254;
 if(f.kind==="date-input"){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+"T00:00:00Z");return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
 if(f.kind==="time-input")return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v);
 if(f.kind==="color-input")return /^#[0-9a-f]{6}$/i.test(v);
 return true;
}
export function visibleFields(form:FormBlock,answers:Answers){
 const visible=new Set<string>();
 for(const step of form.steps)for(const f of step.fields)if(!f.when||(visible.has(f.when.fieldId)&&Object.hasOwn(answers,f.when.fieldId)&&answers[f.when.fieldId]===f.when.equals))visible.add(f.id);
 return visible;
}
export function validateAnswers(form:FormBlock,answers:Answers){
 const visible=visibleFields(form,answers),values:Answers=Object.create(null),errors:Record<string,string>=Object.create(null);
 for(const step of form.steps)for(const f of step.fields){if(!visible.has(f.id))continue;const v=Object.hasOwn(answers,f.id)?answers[f.id]:undefined;
 const empty=v===undefined||typeof v==="string"&&!v.trim()||Array.isArray(v)&&!v.length;
 if(empty){if(f.required)errors[f.id]="Required";continue;}
 if(!validValue(f,v)){errors[f.id]="Invalid value";continue;}values[f.id]=Array.isArray(v)?[...v]:v;
 }return {values,errors};
}
