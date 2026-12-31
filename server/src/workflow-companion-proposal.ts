import { validateWorkflowDraft, type WorkflowDraft, type WorkflowNodeKind } from "./workflow-draft.ts";
type Operation = { op: "add"; id: string; kind: Exclude<WorkflowNodeKind,"trigger">; label: string } | { op: "rename"; id: string; label: string } | { op: "remove" | "unlink"; id: string } | { op: "link"; id: string; source: string; target: string };
export type WorkflowCompanionProposal = { message: string; operations: Operation[] };
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(v);
const clean = (v: unknown,n:number): v is string => typeof v === "string" && !!v.trim() && v.length <= n && !/[\x00-\x08\x0b-\x1f]/.test(v);
const has = (v:object, ...keys:string[]) => Object.keys(v).sort().join(",") === keys.sort().join(",");
function refuse():never {throw Error("Invalid workflow companion proposal.");}
export function parseCompanionProposal(raw:string): WorkflowCompanionProposal {
  if(typeof raw!=="string"||raw.length>24000) return refuse();
  let v:any; try{v=JSON.parse(raw);}catch{return refuse();}
  if(!v||typeof v!=="object"||!has(v,"message","operations")||!clean(v.message,2000)||!Array.isArray(v.operations)||v.operations.length>40)return refuse();
  for(const x of v.operations){
    if(!x||typeof x!=="object"||!id(x.id))return refuse();
    if(x.op==="add"&&has(x,"op","id","kind","label")&&["agent","approval","action","condition","report"].includes(x.kind)&&clean(x.label,120))continue;
    if(x.op==="rename"&&has(x,"op","id","label")&&clean(x.label,120))continue;
    if(["remove","unlink"].includes(x.op)&&has(x,"op","id"))continue;
    if(x.op==="link"&&has(x,"op","id","source","target")&&id(x.source)&&id(x.target))continue;
    return refuse();
  }
  return v;
}
/** Only graph structure and labels are sent. Configs, pinned data, agent references, credentials, IDs of owner and workflow are not sent. */
export function companionGraph(draft:WorkflowDraft) {
  return {nodes:draft.nodes.map(({id,kind,label})=>({id,kind,label})),edges:draft.edges.map(({id,source,target})=>({id,source,target}))};
}
/** Atomic pure candidate (intermediate prefixes may be disconnected, so validate the whole batch). Never persists or executes. */
export function applyCompanionProposal(base:WorkflowDraft, proposal:WorkflowCompanionProposal):WorkflowDraft {
  if(!validateWorkflowDraft(base).ok)return refuse();
  const checked=parseCompanionProposal(JSON.stringify(proposal));
  const next=structuredClone(base);
  const knownNodes=new Set(base.nodes.map(n=>n.id)),knownEdges=new Set(base.edges.map(e=>e.id));
  for(const x of checked.operations){
    if(x.op==="add"){
      if(knownNodes.has(x.id)||next.nodes.length>=100)return refuse();knownNodes.add(x.id);
      next.nodes.push({id:x.id,kind:x.kind,label:x.label});
    }else if(x.op==="rename"){
      const n=next.nodes.find(n=>n.id===x.id);if(!n)return refuse();n.label=x.label;
    }else if(x.op==="remove"){
      const n=next.nodes.find(n=>n.id===x.id);if(!n||n.kind==="trigger")return refuse();
      next.nodes=next.nodes.filter(n=>n.id!==x.id);next.edges=next.edges.filter(e=>e.source!==x.id&&e.target!==x.id);
    }else if(x.op==="unlink"){
      if(!next.edges.some(e=>e.id===x.id))return refuse();next.edges=next.edges.filter(e=>e.id!==x.id);
    }else if(x.op==="link"){
      if(knownEdges.has(x.id)||next.edges.some(e=>e.source===x.source&&e.target===x.target)||next.edges.length>=300||!next.nodes.some(n=>n.id===x.source)||!next.nodes.some(n=>n.id===x.target))return refuse();
      knownEdges.add(x.id);next.edges.push({id:x.id,source:x.source,target:x.target});
    }
  }
  if(!validateWorkflowDraft(next).ok)return refuse();
  return next;
}
export function sameCompanionBase(a:WorkflowDraft,b:WorkflowDraft) {return JSON.stringify(a)===JSON.stringify(b);}
