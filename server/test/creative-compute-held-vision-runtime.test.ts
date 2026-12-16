import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {createServer,type Socket} from "node:net";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeQueue} from "../src/creative-compute-queue.js";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";
import {createCreativeWorkerRegistry} from "../src/creative-compute-worker-registry.js";
import {canonicalVisionInput} from "../src/creative-compute-vision-hold.js";
import type {VisionFacts,VisionRequest} from "../src/creative-compute-policy.js";
const root=mkdtempSync(join(tmpdir(),"cm07-held-runtime-"));
process.env.DATA_DIR=root;process.env.SESSION_SECRET="synthetic-held-vision-secret";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;
const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
const scope={tenantId:"alice",projectId:"one"},units={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const raw={version:1,operation:"vision-video",sourceSha256:"a".repeat(64),modelSha256:"1940a93ee08283a0a7286183186357b1688fe9fa8ede74604b424586aaddf112",pipeline:"video-cfr-v1",mode:"preserve-cfr"};
const inputDigest=createHash("sha256").update(canonicalVisionInput(raw)).digest("hex");
async function setup(t:TestContext,mode:"held"|"lost"|"cancelled"|"denied",enabled=true){
 const dir=mkdtempSync(join(root,"case-")),db=new DatabaseSync(join(dir,"queue.db"));t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 const queue=createCreativeQueue(db,{globalJobs:4,tenantJobs:2,tenantActive:1,maxRecords:20,capacity:units},()=>true);
 const journal=createCentralLeaseJournal(db),registry=createCreativeWorkerRegistry(db,Date.now,30000);
 const key=registry.provision({id:"pc-a",privateTenant:"alice",capacity:units,engines:["blender-cpu","godot-linux"]});
 const session=registry.connect("pc-a",key);registry.heartbeat("pc-a",key,session,1,true);
 const generation=registry.generation("pc-a")!;
 const request:VisionRequest={...scope,operation:"vision-video",inputDigest,grantId:"grant1",allowPrivateWorker:true,allowBrowser:false};
 const facts:VisionFacts={tenantId:"alice",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"alice"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:true,gpuAllowed:true},visionGrant:{id:"grant1",...scope,inputDigest,expiresAt:Date.now()+60000},workers:[{id:"pc-a",tier:"vps-cpu",qualifiedEngines:["vision-cpu"],healthy:true,capacityAvailable:true,privateTenantId:"alice",paid:false,production:true}]};
 const job=queue.enqueueHeldVision(scope,request,facts,raw),seen:unknown[]=[];
 const socketPath=join(dir,"central.sock");
 const server=createServer((c:Socket)=>{let buf="";c.on("error",()=>{});c.on("data",b=>{buf+=b.toString();if(!buf.endsWith("\n"))return;
  const x=JSON.parse(buf);seen.push(x);
  assert.equal(journal.unresolved()[0]?.phase,"intent");
  assert.equal(x.op,"reserve-vision-held");assert.equal(x.request.jobId,job.id);assert.equal(x.request.generation,generation);
  if(mode==="lost"){c.destroy();return;}
  if(mode==="cancelled")queue.cancelVision(scope,job.id);
  c.end(JSON.stringify({ok:true,value:mode==="denied"?null:{id:"lease1",jobId:job.id,workerId:"pc-a",expiresAt:Date.now()+30000}})+"\n");
 });});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(socketPath,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));});
 const runtime=createCreativeRuntime(queue,{enabled,central:{socketPath,token:"c".repeat(32)},broker:{socketPath:join(dir,"local.sock"),token:"l".repeat(32)},journal,
 conversation:{authorize:()=>false,grant:()=>null,ready:()=>false},resolveDelivery:()=>null,authorizeDelivery:()=>false,authorizeExecution:()=>false,
 registry:{store:registry,qualified:()=>true},remote:[{id:"pc-a",generation,broker:{socketPath:join(dir,"remote.sock"),token:"r".repeat(32)}}],
 visionAdmission:{facts:()=>facts,measure:(worker,generation)=>({worker,generation,tenantId:"alice",inputDigest,engine:"vision-cpu",qualified:true,guardianGreen:true,paid:false,observedAt:Date.now(),cpu:1,ramMiB:2048,storageMiB:3072})}});
 return {runtime,queue,journal,registry,job,seen,db,facts};
}
const signal=()=>new AbortController().signal;
test("held vision uses native queue registry and durable intent before socket; no executable claim",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const x=await setup(t,"held");assert.deepEqual(await x.runtime.reserveHeldVision(scope,x.job.id,signal()),{state:"held",executionAuthorized:false});
 assert.equal(x.journal.unresolved()[0]?.phase,"held");assert.equal(x.queue.readVision(scope,x.job.id).state,"vision-held");assert.equal(x.seen.length,1);
 await assert.rejects(x.runtime.reserveHeldVision(scope,x.job.id,signal()));assert.equal(x.seen.length,1);
});
test("socket loss preserves unresolved intent and refuses replay",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const x=await setup(t,"lost");assert.equal((await x.runtime.reserveHeldVision(scope,x.job.id,signal())).state,"reconciliation-required");
 assert.equal(x.journal.unresolved()[0]?.phase,"intent");await assert.rejects(x.runtime.reserveHeldVision(scope,x.job.id,signal()));assert.equal(x.seen.length,1);
});
test("cancellation during transport preserves actual receipt for reconciliation",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const x=await setup(t,"cancelled");assert.equal((await x.runtime.reserveHeldVision(scope,x.job.id,signal())).state,"reconciliation-required");
 assert.equal(x.journal.unresolved()[0]?.phase,"held");assert.equal(x.queue.readVision(scope,x.job.id).state,"cancelled");
});
test("central definitive denial recorded; disabled runtime never reserves",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const x=await setup(t,"denied");assert.equal((await x.runtime.reserveHeldVision(scope,x.job.id,signal())).state,"denied");assert.equal(x.journal.unresolved().length,0);
 const y=await setup(t,"held",false);assert.equal((await y.runtime.reserveHeldVision(scope,y.job.id,signal())).state,"disabled");assert.equal(y.seen.length,0);
});
test("corrupted descriptor, revoked grant or wrong owner cannot reach socket",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const x=await setup(t,"held");
 await assert.rejects(x.runtime.reserveHeldVision({...scope,tenantId:"bob"},x.job.id,signal()));
 x.facts.visionGrant=null;assert.equal((await x.runtime.reserveHeldVision(scope,x.job.id,signal())).state,"denied");
 x.db.prepare("UPDATE cm07_inputs SET bytes=? WHERE job_id=?").run(Buffer.from("bad"),x.job.id);
 await assert.rejects(x.runtime.reserveHeldVision(scope,x.job.id,signal()));assert.equal(x.seen.length,0);
});
