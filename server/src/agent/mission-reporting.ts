import {randomUUID} from "node:crypto";
import type {DatabaseSync} from "node:sqlite";
import {missionSavepoint} from "./mission-queue-link.js";
import {rollback} from "../sqltx.js";
type Batch={id:string;board:string;lead:string;generation:number;after_seq:number;through_seq:number;created:number;queue_id:number|null;state:"claimed"|"queued"|"uncertain"};
type Candidate={board:string;owner:string;lead:string};
const fail=():never=>{throw Error("Mission report unavailable");};
const important="kind IN ('finding','question','blocker','result')";
export function createMissionReporting(db:DatabaseSync,clock=Date.now){
 const tx=<T>(fn:()=>T):T=>{db.exec("BEGIN IMMEDIATE");try{const v=fn();db.exec("COMMIT");return v;}catch(e){rollback(db);throw e;}};
 const config=(board:string)=>db.prepare("SELECT enabled,cursor FROM ma03_reporting WHERE board=?").get(board);
 const batch=(id:string)=>db.prepare("SELECT * FROM ma03_report_batches WHERE id=?").get(id) as Batch|undefined;
 const receipt=(id:string)=>{const row=db.prepare("SELECT loaded_at FROM ma03_report_receipts WHERE batch=?").get(id);return row?Number(row.loaded_at):null;};
 const queue=(b:Batch)=>b.queue_id===null?null:db.prepare("SELECT status FROM bot_queue WHERE id=? AND bot_id=?").get(b.queue_id,b.lead)?.status??"unknown";
 const last=(board:string)=>db.prepare("SELECT * FROM ma03_report_batches WHERE board=? ORDER BY created DESC,rowid DESC LIMIT 1").get(board) as Batch|undefined;
 return {
  set(board:string,enabled:boolean){db.prepare("INSERT INTO ma03_reporting(board,enabled) VALUES(?,?) ON CONFLICT(board) DO UPDATE SET enabled=excluded.enabled").run(board,Number(enabled));},
  candidates():Candidate[]{return db.prepare("SELECT b.id AS board,b.owner,b.lead FROM ma03_boards b JOIN ma03_reporting r ON r.board=b.id WHERE b.closed IS NULL AND r.enabled=1 AND EXISTS(SELECT 1 FROM ma03_entries e WHERE e.board=b.id AND e.seq>r.cursor AND e.author<>b.lead AND "+important+") ORDER BY b.created,b.id LIMIT 100").all() as Candidate[];},
  claim(board:string,lead:string,generation:number){
   return tx(()=>{
    const c=config(board);if(c?.enabled!==1||!db.prepare("SELECT 1 FROM ma03_boards WHERE id=? AND lead=? AND closed IS NULL").get(board,lead))return null;
    const previous=last(board);if(previous&&(previous.state!=="queued"||queue(previous)!=="done"||receipt(previous.id)===null))return null;
    // At most one wake in flight, and one wake per minute across this coordinator's boards.
    const recent=db.prepare("SELECT * FROM ma03_report_batches WHERE lead=? ORDER BY created DESC,rowid DESC LIMIT 1").get(lead) as Batch|undefined;
    if(recent&&(recent.state!=="queued"||queue(recent)!=="done"||clock()-recent.created<60000))return null;
    const after=Number(c.cursor),entries=db.prepare("SELECT seq,created FROM ma03_entries WHERE board=? AND seq>? AND author<>? AND "+important+" ORDER BY seq LIMIT 12").all(board,after,lead) as {seq:number;created:number}[];
    if(!entries.length||clock()-entries[0].created<15000)return null;
    const b:Batch={id:randomUUID(),board,lead,generation,after_seq:after,through_seq:entries.at(-1)!.seq,created:clock(),queue_id:null,state:"claimed"};
    db.prepare("INSERT INTO ma03_report_batches VALUES(?,?,?,?,?,?,?,?,?)").run(b.id,board,lead,generation,after,b.through_seq,b.created,null,b.state);return b;
   });
  },
  queued(id:string,queueId:number){return missionSavepoint(db,()=>{const b=batch(id);if(!b||b.state!=="claimed"||!db.prepare("SELECT 1 FROM bot_queue WHERE id=? AND bot_id=? AND status='pending'").get(queueId,b.lead))return fail();db.prepare("UPDATE ma03_report_batches SET state='queued',queue_id=? WHERE id=?").run(queueId,id);/* Cursor advances only when the exact report is loaded. */});},
  uncertain(id:string){db.prepare("UPDATE ma03_report_batches SET state='uncertain' WHERE id=? AND state='claimed'").run(id);},
  allowed(board:string,id:string,lead:string,generation:number,queueId?:number){const b=batch(id);return !!b&&b.board===board&&b.lead===lead&&b.generation===generation&&(queueId===undefined||b.queue_id===queueId)&&b.state==="queued"&&config(board)?.enabled===1&&!!db.prepare("SELECT 1 FROM ma03_boards WHERE id=? AND closed IS NULL").get(board);},
  loadBatch(board:string,id:string,lead:string,generation:number){
   return tx(()=>{
    const b=batch(id);
    if(!b||b.board!==board||b.lead!==lead||b.generation!==generation||b.state!=="queued"||queue(b)!=="running"||config(board)?.enabled!==1||!db.prepare("SELECT 1 FROM ma03_boards WHERE id=? AND lead=? AND closed IS NULL").get(board,lead))return fail();
    const entries=db.prepare("SELECT seq,author,kind,text,tainted,created FROM ma03_entries WHERE board=? AND seq>? AND seq<=? AND author<>? AND "+important+" ORDER BY seq LIMIT 13").all(board,b.after_seq,b.through_seq,lead) as {seq:number;author:string;kind:string;text:string;tainted:number;created:number}[];
    if(!entries.length||entries.length>12||entries.at(-1)?.seq!==b.through_seq)return fail();
    db.prepare("INSERT OR IGNORE INTO ma03_report_receipts(batch,loaded_at) VALUES(?,?)").run(b.id,clock());
    db.prepare("UPDATE ma03_reporting SET cursor=MAX(cursor,?) WHERE board=?").run(b.through_seq,b.board);
    return {id:b.id,board:b.board,entries,next:b.through_seq,loadedAt:receipt(b.id)};
   });
  },
  cards(owner:string,lead:string){
   const list=db.prepare("SELECT id,title FROM ma03_boards WHERE owner=? AND lead=? AND closed IS NULL ORDER BY created DESC,id LIMIT 8").all(owner,lead) as {id:string;title:string}[];
   return list.map(m=>{const c=config(m.id),b=last(m.id),counts=db.prepare("SELECT kind,COUNT(*) n FROM ma03_entries WHERE board=? AND author<>? AND "+important+" GROUP BY kind").all(m.id,lead) as {kind:string;n:number}[];
    return {id:m.id,title:m.title,enabled:c?.enabled===1,counts,batchState:b?.state??null,queueStatus:b?queue(b):null,loadedAt:b?receipt(b.id):null};
   });
  }
 };
}
