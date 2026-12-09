// CM07.2: authenticated central capability probe and fail-closed admission bridge.
// Host-only. No job dispatch, no resource lease, no user-provided network destinations.
import {selectCreativeCompute,type AdmissionFacts,type Request,type Decision} from "./creative-compute-policy.js";

type CentralConfig={host:string;port:number;token:string;expectedClient:string};
export type CentralSnapshot={version:string;queued:number;active:number;concurrency:number};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
export function parseCentralCapabilities(raw:unknown,expectedClient:string):CentralSnapshot{
 if(!record(raw)||raw.api_version!=="1"||raw.client!==expectedClient||raw.engine_reachable!==true||
    typeof raw.version!=="string"||!/^\d+\.\d+\.\d+$/.test(raw.version)||
    !count(raw.queued)||!count(raw.active)||!count(raw.concurrency)||raw.concurrency<1)
   throw Error("central-capabilities-invalid");
 return {version:raw.version,queued:raw.queued,active:raw.active,concurrency:raw.concurrency};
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
type GuardianSnapshot={observedAt:number;healthy:boolean;creativeCpuAllowed:boolean};
type PowerSnapshot={observedAt:number;healthy:boolean;gpuAllowed:boolean};
export type IntegrationPorts={
 central:(signal:AbortSignal)=>Promise<CentralSnapshot>;
 // Real authenticated provider bindings are still required; no invented HTTP endpoints.
 guardian?:(signal:AbortSignal)=>Promise<GuardianSnapshot>;
 power?:(signal:AbortSignal)=>Promise<PowerSnapshot>;
};
type HostFacts=Omit<AdmissionFacts,"guardian"|"power">;
const deferred=(reason:string):Decision=>({status:"deferred",reason,executionAuthorized:false});
const fresh=(v:unknown,now:number)=>typeof v==="number"&&Number.isSafeInteger(v)&&v<=now&&now-v<=5000;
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
 const guardian={healthy:!!g&&fresh(g.observedAt,now)&&g.healthy===true,creativeCpuAllowed:!!g&&fresh(g.observedAt,now)&&g.creativeCpuAllowed===true};
 const power={healthy:!!p&&fresh(p.observedAt,now)&&p.healthy===true,gpuAllowed:!!p&&fresh(p.observedAt,now)&&p.gpuAllowed===true};
 // A capability response describes LLM queue activity, not CPU/GPU availability.
 // Never infer Guardian/Power authorization from central.queued or central.active.
 return selectCreativeCompute(request,{...host,guardian,power});
}
