// CM07.1: host-only, pure admission/routing policy. No remote execution or resource reservation.
export type CreativeOperation = "preview" | "web-export" | "blender-cloth" | "nedo-cloth" | "blender-render" | "godot-export";
export type CreativeEngine = "three-webgl" | "three-webgpu" | "nedo-webgpu" | "godot-linux" | "blender-cpu" | "blender-gpu" | "nedo-cuda";
export type Tier = "browser" | "vps-cpu" | "gpu-worker";
export type Candidate = { engine: CreativeEngine; tier: Tier; };
const routes: Record<CreativeOperation, readonly Candidate[]> = {
  preview: [{engine:"three-webgpu",tier:"browser"},{engine:"three-webgl",tier:"browser"}],
  "web-export": [{engine:"three-webgl",tier:"browser"}],
  "blender-cloth": [{engine:"blender-cpu",tier:"vps-cpu"}],
  "nedo-cloth": [{engine:"nedo-webgpu",tier:"browser"},{engine:"nedo-cuda",tier:"gpu-worker"}],
  "blender-render": [{engine:"blender-cpu",tier:"vps-cpu"},{engine:"blender-gpu",tier:"gpu-worker"}],
  "godot-export": [{engine:"godot-linux",tier:"vps-cpu"}],
};
export type Request = { operation: CreativeOperation; tenantId: string; allowPrivateWorker: boolean; allowBrowser: boolean; };
// These facts MUST come from authenticated host services, never prompts or browser JSON.
// A positive value is a snapshot, not an execution grant. Dispatcher must acquire an atomic lease.
export type AdmissionFacts = {
  tenantId: string; authorized: boolean; quotaAvailable: boolean;
  browser: { qualifiedEngines: readonly CreativeEngine[]; sessionTenantId: string; };
  guardian: { healthy: boolean; creativeCpuAllowed: boolean; };
  power: { healthy: boolean; gpuAllowed: boolean; };
  workers: readonly {id:string; tier:"vps-cpu"|"gpu-worker"; qualifiedEngines:readonly CreativeEngine[]; healthy:boolean; capacityAvailable:boolean; privateTenantId:string|null; paid:boolean; production:boolean;}[];
};
// CS05.11.2: planning-only private vision capability. Deliberately separate from
// the existing executable operation/engine union: the queue and broker must still refuse it.
export type VisionEngine = "vision-cpu" | "vision-gpu";
export type VisionRequest = Omit<Request,"operation"> & {
  operation:"vision-video"; projectId:string; inputDigest:string; grantId:string;
};
export type VisionGrant = {id:string; tenantId:string; projectId:string; inputDigest:string; expiresAt:number};
export type VisionFacts = Omit<AdmissionFacts,"workers"> & {
  workers:readonly (Omit<AdmissionFacts["workers"][number],"qualifiedEngines"> & {qualifiedEngines:readonly (CreativeEngine|VisionEngine)[]})[];
  // Read by the authenticated host from its durable, explicitly approved grant store.
  visionGrant:VisionGrant|null;
};
export type Decision<E extends CreativeEngine|VisionEngine=CreativeEngine> =
  | {status:"candidate";engine:E;tier:Tier;workerId:string|null;requiresLease:true;executionAuthorized:false}
  | {status:"deferred"|"denied";reason:string;executionAuthorized:false};
const deny=(reason:string)=>({status:"denied" as const,reason,executionAuthorized:false as const});
const defer=(reason:string)=>({status:"deferred" as const,reason,executionAuthorized:false as const});
const id=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const hash=(v:unknown)=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
export function selectCreativeCompute(request:Request,facts:AdmissionFacts,now?:number):Decision;
export function selectCreativeCompute(request:VisionRequest,facts:VisionFacts,now?:number):Decision<VisionEngine>;
export function selectCreativeCompute(request:Request|VisionRequest,facts:AdmissionFacts|VisionFacts,now=Date.now()):Decision<CreativeEngine|VisionEngine> {
  if(!request.tenantId || request.tenantId!==facts.tenantId || facts.authorized!==true) return deny("tenant-or-permission");
  if(facts.quotaAvailable!==true) return defer("quota");
  const vision=request.operation==="vision-video";
  if(vision){
    const grant="visionGrant" in facts?facts.visionGrant:null;
    if(request.allowPrivateWorker!==true||request.allowBrowser!==false||!id(request.tenantId)||!id(request.projectId)||!id(request.grantId)||!hash(request.inputDigest)||
       !grant||grant.id!==request.grantId||grant.tenantId!==request.tenantId||grant.projectId!==request.projectId||grant.inputDigest!==request.inputDigest||
       !Number.isSafeInteger(now)||now<1||!Number.isSafeInteger(grant.expiresAt)||grant.expiresAt<=now||grant.expiresAt>now+300000) return deny("private-vision-grant");
  }else if(!Object.hasOwn(routes,request.operation)) return deny("unsupported-operation");
  // Use the existing candidate selector and resource checks; vision prefers a qualified GPU,
  // with an owner-scoped CPU candidate only if its own qualification and Guardian permit it.
  const candidates:readonly {engine:CreativeEngine|VisionEngine;tier:Tier}[]=request.operation==="vision-video"
    ?[{engine:"vision-gpu",tier:"gpu-worker"},{engine:"vision-cpu",tier:"vps-cpu"}]:routes[request.operation];
  for(const candidate of candidates){
    const {tier,engine}=candidate;
    if(tier==="browser"){
      if(!vision&&request.allowBrowser===true && facts.browser.sessionTenantId===request.tenantId && facts.browser.qualifiedEngines.some(e=>e===engine))
        return {status:"candidate",engine,tier,workerId:null,requiresLease:true,executionAuthorized:false};
      continue;
    }
    if(tier==="vps-cpu" && (facts.guardian.healthy!==true||facts.guardian.creativeCpuAllowed!==true)) continue;
    // GPU work still consumes VPS queue/network/storage resources: Guardian must be healthy.
    if(tier==="gpu-worker" && (facts.guardian.healthy!==true||facts.power.healthy!==true||facts.power.gpuAllowed!==true)) continue;
    const eligible=facts.workers.filter(w=>w.tier===tier && !!w.id && w.healthy===true && w.capacityAvailable===true
      && w.paid===false && w.production===true && w.qualifiedEngines.some(e=>e===engine)
      && (vision?(id(w.id)&&w.privateTenantId===request.tenantId):(w.privateTenantId===null || (request.allowPrivateWorker===true && w.privateTenantId===request.tenantId))));
    if(eligible.length){
      const worker=eligible.slice().sort((a,b)=>a.id.localeCompare(b.id))[0]!;
      return {status:"candidate",engine,tier,workerId:worker.id,requiresLease:true,executionAuthorized:false};
    }
  }
  return defer("no-qualified-capacity");
}
