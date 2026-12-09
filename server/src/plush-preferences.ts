/** Owner-only optional cross-device persistence for the 216 illustrated plush choices.
 * Does not replace character, Factory profile, renderer activation or any agent permission. */
import type { Hono } from "hono";
import { q } from "./db.js";
import { bots, now, type UserRecord } from "./store.js";

const COLORS=new Set(["violet","mint","sky","rose","cherry","orange","sun","emerald","turquoise","midnight","pearl","charcoal"]);
type Selection={shapeId:string;colorId:string};
export function validPlushSelection(v:unknown):v is Selection {
 if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==2||!Object.hasOwn(v,"shapeId")||!Object.hasOwn(v,"colorId"))return false;
 const s=v as Record<string,unknown>;
 return typeof s.shapeId==="string"&&/^(0[1-9]|1[0-8])$/.test(s.shapeId)&&typeof s.colorId==="string"&&COLORS.has(s.colorId);
}
q.run(`CREATE TABLE IF NOT EXISTS plush_preferences (
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
 shape_id TEXT, color_id TEXT, updated_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,bot_id),
 CHECK((shape_id IS NULL AND color_id IS NULL) OR (shape_id IS NOT NULL AND color_id IS NOT NULL)))`);
function own(u:string,id:string){
 const b=bots.owned(u,id);
 return !!b&&b.kind==="agent"&&!b.hidden&&!b.parentId;
}
function read(u:string,id:string){
 const r=q.get<{shape_id:string|null;color_id:string|null;updated_at:number}>("SELECT shape_id,color_id,updated_at FROM plush_preferences WHERE user_id=? AND bot_id=?",u,id);
 const candidate=r?{shapeId:r.shape_id,colorId:r.color_id}:null;
 return {configured:!!r,selection:validPlushSelection(candidate)?candidate:null,updatedAt:r?.updated_at??null};
}
export function registerPlushPreferenceRoutes(api:Hono<{Variables:{user:UserRecord}}>){
 api.get("/bots/:id/plush-preference",c=>{
  const u=c.get("user").id,id=c.req.param("id");
  if(!own(u,id))return c.json({error:"Bot not found."},404);
  c.header("Cache-Control","private, no-store");
  return c.json(read(u,id));
 });
 api.put("/bots/:id/plush-preference",async c=>{
  const u=c.get("user").id,id=c.req.param("id");
  const raw:unknown=await c.req.json().catch(()=>null);
  if(!own(u,id))return c.json({error:"Bot not found."},404);
  if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==1||!Object.hasOwn(raw,"selection"))return c.json({error:"Invalid plush preference."},400);
  const selection=(raw as {selection:unknown}).selection;
  if(selection!==null&&!validPlushSelection(selection))return c.json({error:"Invalid plush selection."},400);
  q.run("INSERT INTO plush_preferences(user_id,bot_id,shape_id,color_id,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id,bot_id) DO UPDATE SET shape_id=excluded.shape_id,color_id=excluded.color_id,updated_at=excluded.updated_at",u,id,selection?.shapeId??null,selection?.colorId??null,now());
  c.header("Cache-Control","private, no-store");
  return c.json(read(u,id));
 });
}
