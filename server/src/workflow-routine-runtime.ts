import { q } from "./db.js";
import { evaluateRoutineGraph,pinRoutineGraph,resolveRoutineGraph,runPinnedRoutineGraph,type RoutineDraftSnapshot } from "./workflow-routine-data.js";
import { checkRunnableFor,runWorkflow,workflowRuns,type WorkflowRun,type RunSource } from "./workflow-runner.js";
import type { WorkflowDraft } from "./workflow-draft.js";
import type { RoutineRecord } from "./routines.js";
import type { BotRecord } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";

function lookup(ownerId:string,id:string):RoutineDraftSnapshot|null{
 const row=q.get<{revision:number;json:string}>("SELECT revision,json FROM workflow_drafts WHERE owner_id=? AND id=?",ownerId,id);
 return row?{revision:row.revision,draft:JSON.parse(row.json) as WorkflowDraft}:null;
}
export function checkDataRoutine(r:RoutineRecord,bot:BotRecord){
 if(r.botId!==bot.id||bot.kind!=="agent"||bot.hidden||bot.parentId||bot.listHidden||isPrivateBot(bot.id)||!["cron","once","webhook"].includes(r.trigger))
  throw Error("Workflow JSON requires an eligible agent and a scheduled, one-time or web-address routine.");
 // Do not invoke the existing language-model condition or silently ignore it.
 const condition=q.get<{condition:string}>("SELECT condition FROM routine_options WHERE routine_id=?",r.id)?.condition;
 if(condition)throw Error("Remove the routine's language condition; use deterministic JSON operations instead.");
}
/** A graph the local deterministic evaluation can replay exactly (no HTTP block, literal input, one report). */
function replayable(draft:WorkflowDraft,owner:string){try{evaluateRoutineGraph(draft,owner);return true;}catch{return false;}}
export function pinDataRoutine(r:RoutineRecord,bot:BotRecord,target:string){
 checkDataRoutine(r,bot);
 const p=resolveRoutineGraph(bot.userId,target,lookup);
 if(replayable(p.item.draft,bot.userId))return pinRoutineGraph(bot.userId,target,lookup);
 // Graphs with « Appel à un service » blocks or a trigger source run through the workflow runner (checked, no effect).
 checkRunnableFor(p.item.draft,bot.userId);
 return p.pinned;
}
/**
 * Called by automations.ts for a routine in « workflow » mode. A replayable graph started by its schedule keeps the
 * deterministic path (its result can be reconstructed from the receipt); anything else — HTTP blocks, data received by
 * a web address or an event — runs through the workflow runner, whose run log is the evidence.
 */
type DataRoutineOptions={payload?:unknown;runId?:string;source?:RunSource};
export type DataRoutineExecution = {note:string;run:WorkflowRun|null};
export async function executeDataRoutine(r:RoutineRecord,bot:BotRecord,target:string,o:DataRoutineOptions={}):Promise<DataRoutineExecution>{
 checkDataRoutine(r,bot);
 const p=resolveRoutineGraph(bot.userId,target,lookup);
 if(!p.hasHash)throw Error("Workflow revision or deterministic graph unavailable.");
 // The native run id is a durable correlation key. Re-entering this start is a lookup, not a second execution.
 const prior=o.runId?workflowRuns.byRoutineRun(bot.userId,o.runId):null;
 if(prior){
  if(prior.draftId!==p.item.draft.id||prior.revision!==p.item.revision)throw Error("Workflow run revision does not match.");
  return {note:linkedWorkflowNote(prior,target),run:prior};
 }
 if(o.payload===undefined&&replayable(p.item.draft,bot.userId)){
  const out=runPinnedRoutineGraph(bot.userId,target,lookup);
  return {note:workflowReceiptNote(out,target),run:null};
 }
 const run=await runWorkflow(p.item.draft,bot.userId,{source:o.source??(r.trigger==="webhook"?"webhook":"schedule"),input:o.payload,revision:p.item.revision,routineRunId:o.runId});
 if(!run)throw Error("Workflow run receipt unavailable; nothing is replayed.");
 return {note:linkedWorkflowNote(run,target),run};
}
function linkedWorkflowNote(run:WorkflowRun,target:string):string{
 if(run.status==="error")return "Workflow run "+run.id+" failed: "+run.error;
 if(run.status==="awaiting_approval")return "Workflow run "+run.id+" is waiting for your answer (an external write to approve or a human validation step); nothing after it ran yet; revision "+target;
 if(run.status==="running")return "Workflow run "+run.id+" is still running; revision "+target;
 return "Workflow run "+run.id+" completed: "+run.steps.filter(s=>s.status==="ok").length+" blocks; revision "+target;
}
/** Compatibility for callers that only need the human-readable note. The scheduler uses the typed execution receipt. */
export async function runDataRoutine(r:RoutineRecord,bot:BotRecord,target:string,o:DataRoutineOptions={}){
 const execution=await executeDataRoutine(r,bot,target,o);
 if(execution.run?.status==="error")throw Error(execution.note);
 return execution.note;
}

function workflowReceiptNote(out:{steps:number;sha256:string},target:string){
 return "Workflow JSON completed: "+out.steps+" nodes; result SHA-256 "+out.sha256+"; revision "+target;
}
/** Reconstruct only a deterministic local result, and match the original successful run receipt.
 * No external call, raw payload persistence or replay of side effects. An edited/deleted draft cannot
 * be substituted for the exact revision that produced the receipt.
 */
export function reconstructDataRoutineResult(r:RoutineRecord,bot:BotRecord,target:string,note:string){
 checkDataRoutine(r,bot);
 const out=runPinnedRoutineGraph(bot.userId,target,lookup);
 if(note!==workflowReceiptNote(out,target))throw Error("Workflow result receipt does not match.");
 return out;
}
