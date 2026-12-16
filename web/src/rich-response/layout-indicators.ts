import type {Block} from "./contract.ts";
export const containerTypes=["row","column","grid","card","section","split","stack"] as const;
type ContainerType=typeof containerTypes[number];
export type LayoutBlock={ [K in ContainerType]:{type:K;title:string;children:Block[]} }[ContainerType]|{type:"divider";label:string}|{type:"spacer";size:number}|{type:"tabs";items:{label:string;children:Block[]}[]}|{type:"accordion";items:{label:string;children:Block[]}[]};
const labelTypes=["badge","status","alert","notification"] as const;
const valueTypes=["progress","rating","counter","score"] as const;
export type IndicatorBlock={ [K in typeof labelTypes[number]]:{type:K;label:string;tone:"neutral"|"success"|"warning"|"danger"} }[typeof labelTypes[number]]|{ [K in typeof valueTypes[number]]:{type:K;label:string;value:number;max:number} }[typeof valueTypes[number]]|{type:"trend";label:string;values:number[]}|{type:"delta";label:string;value:number;unit:string}|{type:"stat-card";label:string;value:string;detail:string};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Invalid component");const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))throw new Error("Invalid component keys");return o;}
function arr(v:unknown,max:number,min=0){if(!Array.isArray(v)||v.length>max||v.length<min)throw new Error("Component item limit");return Array.from(v) as unknown[];}
function num(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max)throw new Error("Invalid component number");return v;}
export function parseLayout(raw:Record<string,unknown>,str:(v:unknown)=>string,child:(v:unknown)=>Block):LayoutBlock{
 const type=raw.type;
 if(containerTypes.includes(type as ContainerType)){const o=exact(raw,["type","title","children"]);return {type,title:str(o.title),children:arr(o.children,20,1).map(child)} as LayoutBlock;}
 if(type==="divider"){const o=exact(raw,["type","label"]);return {type,label:str(o.label)};}
 if(type==="spacer"){const o=exact(raw,["type","size"]);return {type,size:num(o.size,4,48)};}
 if(type==="tabs"||type==="accordion"){const o=exact(raw,["type","items"]);const items=arr(o.items,8,1).map(v=>{const x=exact(v,["label","children"]);const label=str(x.label);if(!label.trim()||label.length>120)throw new Error("Invalid tab label");return {label,children:arr(x.children,12,1).map(child)};});return {type,items};}
 throw new Error("Unknown layout");
}
export function parseIndicator(raw:Record<string,unknown>,str:(v:unknown)=>string):IndicatorBlock{
 const type=raw.type;
 if(labelTypes.includes(type as typeof labelTypes[number])){const o=exact(raw,["type","label","tone"]);if(!["neutral","success","warning","danger"].includes(String(o.tone)))throw new Error("Invalid indicator tone");return {type,label:str(o.label),tone:o.tone} as IndicatorBlock;}
 if(valueTypes.includes(type as typeof valueTypes[number])){const o=exact(raw,["type","label","value","max"]),max=num(o.max,1,1e12),value=num(o.value,0,max);return {type,label:str(o.label),value,max} as IndicatorBlock;}
 if(type==="trend"){const o=exact(raw,["type","label","values"]);return {type,label:str(o.label),values:arr(o.values,100,2).map(v=>num(v,-1e12,1e12))};}
 if(type==="delta"){const o=exact(raw,["type","label","value","unit"]);return {type,label:str(o.label),value:num(o.value,-1e12,1e12),unit:str(o.unit)};}
 if(type==="stat-card"){const o=exact(raw,["type","label","value","detail"]);return {type,label:str(o.label),value:str(o.value),detail:str(o.detail)};}
 throw new Error("Unknown indicator");
}
