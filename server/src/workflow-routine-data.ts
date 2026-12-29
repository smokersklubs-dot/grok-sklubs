import { createHash } from "node:crypto";
import { validateWorkflowDraft, assertWorkflowOwner, type WorkflowDraft } from "./workflow-draft.js";
import { planWorkflowDraft } from "./workflow-preview.js";
import { boundedJson, evaluateWorkflowData, parseJoinOperation, type Json } from "./workflow-data.js";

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
   if(!op||typeof op!=="object"||Array.isArray(op)||!["select","filter","map","merge","condition","join"].includes(String((op as Record<string,unknown>).kind)))return reject();
   if((op as Record<string,unknown>).kind==="join")parseJoinOperation(op,parents.get(n.id)!);
  }else if(n.kind==="report"){if(n.config&&Object.keys(n.config).length)return reject();}
  else return reject();
 }
 const results=new Map<string,Json>();
 const choices=new Map<string,string>();
 let total=0;
 for(const id of v.order){
  const node=byId.get(id)!;
  const incoming=parents.get(id)!.sort();
  const active=incoming.filter(p=>results.has(p)&&(!choices.has(p)||choices.get(p)===id));
  if(incoming.length&&!active.length)continue;
  const inputs=active.map(p=>results.get(p)!);
  let value:Json;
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
   if(!["select","filter","map","merge","condition","join"].includes(String(kind)))return reject();
   if(kind==="join")value=evaluateWorkflowData(Object.fromEntries(active.map(p=>[p,results.get(p)!])),op);
   else if(kind==="merge"&&inputs.length>1)value=evaluateWorkflowData(inputs,op);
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
 return {steps:results.size,result,sha256:createHash("sha256").update(JSON.stringify(result)).digest("hex")};
}
/** The exact saved revision a routine target names (hash checked when given). */
export function resolveRoutineGraph(ownerId:string,target:string,lookup:Lookup){return load(ownerId,target,lookup);}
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
