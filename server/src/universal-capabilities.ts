import { createHash } from "node:crypto";

export type CapabilityAdapter = "mcp-remote"|"mcp-local"|"native"|"http"|"social";
export type CapabilityEffect = "read-declared"|"write-declared"|"destructive-declared"|"unknown";
export type CapabilitySource = {adapter:CapabilityAdapter;connectionId:string;connectionName:string;connectionState:string;operation:string;schema?:unknown;effect:CapabilityEffect};
export type Capability = Omit<CapabilitySource,"schema"> & {id:string;schemaHash:string|null;verification:"unverified";executionAuthorized:false};
const MAX_SCHEMA_BYTES=64*1024;
function canonical(value:unknown,depth=0,budget={left:4096}):string {
  if(--budget.left<0||depth>32)throw Error("Schema limit exceeded");
  if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number") {
    if(typeof value==="number"&&!Number.isFinite(value))throw Error("Nonfinite schema");
    if(typeof value==="string"&&value.length>MAX_SCHEMA_BYTES)throw Error("Schema limit exceeded");
    return JSON.stringify(value);
  }
  if(Array.isArray(value))return "["+value.map(v=>canonical(v,depth+1,budget)).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.keys(value).filter(k=>(value as Record<string,unknown>)[k]!==undefined).sort().map(k=>JSON.stringify(k)+":"+canonical((value as Record<string,unknown>)[k],depth+1,budget)).join(",")+"}";
  throw Error("Invalid schema");
}
function digest(s:string){return createHash("sha256").update(s).digest("hex");}
export function schemaFingerprint(value:unknown):string|null {
  if(value===undefined)return null;
  try{const serialized=canonical(value);return Buffer.byteLength(serialized)>MAX_SCHEMA_BYTES?null:digest(serialized);}catch{return null;}
}
/** Output contains no connection credentials, schemas, URLs, descriptions, or execution authority.
 * Provider annotations are claims, not permission. A changed schema invalidates the future binding.
 */
export function capabilityProjection(sources:CapabilitySource[],limit=1000):Capability[] {
  const out:Capability[]=[];const seen=new Set<string>();
  for(const s of sources){
    if(out.length>=limit)break;
    if(!s.connectionId||s.connectionId.length>128||!s.operation||s.operation.length>300)continue;
    const id=digest(JSON.stringify([s.adapter,s.connectionId,s.operation]));
    if(seen.has(id))continue;seen.add(id);
    out.push({id,adapter:s.adapter,connectionId:s.connectionId,connectionName:s.connectionName.slice(0,120),connectionState:s.connectionState,operation:s.operation,effect:s.effect,
      schemaHash:schemaFingerprint(s.schema),verification:"unverified",executionAuthorized:false});
  }
  return out;
}
