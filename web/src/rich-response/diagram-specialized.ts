export type Participant={id:string;label:string};
export type Message={from:string;to:string;label:string;kind:"call"|"return"|"async"};
export type SequenceSpec={version:1;title:string;participants:Participant[];messages:Message[]};
export type Attribute={id:string;label:string;dataType:string;key:"none"|"primary"|"foreign"};
export type Entity={id:string;label:string;attributes:Attribute[]};
export type Relation={fromEntity:string;fromAttribute:string;toEntity:string;toAttribute:string;cardinality:"1:1"|"1:N"|"N:1"|"N:N"};
export type DatabaseSpec={version:1;title:string;entities:Entity[];relations:Relation[]};
const invalid=():never=>{throw new Error("Invalid specialized diagram");};
function obj(v:unknown,keys:string[]){if(!v||typeof v!=="object"||Array.isArray(v)||![Object.prototype,null].includes(Object.getPrototypeOf(v)))return invalid();const o=v as Record<string,unknown>;if(Object.keys(o).length!==keys.length||!keys.every(k=>Object.hasOwn(o,k)))return invalid();return o;}
function text(v:unknown,max:number){if(typeof v!=="string"||!v.trim()||v.length>max)return invalid();return v;}
function id(v:unknown){const s=text(v,48);if(!/^[a-zA-Z0-9_-]+$/.test(s))return invalid();return s;}
function arr(v:unknown,max:number,min=0){if(!Array.isArray(v)||v.length<min||v.length>max)return invalid();return Array.from(v) as unknown[];}
function unique<T extends {id:string}>(v:T[]){if(new Set(v.map(x=>x.id)).size!==v.length)return invalid();return v;}
export function parseSequence(v:unknown):SequenceSpec{
 const o=obj(v,["version","title","participants","messages"]);if(o.version!==1)return invalid();
 const participants=unique(arr(o.participants,12,2).map(p=>{const a=obj(p,["id","label"]);return {id:id(a.id),label:text(a.label,100)};})),ids=new Set(participants.map(p=>p.id));
 const messages=arr(o.messages,100).map(m=>{const a=obj(m,["from","to","label","kind"]),from=id(a.from),to=id(a.to);if(!ids.has(from)||!ids.has(to)||from===to||!["call","return","async"].includes(String(a.kind)))return invalid();return {from,to,label:text(a.label,160),kind:a.kind as Message["kind"]};});
 return {version:1,title:text(o.title,200),participants,messages};
}
export function parseDatabase(v:unknown):DatabaseSpec{
 const o=obj(v,["version","title","entities","relations"]);if(o.version!==1)return invalid();
 const entities=unique(arr(o.entities,30,1).map(e=>{const a=obj(e,["id","label","attributes"]);const attributes=unique(arr(a.attributes,30,1).map(f=>{const b=obj(f,["id","label","dataType","key"]);if(!["none","primary","foreign"].includes(String(b.key)))return invalid();return {id:id(b.id),label:text(b.label,80),dataType:text(b.dataType,80),key:b.key as Attribute["key"]};}));return {id:id(a.id),label:text(a.label,100),attributes};}));
 const map=new Map(entities.map(e=>[e.id,new Set(e.attributes.map(a=>a.id))]));
 const relations=arr(o.relations,100).map(r=>{const a=obj(r,["fromEntity","fromAttribute","toEntity","toAttribute","cardinality"]);const fromEntity=id(a.fromEntity),fromAttribute=id(a.fromAttribute),toEntity=id(a.toEntity),toAttribute=id(a.toAttribute);if(!map.get(fromEntity)?.has(fromAttribute)||!map.get(toEntity)?.has(toAttribute)||!["1:1","1:N","N:1","N:N"].includes(String(a.cardinality)))return invalid();return {fromEntity,fromAttribute,toEntity,toAttribute,cardinality:a.cardinality as Relation["cardinality"]};});
 return {version:1,title:text(o.title,200),entities,relations};
}
