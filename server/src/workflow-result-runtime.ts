import { db,q } from "./db.js";
import { sealValue,openValue } from "./datakey.js";
import { bots,redactSecrets,newId } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { createWorkflowResultStore,type ReceiptScope,type ReceiptHandle,type ReceiptStatus } from "./workflow-result-store.js";
import type { ConnectorStructuredResult } from "./connector-structured-result.js";
import type { Turn } from "./agent/loop.js";

export const workflowResults=createWorkflowResultStore(db,{seal:sealValue,open:s=>{const v=openValue(s);return v.ok?v.value:null;},redact:redactSecrets});
type ScopeRow={chantier_id:string;task_key:string;attempts:number};
function eligible(owner:string,id:string){
 const b=bots.owned(owner,id);
 return !!b&&b.kind==="agent"&&!b.hidden&&!b.parentId&&!b.listHidden&&!isPrivateBot(id);
}
function scopeOf(turn:Turn):ReceiptScope|null{
 if(!turn.goalId||turn.user.id!==turn.bot.userId||!eligible(turn.user.id,turn.bot.id)||bots.owned(turn.user.id,turn.bot.id)?.generation!==turn.generation)return null;
 if(!q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workflow_chantier_links'"))return null;
 const row=q.get<ScopeRow>(`SELECT t.chantier_id,t.task_key,t.attempts FROM chantier_tasks t
 JOIN chantiers c ON c.id=t.chantier_id
 JOIN workflow_chantier_links l ON l.chantier_id=c.id AND l.owner_id=c.user_id
 JOIN workflow_drafts w ON w.owner_id=l.owner_id AND w.id=l.draft_id AND w.revision=l.revision
 JOIN bot_goals g ON g.id=t.goal_id AND g.bot_id=t.bot_id AND g.user_id=c.user_id
 WHERE t.goal_id=? AND t.bot_id=? AND c.user_id=? AND t.thread=? AND g.thread=t.thread AND g.generation=?
 AND g.origin='chantier' AND c.status IN ('running','waiting_owner') AND t.state IN ('running','repairing') AND t.attempts>0`,
 turn.goalId,turn.bot.id,turn.user.id,turn.thread,turn.generation);
 if(!row)return null;
 return {ownerId:turn.user.id,chantierId:row.chantier_id,goalId:turn.goalId,botId:turn.bot.id,taskKey:row.task_key,attempt:row.attempts,generation:turn.generation,thread:turn.thread};
}
export function beginWorkflowReceipt(turn:Turn,call:{id:string;name:string},executionId:string):ReceiptHandle|null{
 if(!turn.remote.has(call.name)&&!["api_get","api_send"].includes(call.name))return null;
 try{const scope=scopeOf(turn);return scope?workflowResults.begin(newId("wfr"),scope,call.id,call.name,executionId||null,Date.now()):null;}
 catch{return null;} // Existing native reservation is the authority; audit failure is not permission to replay.
}
export function finishWorkflowReceipt(turn:Turn,handle:ReceiptHandle|null,status:Exclude<ReceiptStatus,"running">,result?:ConnectorStructuredResult){
 if(!handle)return;
 try{
  const current=scopeOf(turn);
  const eligibleNow=!!current&&Object.keys(handle.scope).every(k=>current[k as keyof ReceiptScope]===handle.scope[k as keyof ReceiptScope]);
  workflowResults.finish(handle,status,result,Date.now(),eligibleNow);
 }catch{/* do not change a native external action outcome because its optional audit attachment failed */}
}
