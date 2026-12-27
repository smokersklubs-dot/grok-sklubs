/**
 * Durable, owner-scoped completion receipt for native WORKFLOW routines only.
 * Additive tables reuse the native run and existing scheduler/trigger execution path.
 * A pending dispatch can be recovered after restart; a claimed dispatch is NOT replayed:
 * its action may already have reached a service. Recovery records uncertainty for the owner.
 */
import { createHash } from "node:crypto";
import { q } from "./db.js";

q.run(`CREATE TABLE IF NOT EXISTS routine_terminal_events (
 run_id TEXT PRIMARY KEY REFERENCES routine_runs(id) ON DELETE CASCADE,
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL, status TEXT NOT NULL, label TEXT NOT NULL, note TEXT NOT NULL,
 caused_by_trigger INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`);
q.run(`CREATE TABLE IF NOT EXISTS routine_terminal_dispatches (
 run_id TEXT NOT NULL REFERENCES routine_terminal_events(run_id) ON DELETE CASCADE,
 kind TEXT NOT NULL, target_id TEXT NOT NULL, config_hash TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL,
 claimed_at INTEGER, finished_at INTEGER, outcome TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(run_id,kind,target_id))`);
q.run("CREATE INDEX IF NOT EXISTS routine_terminal_dispatches_pending ON routine_terminal_dispatches(state,created_at)");

type TerminalStatus="done"|"quiet"|"error";
export type TerminalEvent={run_id:string;owner_id:string;routine_id:string;bot_id:string;status:TerminalStatus;
 label:string;note:string;caused_by_trigger:number;created_at:number};
export type TerminalDispatch={run_id:string;kind:"event"|"chain"|"trigger";target_id:string;config_hash:string;
 state:string;created_at:number;claimed_at:number|null;finished_at:number|null;outcome:string};
export type ClaimedTerminalDispatch=TerminalDispatch&{event:TerminalEvent};

type ChainConfig={routine_id:string;bot_id:string;mode:string;target:string;after_routine_id:string|null;after_when:string;updated_at:number;prompt:string;trigger:string;schedule:string;timezone:string;run_at:number|null;native_config:string|null};
type TriggerConfig={id:string;user_id:string;event:string;subject:string;action:string;target:string;bot_id:string|null};
const digest=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
export const chainConfigHash=(r:ChainConfig)=>digest([r.routine_id,r.bot_id,r.mode,r.target,r.after_routine_id,r.after_when,r.updated_at,r.prompt,r.trigger,r.schedule,r.timezone,r.run_at,r.native_config]);
export const triggerConfigHash=(r:TriggerConfig)=>digest([r.id,r.user_id,r.event,r.subject,r.action,r.target,r.bot_id]);
export const terminalType=(e:Pick<TerminalEvent,"status">)=>e.status==="error"?"routine.run_failed" as const:"routine.run_ok" as const;
export const terminalEventExists=(runId:string)=>!!q.get("SELECT 1 FROM routine_terminal_events WHERE run_id=?",runId);

function chainRows(ownerId:string,routineId:string):ChainConfig[]{
 return q.all<ChainConfig>(`SELECT a.routine_id,r.bot_id,a.mode,a.target,a.after_routine_id,a.after_when,a.updated_at,r.prompt,r.trigger,r.schedule,r.timezone,r.run_at,r.native_config
  FROM routine_automation a JOIN routines r ON r.id=a.routine_id JOIN bots b ON b.id=r.bot_id
  WHERE a.after_routine_id=? AND b.user_id=? AND r.enabled=1`,routineId,ownerId);
}
function triggerRows(ownerId:string,event:string,routineId:string):TriggerConfig[]{
 return q.all<TriggerConfig>(`SELECT t.id,t.user_id,t.event,t.subject,t.action,t.target,t.bot_id FROM event_triggers t
  JOIN bots b ON b.id=t.bot_id AND b.user_id=t.user_id
  WHERE t.user_id=? AND t.event=? AND t.enabled=1 AND (t.subject='' OR t.subject=?)`,
  ownerId,event,routineId);
}

/** Must be called INSIDE the same q.tx that changes the native run to its terminal state. */
export function persistTerminalEvent(runId:string,status:TerminalStatus,causedByTrigger:boolean,note:string,at:number):void{
 const source=q.get<{owner_id:string;routine_id:string;bot_id:string;label:string;status:string}>(`SELECT b.user_id AS owner_id,x.routine_id,r.bot_id,r.name AS label,x.status
  FROM routine_runs x JOIN routines r ON r.id=x.routine_id JOIN bots b ON b.id=r.bot_id WHERE x.id=?`,runId);
 if(!source||source.status!==status)throw Error("Terminal routine receipt does not match.");
 const inserted=q.run(`INSERT OR IGNORE INTO routine_terminal_events(run_id,owner_id,routine_id,bot_id,status,label,note,caused_by_trigger,created_at)
  VALUES(?,?,?,?,?,?,?,?,?)`,runId,source.owner_id,source.routine_id,source.bot_id,status,source.label.slice(0,80),note.slice(0,300),causedByTrigger?1:0,at);
 if(!Number(inserted.changes))return;
 const add=(kind:TerminalDispatch["kind"],target:string,hash:string)=>q.run(
  "INSERT INTO routine_terminal_dispatches(run_id,kind,target_id,config_hash,created_at) VALUES(?,?,?,?,?)",runId,kind,target,hash,at);
 // Internal event receipt remains distinct from each action that consumes it.
 add("event","","");
 for(const child of chainRows(source.owner_id,source.routine_id)){
  if(status==="error"&&child.after_when!=="any")continue;
  add("chain",child.routine_id,chainConfigHash(child));
 }
 if(!causedByTrigger)for(const trigger of triggerRows(source.owner_id,terminalType({status}),source.routine_id)){
  add("trigger",trigger.id,triggerConfigHash(trigger));
 }
}

/** An old or forged link must never start another account's action. */
function currentSource(e:TerminalEvent):boolean{
 return !!q.get(`SELECT 1 FROM routine_runs x JOIN routines r ON r.id=x.routine_id JOIN bots b ON b.id=r.bot_id
  WHERE x.id=? AND x.status=? AND r.id=? AND r.bot_id=? AND b.user_id=?`,
 e.run_id,e.status,e.routine_id,e.bot_id,e.owner_id);
}
export function currentTarget(d:ClaimedTerminalDispatch):boolean {
 const e=d.event;
 if(!currentSource(e))return false;
 if(d.kind==="event")return true;
 if(d.kind==="chain")return chainRows(e.owner_id,e.routine_id)
   .some(r=>r.routine_id===d.target_id&&chainConfigHash(r)===d.config_hash&&(e.status!=="error"||r.after_when==="any"));
 if(e.caused_by_trigger)return false;
 return triggerRows(e.owner_id,terminalType(e),e.routine_id).some(r=>r.id===d.target_id&&triggerConfigHash(r)===d.config_hash);
}

/** Atomic claim for each original event × target. Never return an already claimed/delivered row. */
export function claimTerminalDispatch(at=Date.now()):ClaimedTerminalDispatch|null{
 return q.tx(()=>{
  const d=q.get<TerminalDispatch>(`SELECT * FROM routine_terminal_dispatches WHERE state='pending'
   ORDER BY created_at,run_id,CASE kind WHEN 'event' THEN 0 ELSE 1 END,kind,target_id LIMIT 1`);
  if(!d)return null;
  const event=q.get<TerminalEvent>("SELECT * FROM routine_terminal_events WHERE run_id=?",d.run_id);
  if(!event)throw Error("Terminal event receipt missing.");
  const claimed=q.run(`UPDATE routine_terminal_dispatches SET state='claimed',claimed_at=?
    WHERE run_id=? AND kind=? AND target_id=? AND state='pending'`,at,d.run_id,d.kind,d.target_id);
  return Number(claimed.changes)?{...d,event,state:"claimed",claimed_at:at}:null;
 });
}

export function finishTerminalDispatch(d:ClaimedTerminalDispatch,state:"admitted"|"cancelled"|"failed"|"uncertain",outcome:string,at=Date.now()):void{
 q.run(`UPDATE routine_terminal_dispatches SET state=?,finished_at=?,outcome=? WHERE run_id=? AND kind=? AND target_id=? AND state='claimed'`,
 state,at,outcome.slice(0,200),d.run_id,d.kind,d.target_id);
}

/** Called once on server process boot: claims may have executed before the crash. No second send. */
export function recoverTerminalClaims(at=Date.now()):{owner_id:string;run_id:string;kind:string}[]{
 return q.tx(()=>{
  const claims=q.all<{owner_id:string;run_id:string;kind:string}>(`SELECT e.owner_id,d.run_id,d.kind FROM routine_terminal_dispatches d
   JOIN routine_terminal_events e ON e.run_id=d.run_id WHERE d.state='claimed'`);
  q.run("UPDATE routine_terminal_dispatches SET state='uncertain',finished_at=?,outcome=? WHERE state='claimed'",
    at,"Interrupted after admission claim; not replayed. Verify the destination.");
  return claims;
 });
}
