import {createCreativeDispatcher,type DispatcherPorts} from "./creative-compute-dispatch.js";
import {readDistributedResourceStatus,type IntegrationPorts} from "./creative-compute-integration.js";
import {createCentralReservationPorts,createRemoteReservationPorts,createHeldVisionReservationPort} from "./creative-compute-central-reservation.js";
import {createNativeBrokerPorts} from "./creative-compute-native-client.js";
import {createConversationComputeService,type ConversationComputePorts} from "./creative-compute-live.js";
import {computeConversationScope,type DeliveryScope} from "./creative-compute-scope.js";
import {deliverComputeBundle,deliverComputeModel} from "./creative-compute-delivery.js";
import type {createCreativeQueue,WorkerOffer,QueueScope} from "./creative-compute-queue.js";
import type {CentralLeaseJournal} from "./creative-compute-lease-journal.js";
import type {CreativeWorkerRegistry,VisionCpuObservation} from "./creative-compute-worker-registry.js";
import {selectCreativeCompute,type VisionRequest,type VisionFacts} from "./creative-compute-policy.js";
type Queue=ReturnType<typeof createCreativeQueue>;
type Job=ReturnType<Queue["read"]>;
type Config={socketPath:string;token:string};
type Options={enabled?:boolean;central:Config;broker:Config;journal:CentralLeaseJournal;conversation:ConversationComputePorts;
 // Resolve exact current private conversation and grant from durable authenticated records.
 resolveDelivery:(jobId:string)=>{scope:DeliveryScope;mode:"model"|"bundle"}|null;authorizeDelivery:(scope:DeliveryScope,jobId:string)=>boolean;
 // Must recheck actual grant/ownership/revocation before launch; not model-provided.
 authorizeExecution:(job:Job)=>boolean;
 // Mandatory for dispatch and new submissions; recovery and private delivery may
 // still operate while the worker is disconnected.
 registry?:{store:CreativeWorkerRegistry;qualified:(id:string)=>boolean};
 // Operator-pinned route, never supplied by a conversation or heartbeat. No automatic enrollment.
 remote?:readonly {id:string;generation:string;broker:Config}[];
 // Explicit trusted host providers; not model, browser or worker declarations.
 visionAdmission?:{facts:(scope:QueueScope,jobId:string)=>Omit<VisionFacts,"workers">|null;measure:(worker:string,generation:string)=>VisionCpuObservation|null};
};
const worker:WorkerOffer={id:"contabo-linux",engines:["blender-cpu","godot-linux"],capacity:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0},privateTenant:null,production:true,paid:false};
/** Explicit host assembly. No scheduler, public route or production activation here. */
export function createCreativeRuntime(queue:Queue,o:Options){
 if(o.central.socketPath===o.broker.socketPath||o.central.token===o.broker.token)throw Error("separate service credentials required");
 const central=createCentralReservationPorts(o.central),broker=createNativeBrokerPorts(o.broker);
 const enabled=o.enabled===true;
 const heldVisionPort=createHeldVisionReservationPort(o.central);
 const routes=new Map<string,{generation:string|null;broker:ReturnType<typeof createNativeBrokerPorts>;central:Pick<DispatcherPorts,"acquire"|"renew"|"release">}>();
 routes.set(worker.id,{generation:null,broker,central});
 if((o.remote?.length??0)>16)throw Error("too many remote routes");
 const paths=new Set([o.central.socketPath,o.broker.socketPath]),tokens=new Set([o.central.token,o.broker.token]);
 for(const r of o.remote??[]){
  if(routes.has(r.id)||paths.has(r.broker.socketPath)||tokens.has(r.broker.token)||!/^[a-f0-9]{64}$/.test(r.generation))throw Error("invalid remote route");
  paths.add(r.broker.socketPath);tokens.add(r.broker.token);
  routes.set(r.id,{generation:r.generation,broker:createNativeBrokerPorts({...r.broker,workerId:r.id}),central:createRemoteReservationPorts(o.central,r.id,r.generation)});
 }
 const currentWorker=(id:string):WorkerOffer|null=>{
  const gate=o.registry,route=routes.get(id);
  if(!gate||!route)return null;
  try{
   const offer=gate.store.eligible(id,gate.qualified);
   if(!offer||(id===worker.id&&offer.privateTenant!==null)||offer.capacity.cpu<1||offer.capacity.ramMiB<2048||
      offer.capacity.gpu!==0||offer.capacity.vramMiB!==0||!worker.engines.every(e=>offer.engines.includes(e))||
      (route.generation!==null&&gate.store.generation(id)!==route.generation))return null;
   // Use fixed physically qualified profile; registry capacity is an upper bound.
   return {...worker,id,privateTenant:offer.privateTenant};
  }catch{return null;}
 };
 const conversation=createConversationComputeService(queue,{
  ...o.conversation,ready:()=>[...routes.keys()].some(id=>currentWorker(id)!==null)&&o.conversation.ready()===true
 },{enabled});
 function portsFor(id:string):DispatcherPorts{
  const route=routes.get(id);
  if(!route)throw Error("unconfigured worker");
  return {...route.central,...route.broker,
   acquire:async(j,w,s)=>{if(o.authorizeExecution(j)!==true)return null;return route.central.acquire(j,w,s);},
   readInput:async(j,s)=>{s.throwIfAborted();if(o.authorizeExecution(j)!==true)throw Error("execution revoked");return queue.readInput({tenantId:j.tenant,projectId:j.project},j.id);},
   run:async(j,w,l,input,s)=>{if(o.authorizeExecution(j)!==true)throw Error("execution revoked");return route.broker.run(j,w,l,input,s);}};
 }

 async function deliver(scope:DeliveryScope,id:string,mode:"model"|"bundle",signal:AbortSignal){
  if(!enabled||o.authorizeDelivery(scope,id)!==true)throw Error("delivery refused");
  const j=queue.read(computeConversationScope(scope),id);
  if(j.state!=="succeeded"||!j.artifact)throw Error("output not verified");
  const route=j.worker?routes.get(j.worker):undefined;
  if(!route)throw Error("original worker route unavailable");
  const stage=await route.broker.readBundle(j,signal);
  if(mode==="bundle")return deliverComputeBundle(queue,scope,id,stage,o.authorizeDelivery,signal);
  const glb=stage.files.find(f=>f.path==="model.glb"),png=stage.files.find(f=>f.path==="preview.png");
  if(!glb||!png)throw Error("model attachments unavailable");
  return deliverComputeModel(queue,scope,id,{manifest:stage.manifest,glb:glb.bytes,png:png.bytes},o.authorizeDelivery,signal);
 }
 // Explicit host recovery pass. Never reacquire, replay, publish or infer stop
 // from expiry. The central release protocol is idempotent and refuses launch.
 async function recoverInterrupted(signal:AbortSignal){
  if(!enabled||signal.aborted)return {state:"disabled" as const,reconciled:0,unresolved:0};
  let reconciled=0,unresolved=0;
  for(const entry of queue.recoveryCandidates()){
   if(signal.aborted)break;
   try{
    if(entry.phase==="release-pending"){
     if(!entry.leaseId||entry.expiresAt===null)throw Error("missing durable lease identity");
     const gen=o.journal.recoveryGeneration(entry.jobId,entry.workerId,entry.leaseId);
     // Historical generation is durable, not derived from the newly connected worker.
     // The central authority still refuses any launched hold without independent stop.
     const release=entry.workerId===worker.id?central.release:
      gen?createRemoteReservationPorts(o.central,entry.workerId,gen).release:null;
     if(!release)throw Error("historical reservation generation unavailable");
     await release({id:entry.leaseId,jobId:entry.jobId,workerId:entry.workerId,expiresAt:entry.expiresAt},signal);
     signal.throwIfAborted();
     o.journal.released(entry.jobId,entry.workerId,entry.leaseId);
    }
    queue.reconcileJournaled(entry.jobId,entry.workerId);
    reconciled++;
   }catch{unresolved++;}
  }
  return {state:"checked" as const,reconciled,unresolved};
 }
 return {conversation,deliver,recoverInterrupted,
  /** Explicit host-only accounting reservation. Never a dispatch path or automatic retry.
   * Same durable journal as normal work; an ambiguous request stays unresolved. */
  async reserveHeldVision(scope:QueueScope,jobId:string,signal:AbortSignal){
   const gate=o.registry,providers=o.visionAdmission;
   if(!enabled||!gate||!providers||signal.aborted)return {state:"disabled" as const,executionAuthorized:false as const};
   const job=queue.readVision(scope,jobId);
   if(job.state!=="vision-held")return {state:"denied" as const,executionAuthorized:false as const};
   queue.readHeldVisionInput(scope,jobId);
   const request:VisionRequest={operation:"vision-video",tenantId:job.tenant,projectId:job.project,inputDigest:job.digest,grantId:job.idem,allowPrivateWorker:true,allowBrowser:false};
   const generations=new Map<string,string>();
   const workers=gate.store.visionCandidates(request,(id,generation)=>{
    const route=routes.get(id);
    if(!route||route.generation!==generation||gate.qualified(id)!==true)return null;
    const measured=providers.measure(id,generation);
    if(measured)generations.set(id,generation);
    return measured;
   });
   const current=()=>{try{return queue.readVision(scope,jobId).state==="vision-held"&&!!queue.readHeldVisionInput(scope,jobId);}catch{return false;}};
   const decision=()=>{
    if(!current())return null;
    const facts=providers.facts(scope,jobId);
    if(!facts)return null;
    return selectCreativeCompute(request,{...facts,workers:workers.filter(w=>generations.get(w.id)===gate.store.generation(w.id)&&gate.qualified(w.id)===true)});
   };
   const candidate=decision();
   if(!candidate||candidate.status!=="candidate"||candidate.engine!=="vision-cpu"||!candidate.workerId)return {state:"denied" as const,executionAuthorized:false as const};
   const workerId=candidate.workerId,generation=generations.get(workerId);
   if(!generation||!current()||gate.store.generation(workerId)!==generation||signal.aborted)return {state:"denied" as const,executionAuthorized:false as const};
   // Persist before touching the socket. Duplicate intent is a refusal, not replay.
   o.journal.intent(jobId,workerId,generation);
   try{
    const response=await heldVisionPort({version:1,engine:"vision-cpu",jobId,workerId,tenantId:job.tenant,projectId:job.project,grantId:job.idem,generation,inputDigest:job.digest},signal);
    if(response.status==="denied"){
     o.journal.denied(jobId,workerId);
     return {state:"denied" as const,executionAuthorized:false as const};
    }
    o.journal.held(response.lease);
    const after=decision();
    if(signal.aborted||!after||after.status!=="candidate"||after.workerId!==workerId||gate.store.generation(workerId)!==generation)return {state:"reconciliation-required" as const,executionAuthorized:false as const};
    return {state:"held" as const,executionAuthorized:false as const};
   }catch{return {state:"reconciliation-required" as const,executionAuthorized:false as const};}
  },
  // Host-only, read-only view over the exact queue and registry used by this runtime.
  // Central/Power observations still come from authenticated host ports; no public route.
  readSupervisorStatus(ports:Pick<IntegrationPorts,"central"|"power">,signal:AbortSignal){
   return readDistributedResourceStatus(queue,ports,{signal,registry:o.registry?.store});
  },
  async runOne(signal:AbortSignal){
   if(!enabled||signal.aborted)return {state:"disabled" as const,delivered:false};
   // Safe recovery precedes admission, even while no worker is connected.
   await recoverInterrupted(signal);
   if(signal.aborted)return {state:"disabled" as const,delivered:false};
   const gate=o.registry;
   // Prefer existing local worker; only try another for an unclaimed queue.
   // Never retry a failed, cancelled or uncertain execution on another host.
   let selected=false;
   for(const id of routes.keys()){
    const offer=currentWorker(id),generation=gate?.store.generation(id);
    if(!offer||!generation||!gate)continue;
    selected=true;
    const live=()=>!!currentWorker(id)&&gate.store.generation(id)===generation;
    const dispatcher=createCreativeDispatcher(queue,portsFor(id),{enabled,journal:o.journal,requireOutputQuota:true,sessionGeneration:id===worker.id?undefined:generation,authorizeExecution:j=>live()&&o.authorizeExecution(j)});
    const result=await dispatcher.runOne(offer,signal);
    if(result.state==="idle")continue;
   // Deliberately separate completion and delivery; a failed delivery can be retried from stopped artifact.
   if(result.state!=="succeeded"||!("jobId" in result)||!result.jobId)return {...result,delivered:false};
   // A trusted durable lookup is mandatory. Delivery reads the exact scoped successful job again.
   try{
    const target=o.resolveDelivery(result.jobId);
    if(!target||!["model","bundle"].includes(target.mode)||o.authorizeDelivery(target.scope,result.jobId)!==true)return {...result,delivered:false};
    const receipt=await deliver(target.scope,result.jobId,target.mode,signal);
    return {...result,delivered:true,rowSeq:receipt.rowSeq};
   }catch{return {...result,delivered:false};}
   }
   return {state:selected?"idle" as const:"disabled" as const,delivered:false};
  }
 };
}
