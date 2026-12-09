import type { DatabaseSync } from "node:sqlite";
import type { ConnectorStructuredResult } from "./connector-structured-result.js";

export type ReceiptScope={ownerId:string;chantierId:string;goalId:string;botId:string;taskKey:string;attempt:number;generation:number;thread:number};
export type ReceiptStatus="running"|"done"|"failed"|"uncertain";
export type ReceiptHandle={id:string;scope:ReceiptScope;capture:boolean};
const DAY=86400000;
export const PAYLOAD_TTL=DAY, RECEIPT_TTL=30*DAY;
export const MAX_PAYLOAD_BYTES=64000;
type Crypto={seal:(s:string)=>string;open:(s:string)=>string|null;redact:(owner:string,s:string)=>string};
type Db=Pick<DatabaseSync,"exec"|"prepare">;
type Row={id:string;status:ReceiptStatus;execution_id:string|null;task_key:string;attempt:number;tool:string;started_at:number;finished_at:number|null;payload_enc:string|null;payload_expires_at:number|null};
export function createWorkflowResultStore(db:Db,crypto:Crypto){
 db.exec(`CREATE TABLE IF NOT EXISTS workflow_result_policy(
  chantier_id TEXT PRIMARY KEY REFERENCES chantiers(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, enabled INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS workflow_tool_receipts(
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chantier_id TEXT NOT NULL REFERENCES chantiers(id) ON DELETE CASCADE,
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL, task_key TEXT NOT NULL, attempt INTEGER NOT NULL,
  generation INTEGER NOT NULL, thread INTEGER NOT NULL, call_id TEXT NOT NULL,
  execution_id TEXT, tool TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'running',
  started_at INTEGER NOT NULL, finished_at INTEGER, payload_enc TEXT,payload_expires_at INTEGER,
  UNIQUE(chantier_id,goal_id,call_id));
 CREATE INDEX IF NOT EXISTS workflow_tool_receipts_scope ON workflow_tool_receipts(owner_id,chantier_id,started_at);
 CREATE INDEX IF NOT EXISTS workflow_tool_receipts_expiry ON workflow_tool_receipts(payload_expires_at);`);
 const run=(sql:string,...args:(string|number|null)[])=>db.prepare(sql).run(...args);
 const get=<T>(sql:string,...args:(string|number|null)[])=>db.prepare(sql).get(...args) as T|undefined;
 const policy=(owner:string,project:string)=>!!get("SELECT 1 FROM workflow_result_policy WHERE owner_id=? AND chantier_id=? AND enabled=1",owner,project);
 function purge(now:number){
  run("UPDATE workflow_tool_receipts SET payload_enc=NULL,payload_expires_at=NULL WHERE payload_expires_at<=?",now);
  run("DELETE FROM workflow_tool_receipts WHERE started_at<=? AND status<>'running'",now-RECEIPT_TTL);
 }
 function setPolicy(owner:string,project:string,enabled:boolean){
  if(!get("SELECT 1 FROM chantiers WHERE id=? AND user_id=?",project,owner))return false;
  run("INSERT INTO workflow_result_policy(chantier_id,owner_id,enabled) VALUES(?,?,?) ON CONFLICT(chantier_id) DO UPDATE SET enabled=excluded.enabled WHERE owner_id=excluded.owner_id",project,owner,enabled?1:0);
  if(!enabled)run("UPDATE workflow_tool_receipts SET payload_enc=NULL,payload_expires_at=NULL WHERE owner_id=? AND chantier_id=?",owner,project);
  return true;
 }
 function begin(id:string,scope:ReceiptScope,callId:string,tool:string,executionId:string|null,now:number):ReceiptHandle|null{
  purge(now);
  // A bounded audit attachment, never a second dispatcher or action reservation.
  const count=get<{n:number}>("SELECT COUNT(*) AS n FROM workflow_tool_receipts WHERE owner_id=?",scope.ownerId)?.n??0;
  if(count>=5000)return null;
  const r=run("INSERT OR IGNORE INTO workflow_tool_receipts(id,owner_id,chantier_id,bot_id,goal_id,task_key,attempt,generation,thread,call_id,execution_id,tool,started_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",id,scope.ownerId,scope.chantierId,scope.botId,scope.goalId,scope.taskKey,scope.attempt,scope.generation,scope.thread,callId,executionId,tool.slice(0,120),now);
  return Number(r.changes)===1?{id,scope,capture:policy(scope.ownerId,scope.chantierId)}:null;
 }
 function finish(handle:ReceiptHandle,status:Exclude<ReceiptStatus,"running">,result:ConnectorStructuredResult|undefined,now:number,stillEligible:boolean){
  const s=handle.scope;
  let enc:string|null=null;
  if(status==="done"&&result&&handle.capture&&stillEligible&&policy(s.ownerId,s.chantierId)){
   try{
    const plain=JSON.stringify({id:handle.id,ownerId:s.ownerId,chantierId:s.chantierId,result});
    if(Buffer.byteLength(plain)<=MAX_PAYLOAD_BYTES&&crypto.redact(s.ownerId,plain)===plain)enc=crypto.seal(plain);
   }catch{/* metadata remains; never replay a completed tool because capture failed */}
  }
  return Number(run("UPDATE workflow_tool_receipts SET status=?,finished_at=?,payload_enc=?,payload_expires_at=? WHERE id=? AND owner_id=? AND chantier_id=? AND status='running'",status,now,enc,enc?now+PAYLOAD_TTL:null,handle.id,s.ownerId,s.chantierId).changes)===1;
 }
 function history(owner:string,project:string,now:number){
  purge(now);
  const rows=db.prepare("SELECT id,status,execution_id,task_key,attempt,tool,started_at,finished_at,payload_enc,payload_expires_at FROM workflow_tool_receipts WHERE owner_id=? AND chantier_id=? ORDER BY started_at DESC,id DESC LIMIT 200").all(owner,project) as Row[];
  return rows.map(({id,status,execution_id,task_key,attempt,tool,started_at,finished_at,payload_enc,payload_expires_at})=>({id,status,executionId:execution_id,taskKey:task_key,attempt,tool,startedAt:started_at,finishedAt:finished_at,hasResult:!!payload_enc&&!!payload_expires_at&&payload_expires_at>now}));
 }
 function read(owner:string,project:string,id:string,now:number):ConnectorStructuredResult|null{
  purge(now);
  if(!policy(owner,project))return null;
  const r=get<Row>("SELECT id,status,payload_enc,payload_expires_at FROM workflow_tool_receipts WHERE owner_id=? AND chantier_id=? AND id=? AND status='done'",owner,project,id);
  if(!r?.payload_enc||!r.payload_expires_at||r.payload_expires_at<=now)return null;
  try{
   const plain=crypto.open(r.payload_enc);if(!plain||crypto.redact(owner,plain)!==plain)return null;
   const body=JSON.parse(plain);
   return body.id===id&&body.ownerId===owner&&body.chantierId===project&&body.result?.trust==="external-untrusted"?body.result:null;
  }catch{return null;}
 }
 function recover(now:number){
  // Native executions remains authoritative. Never re-enqueue or repeat anything here.
  const n=run("UPDATE workflow_tool_receipts SET status='uncertain',finished_at=? WHERE status='running'",now);
  purge(now);return Number(n.changes);
 }
 return {policy,setPolicy,begin,finish,history,read,recover,purge};
}
