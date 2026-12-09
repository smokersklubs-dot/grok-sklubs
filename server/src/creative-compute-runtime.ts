import {createCreativeDispatcher,type DispatcherPorts} from "./creative-compute-dispatch.js";
import {readDistributedResourceStatus,type IntegrationPorts} from "./creative-compute-integration.js";
import {createCentralReservationPorts} from "./creative-compute-central-reservation.js";
import {createNativeBrokerPorts} from "./creative-compute-native-client.js";
import {createConversationComputeService,type ConversationComputePorts} from "./creative-compute-live.js";
import {computeConversationScope,type DeliveryScope} from "./creative-compute-scope.js";
import {deliverComputeBundle,deliverComputeModel} from "./creative-compute-delivery.js";
import type {createCreativeQueue,WorkerOffer} from "./creative-compute-queue.js";
import type {CentralLeaseJournal} from "./creative-compute-lease-journal.js";
import type {CreativeWorkerRegistry} from "./creative-compute-worker-registry.js";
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
};
const worker:WorkerOffer={id:"contabo-linux",engines:["blender-cpu","godot-linux"],capacity:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0},privateTenant:null,production:true,paid:false};
/** Explicit host assembly. No scheduler, public route or production activation here. */
export function createCreativeRuntime(queue:Queue,o:Options){
 if(o.central.socketPath===o.broker.socketPath||o.central.token===o.broker.token)throw Error("separate service credentials required");
 const central=createCentralReservationPorts(o.central),broker=createNativeBrokerPorts(o.broker);
 const enabled=o.enabled===true;
 const currentWorker=()=>{
  const gate=o.registry;
  if(!gate)return false;
  try{
   const offer=gate.store.eligible(worker.id,gate.qualified);
   return !!offer&&offer.privateTenant===null&&offer.capacity.cpu>=worker.capacity.cpu&&
    offer.capacity.ramMiB>=worker.capacity.ramMiB&&offer.capacity.gpu===0&&offer.capacity.vramMiB===0&&
    worker.engines.every(e=>offer.engines.includes(e));
  }catch{return false;}
 };
 const conversation=createConversationComputeService(queue,{
  ...o.conversation,ready:()=>currentWorker()&&o.conversation.ready()===true
 },{enabled});
 const ports:DispatcherPorts={...central,...broker,
  acquire:async(j,w,s)=>{if(o.authorizeExecution(j)!==true)return null;return central.acquire(j,w,s);},
  readInput:async(j,s)=>{s.throwIfAborted();if(o.authorizeExecution(j)!==true)throw Error("execution revoked");return queue.readInput({tenantId:j.tenant,projectId:j.project},j.id);},
  run:async(j,w,l,input,s)=>{if(o.authorizeExecution(j)!==true)throw Error("execution revoked");return broker.run(j,w,l,input,s);}};

 async function deliver(scope:DeliveryScope,id:string,mode:"model"|"bundle",signal:AbortSignal){
  if(!enabled||o.authorizeDelivery(scope,id)!==true)throw Error("delivery refused");
  const j=queue.read(computeConversationScope(scope),id);
  if(j.state!=="succeeded"||!j.artifact)throw Error("output not verified");
  const stage=await broker.readBundle(j,signal);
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
     await central.release({id:entry.leaseId,jobId:entry.jobId,workerId:entry.workerId,expiresAt:entry.expiresAt},signal);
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
   const generation=gate?.store.generation(worker.id);
   const live=()=>{
    if(!gate)return false;
    return !!generation&&currentWorker()&&gate.store.generation(worker.id)===generation;
   };
   if(!live())return {state:"disabled" as const,delivered:false};
   // Bind this dispatch to the same worker session; stale heartbeat or reconnect
   // revokes execution and uses the existing dispatcher's stop/quarantine path.
   const dispatcher=createCreativeDispatcher(queue,ports,{enabled,journal:o.journal,requireOutputQuota:true,authorizeExecution:j=>live()&&o.authorizeExecution(j)});
   const result=await dispatcher.runOne(worker,signal);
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
 };
}
