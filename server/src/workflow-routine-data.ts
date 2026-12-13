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
export function evaluateRoutineGraph(draft:WorkflowDraft,ownerId:string):{steps:number;result:Json;sha256:string}{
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
 const results=new Map<string,Json>();
 let total=0;
 for(const id of v.order){
  const node=byId.get(id)!;
  const incoming=parents.get(id)!.sort();
  const inputs=incoming.map(p=>{if(!results.has(p))return reject();return results.get(p)!;});
  let value:Json;
  if(node.kind==="trigger"){
   if(incoming.length||!exact(node.config,"input"))return reject();
   value=boundedJson(node.config!.input);
  }else if(node.kind==="condition"){
   if(inputs.length!==1||!exact(node.config,"test"))return reject();
   value=evaluateWorkflowData(inputs[0],{kind:"condition",test:node.config!.test});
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
 const result=results.get(sinks[0]!.id)!;
 return {steps:results.size,result,sha256:createHash("sha256").update(JSON.stringify(result)).digest("hex")};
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
 evaluateRoutineGraph(p.item.draft,ownerId);
 return p.pinned;
}
/** Called by the existing routine runner; refuses edits/deletions and unpinned references. */
export function runPinnedRoutineGraph(ownerId:string,target:string,lookup:Lookup){
 const p=load(ownerId,target,lookup);
 if(!p.hasHash)return reject();
 return evaluateRoutineGraph(p.item.draft,ownerId);
}
