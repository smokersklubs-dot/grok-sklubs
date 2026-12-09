import type { Hono } from "hono";
import { bots, rows, type UserRecord } from "./store.js";
import { plans } from "./agent/mission-supervisor-tools.js";
import { boards } from "./agent/mission-board-tools.js";
import { reporting } from "./agent/mission-reporting-runtime.js";
function verifiedSources(owner:string,detail:ReturnType<typeof boards.ownerRead>){
 return plans.sourceRefs(detail.id).flatMap(ref=>{const member=detail.participants.find(p=>p.bot===ref.bot),bot=bots.byId(ref.bot);if(!member||!bot||bot.userId!==owner||bot.generation!==member.generation||ref.generation!==member.generation)return [];const row=rows.get(bot.id,bot.generation,ref.seq);return row?.body.kind==="message"&&row.body.origin?.kind==="bot"&&row.body.origin.id===detail.lead&&!row.thread?[{...ref,generation:member.generation}]:[];});
}
// Register only after session/account middleware.
export function registerMissionBoardRoutes(api:Hono<{Variables:{user:UserRecord}}>){
 api.get("/mission-boards",c=>{c.header("Cache-Control","no-store");return c.json({boards:boards.ownerList((c.get("user") as UserRecord).id)});});
 api.get("/mission-briefs",c=>{c.header("Cache-Control","no-store");const owner=(c.get("user") as UserRecord).id,primary=bots.primary(owner);return c.json({cards:primary?reporting.cards(owner,primary.id).map(card=>({...card,sources:verifiedSources(owner,boards.ownerRead(owner,card.id)).slice(0,8)})):[],available:process.env.MA03_REPORTING_ENABLED==="1"});});
 api.get("/mission-boards/:id",c=>{
  c.header("Cache-Control","no-store");
  try{const owner=(c.get("user") as UserRecord).id,after=c.req.query("after"),detail=boards.ownerRead(owner,c.req.param("id"),after===undefined?0:Number(after));
   const plan=plans.status(detail.id);const sources=verifiedSources(owner,detail);
   return c.json({...detail,plan,sources});}
  catch{return c.json({error:"Mission unavailable"},404);}
 });
 api.delete("/mission-boards/:id",c=>{
  c.header("Cache-Control","no-store");
  try{return c.json(boards.ownerDelete((c.get("user") as UserRecord).id,c.req.param("id")));}
  catch{return c.json({error:"Mission unavailable"},404);}
 });
}
