import { q } from "./db.js";
import { pinRoutineGraph,runPinnedRoutineGraph,type RoutineDraftSnapshot } from "./workflow-routine-data.js";
import type { WorkflowDraft } from "./workflow-draft.js";
import type { RoutineRecord } from "./routines.js";
import type { BotRecord } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";

function lookup(ownerId:string,id:string):RoutineDraftSnapshot|null{
 const row=q.get<{revision:number;json:string}>("SELECT revision,json FROM workflow_drafts WHERE owner_id=? AND id=?",ownerId,id);
 return row?{revision:row.revision,draft:JSON.parse(row.json) as WorkflowDraft}:null;
}
export function checkDataRoutine(r:RoutineRecord,bot:BotRecord){
 if(r.botId!==bot.id||bot.kind!=="agent"||bot.hidden||bot.parentId||bot.listHidden||isPrivateBot(bot.id)||!["cron","once"].includes(r.trigger))
  throw Error("Workflow JSON requires an eligible agent and a cron or one-time routine.");
 // Do not invoke the existing language-model condition or silently ignore it.
 const condition=q.get<{condition:string}>("SELECT condition FROM routine_options WHERE routine_id=?",r.id)?.condition;
 if(condition)throw Error("Remove the routine's language condition; use deterministic JSON operations instead.");
}
export function pinDataRoutine(r:RoutineRecord,bot:BotRecord,target:string){
 checkDataRoutine(r,bot);
 return pinRoutineGraph(bot.userId,target,lookup);
}
export function runDataRoutine(r:RoutineRecord,bot:BotRecord,target:string){
 checkDataRoutine(r,bot);
 const out=runPinnedRoutineGraph(bot.userId,target,lookup);
 // Reuse the native routine log, not a second run ledger. No raw payload persistence by default.
 return workflowReceiptNote(out,target);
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
