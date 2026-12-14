import { createHash } from "node:crypto";
import { validateWorkflowDraft, assertWorkflowOwner, type WorkflowDraft } from "./workflow-draft.js";
import { planWorkflowDraft } from "./workflow-preview.js";
import { boundedJson, evaluateWorkflowData, type Json } from "./workflow-data.js";

export type RoutineDraftSnapshot={draft:WorkflowDraft;revision:number};
type Lookup=(ownerId:string,id:string)=>RoutineDraftSnapshot|null;
const reject=():never=>{throw Error("Workflow revision or deterministic graph unavailable.");};
const exact=(value:Record<string,unknown>|undefined,key:string)=>!!value&&Object.keys(value).length===1&&Object.prototype.hasOwnProperty.call(value,key);
/** Local computation only, inside an existing native routine run. No independent scheduler,
 * model, network, shell, file access or external effects. Unsupported graph kinds fail closed.
 * One literal input, deterministic transformations, and one report sink.
 */
/** Thrown only while collecting reads: an active connector_read node needs its (single, pinned) native read. */
export class NeedRead extends Error{constructor(readonly node:ConnectorReadNode){super("Connector read required.");}}
export type ConnectorReadNode={nodeId:string;capabilityId:string;schemaHash:string;input:Record<string,unknown>};
export type NodeTrace={nodeId:string;state:"done"|"read"|"skipped"|"failed"};
export type GraphOptions={reads?:Map<string,Json>;dry?:boolean};
const READ_KEYS=["kind","capability_id","schema_hash","input"];
function readSpec(nodeId:string,op:Record<string,unknown>):ConnectorReadNode{
 const keys=Object.keys(op);
 const input=op.input===undefined?{}:op.input;
 if(!keys.every(k=>READ_KEYS.includes(k))||typeof op.capability_id!=="string"||typeof op.schema_hash!=="string"||!input||typeof input!=="object"||Array.isArray(input))return reject();
 return {nodeId,capabilityId:op.capability_id,schemaHash:op.schema_hash,input:input as Record<string,unknown>};
}
/** The pinned native reads a graph declares (structure only; nothing is called). */
export function connectorReadsOf(draft:WorkflowDraft):ConnectorReadNode[]{
 return draft.nodes.filter(n=>n.kind==="action"&&(n.config?.operation as Record<string,unknown>|undefined)?.kind==="connector_read")
  .map(n=>readSpec(n.id,(n.config!.operation as Record<string,unknown>)));
}
export function evaluateRoutineGraph(draft:WorkflowDraft,ownerId:string,opts:GraphOptions={}):{steps:number;result:Json;sha256:string;trace:NodeTrace[]}{
 assertWorkflowOwner(draft,ownerId);
 const v=validateWorkflowDraft(draft);
 if(!v.ok||draft.nodes.length>25||draft.edges.length>60)return reject();
 const byId=new Map(draft.nodes.map(n=>[n.id,n]));
 const parents=new Map(draft.nodes.map(n=>[n.id,[] as string[]]));
 for(const e of draft.edges){
  const list=parents.get(e.target)!;
  if(list.includes(e.source))return reject();
  list.push(e.source);
 }
 const sinks=draft.nodes.filter(n=>!draft.edges.some(e=>e.source===n.id));
 if(sinks.length!==1||sinks[0]!.kind!=="report")return reject();
 const routes=new Map<string,{yes:string;no:string}>();
 for(const n of draft.nodes){
  if(n.kind!=="condition"||!n.config||!Object.prototype.hasOwnProperty.call(n.config,"branches"))continue;
  const b=n.config.branches;
  if(Object.keys(n.config).length!==2||!Object.prototype.hasOwnProperty.call(n.config,"test")||!b||typeof b!=="object"||Array.isArray(b))return reject();
  const {yes,no}=b as Record<string,unknown>;
  const targets=draft.edges.filter(e=>e.source===n.id).map(e=>e.target);
  if(Object.keys(b).length!==2||typeof yes!=="string"||typeof no!=="string"||yes===no||targets.length!==2||!targets.includes(yes)||!targets.includes(no))return reject();
  routes.set(n.id,{yes,no});
 }
 // Check even inactive branches for unsupported node kinds and external operations.
 for(const n of draft.nodes){
  if(n.kind==="trigger"){if(!exact(n.config,"input"))return reject();}
  else if(n.kind==="condition"){if(!routes.has(n.id)&&!exact(n.config,"test"))return reject();}
  else if(n.kind==="action"){
   if(!exact(n.config,"operation"))return reject();
   const op=n.config!.operation;
   if(!op||typeof op!=="object"||Array.isArray(op)||!["select","filter","map","merge","condition","connector_read"].includes(String((op as Record<string,unknown>).kind)))return reject();
   if((op as Record<string,unknown>).kind==="connector_read")readSpec(n.id,op as Record<string,unknown>);
  }else if(n.kind==="report"){if(n.config&&Object.keys(n.config).length)return reject();}
  else return reject();
 }
 const results=new Map<string,Json>();
 const choices=new Map<string,string>();
 const opaque=new Set<string>(); // dry validation only: values that depend on a read nobody has made
 let total=0;
 for(const id of v.order){
  const node=byId.get(id)!;
  const incoming=parents.get(id)!.sort();
  const active=incoming.filter(p=>results.has(p)&&(!choices.has(p)||choices.get(p)===id));
  if(incoming.length&&!active.length)continue;
  const inputs=active.map(p=>results.get(p)!);
  let value:Json;
  const isRead=node.kind==="action"&&(node.config?.operation as Record<string,unknown>|undefined)?.kind==="connector_read";
  if(isRead){
   // Only an active node reaches this point: an inactive branch never makes a call.
   if(opts.dry){opaque.add(id);results.set(id,null);continue;}
   const spec=readSpec(id,node.config!.operation as Record<string,unknown>);
   if(!opts.reads)return reject();
   if(!opts.reads.has(id))throw new NeedRead(spec);
   value=opts.reads.get(id)!;
   total+=Buffer.byteLength(JSON.stringify(value));if(total>512000)return reject();
   results.set(id,value);continue;
  }
  if(opts.dry&&active.some(p=>opaque.has(p))){
   opaque.add(id);results.set(id,null);
   if(node.kind==="condition"&&routes.has(id)){/* both branches stay possible */}
   continue;
  }
  if(node.kind==="trigger"){
   if(incoming.length||!exact(node.config,"input"))return reject();
   value=boundedJson(node.config!.input);
  }else if(node.kind==="condition"){
   if(inputs.length!==1)return reject();
   const verdict=evaluateWorkflowData(inputs[0],{kind:"condition",test:node.config!.test});
   const route=routes.get(id);
   if(route){choices.set(id,verdict===true?route.yes:route.no);value=inputs[0]!;}
   else value=verdict;
  }else if(node.kind==="action"){
   if(!exact(node.config,"operation"))return reject();
   const op=node.config!.operation;
   if(!op||typeof op!=="object"||Array.isArray(op))return reject();
   const kind=(op as Record<string,unknown>).kind;
   if(!["select","filter","map","merge","condition"].includes(String(kind)))return reject();
   if(kind==="merge"&&inputs.length>1)value=evaluateWorkflowData(inputs,op);
   else{if(inputs.length!==1)return reject();value=evaluateWorkflowData(inputs[0],op);}
  }else if(node.kind==="report"){
   if(id!==sinks[0]!.id||inputs.length!==1||(node.config&&Object.keys(node.config).length))return reject();
   value=inputs[0]!;
  }else return reject();
  total+=Buffer.byteLength(JSON.stringify(value));
  if(total>512000)return reject();
  results.set(id,value);
 }
 if(!results.has(sinks[0]!.id))return reject();
 const result=results.get(sinks[0]!.id)!;
 // What this evaluation observed, in execution order. A node on a branch that was not chosen is "skipped", never "done".
 const trace:NodeTrace[]=v.order.map(id=>{
  const node=byId.get(id)!;
  const ran=results.has(id);
  const isRead=node.kind==="action"&&(node.config?.operation as Record<string,unknown>|undefined)?.kind==="connector_read";
  return {nodeId:id,state:!ran?"skipped":isRead?"read":"done"};
 });
 return {steps:results.size,result,sha256:createHash("sha256").update(JSON.stringify(result)).digest("hex"),trace};
}
function load(ownerId:string,target:string,lookup:Lookup){
 const m=/^([A-Za-z0-9_-]{1,80})@([1-9][0-9]{0,9})(?:@([a-f0-9]{64}))?$/.exec(target);
 if(!m)return reject();
 const revision=Number(m[2]),item=lookup(ownerId,m[1]!);
 if(!item||item.revision!==revision||item.draft.id!==m[1])return reject();
 const hash=planWorkflowDraft(item.draft,ownerId).fingerprint;
 if(m[3]&&m[3]!==hash)return reject();
 return {item,hash,pinned:m[1]+"@"+revision+"@"+hash,hasHash:!!m[3]};
}
/** Called by the owner-only routine configuration path; validates without external effects. */
export function pinRoutineGraph(ownerId:string,target:string,lookup:Lookup):string{
 const p=load(ownerId,target,lookup);
 evaluateRoutineGraph(p.item.draft,ownerId,{dry:true});
 return p.pinned;
}
/** The reads of an exactly pinned graph, for owner-side preflight at activation. */
export function pinnedReads(ownerId:string,target:string,lookup:Lookup){
 const p=load(ownerId,target,lookup);
 return connectorReadsOf(p.item.draft);
}
/** Called by the existing routine runner; refuses edits/deletions and unpinned references. */
export function runPinnedRoutineGraph(ownerId:string,target:string,lookup:Lookup){
 const p=load(ownerId,target,lookup);
 if(!p.hasHash)return reject();
 return evaluateRoutineGraph(p.item.draft,ownerId);
}
export const MAX_GRAPH_READS=5;
/** Live run: loads the pinned revision once, then answers each active read in graph order. A read that fails,
 * is refused or changed aborts the whole run: no partial success, no retry, no replay. */
export async function runPinnedRoutineGraphLive(ownerId:string,target:string,lookup:Lookup,read:(n:ConnectorReadNode)=>Promise<Json>){
 const p=load(ownerId,target,lookup);
 if(!p.hasHash)return reject();
 const reads=new Map<string,Json>();
 for(;;){
  try{return {...evaluateRoutineGraph(p.item.draft,ownerId,{reads}),reads:reads.size};}
  catch(e){
   if(!(e instanceof NeedRead))throw e;
   if(reads.size>=MAX_GRAPH_READS)return reject();
   try{reads.set(e.node.nodeId,boundedJson(await read(e.node)));}
   catch(err){
    // Honest partial observation: the reads that finished, then the one that did not.
    const partial:NodeTrace[]=[...[...reads.keys()].map((nodeId):NodeTrace=>({nodeId,state:"read"})),{nodeId:e.node.nodeId,state:"failed"}];
    throw Object.assign(err instanceof Error?err:Error("Connector read failed."),{trace:partial});
   }
  }
 }
}
