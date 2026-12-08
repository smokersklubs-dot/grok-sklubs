import {exact,finite,parseExpr,evaluate,type Expr} from "./calculator-math.ts";
export type Variable={id:string;label:string;unit:string;min:number;max:number;step:number;initial:number};
export type Output={id:string;label:string;unit:string;formula:Expr;digits:number};
type Spec={title:string;description:string;variables:Variable[];outputs:Output[];sweep:string|null};
export type CalculatorBlock=({type:"calculator"}&Spec)|({type:"simulator"}&Spec);
export function parseCalculator(input:unknown,str:(v:unknown)=>string):CalculatorBlock{
 const o=exact(input,["type","title","description","variables","outputs","sweep"]);
 if(o.type!=="calculator"&&o.type!=="simulator")throw new Error("Invalid kind");
 const short=(v:unknown,max:number)=>{const s=str(v);if(s.length>max)throw new Error("Text limit");return s;};
 const arr=(v:unknown,max:number)=>{if(!Array.isArray(v)||v.length<1||v.length>max)throw new Error("List limit");return Array.from(v);};
 const ids=new Set<string>();
 const id=(v:unknown)=>{if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v)||ids.has(v))throw new Error("Invalid id");return v;};
 const variables=arr(o.variables,12).map(raw=>{const v=exact(raw,["id","label","unit","min","max","step","initial"]);const key=id(v.id);
 const {min,max,step,initial}=v;
 if(!finite(min)||!finite(max)||!finite(step)||!finite(initial)||min>=max||step<=0||step>max-min||initial<min||initial>max)throw new Error("Invalid variable bounds");
 ids.add(key);return {id:key,label:short(v.label,120),unit:short(v.unit,32),min,max,step,initial};});
 const outputs=arr(o.outputs,12).map(raw=>{const v=exact(raw,["id","label","unit","formula","digits"]);const key=id(v.id),formula=parseExpr(v.formula,ids);
 if(typeof v.digits!=="number"||!Number.isInteger(v.digits)||v.digits<0||v.digits>8)throw new Error("Invalid precision");
 ids.add(key);return {id:key,label:short(v.label,120),unit:short(v.unit,32),formula,digits:v.digits};});
 if(o.sweep!==null&&(typeof o.sweep!=="string"||!variables.some(v=>v.id===o.sweep)))throw new Error("Invalid sweep");
 return {type:o.type,title:short(o.title,200),description:short(o.description,2000),variables,outputs,sweep:o.sweep};
}
export function normalizeInputs(spec:CalculatorBlock,raw:unknown){const result:Record<string,number>=Object.create(null);const o=raw&&typeof raw==="object"?raw as Record<string,unknown>:{};for(const v of spec.variables){const n=Object.hasOwn(o,v.id)?o[v.id]:v.initial;result[v.id]=finite(n)?Math.min(v.max,Math.max(v.min,n)):v.initial;}return result;}
export function calculate(spec:CalculatorBlock,raw:unknown){
 const inputs=normalizeInputs(spec,raw),values=new Map<string,number|null>(Object.entries(inputs));
 const outputs=spec.outputs.map(o=>{const value=evaluate(o.formula,values);values.set(o.id,value);return {id:o.id,label:o.label,unit:o.unit,value,digits:o.digits};});
 return {inputs,outputs};
}
export function sweepValues(spec:CalculatorBlock,raw:unknown,samples=41){
 if(!Number.isInteger(samples)||samples<2||samples>101)throw new Error("Sample limit");
 const v=spec.variables.find(v=>v.id===spec.sweep);if(!v)return [];
 const inputs=normalizeInputs(spec,raw);
 return Array.from({length:samples},(_,i)=>{const x=v.min+(v.max-v.min)*i/(samples-1);return {x,outputs:calculate(spec,{...inputs,[v.id]:x}).outputs};});
}
