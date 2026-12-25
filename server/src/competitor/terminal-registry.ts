import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { validTerminalId } from "./terminal-protocol.js";
import { rollback } from "../sqltx.js";

type Owner = {id:string;userId:string};
type Action = "list"|"create"|"capture"|"input"|"close";
export type SessionMetadata = {session_id:string;state:"live"|"missing"|"closed";profile_id:string|null;created_at:number;observed_at:number};

/** Single authority for processes sharing the SAME native SQLite database.
 * Never expire a lock automatically: a timed-out Docker side effect may still run.
 * An operator must reconcile an abandoned operation offline before clearing it.
 * No commands, output, credentials or collective-memory data are stored here.
 */
export function terminalRegistry(db:DatabaseSync) {
  function transaction<T>(fn:()=>T):T {
    db.exec("BEGIN IMMEDIATE");
    try {const value=fn();db.exec("COMMIT");return value;}
    catch(e){rollback(db);throw e;}
  }
  function acquire(owner:Owner,action:Action):string|null {
    const token=randomUUID();
    const result=db.prepare(`INSERT INTO native_terminal_operations(bot_id,user_id,token,action,started_at)
      SELECT id,user_id,?,?,? FROM bots WHERE id=? AND user_id=? ON CONFLICT(bot_id) DO NOTHING`)
      .run(token,action,Date.now(),owner.id,owner.userId);
    return Number(result.changes)===1?token:null;
  }
  function assertHeld(owner:Owner,token:string) {
    if(!db.prepare(`SELECT 1 FROM native_terminal_operations o JOIN bots b ON b.id=o.bot_id
      WHERE o.bot_id=? AND o.user_id=? AND o.token=? AND b.user_id=o.user_id`).get(owner.id,owner.userId,token))
      throw Error("Native terminal operation ownership lost");
  }
  function release(owner:Owner,token:string):boolean {
    return Number(db.prepare("DELETE FROM native_terminal_operations WHERE bot_id=? AND user_id=? AND token=?")
      .run(owner.id,owner.userId,token).changes)===1;
  }
  function prepareLaunch(owner:Owner,token:string,id:string,profileId:string|null,binding:string) {
    if(!validTerminalId(id) || !/^(local-v1|ssh-v1:[a-f0-9]{64})$/.test(binding) ||
      (profileId===null)!==(binding==="local-v1")) throw Error("Invalid terminal launch binding");
    transaction(()=>{
      assertHeld(owner,token);
      const now=Date.now();
      db.prepare(`INSERT INTO native_terminal_sessions(bot_id,user_id,session_id,state,profile_id,created_at,observed_at,launch_binding)
        VALUES(?,?,?,'missing',?,?,?,?)`).run(owner.id,owner.userId,id,profileId,now,now,binding);
    });
  }
  function launchBinding(owner:Owner,id:string):string|null {
    const row=db.prepare(`SELECT s.launch_binding FROM native_terminal_sessions s JOIN bots b ON b.id=s.bot_id AND b.user_id=s.user_id
      WHERE s.bot_id=? AND s.user_id=? AND s.session_id=?`).get(owner.id,owner.userId,id) as {launch_binding:string|null}|undefined;
    return row?.launch_binding ?? null;
  }
  function snapshot(owner:Owner):SessionMetadata[] {
    return db.prepare(`SELECT s.session_id,s.state,s.profile_id,s.created_at,s.observed_at
      FROM native_terminal_sessions s JOIN bots b ON b.id=s.bot_id AND b.user_id=s.user_id
      WHERE s.bot_id=? AND s.user_id=? ORDER BY s.observed_at DESC,s.session_id`)
      .all(owner.id,owner.userId) as SessionMetadata[];
  }
  function observe(owner:Owner,token:string,ids:string[],created?:{id:string;profileId:string|null},closed?:string):SessionMetadata[] {
    if(ids.some(id=>!validTerminalId(id)) || (created&&!validTerminalId(created.id)) || (closed&&!validTerminalId(closed)))throw Error("Invalid terminal identity");
    return transaction(()=>{
      assertHeld(owner,token);
      const now=Date.now();
      const scope=[owner.id,owner.userId] as const;
      const previous=db.prepare("SELECT session_id FROM native_terminal_sessions WHERE bot_id=? AND user_id=? AND state='live'").all(...scope) as {session_id:string}[];
      const seen=new Set(ids);
      for(const row of previous) if(!seen.has(row.session_id)) db.prepare("UPDATE native_terminal_sessions SET state='missing',observed_at=? WHERE bot_id=? AND user_id=? AND session_id=?").run(now,...scope,row.session_id);
      for(const id of seen) db.prepare(`INSERT INTO native_terminal_sessions(bot_id,user_id,session_id,state,profile_id,created_at,observed_at)
        VALUES(?,?,?,'live',?,?,?) ON CONFLICT(bot_id,session_id) DO UPDATE SET state='live',observed_at=excluded.observed_at
        WHERE native_terminal_sessions.user_id=excluded.user_id`).run(...scope,id,created?.id===id?created.profileId:null,now,now);
      if(closed)db.prepare("UPDATE native_terminal_sessions SET state='closed',observed_at=? WHERE bot_id=? AND user_id=? AND session_id=?").run(now,...scope,closed);
      // Bound inactive metadata, never discard an observed live terminal.
      db.prepare("DELETE FROM native_terminal_sessions WHERE bot_id=? AND user_id=? AND state!='live' AND observed_at<?").run(...scope,now-7*86400000);
      db.prepare(`DELETE FROM native_terminal_sessions WHERE bot_id=? AND user_id=? AND state!='live'
        AND session_id NOT IN (SELECT session_id FROM native_terminal_sessions WHERE bot_id=? AND user_id=? AND state!='live' ORDER BY observed_at DESC,session_id LIMIT 128)`).run(...scope,...scope);
      return db.prepare("SELECT session_id,state,profile_id,created_at,observed_at FROM native_terminal_sessions WHERE bot_id=? AND user_id=? ORDER BY observed_at DESC,session_id").all(...scope) as SessionMetadata[];
    });
  }
  return {acquire,assertHeld,release,observe,snapshot,prepareLaunch,launchBinding};
}
