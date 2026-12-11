import type {Block} from "./contract.ts";
export const navigationKinds=["breadcrumb","pagination","stepper","menu","sidebar","toolbar","link","anchor","segmented-navigation","command-menu"] as const;
export type NavigationKind=typeof navigationKinds[number];
type LocalKind=Exclude<NavigationKind,"link">;
export type NavigationItem={id:string;label:string;children:Block[]};
export type LocalNavigation={ [K in LocalKind]:{type:K;title:string;initialId:string;items:NavigationItem[]} }[LocalKind];
export type NavigationBlock=LocalNavigation|{type:"link";label:string;url:string};
const invalid=():never=>{throw new Error("Invalid navigation");};
function exact(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return invalid();return o;}
export function safeNavigationUrl(raw:unknown){
 if(typeof raw!=="string"||raw.length>2048||!/^https:\/\//.test(raw)||/[\s\\\u0000-\u001f\u007f]/u.test(raw))return invalid();
 let u:URL;try{u=new URL(raw);}catch{return invalid();}
 // Public-looking DNS names only; no credentials, IP literals, custom ports or fragment-only destinations.
 if(u.protocol!=="https:"||u.username||u.password||u.port||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(u.hostname)||/(?:^|\.)(localhost|local|internal|test|invalid|example|onion)$/i.test(u.hostname))return invalid();
 return u.href;
}
export function parseNavigation(raw:unknown,str:(v:unknown)=>string,parseChild:(v:unknown)=>Block):NavigationBlock{
 const type=(raw as {type?:unknown}|null)?.type;
 const short=(v:unknown,max:number)=>{const s=str(v);if(!s.trim()||s.length>max)return invalid();return s;};
 if(type==="link"){const o=exact(raw,["type","label","url"]);return {type,label:short(o.label,160),url:safeNavigationUrl(str(o.url))};}
 if(!navigationKinds.includes(type as NavigationKind))return invalid();
 const o=exact(raw,["type","title","initialId","items"]);
 const max=type==="pagination"?20:type==="command-menu"?20:12;
 if(!Array.isArray(o.items)||!o.items.length||o.items.length>max)return invalid();
 const seen=new Set<string>();
 const items=Array.from(o.items,v=>{const i=exact(v,["id","label","children"]);if(typeof i.id!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(i.id)||seen.has(i.id)||!Array.isArray(i.children)||!i.children.length||i.children.length>12)return invalid();seen.add(i.id);return {id:i.id,label:short(i.label,120),children:i.children.map(parseChild)};});
 if(typeof o.initialId!=="string"||!seen.has(o.initialId))return invalid();
 return {type,title:short(o.title,200),initialId:o.initialId,items} as LocalNavigation;
}
export function moveNavigation(spec:LocalNavigation,currentId:string,delta:-1|1){
 const index=spec.items.findIndex(i=>i.id===currentId);if(index<0||delta!==1&&delta!==-1)return invalid();
 return spec.items[Math.min(spec.items.length-1,Math.max(0,index+delta))].id;
}
export function searchNavigation(spec:LocalNavigation,query:string){
 if(typeof query!=="string"||query.length>200)return invalid();
 const normalize=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
 return spec.items.filter(i=>terms.every(t=>normalize(i.label).includes(t)));
}
