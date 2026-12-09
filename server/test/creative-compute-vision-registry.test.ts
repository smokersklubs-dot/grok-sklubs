import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createCreativeWorkerRegistry,type VisionCpuObservation} from "../src/creative-compute-worker-registry.js";
import {selectCreativeCompute,type VisionRequest,type VisionFacts} from "../src/creative-compute-policy.js";
const req:VisionRequest={operation:"vision-video",tenantId:"alice",projectId:"project1",inputDigest:"a".repeat(64),grantId:"grant1",allowPrivateWorker:true,allowBrowser:false};
function fixture(t:TestContext){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());let now=10000;
 const r=createCreativeWorkerRegistry(db,()=>now,15000);
 const provision=(id:string,privateTenant:string|null)=>{const key=r.provision({id,privateTenant,capacity:{cpu:2,ramMiB:4096,gpu:0,vramMiB:0},engines:["blender-cpu"]});const session=r.connect(id,key);r.heartbeat(id,key,session,1,true);return key;};
 const key=provision("private","alice");provision("shared",null);provision("other","bob");
 const measure=(worker:string,generation:string):VisionCpuObservation=>({worker,generation,tenantId:"alice",inputDigest:req.inputDigest,engine:"vision-cpu",qualified:true,guardianGreen:true,paid:false,observedAt:now,cpu:1,ramMiB:2048,storageMiB:3072});
 return {r,key,measure,advance:(ms:number)=>{now+=ms;}};
}
test("authenticated owner-only registry candidates feed existing vision policy",t=>{
 const {r,measure}=fixture(t);const workers=r.visionCandidates(req,measure);
 assert.equal(workers.length,1);assert.equal(workers[0]?.id,"private");
 const facts:VisionFacts={tenantId:"alice",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"alice"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:true,gpuAllowed:true},workers,visionGrant:{id:req.grantId,tenantId:req.tenantId,projectId:req.projectId,inputDigest:req.inputDigest,expiresAt:20000}};
 assert.deepEqual(selectCreativeCompute(req,facts,10000),{status:"candidate",engine:"vision-cpu",tier:"vps-cpu",workerId:"private",requiresLease:true,executionAuthorized:false});
 assert.deepEqual(r.eligible("private",()=>true)?.engines,["blender-cpu"]);
});
test("no candidate from shared or other owner's machine or invalid input",t=>{
 const {r,measure}=fixture(t);let calls=0;
 const seen=r.visionCandidates(req,(id,generation)=>{calls++;return measure(id,generation);});
 assert.equal(calls,1);assert.equal(seen.length,1);
 assert.deepEqual(r.visionCandidates({...req,tenantId:"charlie"},measure),[]);
 assert.deepEqual(r.visionCandidates({...req,inputDigest:"bad"},measure),[]);
});
test("refuse stale, wrong-scope, unqualified, paid or insufficient host observations",t=>{
 const {r,measure}=fixture(t);
 const cases:Partial<VisionCpuObservation>[]=[{worker:"other"},{generation:"0".repeat(64)},{tenantId:"bob"},{inputDigest:"b".repeat(64)},{observedAt:4999},{observedAt:10001},{qualified:false},{guardianGreen:false},{paid:true},{cpu:0},{ramMiB:2047},{storageMiB:3071},{cpu:NaN}];
 for(const patch of cases)assert.deepEqual(r.visionCandidates(req,(id,generation)=>({...measure(id,generation),...patch})),[],JSON.stringify(patch));
 assert.deepEqual(r.visionCandidates(req,()=>null),[]);
});
test("reconnect while measuring invalidates observation even when new session is ready",t=>{
 const {r,key,measure}=fixture(t);
 assert.deepEqual(r.visionCandidates(req,(id,generation)=>{const next=r.connect(id,key);r.heartbeat(id,key,next,1,true);return measure(id,generation);}),[]);
 assert.equal(r.visionCandidates(req,measure).length,1);
});
test("expired or revoked machine cannot become candidate",t=>{
 const {r,advance,measure}=fixture(t);advance(15001);assert.deepEqual(r.visionCandidates(req,measure),[]);
 r.revoke("private");assert.deepEqual(r.visionCandidates(req,measure),[]);
});
