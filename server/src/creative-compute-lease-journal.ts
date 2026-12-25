import type {DatabaseSync} from "node:sqlite";
import { rollback } from "./sqltx.js";
export type CentralLease={id:string;jobId:string;workerId:string;expiresAt:number};
type Phase="intent"|"held"|"launch-intent"|"stopped"|"release-pending"|"released"|"denied";
type Entry={jobId:string;workerId:string;leaseId:string|null;expiresAt:number|null;phase:Phase;updatedAt:number;sessionGeneration:string|null};
const ident=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const fail=():never=>{throw Error("central-lease-journal-refused");};
// Same durable SQLite file as CM07 queue. Host-only journal, no authority to allocate resources.
// Job ID is the central acquisition idempotency key. Never reuse an ambiguous job.
export function createCentralLeaseJournal(db:DatabaseSync,clock:()=>number=Date.now){
 db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
 db.exec(`CREATE TABLE IF NOT EXISTS cm07_central_leases(
 jobId TEXT PRIMARY KEY,workerId TEXT NOT NULL,leaseId TEXT,expiresAt INTEGER,
 phase TEXT NOT NULL CHECK(phase IN ('intent','held','launch-intent','stopped','release-pending','released','denied')),
 updatedAt INTEGER NOT NULL, sessionGeneration TEXT);
 CREATE INDEX IF NOT EXISTS cm07_central_pending ON cm07_central_leases(phase,updatedAt);`);
 // Additive migration of this dedicated journal, serialized across openers.
 db.exec("BEGIN IMMEDIATE");
 try{
  if(!db.prepare("PRAGMA table_info(cm07_central_leases)").all().some(c=>c.name==="sessionGeneration"))
   db.exec("ALTER TABLE cm07_central_leases ADD COLUMN sessionGeneration TEXT");
  db.exec("COMMIT");
 }catch(e){rollback(db);throw e;}
 const change=(jobId:string,workerId:string,leaseId:string,from:Phase,to:Phase)=>{
  if(!ident(jobId)||!ident(workerId)||!ident(leaseId))return fail();
  const r=db.prepare("UPDATE cm07_central_leases SET phase=?,updatedAt=? WHERE jobId=? AND workerId=? AND leaseId=? AND phase=?").run(to,clock(),jobId,workerId,leaseId,from);
  if(Number(r.changes)!==1)return fail();
 };
 const validate=(l:CentralLease)=>{if(!ident(l.id)||!ident(l.jobId)||!ident(l.workerId)||!Number.isSafeInteger(l.expiresAt)||l.expiresAt<=clock())return fail();};
 const read=(id:string)=>db.prepare("SELECT * FROM cm07_central_leases WHERE jobId=?").get(id) as Entry|undefined;
 return {
  intent(jobId:string,workerId:string,sessionGeneration:string|null=null){if(!ident(jobId)||!ident(workerId)||(sessionGeneration!==null&&!/^[a-f0-9]{64}$/.test(sessionGeneration)))return fail();db.prepare("INSERT INTO cm07_central_leases(jobId,workerId,phase,updatedAt,sessionGeneration) VALUES(?,?,'intent',?,?)").run(jobId,workerId,clock(),sessionGeneration);},
  recoveryGeneration(jobId:string,workerId:string,leaseId:string){
   if(!ident(jobId)||!ident(workerId)||!ident(leaseId))return fail();
   const old=read(jobId);
   if(!old||old.workerId!==workerId||old.leaseId!==leaseId||old.phase!=="release-pending")return fail();
   return old.sessionGeneration;
  },
  denied(jobId:string,workerId:string){const r=db.prepare("UPDATE cm07_central_leases SET phase='denied',updatedAt=? WHERE jobId=? AND workerId=? AND phase='intent'").run(clock(),jobId,workerId);if(Number(r.changes)!==1)return fail();},
  held(l:CentralLease){validate(l);const r=db.prepare("UPDATE cm07_central_leases SET leaseId=?,expiresAt=?,phase='held',updatedAt=? WHERE jobId=? AND workerId=? AND phase='intent'").run(l.id,l.expiresAt,clock(),l.jobId,l.workerId);if(Number(r.changes)!==1)return fail();},
  launchIntent(jobId:string,workerId:string,leaseId:string){change(jobId,workerId,leaseId,"held","launch-intent");},
  renewed(l:CentralLease){validate(l);const r=db.prepare("UPDATE cm07_central_leases SET expiresAt=?,updatedAt=? WHERE jobId=? AND workerId=? AND leaseId=? AND phase IN ('held','launch-intent','stopped') AND expiresAt<=?").run(l.expiresAt,clock(),l.jobId,l.workerId,l.id,l.expiresAt);if(Number(r.changes)!==1)return fail();},
  stopped(jobId:string,workerId:string,leaseId:string){const old=read(jobId);if(old?.phase==="stopped"&&old.workerId===workerId&&old.leaseId===leaseId)return;change(jobId,workerId,leaseId,"launch-intent","stopped");},
  beginRelease(jobId:string,workerId:string,leaseId:string){const old=read(jobId);if(old?.phase!=="held"&&old?.phase!=="stopped")return fail();change(jobId,workerId,leaseId,old.phase,"release-pending");},
  released(jobId:string,workerId:string,leaseId:string){change(jobId,workerId,leaseId,"release-pending","released");},
  // Operator reconciliation only. Never infer absence of a central hold from an expired timestamp.
  unresolved(){return db.prepare("SELECT * FROM cm07_central_leases WHERE phase NOT IN ('released','denied') ORDER BY updatedAt,jobId LIMIT 1000").all() as Entry[];},
 };
}
export type CentralLeaseJournal=ReturnType<typeof createCentralLeaseJournal>;
