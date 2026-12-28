/** A chain that was never admitted still has a durable, owner-local run-history receipt.
 * Called in the same transaction that finishes the source run, without scheduling any child.
 */
import { createHash } from "node:crypto";
import { q } from "./db.js";
import type { Locale } from "./clientshared/locales.js";

q.run(`CREATE TABLE IF NOT EXISTS routine_chain_blocks (
 source_run_id TEXT NOT NULL REFERENCES routine_runs(id) ON DELETE CASCADE,
 child_routine_id TEXT NOT NULL REFERENCES routines(id) ON DELETE CASCADE,
 blocked_run_id TEXT NOT NULL,
 PRIMARY KEY(source_run_id,child_routine_id))`);

const prefix: Record<Locale,string>={
 fr:"Non démarrée : la routine « {name} » n’a pas abouti. ",en:"Not started: routine “{name}” did not complete. ",
 es:"No iniciada: la rutina «{name}» no se completó. ",de:"Nicht gestartet: Routine „{name}“ wurde nicht abgeschlossen. ",
 it:"Non avviata: la routine «{name}» non è stata completata. ",pt:"Não iniciada: a rotina “{name}” não foi concluída. ",
 zh:"未启动：例程“{name}”未完成。",ja:"未開始：ルーティン「{name}」が完了していません。",
 ar:"لم تبدأ: لم يكتمل الروتين «{name}». ",hi:"शुरू नहीं हुआ: रूटीन “{name}” पूरा नहीं हुआ। ",
};

type Source={owner_id:string;routine_id:string;name:string;locale:Locale};
type Child={routine_id:string;bot_id:string;after_when:string};
export function persistBlockedChainRuns(runId:string,status:"error"|"skipped",note:string,at:number):{ownerId:string;botId:string}[]{
 // The native routines store can be loaded on its own before automations initializes.
 if(!q.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='routine_automation'"))return [];
 const source=q.get<Source>(`SELECT b.user_id AS owner_id,r.id AS routine_id,r.name,u.locale
  FROM routine_runs x JOIN routines r ON r.id=x.routine_id JOIN bots b ON b.id=r.bot_id JOIN users u ON u.id=b.user_id
  WHERE x.id=? AND x.status=?`,runId,status);
 if(!source)return [];
 const text=((prefix[source.locale]??prefix.en).replace("{name}",()=>source.name.slice(0,80))+note).slice(0,300);
 const queue=[source.routine_id],seen=new Set(queue),notify=new Set<string>();
 for(let i=0;i<queue.length;i++){
  const parent=queue[i];
  const children=q.all<Child>(`SELECT r.id AS routine_id,r.bot_id,a.after_when
   FROM routine_automation a JOIN routines r ON r.id=a.routine_id JOIN bots b ON b.id=r.bot_id
   WHERE a.after_routine_id=? AND b.user_id=? AND r.enabled=1`,parent,source.owner_id);
  for(const child of children){
   // Explicit failure-handling branch remains runnable after an error. Descendants of a skipped
   // child were never admitted, including their own 'any' branches. Owner-stop starts nothing.
   if(seen.has(child.routine_id)||(parent===source.routine_id&&status==="error"&&child.after_when==="any"))continue;
   seen.add(child.routine_id);queue.push(child.routine_id);
   const id="run_chain_"+createHash("sha256").update(JSON.stringify([runId,child.routine_id])).digest("hex");
   const added=q.run("INSERT OR IGNORE INTO routine_chain_blocks(source_run_id,child_routine_id,blocked_run_id) VALUES(?,?,?)",runId,child.routine_id,id);
   if(!Number(added.changes))continue;
   q.run("INSERT INTO routine_runs(id,routine_id,at,status,note) VALUES(?,?,?,?,?)",id,child.routine_id,at,"skipped",text);
   q.run("INSERT INTO routine_run_ends(run_id,ended_at) VALUES(?,?)",id,at);
   // Bound only these synthetic receipts; never delete active or independently scheduled work.
   const old = `SELECT id FROM routine_runs WHERE routine_id=? AND id GLOB 'run_chain_*'
    ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET 30`;
   q.run(`DELETE FROM routine_run_ends WHERE run_id IN (${old})`,child.routine_id);
   q.run(`DELETE FROM routine_runs WHERE id IN (${old})`,child.routine_id);
   notify.add(child.bot_id);
  }
 }
 return [...notify].map(botId=>({ownerId:source.owner_id,botId}));
}
