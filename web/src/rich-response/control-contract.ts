export const controlKinds=["button","toggle","slider","search","filter","sort","reset","copy","download","expand","collapse","refresh","increment","decrement","submit"] as const;
export type ControlKind=typeof controlKinds[number];
type ListKind="search"|"filter"|"sort"|"refresh";
type NumericKind="slider"|"increment"|"decrement"|"reset";
type TextKind="button"|"copy"|"download"|"expand"|"collapse";
export type ControlItem={id:string;label:string;category:string;value:number};
export type ControlBlock=
 {[K in ListKind]:{type:K;label:string;items:ControlItem[]}}[ListKind]|
 {[K in NumericKind]:{type:K;label:string;min:number;max:number;step:number;initial:number}}[NumericKind]|
 {[K in TextKind]:{type:K;label:string;text:string}}[TextKind]|
 {type:"toggle";label:string;initial:boolean}|
 {type:"submit";label:string;confirmation:string};
const invalid=():never=>{throw new Error("Invalid control");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
function integer(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return invalid();return v;}
export function parseControl(raw:unknown,str:(v:unknown)=>string):ControlBlock{
 const type=(raw as {type?:unknown}|null)?.type;
 const short=(v:unknown,max:number,nonempty=true)=>{const s=str(v);if(s.length>max||nonempty&&!s.trim())return invalid();return s;};
 if(type==="search"||type==="filter"||type==="sort"||type==="refresh"){
  const o=exact(raw,["type","label","items"]);if(!Array.isArray(o.items)||o.items.length>200)return invalid();
  const ids=new Set<string>();const items=Array.from(o.items,v=>{const x=exact(v,["id","label","category","value"]);if(typeof x.id!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(x.id)||ids.has(x.id))return invalid();ids.add(x.id);return {id:x.id,label:short(x.label,120),category:short(x.category,80),value:integer(x.value,-1000000000,1000000000)};});
  return {type,label:short(o.label,200),items};
 }
 if(type==="slider"||type==="increment"||type==="decrement"||type==="reset"){
  const o=exact(raw,["type","label","min","max","step","initial"]),min=integer(o.min,-1000000000,1000000000),max=integer(o.max,min,1000000000),step=integer(o.step,1,1000000000),initial=integer(o.initial,min,max);
  if(min===max||step>max-min||(max-min)%step!==0||(initial-min)%step!==0||(max-min)/step>10000)return invalid();
  return {type,label:short(o.label,200),min,max,step,initial};
 }
 if(type==="button"||type==="copy"||type==="download"||type==="expand"||type==="collapse"){const o=exact(raw,["type","label","text"]);return {type,label:short(o.label,200),text:short(o.text,4000,false)};}
 if(type==="toggle"){const o=exact(raw,["type","label","initial"]);if(typeof o.initial!=="boolean")return invalid();return {type,label:short(o.label,200),initial:o.initial};}
 if(type==="submit"){const o=exact(raw,["type","label","confirmation"]);return {type,label:short(o.label,200),confirmation:short(o.confirmation,500)};}
 return invalid();
}
export type NumericControl=Extract<ControlBlock,{type:NumericKind}>;
export function numericChange(spec:NumericControl,current:number,action:"increment"|"decrement"|"reset"){
 if(!Number.isSafeInteger(current)||current<spec.min||current>spec.max||(current-spec.min)%spec.step!==0)return invalid();
 if(action==="reset")return spec.initial;
 if(action!=="increment"&&action!=="decrement")return invalid();
 return Math.min(spec.max,Math.max(spec.min,current+(action==="increment"?spec.step:-spec.step)));
}
export type LocalSort="original"|"label-asc"|"value-asc"|"value-desc";
export function queryControls(items:ControlItem[],query:string,category:string|null,sort:LocalSort){
 if(typeof query!=="string"||query.length>200||category!==null&&typeof category!=="string"||!["original","label-asc","value-asc","value-desc"].includes(sort))return invalid();
 const norm=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
 const terms=norm(query).trim().split(/\s+/).filter(Boolean);
 const result=items.filter(i=>(category===null||i.category===category)&&terms.every(t=>norm(i.label+" "+i.category).includes(t)));
 if(sort==="label-asc")result.sort((a,b)=>a.label.localeCompare(b.label));else if(sort==="value-asc")result.sort((a,b)=>a.value-b.value);else if(sort==="value-desc")result.sort((a,b)=>b.value-a.value);
 return result;
}
