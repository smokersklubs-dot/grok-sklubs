import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeQueue,type WorkerOffer} from "../src/creative-compute-queue.js";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";

const units={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"contabo-linux",engines:["blender-cpu"],capacity:units,privateTenant:null,production:true,paid:false};
const scope={tenantId:"alice",projectId:"one"};
const limits={globalJobs:4,tenantJobs:4,tenantActive:1,maxRecords:10,capacity:units};
function setup(db:DatabaseSync,clock:()=>number){
 const q=createCreativeQueue(db,limits,()=>true,clock);
 const j=createCentralLeaseJournal(db,clock);
 return {q,j};
}
function claim(q:ReturnType<typeof createCreativeQueue>,key:string){
 const job=q.enqueue(scope,{key,operation:"blender-render",engine:"blender-cpu",inputDigest:"a".repeat(64),priority:0,units});
 assert.equal(q.claim(worker,1000)?.job.id,job.id);
 return job;
}
test("restart after central release reconciles only failed, never replay or success",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-recover-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"queue.db");let now=1000;
 let db=new DatabaseSync(file);const {q,j}=setup(db,()=>now);
 const a=claim(q,"one");
 j.intent(a.id,worker.id);j.held({id:"lease",jobId:a.id,workerId:worker.id,expiresAt:30000});
 j.launchIntent(a.id,worker.id,"lease");j.stopped(a.id,worker.id,"lease");
 j.beginRelease(a.id,worker.id,"lease");j.released(a.id,worker.id,"lease");
 db.close();now=5000;db=new DatabaseSync(file);try{
 const {q:k}=setup(db,()=>now);
 assert.equal(k.recoveryCandidates()[0]?.phase,"released");
 assert.equal(k.usage().cpu,1);
 assert.throws(()=>k.reconcileJournaled(a.id,"wrong-worker"));
 const recovered=k.reconcileJournaled(a.id,worker.id);
 assert.equal(recovered.state,"failed");assert.equal(recovered.artifact,null);
 assert.equal(k.usage().cpu,0);assert.equal(k.claim(worker),null);
 assert.throws(()=>k.reconcileJournaled(a.id,worker.id));
 }finally{db.close();}
});
test("ambiguous intent, held and launch-intent never free resources",t=>{
 for(const phase of ["intent","held","launch-intent"]){
  const db=new DatabaseSync(":memory:");try{
   let now=1000;const {q,j}=setup(db,()=>now);const a=claim(q,"one");
   j.intent(a.id,worker.id);
   if(phase!=="intent")j.held({id:"lease",jobId:a.id,workerId:worker.id,expiresAt:30000});
   if(phase==="launch-intent")j.launchIntent(a.id,worker.id,"lease");
   now=5000;assert.equal(q.recoveryCandidates().length,0);
   assert.throws(()=>q.reconcileJournaled(a.id,worker.id));assert.equal(q.usage().cpu,1);
  }finally{db.close();}
 }
});
test("pending release requires recorded acknowledgement; denied claims can reconcile",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const {q,j}=setup(db,()=>now);const a=claim(q,"one");
 j.intent(a.id,worker.id);j.held({id:"lease",jobId:a.id,workerId:worker.id,expiresAt:30000});j.beginRelease(a.id,worker.id,"lease");
 now=5000;assert.equal(q.recoveryCandidates()[0]?.phase,"release-pending");
 assert.throws(()=>q.reconcileJournaled(a.id,worker.id));assert.equal(q.usage().cpu,1);
 j.released(a.id,worker.id,"lease");q.reconcileJournaled(a.id,worker.id);
 const b=claim(q,"two");j.intent(b.id,worker.id);j.denied(b.id,worker.id);
 assert.equal(q.recoveryCandidates().length,0);
 now=9000;assert.equal(q.recoveryCandidates()[0]?.phase,"denied");
 assert.equal(q.reconcileJournaled(b.id,worker.id).state,"failed");
 assert.equal(q.usage().cpu,0);
});

test("runtime retries only release-pending on private central socket, refusal stays quarantined",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const {createServer}=await import("node:net");
 const dir=mkdtempSync(join(tmpdir(),"cm07-retry-"));
 const previous=process.env.DATA_DIR;
 process.env.DATA_DIR=dir;
 t.after(()=>{if(previous===undefined)delete process.env.DATA_DIR;else process.env.DATA_DIR=previous;rmSync(dir,{recursive:true,force:true});});
 const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const {q,j}=setup(db,()=>now);const a=claim(q,"one");
 j.intent(a.id,worker.id);j.held({id:"lease",jobId:a.id,workerId:worker.id,expiresAt:30000});
 j.beginRelease(a.id,worker.id,"lease");now=5000;
 let accepted=false;const seen:Record<string,unknown>[]=[];
 const path=join(dir,"authority.sock");
 const server=createServer(conn=>{let input="";conn.on("data",b=>{input+=b.toString();if(input.endsWith("\n")){
  seen.push(JSON.parse(input));conn.end(JSON.stringify(accepted?{ok:true,value:true}:{ok:false,error:"refused"})+"\n");
 }});});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(path,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));});
 const runtime=createCreativeRuntime(q,{enabled:true,central:{socketPath:path,token:"c".repeat(32)},broker:{socketPath:join(dir,"broker.sock"),token:"b".repeat(32)},journal:j,conversation:{authorize:()=>false,grant:()=>null,ready:()=>false},resolveDelivery:()=>null,authorizeDelivery:()=>false,authorizeExecution:()=>false});
 const signal=new AbortController().signal;
 assert.equal((await runtime.recoverInterrupted(signal)).reconciled,0);
 assert.equal(q.read(scope,a.id).state,"quarantined");assert.equal(q.usage().cpu,1);
 accepted=true;
 // Recovery is automatic before dispatch, even with no registered worker.
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 assert.equal(q.read(scope,a.id).state,"failed");assert.equal(q.usage().cpu,0);
 assert.deepEqual(seen.map(x=>x.op),["release","release"]);
 assert.ok(seen.every(x=>x.leaseId==="lease"&&x.jobId===a.id));
});

test("runtime cannot claim work without a fresh qualified matching Contabo session",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-mandatory-registry-"));
 const previous=process.env.DATA_DIR;process.env.DATA_DIR=dir;
 t.after(()=>{if(previous===undefined)delete process.env.DATA_DIR;else process.env.DATA_DIR=previous;rmSync(dir,{recursive:true,force:true});});
 const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
 const {createCreativeWorkerRegistry}=await import("../src/creative-compute-worker-registry.js");
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const {q,j}=setup(db,()=>now);
 const store=createCreativeWorkerRegistry(db,()=>now,1000);
 const config={enabled:true,central:{socketPath:join(dir,"authority.sock"),token:"c".repeat(32)},broker:{socketPath:join(dir,"broker.sock"),token:"b".repeat(32)},journal:j,conversation:{authorize:()=>false,grant:()=>null,ready:()=>true},resolveDelivery:()=>null,authorizeDelivery:()=>false,authorizeExecution:()=>false};
 const job=q.enqueue(scope,{key:"gate",operation:"blender-render",engine:"blender-cpu",inputDigest:"a".repeat(64),priority:0,units});
 const signal=new AbortController().signal;
 const absent=createCreativeRuntime(q,config);
 assert.equal((await absent.runOne(signal)).state,"disabled");
 let qualified=false;
 const runtime=createCreativeRuntime(q,{...config,registry:{store,qualified:()=>qualified}});
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 const key=store.provision({...worker,engines:["blender-cpu","godot-linux"]});
 const session=store.connect(worker.id,key);store.heartbeat(worker.id,key,session,1,true);
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 qualified=true;now=2001;
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 const next=store.connect(worker.id,key);
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 store.heartbeat(worker.id,key,next,1,true);
 store.revoke(worker.id);
 assert.equal((await runtime.runOne(signal)).state,"disabled");
 assert.equal(q.read(scope,job.id).state,"queued");
 assert.equal(q.usage().cpu,0);
});

test("remote release recovery uses original durable generation after restart, never current session",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const {createServer}=await import("node:net");
 const dir=mkdtempSync(join(tmpdir(),"cm07-old-session-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
 const db=new DatabaseSync(join(dir,"queue.db"));t.after(()=>db.close());
 let now=1000;const {q,j}=setup(db,()=>now);
 const remote={...worker,id:"linux-a"};
 const old="a".repeat(64),next="b".repeat(64);
 const add=(key:string,gen:string|null)=>{
  const job=q.enqueue(scope,{key,operation:"blender-render",engine:"blender-cpu",inputDigest:"a".repeat(64),priority:0,units});
  assert.equal(q.claim(remote,1000)?.job.id,job.id);
  j.intent(job.id,remote.id,gen);j.held({id:"lease-"+key,jobId:job.id,workerId:remote.id,expiresAt:30000});
  j.beginRelease(job.id,remote.id,"lease-"+key);return job;
 };
 const a=add("old",old);now=5000;
 let accepted=false;const seen:Record<string,unknown>[]=[];const path=join(dir,"authority.sock");
 const server=createServer(conn=>{let input="";conn.on("data",b=>{input+=b.toString();if(input.endsWith("\n")){
  seen.push(JSON.parse(input));conn.end(JSON.stringify(accepted?{ok:true,value:true}:{ok:false,error:"refused"})+"\n");
 }});});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(path,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));});
 const runtime=createCreativeRuntime(q,{enabled:true,central:{socketPath:path,token:"c".repeat(32)},broker:{socketPath:join(dir,"local.sock"),token:"b".repeat(32)},journal:j,conversation:{authorize:()=>false,grant:()=>null,ready:()=>false},resolveDelivery:()=>null,authorizeDelivery:()=>false,authorizeExecution:()=>false,remote:[{id:remote.id,generation:next,broker:{socketPath:join(dir,"remote.sock"),token:"r".repeat(32)}}]});
 const signal=new AbortController().signal;
 assert.equal((await runtime.recoverInterrupted(signal)).reconciled,0);assert.equal(q.usage().cpu,1);
 accepted=true;
 assert.equal((await runtime.recoverInterrupted(signal)).reconciled,1);assert.equal(q.usage().cpu,0);
 assert.equal(q.read(scope,a.id).state,"failed");
 assert.ok(seen.length===2&&seen.every(x=>x.generation===old&&x.op==="release-remote"));
 const legacy=add("legacy",null);now=9000;
 assert.equal((await runtime.recoverInterrupted(signal)).reconciled,0);
 assert.equal(q.read(scope,legacy.id).state,"quarantined");assert.equal(q.usage().cpu,1);assert.equal(seen.length,2);
});
