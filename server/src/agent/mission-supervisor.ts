import type { DatabaseSync } from "node:sqlite";
import {missionSavepoint} from "./mission-queue-link.js";
import {rollback} from "../sqltx.js";
export type MissionTask={id:string;bot:string;message:string;dependsOn:string[]};
type State="planned"|"dispatching"|"queued"|"uncertain"|"accepted"|"rejected";
type Row={task:string;bot:string;message:string;dependencies:string;state:State;queue_id:number|null;dispatched:number|null;evidence:number|null};
const fail=():never=>{throw Error("Mission plan unavailable");};
/** One result refers to exactly one assignment. A marker alone is not a report. */
export function missionResultTask(text:unknown):string|null {
 if(typeof text!=="string")return null;
 const matches=[...text.matchAll(/\[Task ID: ([A-Za-z0-9_-]{1,80})\]/g)];
 if(matches.length!==1||!text.replace(matches[0][0],"").trim())return null;
 return matches[0][1];
}
const key=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,80}$/.test(x);
export function validateMissionPlan(raw:unknown,participants:readonly string[],lead:string):MissionTask[]{
 if(!Array.isArray(raw)||raw.length<1||raw.length>24)return fail();
 const tasks:MissionTask[]=raw.map(x=>{
  if(!x||typeof x!=="object"||Array.isArray(x)||Object.keys(x).sort().join(",")!=="bot,dependsOn,id,message"||!key(x.id)||typeof x.bot!=="string"||x.bot===lead||!participants.includes(x.bot)||typeof x.message!=="string"||!x.message.trim()||x.message.length>2000||!Array.isArray(x.dependsOn)||x.dependsOn.length>23||!x.dependsOn.every(key)||new Set(x.dependsOn).size!==x.dependsOn.length)return fail();
  return {id:x.id,bot:x.bot,message:x.message.trim(),dependsOn:[...x.dependsOn]};
 });
 const byId=new Map(tasks.map(t=>[t.id,t]));if(byId.size!==tasks.length)return fail();
 const seen=new Set<string>(),active=new Set<string>();
 const visit=(id:string)=>{if(active.has(id))return fail();if(seen.has(id))return;const t=byId.get(id);if(!t)return fail();active.add(id);for(const d of t.dependsOn)visit(d);active.delete(id);seen.add(id);};
 for(const t of tasks)visit(t.id);
 return tasks;
}
export function createMissionPlanStore(db:DatabaseSync,clock=Date.now){
 const tx=<T>(fn:()=>T):T=>{db.exec("BEGIN IMMEDIATE");try{const v=fn();db.exec("COMMIT");return v;}catch(e){rollback(db);throw e;}};
 const rows=(board:string)=>db.prepare("SELECT * FROM ma03_tasks WHERE board=? ORDER BY rowid").all(board) as Row[];
 const has=(board:string)=>!!db.prepare("SELECT 1 FROM ma03_plan WHERE board=?").get(board);
 const queue=(r:Row)=>r.queue_id===null?null:(db.prepare("SELECT status FROM bot_queue WHERE id=? AND bot_id=?").get(r.queue_id,r.bot)?.status??"unknown");
 // The accepted entry is historical, not a forever-valid promise. A later
 // task result/blocker supersedes it, and any dependent result based on the old
 // evidence must also be reviewed again. Derive this from the persisted board
 // so it survives restarts without changing a previous review receipt.
 const newerReport=(board:string,r:Row,evidence:number)=>db.prepare("SELECT text FROM ma03_entries WHERE board=? AND author=? AND seq>? AND kind IN ('result','blocker')").all(board,r.bot,evidence).some(x=>typeof x.text==="string"&&x.text.includes(`[Task ID: ${r.task}]`));
 const currentAccepted=(board:string,all:Row[])=>{
  const byId=new Map(all.map(r=>[r.task,r])),current=new Map<string,boolean>();
  const visit=(r:Row):boolean=>{
   if(current.has(r.task))return current.get(r.task)!;
   current.set(r.task,false); // fail closed even if stored dependencies are cyclic
   if(r.state!=="accepted"||r.evidence===null||newerReport(board,r,r.evidence))return false;
   const e=db.prepare("SELECT author,kind,text FROM ma03_entries WHERE board=? AND seq=?").get(board,r.evidence);
   if(!e||e.author!==r.bot||e.kind!=="result"||missionResultTask(e.text)!==r.task)return false;
   const dependencies=JSON.parse(r.dependencies) as string[];
   const ok=dependencies.every(d=>{const dep=byId.get(d);return !!dep&&visit(dep)&&dep.evidence!==null&&dep.evidence<r.evidence!;});
   current.set(r.task,ok);return ok;
  };
  return new Set(all.filter(visit).map(r=>r.task));
 };
 const dependenciesReady=(r:Row,accepted:Set<string>)=>(JSON.parse(r.dependencies) as string[]).every(d=>accepted.has(d));
 const ready=(board:string)=>{
  const all=rows(board),accepted=currentAccepted(board,all),busy=new Set(all.filter(r=>["dispatching","queued","uncertain"].includes(r.state)||(r.state==="accepted"&&!accepted.has(r.task))).map(r=>r.bot));
  // Prioritise the longest path still waiting for a worker. Stable ties keep
  // board order. No changes to permissions, dependencies or queue ownership.
  const children=new Map<string,string[]>(),depth=new Map<string,number>();
  for(const r of all){
   if(r.state!=="planned")continue;
   for(const id of JSON.parse(r.dependencies) as string[]){
    const next=children.get(id)??[];
    next.push(r.task);
    children.set(id,next);
   }
  }
  const span=(id:string):number=>{
   if(depth.has(id))return depth.get(id)!;
   depth.set(id,0);
   const length=1+Math.max(0,...(children.get(id)??[]).map(span));
   depth.set(id,length);
   return length;
  };
  const ordered=all.slice().sort((a,b)=>span(b.task)-span(a.task));
  const result:Row[]=[];for(const r of ordered){if(r.state==="planned"&&!busy.has(r.bot)&&dependenciesReady(r,accepted)){result.push(r);busy.add(r.bot);}}
  return result.slice(0,8);
 };
 const reviewCandidate=(board:string,task:string,evidence:number,accept:boolean)=>{
   const all=rows(board),r=all.find(x=>x.task===task),accepted=currentAccepted(board,all);
   if(!r||!Number.isSafeInteger(evidence)||evidence<1||typeof accept!=="boolean")return fail();
   const reReview=r.state==="accepted"&&!accepted.has(r.task)&&r.evidence!==null&&evidence>r.evidence;
   // A previous acceptance proves the linked turn had actually ended, even if
   // the completed queue row has since been pruned. Never replay it.
   const qState=queue(r);
   if(!(r.state==="queued"&&qState==="done")&&!(reReview&&["done","unknown"].includes(String(qState))))return fail();
   if(accept&&(!dependenciesReady(r,accepted)||(JSON.parse(r.dependencies) as string[]).some(d=>(all.find(x=>x.task===d)?.evidence??Infinity)>=evidence)))return fail();
   const e=db.prepare("SELECT author,kind,text,created FROM ma03_entries WHERE board=? AND seq=?").get(board,evidence);
   if(!e||e.author!==r.bot||e.kind!=="result"||typeof e.created!=="number"||r.dispatched===null||e.created<=r.dispatched||missionResultTask(e.text)!==r.task)return fail();
   // An older result must not unlock dependencies after the same worker posted a newer result or blocker for this assignment.
   if(db.prepare("SELECT 1 FROM ma03_tasks WHERE board=? AND evidence=?").get(board,evidence))return fail();
   if(accept&&newerReport(board,r,evidence))return fail();
   if(typeof e.text!=="string")return fail();
   return {bot:r.bot,text:e.text};
 };
 return {
  has,
  reviewCandidate,
  create(board:string,raw:unknown,participants:readonly string[],lead:string){
   const tasks=validateMissionPlan(raw,participants,lead);
   return tx(()=>{if(has(board))return fail();db.prepare("INSERT INTO ma03_plan VALUES(?,?)").run(board,clock());for(const t of tasks)db.prepare("INSERT INTO ma03_tasks(board,task,bot,message,dependencies,state) VALUES(?,?,?,?,?,'planned')").run(board,t.id,t.bot,t.message,JSON.stringify(t.dependsOn));return tasks.length;});
  },
  status(board:string){const all=rows(board),accepted=currentAccepted(board,all),readyIds=new Set(ready(board).map(r=>r.task));return {exists:has(board),allAccepted:all.length>0&&all.every(r=>accepted.has(r.task)),tasks:all.map(r=>{const reviewStale=r.state==="accepted"&&!accepted.has(r.task);return {id:r.task,bot:r.bot,dependsOn:JSON.parse(r.dependencies) as string[],state:reviewStale?"uncertain":r.state,queueStatus:queue(r),ready:readyIds.has(r.task),evidence:r.evidence,reviewStale};})};},
  dependenciesCurrent(board:string,task:string){const all=rows(board),r=all.find(x=>x.task===task);return !!r&&dependenciesReady(r,currentAccepted(board,all));},
  sourceRefs(board:string){return rows(board).flatMap(r=>{if(r.queue_id===null)return [];const found=db.prepare("SELECT trigger FROM bot_queue WHERE id=? AND bot_id=?").get(r.queue_id,r.bot);if(typeof found?.trigger!=="string")return [];try{const t=JSON.parse(found.trigger);return t.kind==="bot"&&Number.isSafeInteger(t.thread)&&t.thread>0?[{task:r.task,bot:r.bot,seq:t.thread as number}]:[];}catch{return [];}});},
  ready(board:string){return ready(board).map(r=>({id:r.task,bot:r.bot,message:r.message,dependsOn:JSON.parse(r.dependencies) as string[]}));},
  claim(board:string,task:string){return tx(()=>{if(!ready(board).some(r=>r.task===task))return false;return Number(db.prepare("UPDATE ma03_tasks SET state='dispatching',dispatched=? WHERE board=? AND task=? AND state='planned'").run(clock(),board,task).changes)===1;});},
  queued(board:string,task:string,id:number){return missionSavepoint(db,()=>{const r=rows(board).find(x=>x.task===task);if(!r||r.state!=="dispatching"||!Number.isSafeInteger(id)||id<1||!db.prepare("SELECT 1 FROM bot_queue WHERE id=? AND bot_id=? AND status='pending'").get(id,r.bot))return fail();if(db.prepare("SELECT 1 FROM ma03_tasks WHERE queue_id=?").get(id))return fail();db.prepare("UPDATE ma03_tasks SET state='queued',queue_id=? WHERE board=? AND task=?").run(id,board,task);});},
  linked(board:string,task:string,bot:string,queueId:number){return !!db.prepare("SELECT 1 FROM ma03_tasks WHERE board=? AND task=? AND bot=? AND queue_id=? AND state='queued'").get(board,task,bot,queueId);},
  holdLinked(board:string,task:string,bot:string,queueId:number){return Number(db.prepare("UPDATE ma03_tasks SET state='uncertain' WHERE board=? AND task=? AND bot=? AND queue_id=? AND state='queued'").run(board,task,bot,queueId).changes)===1;},
  uncertain(board:string,task:string){db.prepare("UPDATE ma03_tasks SET state='uncertain' WHERE board=? AND task=? AND state='dispatching'").run(board,task);},
  review(board:string,task:string,evidence:number,accept:boolean){return tx(()=>{
   reviewCandidate(board,task,evidence,accept);
   db.prepare("UPDATE ma03_tasks SET state=?,evidence=? WHERE board=? AND task=?").run(accept?"accepted":"rejected",evidence,board,task);
   return {id:task,state:accept?"accepted":"rejected",evidence};
  });}
 };
}
