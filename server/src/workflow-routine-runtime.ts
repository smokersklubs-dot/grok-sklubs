import { q } from "./db.js";
import { pinRoutineGraph,pinnedReads,runPinnedRoutineGraph,runPinnedRoutineGraphLive,type ConnectorReadNode,type RoutineDraftSnapshot } from "./workflow-routine-data.js";
import { universalCapabilitySources } from "./universal-capability-source.js";
import { preflightOperation } from "./universal-operation-contract.js";
import { capabilityProjection } from "./universal-capabilities.js";
import { boundedJson,type Json } from "./workflow-data.js";
import { users } from "./store.js";
import type { NodeTrace } from "./workflow-routine-data.js";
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
 const pinned=pinRoutineGraph(bot.userId,target,lookup);
 preflightReads(bot,target);
 return pinned;
}
/** Contract check only (no network, no grant): each declared read must exist today with the pinned schema hash. */
function preflightReads(bot:BotRecord,target:string){
 const reads=pinnedReads(bot.userId,target,lookup);
 if(!reads.length)return;
 const sources=universalCapabilitySources(bot.userId,bot.id);
 const projection=capabilityProjection(sources);
 const effects=new Map(projection.map(c=>[c.id,c.effect]));
 const adapters=new Map(projection.map(c=>[c.id,c.adapter]));
 for(const n of reads){
  // Refused at activation, not only at the first run: a write or unknown effect is never a pinned read.
  if(effects.get(n.capabilityId)!=="read-declared")throw Error("Only a declared read-only operation can be pinned.");
  // Built-in app tools (Gmail, Slack...) answer in text, not typed data: no deterministic value to hash, so not pinnable yet.
  if(adapters.get(n.capabilityId)==="native")throw Error("Built-in app reads cannot be pinned in a workflow yet: they return text, not structured data.");
  preflightOperation(sources,n.capabilityId,n.schemaHash,n.input);
 }
}
/** One real read, through the native chain only (authorize → bindCall → runReserved) on an authentic turn built
 * by the engine for this bot. A refusal, approval request, timeout or any error is a failure, never a success. */
export async function nativeConnectorRead(bot:BotRecord,routineName:string,n:ConnectorReadNode,timeoutMs=20_000):Promise<Json>{
 const user=users.byId(bot.userId);
 if(!user)throw Error("Connector read unavailable.");
 const ctl=new AbortController();
 const timer=setTimeout(()=>ctl.abort(),timeoutMs);
 try{
  const [{newTurn},{dispatchUniversalRead}]=await Promise.all([import("./agent/loop.js"),import("./agent/universal-read-dispatch.js")]);
  const turn=await newTurn(bot,user,0,ctl.signal,false,{kind:"routine",name:routineName,text:"",tainted:true});
  turn.tainted=true;turn.scheduledWork=true; // external data is untrusted from the first read
  const {attempted,output}=await dispatchUniversalRead(turn,n.capabilityId,n.schemaHash,n.input);
  if(!attempted||output.isError||ctl.signal.aborted)throw Error("Connector read "+n.nodeId+" was refused, unavailable or failed; nothing else was run.");
  const value=output.structured?.value;
  if(value===undefined)throw Error("Connector read "+n.nodeId+" returned no structured data.");
  return boundedJson(value);
 }finally{clearTimeout(timer);}
}
/** Ids, states and times only: no value, payload or connector answer is ever stored here. */
function recordTrace(runId:string|undefined,trace:NodeTrace[]|undefined){
 if(!runId||!trace?.length)return;
 const at=Date.now();
 q.tx(()=>{for(const t of trace)q.run("INSERT OR REPLACE INTO routine_run_nodes (run_id, node_id, state, at) VALUES (?, ?, ?, ?)",runId,t.nodeId,t.state,at);});
}
export function runNodeTrace(runId:string){
 return q.all<{node_id:string;state:string;at:number}>("SELECT node_id, state, at FROM routine_run_nodes WHERE run_id = ? ORDER BY rowid",runId).map(x=>({nodeId:x.node_id,state:x.state,at:x.at}));
}
export async function runDataRoutine(r:RoutineRecord,bot:BotRecord,target:string,read=(n:ConnectorReadNode)=>nativeConnectorRead(bot,r.name,n),runId?:string){
 checkDataRoutine(r,bot);
 let out;
 try{out=await runPinnedRoutineGraphLive(bot.userId,target,lookup,read);}
 catch(e){recordTrace(runId,(e as {trace?:NodeTrace[]}).trace);throw e;}
 recordTrace(runId,out.trace);
 // Reuse the native routine log, not a second run ledger. No raw payload persistence by default.
 return workflowReceiptNote(out,target);
}

function workflowReceiptNote(out:{steps:number;sha256:string;reads?:number},target:string){
 // A graph that read a connector says so: its result is the receipt only, never rebuilt by replaying the connector.
 return "Workflow JSON completed: "+out.steps+" nodes"+(out.reads?"; connector reads: "+out.reads:"")+"; result SHA-256 "+out.sha256+"; revision "+target;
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
