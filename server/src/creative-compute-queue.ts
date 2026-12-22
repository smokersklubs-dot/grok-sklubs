import {randomUUID,randomBytes,createHash} from "node:crypto";
import type {DatabaseSync} from "node:sqlite";
import type {CreativeOperation,CreativeEngine,VisionRequest,VisionFacts} from "./creative-compute-policy.js";
import {authorizeVisionHold,canonicalVisionInput} from "./creative-compute-vision-hold.js";
import {rollback} from "./sqltx.js";

// CM07.3: internal queue core, no public API or worker launch. One durable SQLite authority.
// Callers must authenticate user/project and worker identities before invoking these methods.
export type QueueScope={tenantId:string;projectId:string};
type Units={cpu:number;ramMiB:number;gpu:number;vramMiB:number};
type JobSpec={key:string;operation:CreativeOperation;engine:CreativeEngine;inputDigest:string;priority:0|1;units:Units};
type VisionHeldJob={id:string;tenant:string;project:string;idem:string;operation:"vision-video";engine:"vision-cpu";digest:string;state:"vision-held"|"cancelled";created:number;updated:number};
const visionColumns="id,tenant,project,idem,operation,engine,digest,state,created,updated";
const visionView=(j:VisionHeldJob)=>({...j,executionAuthorized:false as const});
type State="queued"|"leased"|"running"|"cancel-requested"|"quarantined"|"succeeded"|"failed"|"cancelled";
type Job={id:string;tenant:string;project:string;idem:string;operation:CreativeOperation;engine:CreativeEngine;digest:string;priority:number;cpu:number;ramMiB:number;gpu:number;vramMiB:number;state:State;worker:string|null;fence:string|null;expires:number|null;progress:number;artifact:string|null;created:number;updated:number};
export type QueueLimits={globalJobs:number;tenantJobs:number;tenantActive:number;maxRecords:number;capacity:Units;tenantInputBytes?:number;tenantOutputBytes?:number;globalOutputBytes?:number};
export type WorkerOffer={id:string;engines:readonly CreativeEngine[];capacity:Units;privateTenant:string|null;production:boolean;paid:boolean};
export type Admission=(job:Readonly<Omit<Job,"fence">>,worker:Readonly<WorkerOffer>)=>boolean;
const active="('leased','running','cancel-requested','quarantined')";
const pending="('queued','vision-held','leased','running','cancel-requested','quarantined')";
const engines:Partial<Record<CreativeOperation,readonly CreativeEngine[]>>={"blender-cloth":["blender-cpu"],"blender-render":["blender-cpu","blender-gpu"],"nedo-cloth":["nedo-cuda"],"godot-export":["godot-linux"]};
const id=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const n=(v:unknown,max=1_000_000_000)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const units=(u:Units)=>!!u&&n(u.cpu)&&n(u.ramMiB)&&n(u.gpu,1024)&&n(u.vramMiB)&&((u.gpu===0&&u.vramMiB===0)||(u.gpu>0&&u.vramMiB>0));
const fit=(a:Units,b:Units,c:Units)=>a.cpu+b.cpu<=c.cpu&&a.ramMiB+b.ramMiB<=c.ramMiB&&a.gpu+b.gpu<=c.gpu&&a.vramMiB+b.vramMiB<=c.vramMiB;
const err=():never=>{throw Error("creative-queue-refused");};
const publicJob=(j:Job)=>{const {fence,...view}=j;return view;};
// Reserve worst-case retained worker output (64 MiB + bounded metadata), not merely ZIP size.
export const CM07_OUTPUT_RESERVATION_BYTES=65*1024*1024;
const zero:Units={cpu:0,ramMiB:0,gpu:0,vramMiB:0};

export function createCreativeQueue(db:DatabaseSync,limits:QueueLimits,admit:Admission=()=>false,clock:()=>number=Date.now){
 if(!units(limits.capacity)||![limits.globalJobs,limits.tenantJobs,limits.tenantActive,limits.maxRecords].every(v=>n(v,100000)&&v>0)||limits.tenantActive>limits.tenantJobs||limits.tenantJobs>limits.globalJobs||limits.globalJobs>limits.maxRecords)err();
 // Logical persistent input BLOB quota per authenticated tenant, across projects.
 // This is not a kernel disk quota for worker output or delivered artifacts.
 const inputCap=limits.tenantInputBytes??8*1024*1024;
 if(!Number.isSafeInteger(inputCap)||inputCap<0||inputCap>256*1024*1024)err();
 const outputCap=limits.tenantOutputBytes??0, globalOutputCap=limits.globalOutputBytes??0;
 if(!Number.isSafeInteger(outputCap)||outputCap<0||outputCap>1024**4||!Number.isSafeInteger(globalOutputCap)||globalOutputCap<outputCap||globalOutputCap>1024**4)err();
 // Dedicated journal; use the same path for all dispatcher processes. Never use a user's path.
 db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;");
 db.exec(`CREATE TABLE IF NOT EXISTS cm07_jobs(
 id TEXT PRIMARY KEY,tenant TEXT NOT NULL,project TEXT NOT NULL,idem TEXT NOT NULL,
 operation TEXT NOT NULL,engine TEXT NOT NULL,digest TEXT NOT NULL,priority INTEGER NOT NULL,
 cpu INTEGER NOT NULL,ramMiB INTEGER NOT NULL,gpu INTEGER NOT NULL,vramMiB INTEGER NOT NULL,
 state TEXT NOT NULL,worker TEXT,fence TEXT,expires INTEGER,progress INTEGER NOT NULL DEFAULT 0,
 artifact TEXT,created INTEGER NOT NULL,updated INTEGER NOT NULL,
 UNIQUE(tenant,project,idem));
 CREATE TABLE IF NOT EXISTS cm07_inputs(job_id TEXT PRIMARY KEY,bytes BLOB NOT NULL);
 CREATE TABLE IF NOT EXISTS cm07_arrival(seq INTEGER PRIMARY KEY AUTOINCREMENT,job_id TEXT NOT NULL UNIQUE);
 CREATE INDEX IF NOT EXISTS cm07_job_state ON cm07_jobs(state,tenant,worker);
 CREATE TABLE IF NOT EXISTS cm07_fair(tenant TEXT PRIMARY KEY,turn INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS cm07_seq(id INTEGER PRIMARY KEY CHECK(id=1),turn INTEGER NOT NULL);
 INSERT OR IGNORE INTO cm07_seq VALUES(1,0);
 CREATE TABLE IF NOT EXISTS cm07_config(id INTEGER PRIMARY KEY CHECK(id=1),fingerprint TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS cm07_input_quota_config(id INTEGER PRIMARY KEY CHECK(id=1),byte_limit INTEGER NOT NULL CHECK(byte_limit>=0));
 CREATE TABLE IF NOT EXISTS cm07_output_quota_config(id INTEGER PRIMARY KEY CHECK(id=1),tenant_limit INTEGER NOT NULL,global_limit INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS cm07_output_holds(job_id TEXT PRIMARY KEY,bytes INTEGER NOT NULL CHECK(bytes>0),created INTEGER NOT NULL);`);
 const tx=<T>(fn:()=>T):T=>{db.exec("BEGIN IMMEDIATE");try{const out=fn();db.exec("COMMIT");return out;}catch(e){rollback(db);throw e;}};
 // All dispatchers sharing the journal must agree on limits; configuration changes need a drained migration.
 const fingerprint=JSON.stringify([limits.globalJobs,limits.tenantJobs,limits.tenantActive,limits.maxRecords,limits.capacity.cpu,limits.capacity.ramMiB,limits.capacity.gpu,limits.capacity.vramMiB]);
 tx(()=>{db.prepare("INSERT OR IGNORE INTO cm07_config VALUES(1,?)").run(fingerprint);
  if(db.prepare("SELECT fingerprint FROM cm07_config WHERE id=1").get()?.fingerprint!==fingerprint)err();
  db.prepare("INSERT OR IGNORE INTO cm07_input_quota_config VALUES(1,?)").run(inputCap);
  if(db.prepare("SELECT byte_limit FROM cm07_input_quota_config WHERE id=1").get()?.byte_limit!==inputCap)err();
  db.prepare("INSERT OR IGNORE INTO cm07_output_quota_config VALUES(1,?,?)").run(outputCap,globalOutputCap);
  const storage=db.prepare("SELECT tenant_limit,global_limit FROM cm07_output_quota_config WHERE id=1").get();
  if(storage?.tenant_limit!==outputCap||storage?.global_limit!==globalOutputCap)err();
  // Existing dispatched jobs may have retained output. Charge them conservatively, including failed jobs.
  db.prepare("INSERT OR IGNORE INTO cm07_output_holds(job_id,bytes,created) SELECT id,?,created FROM cm07_jobs WHERE worker IS NOT NULL").run(CM07_OUTPUT_RESERVATION_BYTES);
  db.exec("INSERT OR IGNORE INTO cm07_arrival(job_id) SELECT id FROM cm07_jobs WHERE NOT EXISTS (SELECT 1 FROM cm07_arrival a WHERE a.job_id=cm07_jobs.id) ORDER BY rowid");});
 const get=(jobId:string)=>db.prepare("SELECT * FROM cm07_jobs WHERE id=? AND operation<>\'vision-video\'").get(jobId) as Job|undefined;
 const scopedVision=(s:QueueScope,jobId:string)=>{if(!id(s.tenantId)||!id(s.projectId)||!id(jobId))return err();const row=db.prepare("SELECT "+visionColumns+" FROM cm07_jobs WHERE id=? AND tenant=? AND project=? AND operation=\'vision-video\' AND engine=\'vision-cpu\' AND state IN (\'vision-held\',\'cancelled\')").get(jobId,s.tenantId,s.projectId) as VisionHeldJob|undefined;if(!row)return err();return visionView(row);};
 const scoped=(s:QueueScope,jobId:string)=>{if(!id(s.tenantId)||!id(s.projectId)||!id(jobId))return err();const j=get(jobId);if(!j||j.tenant!==s.tenantId||j.project!==s.projectId)return err();return j;};
 const tally=(where:string,...params:string[])=>Number(db.prepare("SELECT count(*) AS n FROM cm07_jobs WHERE "+where).get(...params)?.n??0);
 const usage=(worker?:string):Units=>{const row=db.prepare("SELECT coalesce(sum(cpu),0) AS cpu,coalesce(sum(ramMiB),0) AS ramMiB,coalesce(sum(gpu),0) AS gpu,coalesce(sum(vramMiB),0) AS vramMiB FROM cm07_jobs WHERE state IN "+active+(worker?" AND worker=?":"")).get(...(worker?[worker]:[]));return row ? {cpu:Number(row.cpu),ramMiB:Number(row.ramMiB),gpu:Number(row.gpu),vramMiB:Number(row.vramMiB)} : {...zero};};
 const inputUsage=(tenant:string)=>Number(db.prepare("SELECT coalesce(sum(length(i.bytes)),0) AS bytes FROM cm07_inputs i JOIN cm07_jobs j ON j.id=i.job_id WHERE j.tenant=?").get(tenant)?.bytes??0);
 const outputUsage=(tenant?:string)=>Number(db.prepare("SELECT coalesce(sum(h.bytes),0) AS bytes FROM cm07_output_holds h JOIN cm07_jobs j ON j.id=h.job_id"+(tenant?" WHERE j.tenant=?":"")).get(...(tenant?[tenant]:[]))?.bytes??0);
 const expire=(now:number)=>db.prepare("UPDATE cm07_jobs SET state='quarantined',updated=? WHERE state IN ('leased','running','cancel-requested') AND expires<=?").run(now,now);
 const owned=(jobId:string,worker:string,token:string,now:number)=>{const j=get(jobId);if(!j||j.worker!==worker||!hash(token)||j.fence!==createHash("sha256").update(token).digest("hex")||j.expires===null||j.expires<=now||!["leased","running","cancel-requested"].includes(j.state))return err();return j;};
 return {
  // CS05.11.4: store an approved private vision descriptor in the SAME journal.
  // Held is deliberately not queued or executable. There is no release-to-dispatch API.
  enqueueHeldVision(s:QueueScope,request:VisionRequest,facts:VisionFacts,raw:unknown){return tx(()=>{
   const now=clock(),v=authorizeVisionHold(s,request,facts,raw,now);
   if(!fit(zero,v.units,limits.capacity))return err();
   const old=db.prepare("SELECT operation,engine,digest,id FROM cm07_jobs WHERE tenant=? AND project=? AND idem=?").get(s.tenantId,s.projectId,v.key);
   if(old){if(old.operation!=="vision-video"||old.engine!=="vision-cpu"||old.digest!==v.inputDigest||typeof old.id!=="string")return err();
    const stored=db.prepare("SELECT bytes FROM cm07_inputs WHERE job_id=?").get(old.id)?.bytes;
    if(!(stored instanceof Uint8Array)||!Buffer.from(stored).equals(v.input))return err();return scopedVision(s,old.id);}
   if(tally("1=1")>=limits.maxRecords||tally("state IN "+pending)>=limits.globalJobs||tally("tenant=? AND state IN "+pending,s.tenantId)>=limits.tenantJobs||inputUsage(s.tenantId)+v.input.length>inputCap)return err();
   const jobId=randomUUID(),u=v.units;
   db.prepare("INSERT INTO cm07_jobs(id,tenant,project,idem,operation,engine,digest,priority,cpu,ramMiB,gpu,vramMiB,state,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'vision-held',?,?)").run(jobId,s.tenantId,s.projectId,v.key,"vision-video","vision-cpu",v.inputDigest,0,u.cpu,u.ramMiB,u.gpu,u.vramMiB,now,now);
   db.prepare("INSERT INTO cm07_arrival(job_id) VALUES(?)").run(jobId);
   db.prepare("INSERT INTO cm07_inputs(job_id,bytes) VALUES(?,?)").run(jobId,v.input);
   return scopedVision(s,jobId);
  });},
  readVision(s:QueueScope,jobId:string){return scopedVision(s,jobId);},
  // Host-only: verify persisted canonical descriptor before reservation, even after restart.
  readHeldVisionInput(s:QueueScope,jobId:string){
   const j=scopedVision(s,jobId);if(j.state!=="vision-held")return err();
   const row=db.prepare("SELECT bytes FROM cm07_inputs WHERE job_id=?").get(jobId);
   if(!(row?.bytes instanceof Uint8Array))return err();
   const bytes=Buffer.from(row.bytes);
   if(bytes.length<1||bytes.length>8192||createHash("sha256").update(bytes).digest("hex")!==j.digest||!canonicalVisionInput(JSON.parse(bytes.toString("utf8"))).equals(bytes))return err();
   return bytes;
  },
  listVision(s:QueueScope){if(!id(s.tenantId)||!id(s.projectId))return err();return (db.prepare("SELECT "+visionColumns+" FROM cm07_jobs WHERE tenant=? AND project=? AND operation='vision-video' AND engine='vision-cpu' AND state IN ('vision-held','cancelled') ORDER BY created DESC,id LIMIT 100").all(s.tenantId,s.projectId) as VisionHeldJob[]).map(visionView);},
  cancelVision(s:QueueScope,jobId:string){return tx(()=>{
   const j=scopedVision(s,jobId);
   if(j.state==="vision-held")db.prepare("UPDATE cm07_jobs SET state='cancelled',updated=? WHERE id=? AND state='vision-held'").run(clock(),j.id);
   return scopedVision(s,jobId);
  });},
  enqueue(s:QueueScope,spec:JobSpec,input?:Buffer){return tx(()=>{
   if(input!==undefined&&(!Buffer.isBuffer(input)||input.length<1||input.length>8192||createHash("sha256").update(input).digest("hex")!==spec.inputDigest))return err();
   if(!id(s.tenantId)||!id(s.projectId)||!id(spec.key)||!hash(spec.inputDigest)||!Object.hasOwn(engines,spec.operation)||!engines[spec.operation]?.includes(spec.engine)||![0,1].includes(spec.priority)||!units(spec.units)||spec.units.cpu<1||spec.units.ramMiB<1||spec.units.gpu>1||((spec.engine.endsWith("-gpu")||spec.engine==="nedo-cuda")!==(spec.units.gpu===1))||!fit(zero,spec.units,limits.capacity))return err();
   const old=db.prepare("SELECT * FROM cm07_jobs WHERE tenant=? AND project=? AND idem=?").get(s.tenantId,s.projectId,spec.key) as Job|undefined;
   if(old){if(old.digest!==spec.inputDigest||old.operation!==spec.operation||old.engine!==spec.engine||old.priority!==spec.priority||old.cpu!==spec.units.cpu||old.ramMiB!==spec.units.ramMiB||old.gpu!==spec.units.gpu||old.vramMiB!==spec.units.vramMiB)return err();if(input!==undefined){const stored=db.prepare("SELECT bytes FROM cm07_inputs WHERE job_id=?").get(old.id)?.bytes;if(!(stored instanceof Uint8Array)||!Buffer.from(stored).equals(input))return err();}return publicJob(old);}
   if(tally("1=1")>=limits.maxRecords||tally("state IN "+pending)>=limits.globalJobs||tally("tenant=? AND state IN "+pending,s.tenantId)>=limits.tenantJobs)return err();
   // Include all retained inputs, even completed, failed or quarantined jobs.
   // Admission and insertion share BEGIN IMMEDIATE; exact idempotent replay above adds zero bytes.
   if(input!==undefined&&inputUsage(s.tenantId)+input.length>inputCap)return err();
   const jobId=randomUUID(),now=clock(),u=spec.units;
   db.prepare("INSERT INTO cm07_jobs(id,tenant,project,idem,operation,engine,digest,priority,cpu,ramMiB,gpu,vramMiB,state,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'queued',?,?)").run(jobId,s.tenantId,s.projectId,spec.key,spec.operation,spec.engine,spec.inputDigest,spec.priority,u.cpu,u.ramMiB,u.gpu,u.vramMiB,now,now);
   db.prepare("INSERT INTO cm07_arrival(job_id) VALUES(?)").run(jobId);
   if(input!==undefined)db.prepare("INSERT INTO cm07_inputs(job_id,bytes) VALUES(?,?)").run(jobId,input);
   return publicJob(get(jobId)!);
  });},
  // Trusted authenticated scope only; no cross-tenant storage information.
  inputStorage(s:QueueScope){if(!id(s.tenantId)||!id(s.projectId))return err();const usedBytes=inputUsage(s.tenantId);return {usedBytes,limitBytes:inputCap,remainingBytes:Math.max(0,inputCap-usedBytes)};},
  // Tenant-wide accounting. All retained holds count, including quarantined jobs.
  outputStorage(s:QueueScope){if(!id(s.tenantId)||!id(s.projectId))return err();const usedBytes=outputUsage(s.tenantId);return {usedBytes,limitBytes:outputCap,remainingBytes:Math.max(0,outputCap-usedBytes)};},
  // Explicit host-only reservation at dispatch. The existing journal remains the authority.
  // Legacy queue callers are compatible; production runtime MUST request storage admission.
  readInput(s:QueueScope,jobId:string){const j=scoped(s,jobId),row=db.prepare("SELECT bytes FROM cm07_inputs WHERE job_id=?").get(j.id);if(!(row?.bytes instanceof Uint8Array))return err();const bytes=Buffer.from(row.bytes);if(bytes.length<1||bytes.length>8192||createHash("sha256").update(bytes).digest("hex")!==j.digest)return err();return bytes;},
  read(s:QueueScope,jobId:string){return publicJob(scoped(s,jobId));},
  list(s:QueueScope){if(!id(s.tenantId)||!id(s.projectId))return err();return (db.prepare("SELECT * FROM cm07_jobs WHERE tenant=? AND project=? AND operation<>'vision-video' ORDER BY created DESC,id LIMIT 100").all(s.tenantId,s.projectId) as Job[]).map(publicJob);},
  claim(worker:WorkerOffer,leaseMs=30000,requireOutputQuota=false){return tx(()=>{
   if(!id(worker.id)||!units(worker.capacity)||worker.production!==true||worker.paid!==false||!(worker.privateTenant===null||id(worker.privateTenant))||!n(leaseMs,120000)||leaseMs<1000)return err();
   const now=clock();expire(now);
   const total=usage(),local=usage(worker.id);
   // Least recently served eligible tenant, then interactive priority, then FIFO within tenant.
   const rows=db.prepare("SELECT j.* FROM cm07_jobs j JOIN cm07_arrival a ON a.job_id=j.id LEFT JOIN cm07_fair f ON f.tenant=j.tenant WHERE j.state='queued' AND j.operation<>'vision-video' ORDER BY coalesce(f.turn,0),j.priority DESC,a.seq").all() as Job[];
   for(const j of rows){
    if(!worker.engines.includes(j.engine)||(worker.privateTenant!==null&&worker.privateTenant!==j.tenant)||tally("tenant=? AND state IN "+active,j.tenant)>=limits.tenantActive||!fit(total,j,limits.capacity)||!fit(local,j,worker.capacity)||admit(publicJob(j),worker)!==true)continue;
    if(requireOutputQuota&&(outputUsage(j.tenant)+CM07_OUTPUT_RESERVATION_BYTES>outputCap||outputUsage()+CM07_OUTPUT_RESERVATION_BYTES>globalOutputCap))continue;
    if(requireOutputQuota)db.prepare("INSERT INTO cm07_output_holds VALUES(?,?,?)").run(j.id,CM07_OUTPUT_RESERVATION_BYTES,now);
    const token=randomBytes(32).toString("hex"),fence=createHash("sha256").update(token).digest("hex");
    db.prepare("UPDATE cm07_jobs SET state='leased',worker=?,fence=?,expires=?,updated=? WHERE id=? AND state='queued'").run(worker.id,fence,now+leaseMs,now,j.id);
    db.exec("UPDATE cm07_seq SET turn=turn+1 WHERE id=1");
    db.prepare("INSERT INTO cm07_fair(tenant,turn) VALUES(?,(SELECT turn FROM cm07_seq WHERE id=1)) ON CONFLICT(tenant) DO UPDATE SET turn=excluded.turn").run(j.tenant);
    return {job:publicJob(get(j.id)!),token};
   }return null;
  });},
  start(jobId:string,worker:WorkerOffer,token:string){return tx(()=>{
   const now=clock(),j=owned(jobId,worker.id,token,now);
   if(j.state!=="leased"||!units(worker.capacity)||!fit(zero,usage(worker.id),worker.capacity)||worker.production!==true||worker.paid!==false||!worker.engines.includes(j.engine)||(worker.privateTenant!==null&&worker.privateTenant!==j.tenant)||admit(publicJob(j),worker)!==true)return err();
   db.prepare("UPDATE cm07_jobs SET state='running',updated=? WHERE id=?").run(now,jobId);return publicJob(get(jobId)!);
  });},
  heartbeat(jobId:string,worker:string,token:string,progress:number,leaseMs=30000){return tx(()=>{
   const now=clock(),j=owned(jobId,worker,token,now);
   if(!["running","cancel-requested"].includes(j.state)||!n(progress,99)||progress<j.progress||!n(leaseMs,120000)||leaseMs<1000)return err();
   db.prepare("UPDATE cm07_jobs SET progress=?,expires=?,updated=? WHERE id=?").run(progress,now+leaseMs,now,jobId);return publicJob(get(jobId)!);
  });},
  cancel(s:QueueScope,jobId:string){return tx(()=>{
   const j=scoped(s,jobId),now=clock();expire(now);const current=get(j.id)!;
   if(current.state==="queued")db.prepare("UPDATE cm07_jobs SET state='cancelled',updated=? WHERE id=?").run(now,j.id);
   else if(["leased","running"].includes(current.state))db.prepare("UPDATE cm07_jobs SET state='cancel-requested',updated=? WHERE id=?").run(now,j.id);
   return publicJob(get(j.id)!);
  });},
  // Trusted worker acknowledgement only after process stop; success requires verified scoped artifact digest.
  finish(jobId:string,worker:string,token:string,state:"succeeded"|"failed"|"cancelled",artifact:string|null,stopped:boolean){return tx(()=>{
   const now=clock(),j=owned(jobId,worker,token,now);
   if(stopped!==true||!["succeeded","failed","cancelled"].includes(state)||(state==="succeeded"?(j.state!=="running"||!hash(artifact)):artifact!==null)||(j.state==="cancel-requested"&&state!=="cancelled")||(j.state==="leased"&&state==="succeeded"))return err();
   db.prepare("UPDATE cm07_jobs SET state=?,artifact=?,progress=?,fence=NULL,expires=NULL,updated=? WHERE id=?").run(state,artifact,state==="succeeded"?100:j.progress,now,jobId);return publicJob(get(jobId)!);
  });},
  // Trusted dispatcher: hold resources on ambiguous launch/stop, including expired claims.
  quarantine(jobId:string,worker:string,token:string){return tx(()=>{
   const j=get(jobId);if(!j||j.worker!==worker||!hash(token)||j.fence!==createHash("sha256").update(token).digest("hex")||!["leased","running","cancel-requested","quarantined"].includes(j.state))return err();
   db.prepare("UPDATE cm07_jobs SET state='quarantined',updated=? WHERE id=?").run(clock(),jobId);
   return publicJob(get(jobId)!);
  });},
  recover(){return tx(()=>{expire(clock());return tally("state='quarantined'");});},
  // Operator-only after independent proof of stop; never replay an uncertain job automatically.
  reconcileStopped(jobId:string,worker:string,confirmedStopped:boolean){return tx(()=>{
   const j=get(jobId);if(confirmedStopped!==true||!j||j.worker!==worker||j.state!=="quarantined")return err();
   db.prepare("UPDATE cm07_jobs SET state='failed',fence=NULL,expires=NULL,updated=? WHERE id=?").run(clock(),jobId);return publicJob(get(jobId)!);
  });},
  // Host-only recovery: derive proof from the same durable central journal,
  // never from a caller boolean, a clock expiry or a worker-provided assertion.
  reconcileJournaled(jobId:string,worker:string){return tx(()=>{
   if(!id(jobId)||!id(worker))return err();
   const j=get(jobId);if(!j||j.worker!==worker||j.state!=="quarantined")return err();
   const proof=db.prepare("SELECT phase,leaseId FROM cm07_central_leases WHERE jobId=? AND workerId=?").get(jobId,worker);
   if(!proof||!(proof.phase==="released"&&id(proof.leaseId)||proof.phase==="denied"&&proof.leaseId===null))return err();
   db.prepare("UPDATE cm07_jobs SET state='failed',artifact=NULL,fence=NULL,expires=NULL,updated=? WHERE id=? AND state='quarantined'").run(clock(),jobId);
   return publicJob(get(jobId)!);
  });},
  recoveryCandidates(){return tx(()=>{
   expire(clock());
   return db.prepare("SELECT j.id AS jobId,j.worker AS workerId,l.leaseId,l.expiresAt,l.phase FROM cm07_jobs j JOIN cm07_central_leases l ON l.jobId=j.id AND l.workerId=j.worker WHERE j.state='quarantined' AND l.phase IN ('denied','released','release-pending') ORDER BY j.updated,j.id LIMIT 100").all() as {jobId:string;workerId:string;leaseId:string|null;expiresAt:number|null;phase:"denied"|"released"|"release-pending"}[];
  });},
  // Host/operator only: one consistent aggregate query, no tenant, job, worker or fence identifiers.
  // Expired claims still consume capacity until independent stop confirmation.
  resourceSnapshot(){
   const observedAt=clock();
   const row=db.prepare(`SELECT
    count(CASE WHEN state='queued' THEN 1 END) AS queued,
    count(CASE WHEN state='queued' AND priority=1 THEN 1 END) AS priorityQueued,
    count(CASE WHEN state IN ${active} THEN 1 END) AS reservedJobs,
    count(CASE WHEN state='quarantined' THEN 1 END) AS quarantined,
    count(CASE WHEN state IN ('leased','running','cancel-requested') AND expires<=? THEN 1 END) AS expiredUnreconciled,
    coalesce(sum(CASE WHEN state IN ${active} THEN cpu ELSE 0 END),0) AS cpu,
    coalesce(sum(CASE WHEN state IN ${active} THEN ramMiB ELSE 0 END),0) AS ramMiB,
    coalesce(sum(CASE WHEN state IN ${active} THEN gpu ELSE 0 END),0) AS gpu,
    coalesce(sum(CASE WHEN state IN ${active} THEN vramMiB ELSE 0 END),0) AS vramMiB
    FROM cm07_jobs`).get(observedAt)!;
   const reserved={cpu:Number(row.cpu),ramMiB:Number(row.ramMiB),gpu:Number(row.gpu),vramMiB:Number(row.vramMiB)};
   const capacity={...limits.capacity};
   const remaining={cpu:Math.max(0,capacity.cpu-reserved.cpu),ramMiB:Math.max(0,capacity.ramMiB-reserved.ramMiB),gpu:Math.max(0,capacity.gpu-reserved.gpu),vramMiB:Math.max(0,capacity.vramMiB-reserved.vramMiB)};
   return {observedAt,queued:Number(row.queued),priorityQueued:Number(row.priorityQueued),reservedJobs:Number(row.reservedJobs),quarantined:Number(row.quarantined),expiredUnreconciled:Number(row.expiredUnreconciled),capacity,reserved,remaining,executionAuthorized:false as const};
  },
  // Deliberately no deletion/reclamation API until operator verifies all output replicas and stop.
  // Holds are durable across terminal states and restarts, so no uncertain output frees quota.
  usage(){return usage();}
 };
}
