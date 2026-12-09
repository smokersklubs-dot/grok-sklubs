import type { WorkflowDraft } from "./workflow-draft.js";
import type { Chantier, ChantierTask, TaskState } from "./chantiertypes.js";
import { workflowChantierProposal } from "./workflow-chantier-proposal.js";

export type WorkflowNodeStatus = { nodeId:string; state:TaskState|"planned"|"unknown"; attempts:number };
export type WorkflowRuntimeStatus = {
 revision:number; observedAt:number; chantierId:string|null;
 state:"unlinked"|"unavailable"|"plan-changed"|"linked";
 chantierStatus:Chantier["status"]|null; nodes:WorkflowNodeStatus[];
};
/** A read-only projection of persistent native task state. Never inferred from avatar activity.
 * Compare structure and assigned agents; task contracts may be completed in the native editor.
 */
export function projectWorkflowRuntime(draft:WorkflowDraft,ownerId:string,revision:number,
 project:Chantier|null, tasks:ChantierTask[], eligible:(id:string)=>boolean, observedAt=Date.now()):WorkflowRuntimeStatus {
 const base={revision,observedAt,chantierId:null,chantierStatus:null,nodes:[]};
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
 return {revision,observedAt,chantierId:project.id,chantierStatus:project.status,state:"linked",nodes};
}
