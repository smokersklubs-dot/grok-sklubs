import { assertWorkflowOwner, validateWorkflowDraft, type WorkflowDraft } from "./workflow-draft.js";
import type { ChantierPlan } from "./chantiertypes.js";

/** Only manual, agent-only DAGs have a native mapping in this tranche.
 * A proposal is not an execution authorization. Never silently omit unsupported nodes.
 */
export function workflowChantierProposal(draft:WorkflowDraft, ownerId:string, eligible:(id:string)=>boolean) {
  assertWorkflowOwner(draft,ownerId);
  const validation=validateWorkflowDraft(draft);
  if(!validation.ok)throw Error("Workflow graph is invalid.");
  const nodes=draft.nodes.filter(n=>n.kind!=="trigger");
  if(nodes.length<1||nodes.length>20||draft.edges.length>100)throw Error("Workflow proposal requires 1–20 agent tasks and at most 100 connections.");
  if(draft.nodes.some(n=>n.config&&Object.keys(n.config).length))throw Error("Workflow node settings are not supported by this proposal adapter.");
  if(nodes.some(n=>n.kind!=="agent"||!n.agentId||!eligible(n.agentId)||n.agentId.length>60))throw Error("Workflow proposal supports assigned eligible agent blocks only.");
  const keyOf=new Map(nodes.map((n,i)=>[n.id,"wf-"+(i+1)]));
  const plan:ChantierPlan={
    observations:["Imported from a saved manual workflow draft; review task inputs and outputs before approving."],
    assumptions:[],
    unknowns:[{id:"scope",text:"Confirm the actual task instructions, output checks, allowed tools and cost limits in this native plan before approval.",answer:""}],
    requirements:[],
    tasks:nodes.map(n=>({key:keyOf.get(n.id)!,title:n.label,role:"other",botId:n.agentId!,reviewerBotId:"",
      deliverable:"",contract:{input:n.label,output:"",checks:[],criteria:[],scope:[]},resources:[]})),
    edges:draft.edges.filter(e=>keyOf.has(e.source)&&keyOf.has(e.target)).map(e=>({from:keyOf.get(e.source)!,to:keyOf.get(e.target)!,artifact:""})),
    maxAttempts:1
  };
  return {plan,plannerBotId:nodes[0]!.agentId!,nodeKeys:Object.fromEntries(keyOf)};
}
