import type {DataGrid,Cell,Column} from "./data-grid.ts";
export type Formula={kind:"number";value:number}|{kind:"column";id:string}|{kind:"binary";op:"+"|"-"|"*"|"/";left:Formula;right:Formula};
export type CalculatedColumn={id:string;label:string;formula:Formula};
const invalid=():never=>{throw new Error("Invalid formula");};
function bounded(v:unknown):number{if(typeof v!=="number"||!Number.isFinite(v)||Math.abs(v)>1e12)return invalid();return v;}
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
export function parseFormula(input:unknown,allowed:Set<string>):Formula{
 let count=0;
 function visit(v:unknown,depth:number):Formula{
  if(++count>64||depth>12||!v||typeof v!=="object")return invalid();
  const k=(v as Record<string,unknown>).kind;
  if(k==="number"){const o=exact(v,["kind","value"]);return {kind:k,value:bounded(o.value)};}
  if(k==="column"){const o=exact(v,["kind","id"]);if(typeof o.id!=="string"||!allowed.has(o.id))return invalid();return {kind:k,id:o.id};}
  if(k==="binary"){const o=exact(v,["kind","op","left","right"]);const op=o.op;if(op!=="+"&&op!=="-"&&op!=="*"&&op!=="/")return invalid();return {kind:k,op,left:visit(o.left,depth+1),right:visit(o.right,depth+1)};}
  return invalid();
 }return visit(input,1);
}
export function evaluateFormula(f:Formula,values:ReadonlyMap<string,Cell>):number|null{
 if(f.kind==="number")return f.value;
 if(f.kind==="column"){const v=values.get(f.id);return typeof v==="number"?v:null;}
 const a=evaluateFormula(f.left,values),b=evaluateFormula(f.right,values);
 if(a===null||b===null||(f.op==="/"&&b===0))return null;
 const n=f.op==="+"?a+b:f.op==="-"?a-b:f.op==="*"?a*b:a/b;
 return Number.isFinite(n)&&Math.abs(n)<=1e12?n:null;
}
export function materialize(base:DataGrid,definitions:CalculatedColumn[]):DataGrid{
 if(base.columns.length+definitions.length>30||base.rows.length*(base.columns.length+definitions.length)>50000||definitions.length>10)return invalid();
 const ids=new Set(base.columns.map(c=>c.id)),numeric=new Set(base.columns.filter(c=>c.kind==="number").map(c=>c.id));
 const defs=definitions.map(d=>{if(typeof d.id!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(d.id)||ids.has(d.id)||typeof d.label!=="string"||d.label.length>120)return invalid();const formula=parseFormula(d.formula,numeric);ids.add(d.id);numeric.add(d.id);return {...d,formula};});
 const columns:Column[]=[...base.columns,...defs.map(d=>({id:d.id,label:d.label,kind:"number" as const,editable:false}))];
 return {...base,columns,rows:base.rows.map(r=>{const values=new Map(base.columns.map((c,i)=>[c.id,r.cells[i]]));const derived=defs.map(d=>{const value=evaluateFormula(d.formula,values);values.set(d.id,value);return value;});return {...r,cells:[...r.cells,...derived]};})};
}
