import {createConnection} from "node:net";
import type {DispatcherPorts} from "./creative-compute-dispatch.js";
import type {CentralLease} from "./creative-compute-lease-journal.js";
type Config={socketPath:string;token:string};
const id=(v:unknown):v is string=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const refused=()=>Error("central-reservation-unavailable");
export function readCentralLeaseConfig(env:Record<string,string|undefined>):Config|null{
 const socketPath=env.CM07_CENTRAL_SOCKET,token=env.CM07_CENTRAL_TOKEN;
 if(!socketPath&&!token)return null;
 if(!socketPath||!token||!/^\/[A-Za-z0-9_/-]+\.sock$/.test(socketPath)||socketPath.length>100||!/^[!-~]{32,128}$/.test(token))throw refused();
 return {socketPath,token};
}
function request(config:Config,body:Record<string,unknown>,parent:AbortSignal):Promise<unknown>{
 const signal=AbortSignal.any([parent,AbortSignal.timeout(2500)]);
 signal.throwIfAborted();
 const payload=JSON.stringify({...body,token:config.token})+"\n";
 if(Buffer.byteLength(payload)>4096)throw refused();
 return new Promise((resolve,reject)=>{
  const conn=createConnection({path:config.socketPath});
  let done=false,size=0;const chunks:Buffer[]=[];
  const finish=(error?:Error,value?:unknown)=>{if(done)return;done=true;signal.removeEventListener("abort",abort);conn.destroy();if(error)reject(error);else resolve(value);};
  const abort=()=>finish(refused());
  signal.addEventListener("abort",abort,{once:true});if(signal.aborted){abort();return;}
  conn.on("error",()=>finish(refused()));
  conn.on("connect",()=>{if(signal.aborted){abort();return;}conn.write(payload);});
  conn.on("data",chunk=>{if(!Buffer.isBuffer(chunk)){finish(refused());return;}size+=chunk.length;if(size>4096){finish(refused());return;}chunks.push(chunk);});
  conn.on("end",()=>{try{const raw=Buffer.concat(chunks).toString("utf8");if(!raw.endsWith("\n")||raw.trim().includes("\n"))throw refused();const result:unknown=JSON.parse(raw);if(!object(result)||result.ok!==true||!Object.hasOwn(result,"value"))throw refused();finish(undefined,result.value);}catch{finish(refused());}});
  conn.on("close",()=>{if(!done)finish(refused());});
 });
}
function lease(v:unknown,jobId:string,workerId:string,now:number):CentralLease|null{
 if(v===null)return null;
 if(!object(v)||Object.keys(v).sort().join(",")!=="expiresAt,id,jobId,workerId"||!id(v.id)||v.jobId!==jobId||v.workerId!==workerId||typeof v.expiresAt!=="number"||!Number.isSafeInteger(v.expiresAt)||v.expiresAt<=now+1000||v.expiresAt>now+120000)throw refused();
 return {id:v.id,jobId,workerId,expiresAt:v.expiresAt};
}
/** Authenticated private Unix service, no public API; release has no stop override. */
export function createCentralReservationPorts(config:Config,clock:()=>number=Date.now):Pick<DispatcherPorts,"acquire"|"renew"|"release">{
 const c=readCentralLeaseConfig({CM07_CENTRAL_SOCKET:config.socketPath,CM07_CENTRAL_TOKEN:config.token});
 if(!c)throw refused();
 return {
  async acquire(job,worker,signal){
   if(!id(job.id)||worker.id!=="contabo-linux"||job.worker!==worker.id||worker.privateTenant!==null||worker.production!==true||worker.paid!==false||job.cpu!==1||job.ramMiB!==2048||job.gpu!==0||job.vramMiB!==0||!["blender-cpu","godot-linux"].includes(job.engine))throw refused();
   return lease(await request(c,{op:"acquire",jobId:job.id,workerId:worker.id,cpu:job.cpu,ramMiB:job.ramMiB},signal),job.id,worker.id,clock());
  },
  async renew(l,signal){
   if(!id(l.id)||!id(l.jobId)||l.workerId!=="contabo-linux")throw refused();
   const renewed=lease(await request(c,{op:"renew",jobId:l.jobId,workerId:l.workerId,leaseId:l.id},signal),l.jobId,l.workerId,clock());
   if(renewed&&renewed.id!==l.id)throw refused();return renewed;
  },
  async release(l,signal){
   if(!id(l.id)||!id(l.jobId)||l.workerId!=="contabo-linux")throw refused();
   if(await request(c,{op:"release",jobId:l.jobId,workerId:l.workerId,leaseId:l.id},signal)!==true)throw refused();
  }
 };
}

/** Qualification only: an accounting candidate has no launch, renew or release port.
 * Callers must resolve scope and grant from the authenticated native queue/registry.
 * On ambiguous failure retain the job identity; no automatic retry or fallback launch. */
export type HeldVisionReservationRequest={version:1;engine:"vision-cpu";jobId:string;workerId:string;tenantId:string;projectId:string;grantId:string;generation:string;inputDigest:string};
const visionHash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export function createHeldVisionReservationPort(config:Config,clock:()=>number=Date.now){
 const c=readCentralLeaseConfig({CM07_CENTRAL_SOCKET:config.socketPath,CM07_CENTRAL_TOKEN:config.token});
 if(!c)throw refused();
 return async(raw:HeldVisionReservationRequest,signal:AbortSignal)=>{
  if(!object(raw)||Object.keys(raw).sort().join(",")!=="engine,generation,grantId,inputDigest,jobId,projectId,tenantId,version,workerId"||raw.version!==1||raw.engine!=="vision-cpu"||
     ![raw.jobId,raw.workerId,raw.tenantId,raw.projectId,raw.grantId].every(id)||raw.workerId==="contabo-linux"||!visionHash(raw.generation)||!visionHash(raw.inputDigest))throw refused();
  const v=await request(c,{op:"reserve-vision-held",request:raw},signal);
  const accounting=lease(v,raw.jobId,raw.workerId,clock());
  return accounting?{status:"held" as const,lease:accounting,executionAuthorized:false as const}:{status:"denied" as const,executionAuthorized:false as const};
 };
}


/** Fixed operator-approved remote route. Old generation release remains fenced.
 * No capacity or stop assertions on the wire. Disabled unless explicitly composed. */
export function createRemoteReservationPorts(config:Config,workerId:string,generation:string,clock:()=>number=Date.now):Pick<DispatcherPorts,"acquire"|"renew"|"release">{
 const c=readCentralLeaseConfig({CM07_CENTRAL_SOCKET:config.socketPath,CM07_CENTRAL_TOKEN:config.token});
 if(!c||!id(workerId)||workerId==="contabo-linux"||!visionHash(generation))throw refused();
 const exact=(l:CentralLease)=>{if(!id(l.id)||!id(l.jobId)||l.workerId!==workerId)throw refused();};
 return {
  async acquire(job,worker,signal){
   if(!id(job.id)||job.worker!==workerId||worker.id!==workerId||worker.production!==true||worker.paid!==false||
      (worker.privateTenant!==null&&worker.privateTenant!==job.tenant)||job.cpu!==1||job.ramMiB!==2048||job.gpu!==0||job.vramMiB!==0||
      !["blender-cpu","godot-linux"].includes(job.engine))throw refused();
   return lease(await request(c,{op:"acquire-remote",jobId:job.id,workerId,generation},signal),job.id,workerId,clock());
  },
  async renew(l,signal){
   exact(l);
   const v=lease(await request(c,{op:"renew-remote",jobId:l.jobId,workerId,generation,leaseId:l.id},signal),l.jobId,workerId,clock());
   if(v&&v.id!==l.id)throw refused();return v;
  },
  async release(l,signal){
   exact(l);
   if(await request(c,{op:"release-remote",jobId:l.jobId,workerId,generation,leaseId:l.id},signal)!==true)throw refused();
  }
 };
}
