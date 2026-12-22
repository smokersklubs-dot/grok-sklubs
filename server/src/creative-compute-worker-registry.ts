import {createHash,randomBytes,timingSafeEqual} from "node:crypto";
import type {DatabaseSync} from "node:sqlite";
import type {WorkerOffer} from "./creative-compute-queue.js";
import type {AdmissionFacts,CreativeEngine,VisionFacts,VisionRequest} from "./creative-compute-policy.js";
import { rollback } from "./sqltx.js";

type Profile={id:string;privateTenant:string|null;capacity:WorkerOffer["capacity"];engines:readonly CreativeEngine[]};
export type VisionCpuObservation={worker:string;generation:string;tenantId:string;inputDigest:string;engine:"vision-cpu";qualified:boolean;guardianGreen:boolean;paid:boolean;observedAt:number;cpu:number;ramMiB:number;storageMiB:number};
type RecordRow={id:string;profile:string;secretHash:string;enabled:number;session:string|null;seq:number;seen:number|null;ready:number};
const ident=(x:unknown):x is string=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const secret=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const fail=():never=>{throw Error("creative-worker-registry-refused");};
const cpuEngines=new Set<CreativeEngine>(["blender-cpu","godot-linux"]);
function validate(p:Profile){
 if(!p||!ident(p.id)||!(p.privateTenant===null||ident(p.privateTenant))||!p.capacity||
    !Number.isSafeInteger(p.capacity.cpu)||p.capacity.cpu<1||p.capacity.cpu>64||
    !Number.isSafeInteger(p.capacity.ramMiB)||p.capacity.ramMiB<2048||p.capacity.ramMiB>65536||
    p.capacity.gpu!==0||p.capacity.vramMiB!==0||!Array.isArray(p.engines)||p.engines.length<1||
    new Set(p.engines).size!==p.engines.length||!p.engines.every(e=>cpuEngines.has(e)))return fail();
 // Canonical allowlisted CPU-only capability. Host provisioner, never agent input.
 return {id:p.id,privateTenant:p.privateTenant,capacity:{cpu:p.capacity.cpu,ramMiB:p.capacity.ramMiB,gpu:0,vramMiB:0},engines:[...p.engines].sort()};
}
/** Persistent host-only identity and heartbeat registry. No server listener, remote
 * commands, central lease or automatic qualification. Use the same SQLite DB as
 * queue. Only a trusted operator may provision/revoke; do not expose these methods
 * to user or model tools. A worker heartbeat is not evidence of physical capacity. */
export function createCreativeWorkerRegistry(db:DatabaseSync,clock:()=>number=Date.now,ttlMs=15000){
 if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>30000)return fail();
 db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
 db.exec(`CREATE TABLE IF NOT EXISTS cm07_worker_registry(
 id TEXT PRIMARY KEY,profile TEXT NOT NULL,secretHash TEXT NOT NULL,enabled INTEGER NOT NULL,
 session TEXT,seq INTEGER NOT NULL DEFAULT 0,seen INTEGER,ready INTEGER NOT NULL DEFAULT 0)`);
 const tx=<T>(fn:()=>T):T=>{db.exec("BEGIN IMMEDIATE");try{const result=fn();db.exec("COMMIT");return result;}catch(e){rollback(db);throw e;}};
 const get=(id:string)=>db.prepare("SELECT * FROM cm07_worker_registry WHERE id=?").get(id) as RecordRow|undefined;
 const authenticated=(id:string,key:string)=>{
  if(!ident(id)||!secret(key))return fail();const row=get(id);
  if(!row||row.enabled!==1||!timingSafeEqual(Buffer.from(row.secretHash,"hex"),Buffer.from(digest(key),"hex")))return fail();
  return row;
 };
 const live=(row:RecordRow,now:number)=>row.enabled===1&&row.ready===1&&row.session!==null&&row.seen!==null&&row.seen<=now&&now-row.seen<=ttlMs;
 const profile=(row:RecordRow)=>validate(JSON.parse(row.profile));
 const offer=(row:RecordRow):WorkerOffer=>({...profile(row),production:true,paid:false});
 return {
  // Provisioning is explicit and immutable. No worker may replace its profile.
  provision(p:Profile){return tx(()=>{
   const value=validate(p);
   if(get(value.id)||Number(db.prepare("SELECT count(*) AS n FROM cm07_worker_registry").get()?.n)>=128)return fail();
   const key=randomBytes(32).toString("hex");
   db.prepare("INSERT INTO cm07_worker_registry(id,profile,secretHash,enabled) VALUES(?,?,?,1)").run(value.id,JSON.stringify(value),digest(key));
   return key;
  });},
  // Reconnect fences every old session, even after a central restart.
  connect(id:string,key:string){return tx(()=>{
   authenticated(id,key);const session=randomBytes(32).toString("hex");
   const now=clock();if(!Number.isSafeInteger(now)||now<1)return fail();
   // A session must deliver its first heartbeat within the same liveness window.
   db.prepare("UPDATE cm07_worker_registry SET session=?,seq=0,seen=?,ready=0 WHERE id=?").run(session,now,id);
   return session;
  });},
  heartbeat(id:string,key:string,session:string,seq:number,ready:boolean){return tx(()=>{
   const row=authenticated(id,key);
   if(!secret(session)||row.session!==session||!Number.isSafeInteger(seq)||seq<1||seq<=row.seq||typeof ready!=="boolean")return fail();
   const now=clock();
   // Once a session has expired, a delayed packet must never revive its fence.
   // Explicit reconnect creates a new generation; the existing dispatcher
   // then rejects the previous generation. This does not itself prove stop.
   if(!Number.isSafeInteger(now)||now<1||row.seen===null||now<row.seen||now-row.seen>ttlMs)return fail();
   db.prepare("UPDATE cm07_worker_registry SET seq=?,seen=?,ready=? WHERE id=?").run(seq,now,ready?1:0,id);
  });},
  revoke(id:string){return tx(()=>{
   if(!ident(id)||!get(id))return fail();
   db.prepare("UPDATE cm07_worker_registry SET enabled=0,session=NULL,ready=0,seen=NULL WHERE id=?").run(id);
  });},
  // No secrets, sessions, addresses or tenant IDs in aggregate operator status.
  status(){
   const rows=db.prepare("SELECT * FROM cm07_worker_registry ORDER BY id").all() as RecordRow[];
   const now=clock();return {registered:rows.length,online:rows.filter(r=>live(r,now)).length,revoked:rows.filter(r=>r.enabled!==1).length,executionAuthorized:false as const};
  },
  // Candidate facts feed the existing admission policy. Physical qualification and
  // capacity availability are independent host inputs, never reported by worker.
  candidates(qualified:(id:string)=>boolean,capacityAvailable:(id:string)=>boolean):AdmissionFacts["workers"]{
   const now=clock(),rows=db.prepare("SELECT * FROM cm07_worker_registry ORDER BY id").all() as RecordRow[];
   return rows.filter(r=>live(r,now)&&qualified(r.id)===true).map(r=>{
    const p=profile(r);return {id:p.id,tier:"vps-cpu" as const,qualifiedEngines:p.engines,healthy:true,capacityAvailable:capacityAvailable(p.id)===true,privateTenantId:p.privateTenant,paid:false,production:true};
   });
  },
  // Private CPU vision candidates only. The operator's independent qualification
  // observation must bind the current authenticated session and exact mission input.
  // Existing executable offers and central reservation allowlists are unchanged.
  visionCandidates(request:Pick<VisionRequest,"tenantId"|"inputDigest">,measure:(worker:string,generation:string)=>VisionCpuObservation|null):VisionFacts["workers"]{
   if(!ident(request.tenantId)||!secret(request.inputDigest))return [];
   const rows=db.prepare("SELECT * FROM cm07_worker_registry ORDER BY id").all() as RecordRow[];
   const result:VisionFacts["workers"][number][]=[];
   for(const before of rows){
    try{
     const now=clock(),p=profile(before);
     if(!Number.isSafeInteger(now)||now<1||!live(before,now)||!before.session||p.privateTenant!==request.tenantId)continue;
     const generation=digest(before.session),m=measure(before.id,generation),after=get(before.id),current=clock();
     if(!after||after.session!==before.session||!live(after,current)||!Number.isSafeInteger(current)||current<now||
        !m||m.worker!==before.id||m.generation!==generation||m.tenantId!==request.tenantId||m.inputDigest!==request.inputDigest||
        m.engine!=="vision-cpu"||m.qualified!==true||m.guardianGreen!==true||m.paid!==false||
        !Number.isSafeInteger(m.observedAt)||m.observedAt<1||m.observedAt>current||current-m.observedAt>5000||
        ![m.cpu,m.ramMiB,m.storageMiB].every(v=>Number.isSafeInteger(v)&&v>=0)||m.storageMiB>1048576||
        Math.min(p.capacity.cpu,m.cpu)<1||Math.min(p.capacity.ramMiB,m.ramMiB)<2048||m.storageMiB<3072)continue;
     result.push({id:p.id,tier:"vps-cpu",qualifiedEngines:["vision-cpu"],healthy:true,capacityAvailable:true,privateTenantId:p.privateTenant,paid:false,production:true});
    }catch{/* Unknown or changed qualification is never a candidate. */}
   }
   return result;
  },
  // The actual runtime must revalidate exact provisioned offer and independent
  // qualification; never let registration itself authorize a dispatch.
  eligible(id:string,qualified:(id:string)=>boolean):WorkerOffer|null{
   if(!ident(id))return null;const row=get(id);
   return row&&live(row,clock())&&qualified(id)===true?offer(row):null;
  },
  // Host-only bridge contract for Contabo reserve_machine. The callback must
  // be an independently authenticated hardware/Guardian provider, not a worker
  // heartbeat, browser or model value. No transport or execution is enabled.
  reservationObservation(id:string,qualified:(id:string)=>boolean,measure:(id:string)=>{worker:string;observed_at_ms:number;guardian_green:boolean;cpu:number;ram:number;storage:number}|null){
   try{
    if(!ident(id))return null;
    const before=get(id),now=clock();
    if(!before||!live(before,now)||qualified(id)!==true||!before.session)return null;
    const measured=measure(id),after=get(id),current=clock();
    if(!after||after.session!==before.session||!live(after,current)||qualified(id)!==true||
       !measured||measured.worker!==id||measured.guardian_green!==true||
       !Number.isSafeInteger(measured.observed_at_ms)||measured.observed_at_ms<1||
       measured.observed_at_ms>current||current-measured.observed_at_ms>5000||
       ![measured.cpu,measured.ram,measured.storage].every(v=>Number.isSafeInteger(v)&&v>=0)||
       measured.storage>1048576)return null;
    const p=profile(after);
    return {worker:id,generation:digest(after.session!),observed_at_ms:measured.observed_at_ms,
     qualified:true,guardian_green:true,gpu_qualified:false,cpu:Math.min(p.capacity.cpu,measured.cpu),
     ram:Math.min(p.capacity.ramMiB,measured.ram),gpu:0,vram:0,storage:measured.storage};
   }catch{return null;}
  },
  // Host-only opaque generation, not returned in status or user-facing tools.
  generation(id:string):string|null{
   if(!ident(id))return null;const row=get(id);
   return row&&live(row,clock())&&row.session?digest(row.session):null;
  }
 };
}
export type CreativeWorkerRegistry=ReturnType<typeof createCreativeWorkerRegistry>;
