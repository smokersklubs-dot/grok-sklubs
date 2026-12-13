import {parseForm,validValue,type FormBlock,type Answers,type Field} from "./form-contract.ts";
export type Rule={op:"eq"|"neq"|"gte"|"lte"|"includes";fieldId:string;value:string|number|boolean}|{op:"all"|"any";rules:Rule[]};
export type Rules=Record<string,Rule>;
export type Workflow={form:FormBlock;rules:Rules};
export type Draft={revision:number;workflow:Workflow;answers:Answers};
const fail=():never=>{throw new Error("Invalid workflow");};
const text=(v:unknown)=>{if(typeof v!=="string"||v.length>4000)return fail();return v;};
export function parseRules(form:FormBlock,input:unknown):Rules{
 if(!input||typeof input!=="object"||Array.isArray(input))return fail();
 const raw=input as Record<string,unknown>,fields=form.steps.flatMap(s=>s.fields),out:Rules=Object.create(null);let count=0;
 for(const [id,value] of Object.entries(raw)){
  const index=fields.findIndex(f=>f.id===id);if(index<0)return fail();const prior=new Map(fields.slice(0,index).map(f=>[f.id,f]));
  function visit(v:unknown,depth:number):Rule{
   if(++count>200||depth>5||!v||typeof v!=="object"||Array.isArray(v))return fail();
   const r=v as Record<string,unknown>;
   if(r.op==="all"||r.op==="any"){if(Object.keys(r).length!==2||!Array.isArray(r.rules)||!r.rules.length||r.rules.length>10)return fail();return {op:r.op,rules:Array.from(r.rules,x=>visit(x,depth+1))};}
   if(Object.keys(r).length!==3||typeof r.fieldId!=="string")return fail();
   const f=prior.get(r.fieldId);if(!f)return fail();
   const op=r.op,val=r.value;
   if(op==="includes"){if(f.kind!=="multiselect"||typeof val!=="string"||!f.options.includes(val))return fail();return {op,fieldId:f.id,value:val};}
   if(op==="gte"||op==="lte"){if(!["number-input","range-input"].includes(f.kind)||typeof val!=="number"||!Number.isFinite(val)||Math.abs(val)>1e12)return fail();return {op,fieldId:f.id,value:val};}
   if(op!=="eq"&&op!=="neq"||Array.isArray(val)||!validValue(f,val))return fail();
   return {op,fieldId:f.id,value:val as string|number|boolean};
  }
  out[id]=visit(value,1);
 }
 return out;
}
function matches(rule:Rule,answers:Answers,visible:Set<string>):boolean{
 if("rules" in rule)return rule.op==="all"?rule.rules.every(r=>matches(r,answers,visible)):rule.rules.some(r=>matches(r,answers,visible));
 if(!visible.has(rule.fieldId)||!Object.hasOwn(answers,rule.fieldId))return false;
 const a=answers[rule.fieldId],b=rule.value;
 switch(rule.op){case "eq":return a===b;case "neq":return a!==b;case "includes":return Array.isArray(a)&&typeof b==="string"&&a.includes(b);case "gte":return typeof a==="number"&&typeof b==="number"&&a>=b;case "lte":return typeof a==="number"&&typeof b==="number"&&a<=b;}
}
export function workflowVisible(w:Workflow,answers:Answers){
 const shown=new Set<string>();
 for(const step of w.form.steps)for(const f of step.fields){
  if(f.when&&(!shown.has(f.when.fieldId)||!Object.hasOwn(answers,f.when.fieldId)||answers[f.when.fieldId]!==f.when.equals))continue;
  if(Object.hasOwn(w.rules,f.id)&&!matches(w.rules[f.id],answers,shown))continue;
  shown.add(f.id);
 }return shown;
}
export function activeSteps(w:Workflow,answers:Answers){const shown=workflowVisible(w,answers);return w.form.steps.flatMap((s,i)=>s.fields.some(f=>shown.has(f.id))?[i]:[]);}
export function createDraft(form:unknown,rules:unknown={}):Draft{const parsed=parseForm(form,text);return {revision:0,workflow:{form:parsed,rules:parseRules(parsed,rules)},answers:Object.create(null)};}
export function saveDraft(d:Draft,expected:number,answers:Answers):Draft{
 if(expected!==d.revision)throw new Error("Revision conflict");
 const clean:Answers=Object.create(null),shown=new Set<string>();
 for(const s of d.workflow.form.steps)for(const f of s.fields){const visible=workflowVisible(d.workflow,clean);if(!visible.has(f.id))continue;shown.add(f.id);if(Object.hasOwn(answers,f.id)&&validValue(f,answers[f.id])){const v=answers[f.id];clean[f.id]=Array.isArray(v)?[...v]:v;}}
 return {...d,revision:d.revision+1,answers:clean};
}
export function previewReplacement(d:Draft,expected:number,form:unknown,rules:unknown={}){
 if(expected!==d.revision)throw new Error("Revision conflict");
 const next=createDraft(form,rules),old=d.workflow.form.steps.flatMap(s=>s.fields),fresh=next.workflow.form.steps.flatMap(s=>s.fields);
 // Never migrate responses into changed questions automatically.
 const preserved:Answers=Object.create(null);
 for(const f of fresh){const previous=old.find(x=>x.id===f.id);if(previous&&JSON.stringify(previous)===JSON.stringify(f)&&Object.hasOwn(d.answers,f.id))preserved[f.id]=d.answers[f.id];}
 const candidate=saveDraft({...next,revision:d.revision},d.revision,preserved);
 return {candidate,dropped:Object.keys(d.answers).filter(id=>!Object.hasOwn(candidate.answers,id))};
}
