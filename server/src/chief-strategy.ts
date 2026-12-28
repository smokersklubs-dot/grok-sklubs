/** Strategic objectives: metadata and links to the native Chantier engine, never a second task runner. */
import type { Hono } from "hono";
import { q } from "./db.js";
import { bots, sections, newId, now, type UserRecord } from "./store.js";
import { findSecrets } from "./shared.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { chantiers, summaryOf } from "./chantiers.js";
import { blankPlan } from "./chantierplanner.js";
import { refusalText } from "./apierrors.js";

q.run(`CREATE TABLE IF NOT EXISTS chief_objectives (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title TEXT NOT NULL, brief TEXT NOT NULL, priority INTEGER NOT NULL,
 deadline INTEGER, section_id TEXT REFERENCES bot_sections(id) ON DELETE SET NULL,
 chantier_id TEXT UNIQUE REFERENCES chantiers(id) ON DELETE SET NULL,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS chief_objectives_owner ON chief_objectives(user_id,priority,created_at)");
q.run(`CREATE TABLE IF NOT EXISTS chief_objective_events (
 id TEXT PRIMARY KEY, objective_id TEXT NOT NULL REFERENCES chief_objectives(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, action TEXT NOT NULL, at INTEGER NOT NULL)`);
q.run("CREATE INDEX IF NOT EXISTS chief_objective_events_scope ON chief_objective_events(user_id,objective_id,at)");

type Objective={id:string;user_id:string;title:string;brief:string;priority:number;deadline:number|null;section_id:string|null;chantier_id:string|null;created_at:number;updated_at:number};
const row=(u:string,id:string)=>q.get<Objective>("SELECT * FROM chief_objectives WHERE user_id=? AND id=?",u,id);
const event=(o:Objective,action:string)=>q.run("INSERT INTO chief_objective_events(id,objective_id,user_id,action,at) VALUES(?,?,?,?,?)",newId("ce"),o.id,o.user_id,action,now());
function eligible(u:string,id:string){
 const b=bots.owned(u,id);
 return b&&b.kind==="agent"&&!b.hidden&&!b.parentId&&!isPrivateBot(id)?b:null;
}
function visibleChantier(u:string,id:string){
 const c=chantiers.owned(u,id);
 if(!c||!eligible(u,c.plannerBotId)||c.plan?.tasks.some(t=>!eligible(u,t.botId)||(t.reviewerBotId&&!eligible(u,t.reviewerBotId))))return null;
 return c;
}
// A deleted native chantier clears its foreign key. Its durable creation event
// remains the authority that prevents an implicit second mission.
function wasDelegated(o:Objective):boolean {
 return !!q.get("SELECT 1 FROM chief_objective_events WHERE user_id=? AND objective_id=? AND action='native-draft-created' LIMIT 1",o.user_id,o.id);
}
function view(o:Objective,at=now()){
 const c=o.chantier_id?visibleChantier(o.user_id,o.chantier_id):null;
 const work=c?summaryOf(c):null;
 const status=work?.status??(o.chantier_id||wasDelegated(o)?"unavailable":"draft");
 return {id:o.id,title:o.title,brief:o.brief,priority:o.priority,deadline:o.deadline,sectionId:o.section_id,
  chantierId:c?.id??null,status,progress:work?{accepted:work.accepted,total:work.tasks,blocked:work.blocked,decisions:work.openDecisions}:null,
  overdue:o.deadline!==null&&o.deadline<at&&status!=="done"&&status!=="stopped",
  createdAt:o.created_at,updatedAt:o.updated_at,
  history:q.all<{action:string;at:number}>("SELECT action,at FROM chief_objective_events WHERE user_id=? AND objective_id=? ORDER BY at DESC,rowid DESC LIMIT 20",o.user_id,o.id),
  executionAuthorized:false as const};
}
function list(u:string){
 return q.all<Objective>("SELECT * FROM chief_objectives WHERE user_id=? ORDER BY priority,deadline IS NULL,deadline,created_at DESC LIMIT 100",u).map(o=>view(o));
}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
function metadata(u:string,v:Record<string,unknown>,old?:Objective){
 const title=v.title===undefined?old?.title:v.title;
 const brief=v.brief===undefined?old?.brief:v.brief;
 const priority=v.priority===undefined?(old?.priority??3):v.priority;
 const deadline=v.deadline===undefined?(old?.deadline??null):v.deadline;
 const sectionId=v.sectionId===undefined?(old?.section_id??null):v.sectionId;
 if(typeof title!=="string"||!title.trim()||title.length>160||typeof brief!=="string"||!brief.trim()||brief.length>10000||findSecrets(title+"\n"+brief).length)return null;
 if(typeof priority!=="number"||!Number.isInteger(priority)||priority<1||priority>5)return null;
 if(deadline!==null&&(typeof deadline!=="number"||!Number.isSafeInteger(deadline)||deadline<0||deadline>8640000000000000))return null;
 if(sectionId!==null&&(typeof sectionId!=="string"||!sections.owned(u,sectionId)))return null;
 return {title:title.trim(),brief:brief.trim(),priority,deadline,sectionId};
}
type Env={Variables:{user:UserRecord}};
export function registerChiefStrategyRoutes(api:Hono<Env>){
 api.get("/command/objectives",c=>{
  const u=c.get("user").id, objectives=list(u);
  return c.json({objectives,report:{total:objectives.length,overdue:objectives.filter(o=>o.overdue).length,done:objectives.filter(o=>o.status==="done").length,unavailable:objectives.filter(o=>o.status==="unavailable").length,waitingOwner:objectives.filter(o=>o.status==="waiting_owner"||o.status==="proposed").length},executionAuthorized:false});
 });
 api.post("/command/objectives",async c=>{
  const u=c.get("user").id,v:unknown=await c.req.json().catch(()=>null);
  if(!object(v)||!keys(v,["title","brief","priority","deadline","sectionId"]))return c.json({ error: refusalText(c, "Invalid objective.")},400);
  const m=metadata(u,v);if(!m)return c.json({ error: refusalText(c, "Invalid objective.")},400);
  const id=newId("co"),at=now();
  const out=q.tx(()=>{
   if(Number(q.get<{n:number}>("SELECT COUNT(*) AS n FROM chief_objectives WHERE user_id=?",u)?.n??0)>=100)return null;
   q.run("INSERT INTO chief_objectives(id,user_id,title,brief,priority,deadline,section_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)",id,u,m.title,m.brief,m.priority,m.deadline,m.sectionId,at,at);
   const o=row(u,id)!;event(o,"created");return view(o);
  });
  return out?c.json(out,201):c.json({ error: refusalText(c, "Objective limit reached.")},409);
 });
 api.patch("/command/objectives/:id",async c=>{
  const u=c.get("user").id,id=c.req.param("id"),v:unknown=await c.req.json().catch(()=>null);
  const old=row(u,id);if(!old)return c.json({ error: refusalText(c, "Objective not found.")},404);
  if(!object(v)||!keys(v,["title","brief","priority","deadline","sectionId"]))return c.json({ error: refusalText(c, "Invalid objective.")},400);
  if((old.chantier_id||wasDelegated(old))&&(v.title!==undefined||v.brief!==undefined||v.sectionId!==undefined))return c.json({ error: refusalText(c, "Linked objective scope is fixed; edit the native plan.")},409);
  const m=metadata(u,v,old);if(!m)return c.json({ error: refusalText(c, "Invalid objective.")},400);
  return c.json(q.tx(()=>{
   q.run("UPDATE chief_objectives SET title=?,brief=?,priority=?,deadline=?,section_id=?,updated_at=? WHERE user_id=? AND id=?",m.title,m.brief,m.priority,m.deadline,m.sectionId,now(),u,id);
   const o=row(u,id)!;event(o,"updated");return view(o);
  }));
 });
 api.post("/command/objectives/:id/draft",async c=>{
  const u=c.get("user").id,id=c.req.param("id"),v:unknown=await c.req.json().catch(()=>null);
  if(!object(v)||!keys(v,["plannerBotId"])||typeof v.plannerBotId!=="string")return c.json({ error: refusalText(c, "Choose a planner.")},400);
  const old=row(u,id);if(!old)return c.json({ error: refusalText(c, "Objective not found.")},404);
  if(old.chantier_id)return c.json(view(old));
  if(wasDelegated(old))return c.json({ error: refusalText(c, "Previously linked project unavailable; create a new objective explicitly.")},409);
  const planner=eligible(u,v.plannerBotId);
  if(!planner||(old.section_id&&planner.sectionId!==old.section_id))return c.json({ error: refusalText(c, "Planner not eligible for this department.")},404);
  if(old.section_id){
   const lead=q.get<{bot_id:string}>("SELECT bot_id FROM chief_department_leads WHERE user_id=? AND section_id=?",u,old.section_id);
   if(!lead||lead.bot_id!==planner.id)return c.json({ error: refusalText(c, "Choose the current department lead.")},409);
  }
  // No model call: create a native proposal, editable/replannable through existing Chantier routes.
  const out=q.tx(()=>{
   const fresh=row(u,id)!;if(fresh.chantier_id)return view(fresh);
   if(wasDelegated(fresh))return null;
   const ch=chantiers.create(u,{title:fresh.title,brief:fresh.brief,plannerBotId:planner.id});
   chantiers.set(ch.id,{status:"proposed",plan:blankPlan(ch)});
   q.run("UPDATE chief_objectives SET chantier_id=?,updated_at=? WHERE user_id=? AND id=?",ch.id,now(),u,id);
   const o=row(u,id)!;event(o,"native-draft-created");return view(o);
  });
  return out?c.json(out):c.json({ error: refusalText(c, "Previously linked project unavailable; create a new objective explicitly.")},409);
 });
}
