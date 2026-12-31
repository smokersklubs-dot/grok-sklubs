import { assertWorkflowOwner, validateWorkflowDraft, type WorkflowDraft, type WorkflowNode } from "./workflow-draft.js";
import type { ChantierPlan, PlanEdge, PlanTask } from "./chantiertypes.js";

/** Maps every block of a saved workflow onto the native chantier engine (no second engine):
 * - agent / action / report: a task done by the assigned agent with its own tools and connectors. External actions run
 *   through those existing tools, under their existing approvals (publishing, paying, deleting ask the owner).
 * - condition: a task (PlanTask.condition) that writes its verdict in condition.txt. With two outputs (config.branches),
 *   TRUE runs `yes` and FALSE runs `no`; without them, FALSE stops the tasks after it.
 * - approval: an owner gate (PlanTask.ownerGate): the chantier waits for the owner's « accept » or « stop branch ».
 * - trigger: not a task (a manual start, or the routine binding for a schedule).
 * A proposal is not an execution authorization: the owner completes and approves the plan before anything runs.
 * Owner decision 14 Dec 2026: lift the agent-only restriction of the first tranche. */
const settings = (n: WorkflowNode) => n.config && Object.keys(n.config).length ? ` Settings: ${JSON.stringify(n.config).slice(0, 1500)}` : "";
function inputOf(n: WorkflowNode): string {
  if (n.kind === "action") return `Perform this external action with your own tools and connectors: ${n.label}.${settings(n)} Actions that publish, pay or delete keep asking the owner first. Write what was done and its result in your output folder.`;
  if (n.kind === "report") return `Write the report: ${n.label}, from the results you receive.${settings(n)}`;
  if (n.kind === "condition") return `Evaluate this condition on the results you receive: ${n.label}.${settings(n)} Write condition.txt with TRUE or FALSE on its first line, then the reason.`;
  if (n.kind === "approval") return `Owner approval: ${n.label}.`;
  return `${n.label}${settings(n)}`;
}
export function workflowChantierProposal(draft:WorkflowDraft, ownerId:string, eligible:(id:string)=>boolean) {
  assertWorkflowOwner(draft,ownerId);
  const validation=validateWorkflowDraft(draft);
  if(!validation.ok)throw Error("Workflow graph is invalid.");
  const nodes=draft.nodes.filter(n=>n.kind!=="trigger");
  // A typed AI operation must not be downgraded into an unpinned generic agent instruction.
  // Keep the new palette capabilities blocked until the native approved dispatchers are qualified.
  const unqualifiedAi = new Set(["llm", "image", "video", "image_generate", "video_generate"]);
  if (nodes.some(n => n.kind === "action" && unqualifiedAi.has(String((n.config?.operation as {kind?:unknown}|undefined)?.kind))))
    throw Error("Bloc IA dédié non raccordé : modèle exact, autorisation et reçu natifs requis.");
  if(nodes.length<1||nodes.length>20||draft.edges.length>100)throw Error("Workflow proposal requires 1–20 tasks and at most 100 connections.");
  const planner=nodes.find(n=>n.agentId)?.agentId;
  if(!planner)throw Error("Workflow proposal needs at least one block assigned to an agent.");
  if(nodes.some(n=>n.kind==="agent"&&!n.agentId))throw Error("Each agent block needs an assigned agent.");
  // An action, report or condition without its own agent is done by the nearest agent before it, else by the planner.
  const byId=new Map(draft.nodes.map(n=>[n.id,n]));
  const agentOf=(n:WorkflowNode):string=>{
    if(n.agentId)return n.agentId;
    const seen=new Set<string>(),todo=draft.edges.filter(e=>e.target===n.id).map(e=>e.source);
    while(todo.length){const id=todo.shift()!;if(seen.has(id))continue;seen.add(id);const up=byId.get(id);
      if(up?.agentId)return up.agentId;todo.push(...draft.edges.filter(e=>e.target===id).map(e=>e.source));}
    return planner;
  };
  for(const n of nodes){const bot=agentOf(n);if(!eligible(bot)||bot.length>60)throw Error("Workflow proposal supports eligible agents only.");}
  const keyOf=new Map(nodes.map((n,i)=>[n.id,"wf-"+(i+1)]));
  const gates=new Set(nodes.filter(n=>n.kind==="approval").map(n=>keyOf.get(n.id)!));
  const tasks:PlanTask[]=nodes.map(n=>({key:keyOf.get(n.id)!,title:n.kind==="approval"?`Approval: ${n.label}`:n.label,role:"other",botId:agentOf(n),reviewerBotId:"",
    deliverable:"",contract:{input:inputOf(n),output:"",checks:[],criteria:[],scope:[]},resources:[],...(n.kind==="approval"?{ownerGate:true}:{}),
    ...(n.kind==="condition"?{condition:true,contract:{input:inputOf(n),output:"condition.txt (TRUE or FALSE on its first line, then the reason)",checks:[{id:"c1",kind:"file_exists" as const,label:"condition.txt written",path:"condition.txt"}],criteria:[],scope:[]}}:{})}));
  // A condition with two outputs (config.branches, set in the condition editor): TRUE runs `yes`, FALSE runs `no`.
  for(const n of nodes){
    if(n.kind!=="condition")continue;
    const br=n.config?.branches as {yes?:unknown;no?:unknown}|undefined;
    const yes=typeof br?.yes==="string"?keyOf.get(br.yes):undefined,no=typeof br?.no==="string"?keyOf.get(br.no):undefined;
    if(yes&&no&&yes!==no)tasks.find(t=>t.key===keyOf.get(n.id))!.branches={yes,no};
  }
  const edges:PlanEdge[]=draft.edges.filter(e=>keyOf.has(e.source)&&keyOf.has(e.target)).map(e=>({from:keyOf.get(e.source)!,to:keyOf.get(e.target)!,artifact:""}));
  // An owner gate produces no files: what reaches it passes on to the tasks after it.
  const seen=new Set(edges.map(e=>e.from+">"+e.to));
  let added=true;
  while(added){
    added=false;
    for(const g of gates)for(const into of edges.filter(e=>e.to===g))for(const out of edges.filter(e=>e.from===g)){
      if(gates.has(into.from)||into.from===out.to||seen.has(into.from+">"+out.to))continue;
      seen.add(into.from+">"+out.to);edges.push({from:into.from,to:out.to,artifact:""});added=true;
    }
  }
  const plan:ChantierPlan={
    observations:["Imported from a saved workflow draft; review task inputs and outputs before approving."],
    assumptions:[],
    unknowns:[{id:"scope",text:"Confirm the actual task instructions, output checks, allowed tools and cost limits in this native plan before approval.",answer:""}],
    requirements:[],
    tasks,
    edges,
    maxAttempts:1
  };
  return {plan,plannerBotId:planner,nodeKeys:Object.fromEntries(keyOf)};
}
