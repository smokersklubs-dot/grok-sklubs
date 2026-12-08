import type {DashboardBlock,DashboardRow,DashboardSource,Aggregate} from "./dashboard-contract.ts";
import {aggregateRows,filterSource,type DashboardFilter} from "./dashboard-engine.ts";
export type KpiDefinition={id:string;label:string;kind:"aggregate";sourceId:string;aggregate:Aggregate}|{id:string;label:string;kind:"formula";op:"add"|"subtract"|"ratio"|"percent";left:string;right:string};
export type KpiResult={id:string;label:string;unit:string;value:number|null;sourceIds:string[];missing:number};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw new Error("Invalid BI object");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid BI keys");return o;}
export function parseKpis(d:DashboardBlock,raw:unknown):KpiDefinition[]{
 if(!Array.isArray(raw)||raw.length>24)throw new Error("KPI limit");
 const prior=new Set<string>();
 return Array.from(raw,v=>{const kind=(v as {kind?:unknown}|null)?.kind,o=exact(v,kind==="aggregate"?["id","label","kind","sourceId","aggregate"]:["id","label","kind","op","left","right"]);
 if(typeof o.id!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(o.id)||prior.has(o.id)||typeof o.label!=="string"||!o.label.trim()||o.label.length>120)throw new Error("Invalid KPI identity");
 let result:KpiDefinition;
 if(kind==="aggregate"){if(typeof o.sourceId!=="string"||!d.sources.some(s=>s.id===o.sourceId)||!["sum","mean","count"].includes(o.aggregate as string))throw new Error("Invalid source or aggregate");result={id:o.id,label:o.label,kind,sourceId:o.sourceId,aggregate:o.aggregate as Aggregate};}
 else if(kind==="formula"){if(!["add","subtract","ratio","percent"].includes(o.op as string)||typeof o.left!=="string"||typeof o.right!=="string"||!prior.has(o.left)||!prior.has(o.right))throw new Error("Invalid formula reference");result={id:o.id,label:o.label,kind,op:o.op as Extract<KpiDefinition,{kind:"formula"}>["op"],left:o.left,right:o.right};}
 else throw new Error("Unknown KPI kind");
 prior.add(result.id);return result;});
}
export function evaluateKpis(d:DashboardBlock,raw:unknown,filter:DashboardFilter):KpiResult[]{
 const defs=parseKpis(d,raw),map=new Map<string,KpiResult>(),out:KpiResult[]=[];
 for(const k of defs){let r:KpiResult;
 if(k.kind==="aggregate"){const s=d.sources.find(s=>s.id===k.sourceId)!,rows=filterSource(s,filter);r={id:k.id,label:k.label,unit:k.aggregate==="count"?"rows":s.unit,value:aggregateRows(rows,k.aggregate),sourceIds:[s.id],missing:rows.filter(x=>x.value===null).length};}
 else{const a=map.get(k.left)!,b=map.get(k.right)!;if(!a.unit||a.unit!==b.unit)throw new Error("Formula requires matching explicit units");let value:number|null=null;if(a.value!==null&&b.value!==null){if(k.op==="add")value=a.value+b.value;else if(k.op==="subtract")value=a.value-b.value;else if(b.value!==0)value=a.value/b.value*(k.op==="percent"?100:1);}
 if(value!==null&&(!Number.isFinite(value)||Math.abs(value)>1e15))value=null;
 r={id:k.id,label:k.label,unit:k.op==="percent"?"%":k.op==="ratio"?"ratio":a.unit,value,sourceIds:[...new Set([...a.sourceIds,...b.sourceIds])],missing:a.missing+b.missing};}
 map.set(k.id,r);out.push(r);}
 return out;
}
type Key={date:string;category:string};
function groups(s:DashboardSource,f:DashboardFilter){const result=new Map<string,{key:Key;rows:DashboardRow[]}>();for(const r of filterSource(s,f)){const key={date:r.date,category:r.category},id=JSON.stringify([key.date,key.category]),g=result.get(id)??{key,rows:[]};g.rows.push(r);result.set(id,g);}return result;}
// Explicit aggregate-first full outer relationship: no many-to-many row multiplication.
export function relateSources(d:DashboardBlock,leftId:string,rightId:string,f:DashboardFilter,op:Aggregate){
 if(leftId===rightId||!["sum","mean","count"].includes(op))throw new Error("Invalid relationship");
 const left=d.sources.find(s=>s.id===leftId),right=d.sources.find(s=>s.id===rightId);if(!left||!right)throw new Error("Unknown source");
 const a=groups(left,f),b=groups(right,f),keys=[...new Set([...a.keys(),...b.keys()])].sort();if(keys.length>5000)throw new Error("Relationship limit");
 return {leftUnit:op==="count"?"rows":left.unit,rightUnit:op==="count"?"rows":right.unit,rows:keys.map(id=>{const l=a.get(id),r=b.get(id);return {...(l??r)!.key,left:l?aggregateRows(l.rows,op):null,right:r?aggregateRows(r.rows,op):null,leftRows:l?.rows.length??0,rightRows:r?.rows.length??0};})};
}
export function dimensionalSummary(source:DashboardSource,f:DashboardFilter,op:Aggregate){
 if(!["sum","mean","count"].includes(op))throw new Error("Invalid aggregate");
 return [...groups(source,f).values()].map(g=>({...g.key,value:aggregateRows(g.rows,op),rows:g.rows.length,measured:g.rows.filter(r=>r.value!==null).length})).sort((a,b)=>a.date.localeCompare(b.date)||a.category.localeCompare(b.category));
}
