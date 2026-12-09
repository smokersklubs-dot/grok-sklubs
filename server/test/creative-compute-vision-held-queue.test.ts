import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeQueue,type WorkerOffer,type QueueLimits} from "../src/creative-compute-queue.js";
import {canonicalVisionInput} from "../src/creative-compute-vision-hold.js";
import type {VisionRequest,VisionFacts} from "../src/creative-compute-policy.js";
const scope={tenantId:"alice",projectId:"one"},now=10000;
const raw={version:1,operation:"vision-video",sourceSha256:"a".repeat(64),modelSha256:"1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112",pipeline:"video-cfr-v1",mode:"preserve-cfr"};
const inputDigest=createHash("sha256").update(canonicalVisionInput(raw)).digest("hex");
const request:VisionRequest={...scope,operation:"vision-video",inputDigest,grantId:"grant1",allowPrivateWorker:true,allowBrowser:false};
const facts:VisionFacts={tenantId:"alice",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"alice"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:true,gpuAllowed:true},visionGrant:{id:"grant1",...scope,inputDigest,expiresAt:now+60000},workers:[{id:"private",tier:"vps-cpu",qualifiedEngines:["vision-cpu"],healthy:true,capacityAvailable:true,privateTenantId:"alice",paid:false,production:true}]};
const limits:QueueLimits={globalJobs:2,tenantJobs:1,tenantActive:1,maxRecords:10,capacity:{cpu:2,ramMiB:4096,gpu:0,vramMiB:0}};
const worker:WorkerOffer={id:"private",engines:["blender-cpu"],capacity:limits.capacity,privateTenant:"alice",production:true,paid:false};
const legacy={key:"legacy",operation:"blender-render" as const,engine:"blender-cpu" as const,inputDigest:"b".repeat(64),priority:0 as const,units:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0}};
test("held mission durable, isolated, not claimable even by forged vision offer",t=>{
 const dir=mkdtempSync(join(tmpdir(),"vision-held-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));const file=join(dir,"queue.db");
 let db=new DatabaseSync(file);let q=createCreativeQueue(db,limits,()=>true,()=>now);
 const j=q.enqueueHeldVision(scope,request,facts,raw);assert.equal(j.state,"vision-held");assert.equal(j.executionAuthorized,false);
 assert.equal(q.enqueueHeldVision(scope,request,facts,raw).id,j.id);
 assert.equal(q.claim(worker),null);assert.equal(q.claim({...worker,engines:["vision-cpu"]} as unknown as WorkerOffer),null);
 assert.deepEqual(q.usage(),{cpu:0,ramMiB:0,gpu:0,vramMiB:0});
 assert.throws(()=>q.read(scope,j.id));assert.equal(q.list(scope).length,0);
 assert.throws(()=>q.readVision({...scope,tenantId:"bob"},j.id));assert.throws(()=>q.cancelVision({...scope,projectId:"other"},j.id));
 db.close();db=new DatabaseSync(file);try{q=createCreativeQueue(db,limits,()=>true,()=>now);
 assert.equal(q.readVision(scope,j.id).state,"vision-held");assert.equal(q.listVision(scope).length,1);
 assert.equal(q.cancelVision(scope,j.id).state,"cancelled");assert.equal(q.enqueueHeldVision(scope,request,facts,raw).state,"cancelled");
 assert.equal(q.claim(worker),null);}finally{db.close();}
});
test("held vision uses same pending quota and input bytes, normal job still runs after cancellation",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());const q=createCreativeQueue(db,limits,()=>true,()=>now);
 const j=q.enqueueHeldVision(scope,request,facts,raw);
 assert.equal(q.inputStorage(scope).usedBytes,canonicalVisionInput(raw).length);
 assert.throws(()=>q.enqueue(scope,legacy));assert.throws(()=>q.enqueue(scope,{...legacy,key:request.grantId}));
 q.cancelVision(scope,j.id);const normal=q.enqueue(scope,legacy);assert.equal(q.claim(worker)?.job.id,normal.id);
});
test("grant refusal or input quota prevents native hold insertion",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());const q=createCreativeQueue(db,{...limits,tenantInputBytes:1},()=>true,()=>now);
 assert.throws(()=>q.enqueueHeldVision(scope,request,facts,raw));assert.throws(()=>q.enqueueHeldVision(scope,request,{...facts,visionGrant:null},raw));assert.equal(q.listVision(scope).length,0);
});
