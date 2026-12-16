import {parseDesignSystem,type DesignSystem} from "./creative-design-system.js";
export const componentKinds=["heading","paragraph","metric","button","field","card","list","image-slot"] as const;
export type ComponentKind=typeof componentKinds[number];
export type Variant="primary"|"secondary"|"quiet";
export type Layer={id:string;component:string;text:string;detail:string;variant:Variant;visible:boolean;locked:boolean;span:[number,number,number];target:string|null};
export type DesignDocument={version:1;revision:number;system:DesignSystem;brief:{audience:string;task:string;direction:string;references:{id:string;sha256:string;note:string}[]};components:{id:string;kind:ComponentKind;label:string;variants:Variant[]}[];screens:{id:string;title:string;description:string;layers:Layer[]}[];start:string};
const fail=():never=>{throw Error("Invalid design document");};
export function exact(v:unknown,keys:readonly string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return fail();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||keys.some(k=>!Object.hasOwn(o,k)))return fail();return o;}
export function short(v:unknown,max:number,empty=false){if(typeof v!=="string"||v.length>max||!empty&&!v.trim()||/[\u0000-\u001f\u007f]/u.test(v))return fail();return v;}
export function id(v:unknown){if(typeof v!=="string"||!/^[a-zA-Z0-9_-]{1,48}$/.test(v))return fail();return v;}
function arr(v:unknown,min:number,max:number){if(!Array.isArray(v)||v.length<min||v.length>max)return fail();return Array.from(v) as unknown[];}
function unique<T extends {id:string}>(v:T[]){if(new Set(v.map(x=>x.id)).size!==v.length)return fail();return v;}
function variant(v:unknown):Variant{if(v!=="primary"&&v!=="secondary"&&v!=="quiet")return fail();return v;}
function integer(v:unknown,min:number,max:number){if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)return fail();return v;}
export function parseDesignDocument(raw:unknown):DesignDocument{
 const o=exact(raw,["version","revision","system","brief","components","screens","start"]);if(o.version!==1)return fail();
 const b=exact(o.brief,["audience","task","direction","references"]);
 const references=unique(arr(b.references,0,8).map(v=>{const r=exact(v,["id","sha256","note"]);if(typeof r.sha256!=="string"||!/^[a-f0-9]{64}$/.test(r.sha256))return fail();return {id:id(r.id),sha256:r.sha256,note:short(r.note,300)};}));
 const components=unique(arr(o.components,1,24).map(v=>{const c=exact(v,["id","kind","label","variants"]);if(!componentKinds.includes(c.kind as ComponentKind))return fail();const variants=arr(c.variants,1,3).map(variant);if(new Set(variants).size!==variants.length)return fail();return {id:id(c.id),kind:c.kind as ComponentKind,label:short(c.label,80),variants};}));
 const byId=new Map(components.map(c=>[c.id,c]));
 let count=0;
 const screens=unique(arr(o.screens,1,8).map(v=>{const s=exact(v,["id","title","description","layers"]);const layers=unique(arr(s.layers,1,30).map(v=>{if(++count>100)return fail();const l=exact(v,["id","component","text","detail","variant","visible","locked","span","target"]),component=id(l.component),c=byId.get(component),vr=variant(l.variant);
 if(!c||!c.variants.includes(vr)||typeof l.visible!=="boolean"||typeof l.locked!=="boolean")return fail();
 const span=arr(l.span,3,3).map(v=>integer(v,1,12)) as Layer["span"];
 const target=l.target===null?null:id(l.target);
 if(target!==null&&c.kind!=="button")return fail();
 return {id:id(l.id),component,text:short(l.text,160),detail:short(l.detail,500,true),variant:vr,visible:l.visible,locked:l.locked,span,target};}));return {id:id(s.id),title:short(s.title,100),description:short(s.description,300),layers};}));
 const start=id(o.start),screenIds=new Set(screens.map(s=>s.id));if(!screenIds.has(start)||screens.some(s=>s.layers.some(l=>l.target!==null&&!screenIds.has(l.target))))return fail();
 const result:DesignDocument={version:1,revision:integer(o.revision,1,1000000),system:parseDesignSystem(o.system),brief:{audience:short(b.audience,300),task:short(b.task,300),direction:short(b.direction,500),references},components,screens,start};
 if(Buffer.byteLength(JSON.stringify(result))>85000)return fail();
 return result;
}
export function exportDesignDocument(raw:unknown){return JSON.stringify(parseDesignDocument(raw));}
export function importDesignDocument(json:unknown){if(typeof json!=="string"||json.length>100000)return fail();return parseDesignDocument(JSON.parse(json));}
export function reachableScreens(raw:unknown){
 const d=parseDesignDocument(raw),found=new Set([d.start]),queue=[d.start];
 while(queue.length){const next=queue.shift()!;const s=d.screens.find(s=>s.id===next)!;for(const l of s.layers)if(l.visible&&l.target&&!found.has(l.target)){found.add(l.target);queue.push(l.target);}}
 return d.screens.map(s=>({id:s.id,reachable:found.has(s.id)}));
}
