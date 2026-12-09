// CM07.2: authenticated central capability probe and fail-closed admission bridge.
// Host-only. No job dispatch, no resource lease, no user-provided network destinations.
import {selectCreativeCompute,type AdmissionFacts,type Request,type Decision} from "./creative-compute-policy.js";
import {readSupervisorWorkers} from "./creative-compute-supervisor-workers.js";

type CentralConfig={host:string;port:number;token:string;expectedClient:string};
export type CentralSnapshot={version:string;queued:number;active:number;concurrency:number;guard?:D04Observation};
export type D04Observation={state:"green"|"orange"|"red";enabled:boolean;observedAt:number|null;sampleIntervalMs:number|null;idle:number|null;availableGiB:number|null};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function parseCentralCapabilities(raw:unknown,expectedClient:string):CentralSnapshot{
 if(!record(raw)||raw.api_version!=="1"||raw.client!==expectedClient||raw.engine_reachable!==true||
    typeof raw.version!=="string"||!/^\d+\.\d+\.\d+$/.test(raw.version)||
    !count(raw.queued)||!count(raw.active)||!count(raw.concurrency)||raw.concurrency<1)
   throw Error("central-capabilities-invalid");
 const guard=parseD04Observation(raw.guard);
 return {version:raw.version,queued:raw.queued,active:raw.active,concurrency:raw.concurrency,...(guard?{guard}:{})};
}
export function readCreativeCentralConfig(env:Record<string,string|undefined>):CentralConfig|null{
 const host=env.CONTABO_ORCHESTRATOR_HOST;
 if(!host)return null;
 const port=Number(env.CONTABO_ORCHESTRATOR_PORT??"8000");
 const token=env.CONTABO_ORCHESTRATOR_TOKEN??"";
 const expectedClient=env.CREATIVE_ORCHESTRATOR_CLIENT??"sklubot";
 if(!/^(127\.0\.0\.1|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/.test(host)||
    !Number.isSafeInteger(port)||port<1||port>65535||
    token.length<32||token.length>512||/[^!-~]/.test(token)||
    !/^[a-z][a-z0-9-]{0,31}$/.test(expectedClient))throw Error("central-config-invalid");
 return {host,port,token,expectedClient};
}
export function createCentralCapabilityProbe(config:CentralConfig,transport:typeof fetch=fetch){
 // Revalidate even direct construction; only server deployment configuration may supply this object.
 const c=readCreativeCentralConfig({CONTABO_ORCHESTRATOR_HOST:config.host,CONTABO_ORCHESTRATOR_PORT:String(config.port),CONTABO_ORCHESTRATOR_TOKEN:config.token,CREATIVE_ORCHESTRATOR_CLIENT:config.expectedClient});
 if(!c)throw Error("central-config-invalid");
 return async(signal:AbortSignal):Promise<CentralSnapshot>=>{
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(3000)]);
  const response=await transport("http://"+c.host+":"+c.port+"/v1/capabilities",{method:"GET",headers:{Accept:"application/json",Authorization:"Bearer "+c.token},redirect:"error",signal:bounded});
  if(response.status!==200||!response.body){await response.body?.cancel();throw Error("central-unavailable");}
  const reader=response.body.getReader(), chunks:Uint8Array[]=[];let size=0;
  try{
   while(true){bounded.throwIfAborted();const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>65536)throw Error("central-response-too-large");chunks.push(part.value);}
   bounded.throwIfAborted();
   return parseCentralCapabilities(JSON.parse(Buffer.concat(chunks).toString("utf8")),c.expectedClient);
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 };
}
// Actual Contabo /v1/capabilities.guard shape. "since" is a state-change timestamp, NOT freshness.
export function parseD04Observation(raw:unknown):D04Observation|null{
 if(!record(raw)||typeof raw.enabled!=="boolean"||!["green","orange","red"].includes(String(raw.state)))return null;
 const finite=(v:unknown,min:number,max:number)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max?v:null;
 const stamp=count(raw.sampled_at_ms)&&raw.sampled_at_ms>0?raw.sampled_at_ms:null;
 const interval=count(raw.sample_interval_ms)&&raw.sample_interval_ms>=1000&&raw.sample_interval_ms<=15000?raw.sample_interval_ms:null;
 return {state:raw.state as D04Observation["state"],enabled:raw.enabled,observedAt:stamp,sampleIntervalMs:interval,idle:finite(raw.idle,0,1),availableGiB:finite(raw.mem_available_gib,0,100000)};
}
export function d04AllowsCandidate(g:D04Observation|undefined,now=Date.now()){
 return !!g&&g.enabled===true&&g.state==="green"&&g.observedAt!==null&&g.sampleIntervalMs!==null&&g.idle!==null&&g.availableGiB!==null&&g.observedAt<=now&&now-g.observedAt<=Math.min(30000,g.sampleIntervalMs*2);
}
// Read-only D04 adapter; a positive observation is NOT a central lease or resource budget.
export function createD04GuardianPort(probe:(signal:AbortSignal)=>Promise<CentralSnapshot>,clock:()=>number=Date.now){
 return async(signal:AbortSignal):Promise<GuardianSnapshot>=>{
  const g=(await probe(signal)).guard,allowed=d04AllowsCandidate(g,clock());
  return {observedAt:g?.observedAt??0,healthy:allowed,creativeCpuAllowed:allowed,maxAgeMs:g?.sampleIntervalMs?Math.min(30000,g.sampleIntervalMs*2):5000};
 };
}
type GuardianSnapshot={observedAt:number;healthy:boolean;creativeCpuAllowed:boolean;maxAgeMs?:number};
type PowerSnapshot={observedAt:number;healthy:boolean;gpuAllowed:boolean};
export type IntegrationPorts={
 central:(signal:AbortSignal)=>Promise<CentralSnapshot>;
 // Real authenticated provider bindings are still required; no invented HTTP endpoints.
 guardian?:(signal:AbortSignal)=>Promise<GuardianSnapshot>;
 power?:(signal:AbortSignal)=>Promise<PowerSnapshot>;
};
type HostFacts=Omit<AdmissionFacts,"guardian"|"power">;
const deferred=(reason:string):Decision=>({status:"deferred",reason,executionAuthorized:false});
const fresh=(v:unknown,now:number,maxAge=5000)=>typeof v==="number"&&Number.isSafeInteger(v)&&v<=now&&now-v<=maxAge;
const guardAge=(g:GuardianSnapshot)=>Number.isSafeInteger(g.maxAgeMs)&&g.maxAgeMs!>=1000&&g.maxAgeMs!<=30000?g.maxAgeMs!:5000;
async function boundedRead<T>(fn:((signal:AbortSignal)=>Promise<T>)|undefined,signal:AbortSignal):Promise<T|null>{
 if(!fn||signal.aborted)return null;
 let stop:()=>void=()=>{};
 try{
  return await Promise.race([Promise.resolve().then(()=>fn(signal)),new Promise<null>(resolve=>{stop=()=>resolve(null);signal.addEventListener("abort",stop,{once:true});if(signal.aborted)stop();})]);
 }catch{return null;}finally{signal.removeEventListener("abort",stop);}
}
export async function planCreativeCompute(request:Request,host:HostFacts,ports:IntegrationPorts,options:{signal?:AbortSignal;now?:()=>number}={}):Promise<Decision>{
 if(!request.tenantId||request.tenantId!==host.tenantId||host.authorized!==true)return {status:"denied",reason:"tenant-or-permission",executionAuthorized:false};
 if(host.quotaAvailable!==true)return deferred("quota");
 const signal=AbortSignal.any([options.signal??new AbortController().signal,AbortSignal.timeout(3000)]);
 const [central,g,p]=await Promise.all([boundedRead(ports.central,signal),boundedRead(ports.guardian,signal),boundedRead(ports.power,signal)]);
 if(signal.aborted||!central)return deferred("central-unavailable");
 const now=(options.now??Date.now)();
 const guardian={healthy:!!g&&fresh(g.observedAt,now,guardAge(g))&&g.healthy===true,creativeCpuAllowed:!!g&&fresh(g.observedAt,now,guardAge(g))&&g.creativeCpuAllowed===true};
 const power={healthy:!!p&&fresh(p.observedAt,now)&&p.healthy===true,gpuAllowed:!!p&&fresh(p.observedAt,now)&&p.gpuAllowed===true};
 // A capability response describes LLM queue activity, not CPU/GPU availability.
 // Never infer Guardian/Power authorization from central.queued or central.active.
 return selectCreativeCompute(request,{...host,guardian,power});
}


/** Read-only host/operator view for the central supervisor. Reuse the authenticated
 * capability probe and the existing queue journal; never infer physical GPU capacity
 * or lease permission from queue counts. Missing/old observations remain unknown. */
export async function readDistributedResourceStatus(
 queue:Pick<ReturnType<typeof import("./creative-compute-queue.js").createCreativeQueue>,"resourceSnapshot">,
 ports:Pick<IntegrationPorts,"central"|"power">,
 options:{signal?:AbortSignal;now?:()=>number;registry?:{status():unknown}}={}
){
 const signal=AbortSignal.any([options.signal??new AbortController().signal,AbortSignal.timeout(3000)]);
 const [central,power]=await Promise.all([boundedRead(ports.central,signal),boundedRead(ports.power,signal)]);
 const now=(options.now??Date.now)(),guard=central?.guard;
 const freshGuard=!!guard&&guard.observedAt!==null&&guard.sampleIntervalMs!==null&&fresh(guard.observedAt,now,Math.min(30000,guard.sampleIntervalMs*2));
 const freshPower=!!power&&fresh(power.observedAt,now);
 return {
  observedAt:now,
  central:signal.aborted||!central?{status:"unknown" as const}:{status:"reachable" as const,version:central.version,queued:central.queued,active:central.active,concurrency:central.concurrency},
  guardian:!signal.aborted&&freshGuard&&guard?{state:guard.state,enabled:guard.enabled,observedAt:guard.observedAt,idle:guard.idle,availableGiB:guard.availableGiB,cpuCandidate:d04AllowsCandidate(guard,now)}:{state:"unknown" as const,enabled:false,observedAt:null,idle:null,availableGiB:null,cpuCandidate:false},
  power:!signal.aborted&&freshPower&&power?{state:power.healthy?"reachable" as const:"unhealthy" as const,observedAt:power.observedAt,gpuCandidate:power.healthy===true&&power.gpuAllowed===true}:{state:"unknown" as const,observedAt:null,gpuCandidate:false},
  queue:queue.resourceSnapshot(),
  workers:readSupervisorWorkers(options.registry,signal),
  physicalInventoryVerified:false as const,
  executionAuthorized:false as const
 };
}
