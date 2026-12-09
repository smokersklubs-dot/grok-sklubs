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
export type Decision =
  | {status:"candidate";engine:CreativeEngine;tier:Tier;workerId:string|null;requiresLease:true;executionAuthorized:false}
  | {status:"deferred"|"denied";reason:string;executionAuthorized:false};
const deny=(reason:string):Decision=>({status:"denied",reason,executionAuthorized:false});
const defer=(reason:string):Decision=>({status:"deferred",reason,executionAuthorized:false});
export function selectCreativeCompute(request:Request,facts:AdmissionFacts):Decision {
  if(!request.tenantId || request.tenantId!==facts.tenantId || facts.authorized!==true) return deny("tenant-or-permission");
  if(facts.quotaAvailable!==true) return defer("quota");
  if(!Object.hasOwn(routes,request.operation)) return deny("unsupported-operation");
  for(const candidate of routes[request.operation]){
    const {tier,engine}=candidate;
    if(tier==="browser"){
      if(request.allowBrowser===true && facts.browser.sessionTenantId===request.tenantId && facts.browser.qualifiedEngines.includes(engine))
        return {status:"candidate",engine,tier,workerId:null,requiresLease:true,executionAuthorized:false};
      continue;
    }
    if(tier==="vps-cpu" && (facts.guardian.healthy!==true||facts.guardian.creativeCpuAllowed!==true)) continue;
    // GPU work still consumes VPS queue/network/storage resources: Guardian must be healthy.
    if(tier==="gpu-worker" && (facts.guardian.healthy!==true||facts.power.healthy!==true||facts.power.gpuAllowed!==true)) continue;
    const eligible=facts.workers.filter(w=>w.tier===tier && !!w.id && w.healthy===true && w.capacityAvailable===true
      && w.paid===false && w.production===true && w.qualifiedEngines.includes(engine)
      && (w.privateTenantId===null || (request.allowPrivateWorker===true && w.privateTenantId===request.tenantId)));
    if(eligible.length){
      const worker=eligible.slice().sort((a,b)=>a.id.localeCompare(b.id))[0]!;
      return {status:"candidate",engine,tier,workerId:worker.id,requiresLease:true,executionAuthorized:false};
    }
  }
  return defer("no-qualified-capacity");
}
