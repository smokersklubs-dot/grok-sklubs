import type { Row } from "../types";
import { isPagesOrigin } from "./pagesOrigin.ts";

type Scope = "personal" | "shared";
export type ArtifactCall =
  | { id:number; action:"load"; scope:Scope }
  | { id:number; action:"save"; scope:Scope; value:unknown; revision:number }
  | { id:number; action:"records"; scope:Scope; op:"list"|"get"|"create"|"update"|"delete"; collection:string; recordId?:string; revision?:number; value?:unknown; query?:RecordQuery }
  | { id:number; action:"ask"; text:string }
  | { id:number; action:"connect"; text:string; app:string };

/** ART-10: a list request of window.sklubot.records(collection).list(query). */
export type RecordQuery = { q?:string; limit?:number; offset?:number; where?:Record<string,string|number|boolean> };
const COLLECTION=/^[A-Za-z][A-Za-z0-9_-]{0,63}$/, RECORD_ID=/^[A-Za-z0-9_-]{1,64}$/, FIELD=/^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
function recordQuery(raw:unknown):RecordQuery|null {
  if(raw===undefined||raw===null)return {};
  if(typeof raw!=="object"||Array.isArray(raw))return null;
  const {q,limit,offset,where}=raw as Record<string,unknown>;
  const out:RecordQuery={};
  if(q!==undefined){if(typeof q!=="string"||q.length>200)return null;out.q=q;}
  if(limit!==undefined){if(typeof limit!=="number"||!Number.isSafeInteger(limit)||limit<1||limit>500)return null;out.limit=limit;}
  if(offset!==undefined){if(typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0||offset>1_000_000)return null;out.offset=offset;}
  if(where!==undefined){
    if(!where||typeof where!=="object"||Array.isArray(where))return null;
    const entries=Object.entries(where);
    if(entries.length>8)return null;
    for(const [k,v] of entries)if(!FIELD.test(k)||!(typeof v==="boolean"||(typeof v==="number"&&Number.isFinite(v))||(typeof v==="string"&&v.length<=200)))return null;
    out.where=Object.fromEntries(entries) as RecordQuery["where"];
  }
  return out;
}

/** The address of a records request (server artifactdata.ts, ART-10). */
export function recordsPath(token:string,version:number,call:Extract<ArtifactCall,{action:"records"}>) {
  const base="/pages/"+encodeURIComponent(token)+"/records/"+call.scope+"/"+call.collection;
  const p=new URLSearchParams({version:String(version)});
  if(call.op==="list"){
    const q=call.query??{};
    if(q.q)p.set("q",q.q);
    if(q.limit)p.set("limit",String(q.limit));
    if(q.offset)p.set("offset",String(q.offset));
    for(const [k,v] of Object.entries(q.where??{}))p.set("where."+k,String(v));
    return base+"?"+p;
  }
  if(call.op==="create")return base+"?"+p;
  if(call.op==="delete")p.set("revision",String(call.revision));
  return base+"/"+call.recordId+"?"+p;
}

export function atelierUrl(src:string,token:string,origin:string,nonce:string) {
  try {
    const url=new URL(src,origin);
    const m=/^\/p\/([\w-]+)\/v\/([1-9]\d*)\/[^/]+\/$/.exec(url.pathname);
    if (!m || m[1]!==token || !Number.isSafeInteger(Number(m[2])) || !isPagesOrigin(url.origin,origin)
        || url.username || url.password || !/^[a-f0-9]{32}$/.test(nonce)) return null;
    url.searchParams.set("atelier",nonce);
    return {href:url.href,version:Number(m[2])};
  } catch { return null; }
}

const usable = (v:unknown,n:number): v is string =>
  typeof v==="string" && v.length<=n && !!v.trim() && !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v);
function validJson(v:unknown,level=0,budget={left:65536}):boolean {
  if (level>16 || --budget.left<0) return false;
  if (typeof v==="string") return (budget.left-=v.length)>=0;
  if (v===null || typeof v==="boolean") return true;
  if (typeof v==="number") return Number.isFinite(v);
  if (!v || typeof v!=="object") return false;
  if (Array.isArray(v)) return v.length<=16384 && v.every(x=>validJson(x,level+1,budget));
  if (Object.getPrototypeOf(v)!==Object.prototype) return false;
  return Object.entries(v).every(([k,x])=>(budget.left-=k.length)>=0 && !["__proto__","constructor","prototype"].includes(k) && validJson(x,level+1,budget));
}
export function parseCall(raw:unknown):ArtifactCall|null {
  if(!raw || typeof raw!=="object" || Array.isArray(raw))return null;
  const {id,action,scope,text,app,revision,value}=raw as Record<string,unknown>;
  if(typeof id!=="number"||!Number.isSafeInteger(id)||id<1)return null;
  if(action==="ask"&&usable(text,4000))return {id,action,text};
  if(action==="connect"&&usable(text,4000)&&usable(app,80)&&/^[\p{L}\p{N}_. -]+$/u.test(app))return {id,action,text,app};
  if(scope!=="shared"&&scope!=="personal")return null;
  if(action==="load")return {id,action,scope};
  if(action==="records"){
    const {op,collection,recordId,query}=raw as Record<string,unknown>;
    if(typeof collection!=="string"||!COLLECTION.test(collection))return null;
    if(op==="list"){const q=recordQuery(query);return q?{id,action,scope,op,collection,query:q}:null;}
    if(op==="create"&&recordId!==undefined&&(typeof recordId!=="string"||!RECORD_ID.test(recordId)))return null;
    if(op!=="create"&&(typeof recordId!=="string"||!RECORD_ID.test(recordId)))return null;
    if(op==="get")return {id,action,scope,op,collection,recordId:recordId as string};
    if((op==="update"||op==="delete")&&(typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<1))return null;
    if(op==="delete")return {id,action,scope,op,collection,recordId:recordId as string,revision:revision as number};
    if(op!=="create"&&op!=="update")return null;
    try {
      if(value===undefined||!validJson(value)||new TextEncoder().encode(JSON.stringify(value)).length>65536)return null;
    } catch { return null; }
    return op==="create"
      ? {id,action,scope,op,collection,value,...(recordId===undefined?{}:{recordId:recordId as string})}
      : {id,action,scope,op,collection,recordId:recordId as string,revision:revision as number,value};
  }
  if(action!=="save"||typeof revision!=="number"||!Number.isSafeInteger(revision)||revision<0)return null;
  try {
    if(!validJson(value)||new TextEncoder().encode(JSON.stringify(value)).length>65536)return null;
    return {id,action,scope,revision,value};
  } catch { return null; }
}

/** Candidate only. Never return an unseen reply or a message from another thread/account. */
export function replyChoices(rows:readonly Row[],sent:Row) {
  const options:{seq:number;text:string}[]=[];
  for(const row of rows) {
    if(row.botId!==sent.botId || row.generation!==sent.generation || row.seq<=sent.seq || (row.thread??0)!==(sent.thread??0))continue;
    const b=row.body;
    if(b.kind!=="message")continue;
    if(b.role==="user")break;
    if(b.streaming||b.deleted||b.editedTo||b.page||!b.text.trim())continue;
    options.push({seq:row.seq,text:b.text.slice(0,16000)});
  }
  return options;
}
export function validHello(e:MessageEvent, source:Window|null,nonce:string) {
  return !!source && e.source===source && e.origin==="null" && e.data?.type==="sklubot.atelier.v1" &&
    e.data.nonce===nonce && e.ports.length===1;
}
