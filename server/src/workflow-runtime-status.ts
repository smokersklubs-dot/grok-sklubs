import type { WorkflowDraft } from "./workflow-draft.js";
import type { Chantier, ChantierTask, TaskState } from "./chantiertypes.js";
import { workflowChantierProposal } from "./workflow-chantier-proposal.js";

export type WorkflowNodeStatus = { nodeId:string; state:TaskState|"planned"|"unknown"; attempts:number };
export type TransferRow={task_key:string;upstream_key:string;attempt:number;batch_id:string;files:number;bytes:number;verified_at:number};
export type WorkflowTransferStatus={edgeId:string;receiptId:string;attempt:number;files:number;bytes:number;verifiedAt:number};
export type WorkflowRuntimeStatus = {
 workflowId:string; revision:number; observedAt:number; chantierId:string|null;
 state:"unlinked"|"unavailable"|"plan-changed"|"linked";
 chantierStatus:Chantier["status"]|null; nodes:WorkflowNodeStatus[]; transfers:WorkflowTransferStatus[];
};
/** A read-only projection of persistent native task state. Never inferred from avatar activity.
 * Compare structure and assigned agents; task contracts may be completed in the native editor.
 */
export function projectWorkflowRuntime(draft:WorkflowDraft,ownerId:string,revision:number,
 project:Chantier|null, tasks:ChantierTask[], eligible:(id:string)=>boolean, observedAt=Date.now(), receipts:TransferRow[]=[]):WorkflowRuntimeStatus {
 const base={workflowId:draft.id,revision,observedAt,chantierId:null,chantierStatus:null,nodes:[],transfers:[]};
 if(!project)return {...base,state:"unavailable"};
 let expected:ReturnType<typeof workflowChantierProposal>;
 try{expected=workflowChantierProposal(draft,ownerId,eligible);}
 catch{return {...base,state:"unavailable"};}
 const plan=project.plan;
 if(!eligible(project.plannerBotId)||!plan||plan.tasks.some(t=>!eligible(t.botId)||(t.reviewerBotId&&!eligible(t.reviewerBotId))))
   return {...base,state:"unavailable"};
 const pairs=(edges:{from:string;to:string}[])=>[...new Set(edges.map(e=>e.from+">"+e.to))].sort().join("|");
 const map=new Map(plan.tasks.map(t=>[t.key,t]));
 if(map.size!==expected.plan.tasks.length||plan.tasks.length!==map.size||
   expected.plan.tasks.some(t=>map.get(t.key)?.botId!==t.botId||map.get(t.key)?.integration)||
   pairs(plan.edges)!==pairs(expected.plan.edges))return {...base,state:"plan-changed",chantierId:project.id,chantierStatus:project.status};
 const states=new Map(tasks.map(t=>[t.key,t]));
 if(states.size!==tasks.length||tasks.some(t=>!map.has(t.key)||map.get(t.key)?.botId!==t.botId))
   return {...base,state:"plan-changed",chantierId:project.id,chantierStatus:project.status};
 const nodes:WorkflowNodeStatus[]=Object.entries(expected.nodeKeys).map(([nodeId,key])=>{
   const t=states.get(key);
   return {nodeId,state:t?.state??(project.status==="proposed"||project.status==="planning"?"planned":"unknown"),attempts:t?.attempts??0};
 });
 const transfers:WorkflowTransferStatus[]=[];
 for(const edge of draft.edges){
   const from=expected.nodeKeys[edge.source],to=expected.nodeKeys[edge.target];
   if(!from||!to)continue;
   const task=states.get(to);
   // Show verified copies only, not a claim that the consumer read them.
   // Copies prepared before a failed dispatch are not attributed to a running attempt.
   const candidates=receipts.filter(r=>r.task_key===to&&r.upstream_key===from&&task&&
     r.attempt===task.attempts&&task.attempts>0&&Number.isSafeInteger(r.verified_at)&&r.verified_at<=observedAt&&
     Number.isSafeInteger(r.files)&&r.files>0&&Number.isSafeInteger(r.bytes)&&r.bytes>=0&&/^[a-zA-Z0-9-]{1,80}$/.test(r.batch_id));
   candidates.sort((a,b)=>b.verified_at-a.verified_at||b.batch_id.localeCompare(a.batch_id));
   const receipt=candidates[0];
   if(receipt)transfers.push({edgeId:edge.id,receiptId:receipt.batch_id+":"+edge.id,attempt:receipt.attempt,files:receipt.files,bytes:receipt.bytes,verifiedAt:receipt.verified_at});
 }
 return {workflowId:draft.id,revision,observedAt,chantierId:project.id,chantierStatus:project.status,state:"linked",nodes,transfers};
}
