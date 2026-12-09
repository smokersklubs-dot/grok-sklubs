import {mediaKinds} from "./media-contract.ts";
import {controlKinds} from "./control-contract.ts";
import {navigationKinds} from "./navigation-contract.ts";
import {standaloneFieldKinds} from "./standalone-fields.ts";
import type {Block} from "./contract.ts";
import {day} from "./planning-contract.ts";
export type DashboardRow={id:string;date:string;category:string;label:string;value:number|null};
export type DashboardSource={id:string;label:string;unit:string;attribution:string;asOf:string;rows:DashboardRow[]};
export type Aggregate="sum"|"mean"|"count";
export type BoundWidget={id:string;title:string;span:1|2;kind:"kpi"|"bar"|"line"|"table";sourceId:string;aggregate:Aggregate;groupBy:"date"|"category"};
export interface EmbeddedWidget{id:string;title:string;span:1|2;kind:"embedded";block:Block}
export type DashboardWidget=BoundWidget|EmbeddedWidget;
export interface DashboardBlock{type:"dashboard";title:string;description:string;sources:DashboardSource[];widgets:DashboardWidget[]}
const fail=():never=>{throw new Error("Invalid dashboard");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return fail();return o;}
function arr(v:unknown,max:number,min=0){if(!Array.isArray(v)||v.length>max||v.length<min)return fail();return Array.from(v) as unknown[];}
function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return fail();return v;}
function date(v:unknown){day(v);return v as string;}
export function parseDashboard(raw:unknown,str:(v:unknown)=>string,parseChild:(v:unknown)=>Block):DashboardBlock{
 const o=obj(raw,["type","title","description","sources","widgets"]);if(o.type!=="dashboard")return fail();
 const short=(v:unknown,max:number,min=0)=>{const s=str(v);if(s.length>max||s.trim().length<min)return fail();return s;};
 let rowCount=0;
 const sources=arr(o.sources,8).map(v=>{const s=obj(v,["id","label","unit","attribution","asOf","rows"]);const rows=arr(s.rows,2000).map(v=>{if(++rowCount>5000)return fail();const r=obj(v,["id","date","category","label","value"]);if(r.value!==null&&(typeof r.value!=="number"||!Number.isFinite(r.value)||Math.abs(r.value)>1e8))return fail();return {id:id(r.id),date:date(r.date),category:short(r.category,80,1),label:short(r.label,120),value:r.value as number|null};});if(new Set(rows.map(r=>r.id)).size!==rows.length)return fail();return {id:id(s.id),label:short(s.label,120,1),unit:short(s.unit,32),attribution:short(s.attribution,500,1),asOf:date(s.asOf),rows};});
 const sourceIds=new Set(sources.map(s=>s.id));if(sourceIds.size!==sources.length)return fail();
 const widgets=arr(o.widgets,24,1).map(v=>{if(!v||typeof v!=="object")return fail();const kind=(v as Record<string,unknown>).kind;
 const w=obj(v,kind==="embedded"?["id","title","span","kind","block"]:["id","title","span","kind","sourceId","aggregate","groupBy"]);
 if(w.span!==1&&w.span!==2)return fail();const base={id:id(w.id),title:short(w.title,200,1),span:w.span as 1|2};
 if(kind==="embedded"){const child=parseChild(w.block);if(["dashboard","group","form","quiz","poll","row","column","grid","card","section","split","stack","tabs","accordion"].includes(child.type)||standaloneFieldKinds.some(k=>k===child.type)||navigationKinds.some(k=>k===child.type)||controlKinds.some(k=>k===child.type)||mediaKinds.some(k=>k===child.type))return fail();return {...base,kind,block:child} as EmbeddedWidget;}
 if(!["kpi","bar","line","table"].includes(String(kind))||typeof w.sourceId!=="string"||!sourceIds.has(w.sourceId)||!["sum","mean","count"].includes(String(w.aggregate))||!["date","category"].includes(String(w.groupBy))||kind==="line"&&w.groupBy!=="date")return fail();
 return {...base,kind,sourceId:w.sourceId,aggregate:w.aggregate,groupBy:w.groupBy} as BoundWidget;
 });
 if(new Set(widgets.map(w=>w.id)).size!==widgets.length)return fail();
 return {type:"dashboard",title:short(o.title,200,1),description:short(o.description,2000),sources,widgets};
}
