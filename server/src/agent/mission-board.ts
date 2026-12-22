import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { rollback } from "../sqltx.js";
export type MissionActor={owner:string;bot:string;generation:number};
type Member={bot:string;generation:number};
type Board={id:string;owner:string;lead:string;title:string;created:number;closed:number|null};
type Entry={seq:number;author:string;idem:string;kind:string;text:string;tainted:number;created:number};
type Check=(owner:string,members:readonly Member[])=>boolean;
const refused=():never=>{throw Error("Mission board unavailable");};
const id=(s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_-]{1,160}$/.test(s);
const valid=(m:Member)=>!!m&&id(m.bot)&&Number.isSafeInteger(m.generation)&&m.generation>0;
const clean=(s:unknown,max:number):string=>typeof s==="string"&&s.trim().length>0&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(s)?s.trim():refused();
const kinds=new Set(["progress","finding","question","blocker","result"]);
export function createMissionBoards(db:DatabaseSync,check:Check,clock=Date.now){
 const tx=<T>(fn:()=>T):T=>{db.exec("BEGIN IMMEDIATE");try{const result=fn();db.exec("COMMIT");return result;}catch(e){rollback(db);throw e;}};
 const get=(actor:MissionActor,board:string)=>{
  if(!id(actor.owner)||!valid(actor)||!id(board))return refused();
  const b=db.prepare("SELECT * FROM ma03_boards WHERE id=? AND owner=?").get(board,actor.owner) as Board|undefined;
  if(!b)return refused();
  const members=db.prepare("SELECT bot,generation FROM ma03_members WHERE board=? ORDER BY bot").all(board) as Member[];
  if(!members.some(m=>m.bot===actor.bot&&m.generation===actor.generation)||check(actor.owner,members)!==true)return refused();
  return {b,members};
 };
 return {
  // Owner-only access; the HTTP adapter derives owner from the authenticated session.
  ownerList(owner:string){
   if(!id(owner))return refused();
   return db.prepare("SELECT id,title,lead,created,closed FROM ma03_boards WHERE owner=? ORDER BY created DESC,id LIMIT 100").all(owner);
  },
  ownerRead(owner:string,board:string,after=0){
   if(!id(owner)||!id(board)||!Number.isSafeInteger(after)||after<0)return refused();
   return tx(()=>{
    const b=db.prepare("SELECT * FROM ma03_boards WHERE owner=? AND id=?").get(owner,board) as Board|undefined;if(!b)return refused();
    const members=db.prepare("SELECT bot,generation FROM ma03_members WHERE board=? ORDER BY bot").all(board) as Member[];
    const all=db.prepare("SELECT seq,author,kind,text,tainted,created FROM ma03_entries WHERE board=? AND seq>? ORDER BY seq LIMIT 51").all(board,after) as Omit<Entry,"idem">[];
    const entries=all.slice(0,50);return {id:b.id,title:b.title,lead:b.lead,closed:b.closed,participants:members,entries,hasMore:all.length>50,next:entries.at(-1)?.seq??after,agentAccess:check(owner,members)===true};
   });
  },
  ownerDelete(owner:string,board:string){
   if(!id(owner)||!id(board))return refused();
   return tx(()=>{if(Number(db.prepare("DELETE FROM ma03_boards WHERE owner=? AND id=?").run(owner,board).changes)!==1)return refused();return {deleted:true};});
  },
  create(actor:MissionActor,title:unknown,participants:readonly Member[]){
   return tx(()=>{
    const name=clean(title,160),members=[{bot:actor.bot,generation:actor.generation},...participants];
    if(!id(actor.owner)||members.length<2||members.length>9||!members.every(valid)||new Set(members.map(m=>m.bot)).size!==members.length||check(actor.owner,members)!==true)return refused();
    if(Number(db.prepare("SELECT count(*) n FROM ma03_boards WHERE owner=?").get(actor.owner)?.n??0)>=100)return refused();
    const board=randomUUID(),created=clock();
    db.prepare("INSERT INTO ma03_boards(id,owner,lead,title,created) VALUES(?,?,?,?,?)").run(board,actor.owner,actor.bot,name,created);
    for(const m of members)db.prepare("INSERT INTO ma03_members VALUES(?,?,?)").run(board,m.bot,m.generation);
    return {id:board,title:name,participants:members.map(m=>m.bot),created};
   });
  },
  read(actor:MissionActor,board:string,after=0){
   if(!Number.isSafeInteger(after)||after<0)return refused();
   return tx(()=>{
    const {b,members}=get(actor,board);
    const all=db.prepare("SELECT seq,author,idem,kind,text,tainted,created FROM ma03_entries WHERE board=? AND seq>? ORDER BY seq LIMIT 51").all(board,after) as Entry[];
    const entries=all.slice(0,50);
    return {id:b.id,title:b.title,lead:b.lead,closed:b.closed,participants:members.map(m=>m.bot),entries,hasMore:all.length>50,next:entries.at(-1)?.seq??after};
   });
  },
  briefing(actor:MissionActor,board:string,after=0){
   if(!Number.isSafeInteger(after)||after<0)return refused();
   return tx(()=>{const {b}=get(actor,board);if(b.lead!==actor.bot)return refused();
    const all=db.prepare("SELECT seq,author,kind,text,tainted,created FROM ma03_entries WHERE board=? AND seq>? AND kind IN ('finding','question','blocker','result') ORDER BY seq LIMIT 13").all(board,after) as Omit<Entry,"idem">[];
    const entries=all.slice(0,12);return {id:b.id,title:b.title,closed:b.closed,entries,hasMore:all.length>12,next:entries.at(-1)?.seq??after};
   });
  },
  post(actor:MissionActor,board:string,key:unknown,kind:unknown,text:unknown,tainted:boolean){
   return tx(()=>{
    const {b}=get(actor,board);if(b.closed!==null||!id(key)||typeof kind!=="string"||!kinds.has(kind)||typeof tainted!=="boolean")return refused();
    const body=clean(text,2000);
    const old=db.prepare("SELECT seq,kind,text,tainted FROM ma03_entries WHERE board=? AND author=? AND idem=?").get(board,actor.bot,key);
    if(old){if(old.kind!==kind||old.text!==body||old.tainted!==Number(tainted))return refused();return {seq:Number(old.seq),replayed:true};}
    if(Number(db.prepare("SELECT count(*) n FROM ma03_entries WHERE board=?").get(board)?.n??0)>=200)return refused();
    const row=db.prepare("INSERT INTO ma03_entries(board,author,idem,kind,text,tainted,created) VALUES(?,?,?,?,?,?,?)").run(board,actor.bot,key,kind,body,Number(tainted),clock());
    return {seq:Number(row.lastInsertRowid),replayed:false};
   });
  },
  close(actor:MissionActor,board:string){
   return tx(()=>{const {b}=get(actor,board);if(b.lead!==actor.bot)return refused();if(b.closed===null)db.prepare("UPDATE ma03_boards SET closed=? WHERE id=?").run(clock(),board);return {closed:true};});
  }
 };
}
