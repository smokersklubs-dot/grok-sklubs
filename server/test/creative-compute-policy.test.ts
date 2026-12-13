import test from "node:test";
import assert from "node:assert/strict";
import {selectCreativeCompute,type AdmissionFacts,type Request} from "../src/creative-compute-policy.js";
const request:Request={operation:"nedo-cloth",tenantId:"alice",allowPrivateWorker:false,allowBrowser:true};
function facts():AdmissionFacts{return {tenantId:"alice",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"alice"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:true,gpuAllowed:true},workers:[{id:"gpu",tier:"gpu-worker",qualifiedEngines:["nedo-cuda","blender-gpu"],healthy:true,capacityAvailable:true,privateTenantId:null,paid:false,production:true},{id:"cpu",tier:"vps-cpu",qualifiedEngines:["blender-cpu"],healthy:true,capacityAvailable:true,privateTenantId:null,paid:false,production:true}]};}
test("qualified browser first",()=>{const f=facts();f.browser.qualifiedEngines=["nedo-webgpu"];assert.deepEqual(selectCreativeCompute(request,f),{status:"candidate",tier:"browser",engine:"nedo-webgpu",workerId:null,requiresLease:true,executionAuthorized:false});});
test("no speculative CPU fallback for NeDO",()=>{const f=facts();f.workers=f.workers.filter(w=>w.tier==="vps-cpu");assert.equal(selectCreativeCompute(request,f).status,"deferred");});
test("qualified GPU when browser is unsupported",()=>{assert.equal(selectCreativeCompute(request,facts()).status,"candidate");});
test("CPU before GPU for Blender",()=>{const d=selectCreativeCompute({...request,operation:"blender-render"},facts());assert.ok(d.status==="candidate");assert.equal(d.tier,"vps-cpu");});
test("Guardian saturation falls back to qualified GPU",()=>{const f=facts();f.guardian.creativeCpuAllowed=false;const d=selectCreativeCompute({...request,operation:"blender-render"},f);assert.ok(d.status==="candidate");assert.equal(d.tier,"gpu-worker");});
test("Guardian unavailable blocks server execution",()=>{const f=facts();f.guardian.healthy=false;assert.equal(selectCreativeCompute(request,f).status,"deferred");});
test("Power Manager denial blocks GPU",()=>{const f=facts();f.power.gpuAllowed=false;assert.equal(selectCreativeCompute(request,f).status,"deferred");});
test("cross-tenant request denied",()=>{assert.equal(selectCreativeCompute({...request,tenantId:"bob"},facts()).status,"denied");});
test("authorization and quota enforced before routing",()=>{const f=facts();f.authorized=false;assert.equal(selectCreativeCompute(request,f).status,"denied");f.authorized=true;f.quotaAvailable=false;assert.equal(selectCreativeCompute(request,f).status,"deferred");});
test("private, paid, experimental and saturated workers excluded",()=>{for(const patch of [{privateTenantId:"bob"},{privateTenantId:"alice"},{paid:true},{production:false},{capacityAvailable:false},{healthy:false}]){const f=facts();f.workers=f.workers.map(w=>({...w,...patch}));assert.equal(selectCreativeCompute(request,f).status,"deferred");}});
test("private worker requires explicit tenant permission",()=>{const f=facts();f.workers=f.workers.map(w=>({...w,privateTenantId:"alice"}));assert.equal(selectCreativeCompute({...request,allowPrivateWorker:true},f).status,"candidate");});
test("browser belonging to another tenant not selected",()=>{const f=facts();f.browser={qualifiedEngines:["nedo-webgpu"],sessionTenantId:"bob"};f.workers=[];assert.equal(selectCreativeCompute(request,f).status,"deferred");});
test("no implicit execution grant",()=>{assert.equal(selectCreativeCompute(request,facts()).executionAuthorized,false);});
