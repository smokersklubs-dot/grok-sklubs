import type { Hono } from "hono";
import type { UserRecord } from "./store.js";
import { boards } from "./agent/mission-board-tools.js";
// Register only after session/account middleware.
export function registerMissionBoardRoutes(api:Hono<any>){
 api.get("/mission-boards",c=>{c.header("Cache-Control","no-store");return c.json({boards:boards.ownerList((c.get("user") as UserRecord).id)});});
 api.get("/mission-boards/:id",c=>{
  c.header("Cache-Control","no-store");
  try{const after=c.req.query("after");return c.json(boards.ownerRead((c.get("user") as UserRecord).id,c.req.param("id"),after===undefined?0:Number(after)));}
  catch{return c.json({error:"Mission unavailable"},404);}
 });
 api.delete("/mission-boards/:id",c=>{
  c.header("Cache-Control","no-store");
  try{return c.json(boards.ownerDelete((c.get("user") as UserRecord).id,c.req.param("id")));}
  catch{return c.json({error:"Mission unavailable"},404);}
 });
}
