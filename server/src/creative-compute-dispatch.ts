import {createHash} from "node:crypto";
import type {CentralLeaseJournal,CentralLease} from "./creative-compute-lease-journal.js";
import {createCreativeQueue,type WorkerOffer} from "./creative-compute-queue.js";
type Queue=ReturnType<typeof createCreativeQueue>;
type Claim=NonNullable<ReturnType<Queue["claim"]>>;
type Job=Claim["job"];
type Lease=CentralLease;
type RunResult={exitCode:number};
export type DispatcherPorts={
 // All ports are trusted host-only; no user/model-provided transport or credentials.
 // acquire is globally atomic across services; null definitively means no reservation.
 acquire:(job:Readonly<Job>,worker:Readonly<WorkerOffer>,signal:AbortSignal)=>Promise<Lease|null>;
 // renew includes real Guardian/Power checks; false requires stop. Same immutable lease identity.
 renew:(lease:Lease,signal:AbortSignal)=>Promise<Lease|null>;
 // Must be idempotent and refuse wrong job/worker/fence. Release only after independently confirmed stop.
 release:(lease:Lease,signal:AbortSignal)=>Promise<void>;
 readInput:(job:Readonly<Job>,signal:AbortSignal)=>Promise<Uint8Array>;
 // Fixed image, fixed mount schema, cgroups, no network. Deterministic identity per claim.
 // Must reject revoked/expired lease at launch and self-stop on lost lease. No background launches after stop.
 run:(job:Readonly<Job>,worker:Readonly<WorkerOffer>,lease:Lease,input:Uint8Array,signal:AbortSignal)=>Promise<RunResult>;
 stopAndConfirm:(job:Readonly<Job>,worker:Readonly<WorkerOffer>,signal:AbortSignal)=>Promise<boolean>;
 // Independent verifier + private tenant-scoped staging; returns digest, not a public URL.
 verifyAndStage:(job:Readonly<Job>,signal:AbortSignal)=>Promise<string>;
};
const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
const validIdentity=(l:Lease|null,job:Job,worker:WorkerOffer)=>!!l&&typeof l.id==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(l.id)&&l.jobId===job.id&&l.workerId===worker.id;
const valid=(l:Lease|null,job:Job,worker:WorkerOffer,now:number)=>validIdentity(l,job,worker)&&Number.isSafeInteger(l!.expiresAt)&&l!.expiresAt>now+1000&&l!.expiresAt<=now+120000;
const bounded=async<T>(fn:(s:AbortSignal)=>Promise<T>,parent:AbortSignal,ms:number):Promise<T>=>{
 const signal=AbortSignal.any([parent,AbortSignal.timeout(ms)]);
 signal.throwIfAborted();let listener=()=>{};
 try{return await Promise.race([Promise.resolve().then(()=>{signal.throwIfAborted();return fn(signal);}),new Promise<never>((_,reject)=>{listener=()=>reject(Error("dispatch-deadline"));signal.addEventListener("abort",listener,{once:true});if(signal.aborted)listener();})]);}finally{signal.removeEventListener("abort",listener);}
};
export function createCreativeDispatcher(queue:Queue,ports:DispatcherPorts,options:{enabled?:boolean;clock?:()=>number;tickMs?:number;requireOutputQuota?:boolean;sessionGeneration?:string;journal?:CentralLeaseJournal;authorizeExecution?:(job:Readonly<Job>)=>boolean}={}){
 const clock=options.clock??Date.now;
 const tick=options.tickMs??5000;
 if(!Number.isSafeInteger(tick)||tick<10||tick>5000)throw Error("invalid dispatch tick");
 return {async runOne(worker:WorkerOffer,external:AbortSignal=new AbortController().signal){
  if(options.enabled!==true||!options.journal||external.aborted)return {state:"disabled" as const};
  const journal=options.journal;
  const claim=queue.claim(worker,30000,options.requireOutputQuota===true);if(!claim)return {state:"idle" as const};
  const {job,token}=claim,scope={tenantId:job.tenant,projectId:job.project};
  let lease:Lease|null=null,acquireUncertain=true,launchAttempted=false,stopped=false,releaseAttempted=false;
  const controller=new AbortController(),deadline=AbortSignal.timeout(180000);
  const completion=AbortSignal.any([external,deadline]),signal=AbortSignal.any([completion,controller.signal]);
  let result:RunResult|undefined;
  const current=()=>queue.read(scope,job.id);
  // Re-read current authenticated execution grant at every admission boundary.
  // Host runtime always supplies the callback; standalone queue tests may omit it.
  const authorized=()=>{try{return !options.authorizeExecution||options.authorizeExecution(current())===true;}catch{return false;}};
  const quarantine=()=>{try{queue.quarantine(job.id,worker.id,token);}catch{/* persistent expiry remains fail-closed */}return {state:"quarantined" as const,jobId:job.id};};
  const finish=async(state:"succeeded"|"failed"|"cancelled",artifact:string|null)=>{
   // Central release must be acknowledged durably BEFORE local capacity is returned.
   if(lease){
    if(releaseAttempted||!validIdentity(lease,job,worker)||launchAttempted&&!stopped)return quarantine();
    releaseAttempted=true;
    journal.beginRelease(job.id,worker.id,lease.id);
    try{await bounded(s=>ports.release(lease!,s),new AbortController().signal,3000);}catch{return quarantine();}
    journal.released(job.id,worker.id,lease.id);
   }
   if(current().state==="cancel-requested"){state="cancelled";artifact=null;}
   else if(state==="succeeded"&&(completion.aborted||!authorized())){state="failed";artifact=null;}
   const j=queue.finish(job.id,worker.id,token,state,artifact,true);return {state:j.state,jobId:j.id};
  };
  const refreshLease=async(parent:AbortSignal)=>{
   parent.throwIfAborted();
   if(!authorized())throw Error("execution revoked");
   const previous=lease;
   if(!previous||!valid(previous,job,worker,clock()))throw Error("lease expired");
   const renewed=await bounded(s=>ports.renew(previous,s),parent,3000);
   parent.throwIfAborted();
   if(!renewed||renewed.id!==previous.id||!valid(renewed,job,worker,clock()))throw Error("lease revoked");
   journal.renewed(renewed);lease=renewed;
   if(!authorized())throw Error("execution revoked");
  };
  try{
   journal.intent(job.id,worker.id,options.sessionGeneration??null);
   lease=authorized()?await bounded(s=>ports.acquire(job,worker,s),signal,3000):null;
   if(lease===null){journal.denied(job.id,worker.id);acquireUncertain=false;return await finish(current().state==="cancel-requested"?"cancelled":"failed",null);}
   if(!valid(lease,job,worker,clock()))return quarantine();
   journal.held(lease);acquireUncertain=false;
   const input=await bounded(s=>ports.readInput(job,s),signal,3000);
   if(!(input instanceof Uint8Array)||input.byteLength<1||input.byteLength>8192||createHash("sha256").update(input).digest("hex")!==job.digest)throw Error("input mismatch");
   // Only the three fixed Linux worker operations are wired in this candidate.
   if(!((job.engine==="blender-cpu"&&["blender-render","blender-cloth"].includes(job.operation))||(job.engine==="godot-linux"&&job.operation==="godot-export")))throw Error("unsupported dispatch");
   const p=JSON.parse(Buffer.from(input).toString("utf8"));
   if(p?.operation!==job.operation)throw Error("operation mismatch");
   await refreshLease(signal);
   signal.throwIfAborted();queue.start(job.id,worker,token);
   if(!valid(lease,job,worker,clock()))throw Error("lease expired");
   if(!authorized())throw Error("execution revoked");
   journal.launchIntent(job.id,worker.id,lease.id);
   launchAttempted=true;
   // Attach handlers immediately. A timed-out run is never treated as proof of stop.
   const run=Promise.resolve().then(()=>{if(!authorized())throw Error("execution revoked");return ports.run(job,worker,lease!,input,signal);}).then(value=>({kind:"done" as const,value}),()=>({kind:"error" as const}));
   while(true){
    const event=await bounded(async s=>{
     let timer:ReturnType<typeof setTimeout>|undefined;
     try{return await Promise.race([run,new Promise<{kind:"tick"}>(resolve=>{timer=setTimeout(()=>resolve({kind:"tick"}),tick);})]);}finally{if(timer)clearTimeout(timer);}
    },signal,tick+1000);
    if(event.kind==="done"){result=event.value;break;}
    if(event.kind==="error")throw Error("worker failed");
    if(current().state==="cancel-requested")throw Error("cancelled");
    await refreshLease(signal);
    const j=queue.heartbeat(job.id,worker.id,token,current().progress);
    if(j.state==="cancel-requested")throw Error("cancelled");
   }
   controller.abort();
   // Cleanup has an independent deadline even if the request was cancelled.
   stopped=await bounded(s=>ports.stopAndConfirm(job,worker,s),new AbortController().signal,10000);
   if(stopped!==true)return quarantine();
   journal.stopped(job.id,worker.id,lease.id);
   if(current().state==="cancel-requested")return await finish("cancelled",null);
   if(result.exitCode!==0||external.aborted)return await finish("failed",null);
   await refreshLease(completion);
   const artifact=await bounded(s=>ports.verifyAndStage(job,s),completion,10000);
   if(!hash(artifact))throw Error("artifact invalid");
   if(current().state==="cancel-requested")return await finish("cancelled",null);
   await refreshLease(completion);
   completion.throwIfAborted();
   if(current().state==="cancel-requested")return await finish("cancelled",null);
   return await finish("succeeded",artifact);
  }catch{
   controller.abort();
   if(acquireUncertain)return quarantine();
   if(launchAttempted&&!stopped){try{stopped=await bounded(s=>ports.stopAndConfirm(job,worker,s),new AbortController().signal,10000);}catch{return quarantine();}}
   if(launchAttempted&&stopped!==true)return quarantine();
   if(launchAttempted&&stopped&&lease){try{journal.stopped(job.id,worker.id,lease.id);}catch{return quarantine();}}
   if(releaseAttempted)return quarantine();
   try{return await finish(current().state==="cancel-requested"?"cancelled":"failed",null);}catch{return quarantine();}
  }finally{
   controller.abort();
   // No implicit release on exception: the durable journal is the reconciliation source.
  }
 }};
}
