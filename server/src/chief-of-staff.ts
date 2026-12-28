import { registerChiefStrategyRoutes } from "./chief-strategy.js";
/** Native Chief of Staff: department leads and a read-only organization projection.
 * Sections, board roles, the board and Chantier remain authoritative. A lead is
 * organizational metadata, NOT a permission, model switch or agent execution grant.
 */
import type { Hono } from "hono";
import { q } from "./db.js";
import { bots, sections, now, type UserRecord } from "./store.js";
import { isPrivateBot } from "./agent/privatebots.js";
import { lanesRunning, laneWaiting, laneCap } from "./agent/lanes.js";
import { roles, executorFor } from "./workboardroles.js";
import { refusalText } from "./apierrors.js";

q.run(`CREATE TABLE IF NOT EXISTS chief_department_leads (
 section_id TEXT PRIMARY KEY REFERENCES bot_sections(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
 updated_at INTEGER NOT NULL)`);

const agentsOf = (userId: string) => bots.list(userId).filter(b =>
 b.userId === userId && b.kind === "agent" && !b.hidden && !b.parentId && !isPrivateBot(b.id));

type BoardRow = { id: string; user_id: string; bot_id: string | null; state: string; priority: number; armed: number; chantier_id: string | null };
type MissionRow = { bot_id: string; state: string };
const activeBoard = new Set(["running", "review", "delivering"]);
const activeChantier = new Set(["running", "repairing", "checking"]);

export function chiefOfStaffView(userId: string) {
 const all = agentsOf(userId), byId = new Map(all.map(b => [b.id,b]));
 const departments = sections.list(userId);
 const departmentIds = new Set(departments.map(s => s.id));
 const assigned = new Map(q.all<{section_id:string;bot_id:string}>(
  "SELECT section_id,bot_id FROM chief_department_leads WHERE user_id = ?",userId).map(r=>[r.section_id,r.bot_id]));
 const roleList = roles.list(userId).map(r=>({role:r.role,botId:r.botId&&byId.has(r.botId)?r.botId:null,pinned:!!r.pinned&&!!r.botId&&byId.has(r.botId)}));
 const counts = new Map(all.map(b=>[b.id,{boardWaiting:0,boardActive:0,boardBlocked:0,boardReview:0,urgentWaiting:0,chantierActive:0,chantierBlocked:0,incidents:0}]));
 let unassigned=0;
 for(const r of q.all<BoardRow>("SELECT id,user_id,bot_id,state,priority,armed,chantier_id FROM board_tasks WHERE user_id = ? AND state IN ('waiting','running','review','delivering','blocked')",userId)){
  // A linked board card represents a chantier, not a second executable mission.
  if(r.chantier_id)continue;
  // Do not surface or re-route private or otherwise excluded agents' work.
  if(r.bot_id&&!byId.has(r.bot_id))continue;
  const executor=r.state==="waiting"?executorFor(r).botId:r.bot_id;
  if(!executor){if(r.state==="waiting")unassigned++;continue;}
  const c=counts.get(executor);if(!c)continue;
  if(r.state==="waiting"){c.boardWaiting++;if(r.priority===1&&r.armed)c.urgentWaiting++;}
  else if(activeBoard.has(r.state)){c.boardActive++;if(r.state==="review")c.boardReview++;}
  else if(r.state==="blocked")c.boardBlocked++;
 }
 for(const r of q.all<MissionRow>(`SELECT t.bot_id,t.state FROM chantier_tasks t JOIN chantiers c ON c.id=t.chantier_id
   WHERE c.user_id=? AND c.status IN ('running','waiting_owner') AND t.state IN ('running','repairing','checking','blocked')`,userId)){
  const c=counts.get(r.bot_id);if(!c)continue;
  if(activeChantier.has(r.state))c.chantierActive++;else c.chantierBlocked++;
 }
 for(const r of q.all<{bot_id:string;n:number}>("SELECT bot_id,COUNT(*) AS n FROM bot_failures WHERE user_id=? AND status IN ('auto','waiting','retrying') GROUP BY bot_id",userId)){
  const c=counts.get(r.bot_id);if(c)c.incidents=r.n;
 }
 const departmentOf=(id:string)=>{const s=byId.get(id)?.sectionId;return s&&departmentIds.has(s)?s:null;};
 const members=all.map(b=>({id:b.id,name:b.name,label:b.label,departmentId:departmentOf(b.id),roles:roleList.filter(r=>r.botId===b.id).map(r=>r.role),paused:!!b.pause,
  lanes:{running:lanesRunning(b.id).length,waiting:laneWaiting(b.id),limit:laneCap(b.id)},work:counts.get(b.id)!}));
 const chiefId=roleList.find(r=>r.role==="lead")?.botId??null;
 return {generatedAt:now(),chiefId,roles:roleList,
  departments:departments.map(s=>{const id=assigned.get(s.id);return {id:s.id,name:s.name,paused:s.paused,leadId:id&&departmentOf(id)===s.id?id:null,memberIds:members.filter(b=>b.departmentId===s.id).map(b=>b.id)};}),
  members,unassigned,resourceGuardian:{status:"not-connected" as const},executionAuthorized:false as const};
}

type Env={Variables:{user:UserRecord}};
export function registerChiefOfStaffRoutes(api:Hono<Env>){
 api.get("/command/chief-of-staff",c=>c.json(chiefOfStaffView(c.get("user").id)));
 registerChiefStrategyRoutes(api);
 api.put("/command/departments/:id/lead",async c=>{
  const user=c.get("user"),id=c.req.param("id");
  const raw:unknown=await c.req.json().catch(()=>null);
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==1||!("botId" in raw))return c.json({ error: refusalText(c, "Expected botId or null.")},400);
  const botId=raw.botId;
  if(botId!==null&&(typeof botId!=="string"||!botId||botId.length>128))return c.json({ error: refusalText(c, "Invalid botId.")},400);
  if(!sections.owned(user.id,id))return c.json({ error: refusalText(c, "Department not found.")},404);
  if(botId===null)q.run("DELETE FROM chief_department_leads WHERE section_id=? AND user_id=?",id,user.id);
  else{
   const bot=agentsOf(user.id).find(b=>b.id===botId&&b.sectionId===id);
   if(!bot)return c.json({ error: refusalText(c, "Agent is not eligible for this department.")},404);
   q.run("INSERT INTO chief_department_leads(section_id,user_id,bot_id,updated_at) VALUES(?,?,?,?) ON CONFLICT(section_id) DO UPDATE SET bot_id=excluded.bot_id,updated_at=excluded.updated_at WHERE chief_department_leads.user_id=excluded.user_id",id,user.id,bot.id,now());
  }
  return c.json(chiefOfStaffView(user.id));
 });
}
