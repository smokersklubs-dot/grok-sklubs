import test,{type TestContext} from "node:test";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeQueue,type QueueLimits,type WorkerOffer} from "../src/creative-compute-queue.js";
const a={tenantId:"alice",projectId:"one"}, b={tenantId:"bob",projectId:"one"};
const cpu={cpu:1,ramMiB:256,gpu:0,vramMiB:0};
const limits:QueueLimits={globalJobs:8,tenantJobs:4,tenantActive:1,maxRecords:20,capacity:{cpu:2,ramMiB:512,gpu:1,vramMiB:8192}};
const worker:WorkerOffer={id:"linux",engines:["blender-cpu"],capacity:limits.capacity,privateTenant:null,production:true,paid:false};
const spec=(key:string,priority:0|1=0)=>({key,priority,operation:"blender-render" as const,engine:"blender-cpu" as const,inputDigest:"a".repeat(64),units:cpu});
function fixture(t:TestContext){const db=new DatabaseSync(":memory:");t.after(()=>db.close());let now=10000;return {db,q:createCreativeQueue(db,limits,()=>true,()=>now),advance:(ms:number)=>{now+=ms;}};}
test("durable queue idempotency and mismatch refusal",t=>{const {q}=fixture(t);const j=q.enqueue(a,spec("x"));assert.equal(q.enqueue(a,spec("x")).id,j.id);assert.throws(()=>q.enqueue(a,{...spec("x"),inputDigest:"b".repeat(64)}));});
test("project and tenant isolation",t=>{const {q}=fixture(t);const j=q.enqueue(a,spec("x"));for(const s of [b,{...a,projectId:"two"}]){assert.throws(()=>q.read(s,j.id));assert.throws(()=>q.cancel(s,j.id));assert.equal(q.list(s).length,0);}});
test("per-tenant pending quota",t=>{const {q}=fixture(t);for(let i=0;i<4;i++)q.enqueue(a,spec(String(i)));assert.throws(()=>q.enqueue(a,spec("extra")));assert.ok(q.enqueue(b,spec("ok")));});
test("global pending quota",t=>{const {q}=fixture(t);for(const s of [a,b])for(let i=0;i<4;i++)q.enqueue(s,spec(String(i)));assert.throws(()=>q.enqueue({tenantId:"carol",projectId:"one"},spec("extra")));});
test("fair allocation and global resource cap",t=>{const {q}=fixture(t);q.enqueue(a,spec("a",1));q.enqueue(a,spec("b",1));q.enqueue(b,spec("c"));assert.equal(q.claim(worker)?.job.tenant,"alice");assert.equal(q.claim(worker)?.job.tenant,"bob");assert.equal(q.claim(worker),null);assert.equal(q.usage().cpu,2);});
test("priority inside a tenant and fair next turn",t=>{const {q}=fixture(t);q.enqueue(a,spec("low"));const high=q.enqueue(a,spec("high",1));q.enqueue(b,spec("b"));const x=q.claim(worker)!;assert.equal(x.job.id,high.id);q.finish(x.job.id,worker.id,x.token,"failed",null,true);assert.equal(q.claim(worker)?.job.tenant,"bob");});
test("admission default deny and recheck before start",t=>{const {db}=fixture(t);let allow=false;const q=createCreativeQueue(db,limits,()=>allow);q.enqueue(a,spec("a"));assert.equal(q.claim(worker),null);allow=true;const x=q.claim(worker)!;allow=false;assert.throws(()=>q.start(x.job.id,worker,x.token));});
test("private, paid and unqualified workers excluded",t=>{const {q}=fixture(t);q.enqueue(a,spec("a"));for(const w of [{...worker,privateTenant:"bob"},{...worker,paid:true},{...worker,production:false},{...worker,engines:[]}]){if(w.paid||!w.production)assert.throws(()=>q.claim(w));else assert.equal(q.claim(w),null);}});
test("cancel queued immediately, active retains resource until stop",t=>{const {q}=fixture(t);const j=q.enqueue(a,spec("a"));assert.equal(q.cancel(a,j.id).state,"cancelled");q.enqueue(a,spec("b"));const x=q.claim(worker)!;q.start(x.job.id,worker,x.token);assert.equal(q.cancel(a,x.job.id).state,"cancel-requested");assert.equal(q.usage().cpu,1);assert.throws(()=>q.finish(x.job.id,worker.id,x.token,"cancelled",null,false));q.finish(x.job.id,worker.id,x.token,"cancelled",null,true);assert.equal(q.usage().cpu,0);});
test("expired work quarantined with capacity retained and no automatic replay",t=>{const {q,advance}=fixture(t);q.enqueue(a,spec("x"));const x=q.claim(worker,1000)!;q.start(x.job.id,worker,x.token);advance(1001);assert.equal(q.recover(),1);assert.equal(q.read(a,x.job.id).state,"quarantined");assert.equal(q.usage().cpu,1);assert.equal(q.claim(worker),null);assert.throws(()=>q.finish(x.job.id,worker.id,x.token,"failed",null,true));assert.throws(()=>q.reconcileStopped(x.job.id,worker.id,false));q.reconcileStopped(x.job.id,worker.id,true);assert.equal(q.usage().cpu,0);});
test("fencing, monotonic progress and verified output metadata",t=>{const {q}=fixture(t);q.enqueue(a,spec("x"));const x=q.claim(worker)!;assert.throws(()=>q.start(x.job.id,worker,"f".repeat(64)));q.start(x.job.id,worker,x.token);q.heartbeat(x.job.id,worker.id,x.token,50);assert.throws(()=>q.heartbeat(x.job.id,worker.id,x.token,49));assert.throws(()=>q.finish(x.job.id,worker.id,x.token,"succeeded",null,true));const j=q.finish(x.job.id,worker.id,x.token,"succeeded","c".repeat(64),true);assert.equal(j.progress,100);assert.equal(j.artifact,"c".repeat(64));assert.equal(Object.hasOwn(j,"fence"),false);});
test("unsupported engine and GPU quota mismatch rejected",t=>{const {q}=fixture(t);assert.throws(()=>q.enqueue(a,{...spec("x"),engine:"nedo-cuda"}));assert.throws(()=>q.enqueue(a,{...spec("y"),engine:"blender-gpu"}));});
test("two SQLite connections share reservation and recover persistent state",t=>{const dir=mkdtempSync(join(tmpdir(),"cm07-"));const file=join(dir,"queue.db");const db1=new DatabaseSync(file),db2=new DatabaseSync(file);t.after(()=>{db1.close();db2.close();rmSync(dir,{recursive:true,force:true});});const lim={...limits,capacity:cpu};const q1=createCreativeQueue(db1,lim,()=>true),q2=createCreativeQueue(db2,lim,()=>true);const j=q1.enqueue(a,spec("a"));q2.enqueue(b,spec("b"));const x=q1.claim(worker)!;assert.equal(q2.read(a,j.id).state,"leased");assert.equal(q2.claim(worker),null);q2.finish(x.job.id,worker.id,x.token,"failed",null,true);assert.equal(q1.claim(worker)?.job.tenant,"bob");});

test("conflicting dispatcher quotas rejected",t=>{const {db}=fixture(t);assert.throws(()=>createCreativeQueue(db,{...limits,tenantActive:2},()=>true));});
test("independent processes contend for one persisted resource slot",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-race-"));const file=join(dir,"queue.db");const db=new DatabaseSync(file);
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 const lim={...limits,capacity:cpu};const q=createCreativeQueue(db,lim,()=>true);
 q.enqueue(a,spec("a"));q.enqueue(b,spec("b"));
 const mod=new URL("../src/creative-compute-queue.ts",import.meta.url).href;
 const script='import {DatabaseSync} from "node:sqlite"; const [mod,file,limits,worker]=process.argv.slice(1);const {createCreativeQueue}=await import(mod); const db=new DatabaseSync(file);const q=createCreativeQueue(db,JSON.parse(limits),()=>true);console.log(q.claim(JSON.parse(worker))?"claimed":"blocked");db.close();';
 const run=()=>promisify(execFile)(process.execPath,["--import","tsx","--input-type=module","-e",script,mod,file,JSON.stringify(lim),JSON.stringify(worker)],{timeout:15000});
 const out=await Promise.all([run(),run()]);assert.deepEqual(out.map(x=>x.stdout.trim()).sort(),["blocked","claimed"]);assert.equal(q.usage().cpu,1);
});
test("queued job persists across connection close and reopen",t=>{const dir=mkdtempSync(join(tmpdir(),"cm07-restart-"));const file=join(dir,"queue.db");t.after(()=>rmSync(dir,{recursive:true,force:true}));const db1=new DatabaseSync(file);const j=createCreativeQueue(db1,limits).enqueue(a,spec("a"));db1.close();const db2=new DatabaseSync(file);try{const q=createCreativeQueue(db2,limits,()=>true);assert.equal(q.read(a,j.id).state,"queued");assert.equal(q.claim(worker)?.job.id,j.id);}finally{db2.close();}});


test("resource telemetry retains expired reservations, distinguishes priority, and exposes no tenant identifiers",t=>{
 const {q,advance}=fixture(t);
 const job=q.enqueue(a,spec("private-job"));
 const claim=q.claim(worker,1000)!;q.enqueue(b,spec("priority",1));
 assert.equal(claim.job.id,job.id);
 advance(1001);
 const snapshot=q.resourceSnapshot();
 assert.equal(snapshot.queued,1);assert.equal(snapshot.priorityQueued,1);
 assert.equal(snapshot.reservedJobs,1);assert.equal(snapshot.expiredUnreconciled,1);
 assert.equal(snapshot.quarantined,0);assert.equal(snapshot.reserved.cpu,1);
 assert.equal(snapshot.remaining.cpu,1);assert.equal(snapshot.executionAuthorized,false);
 assert.equal(q.read(a,job.id).state,"leased","telemetry never mutates the queue");
 for(const secret of [job.id,claim.token,a.tenantId,b.tenantId,worker.id,"private-job"])
  assert.equal(JSON.stringify(snapshot).includes(secret),false);
 q.recover();
 assert.equal(q.resourceSnapshot().quarantined,1);
 assert.equal(q.resourceSnapshot().reserved.cpu,1);
 q.reconcileStopped(job.id,worker.id,true);
 assert.equal(q.resourceSnapshot().reserved.cpu,0);
});

test("same-millisecond jobs use persisted arrival sequence rather than random UUID",t=>{const {q}=fixture(t);const first=q.enqueue(a,spec("first"));const second=q.enqueue(b,spec("second"));const c=q.claim(worker)!;assert.equal(c.job.id,first.id);q.finish(c.job.id,worker.id,c.token,"failed",null,true);assert.equal(q.claim(worker)?.job.id,second.id);});

test("persistent input byte quotas span tenant projects and survive reopen",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-input-quota-"));const file=join(dir,"queue.db");
 const lim={...limits,tenantInputBytes:8};
 const payload=Buffer.from("12345678");
 const payloadSpec={...spec("one"),inputDigest:"ef797c8118f02dfb649607dd5d3f8c7623048c9c063d532cc95c5ed7a898a64f"};
 const db1=new DatabaseSync(file);const q1=createCreativeQueue(db1,lim,()=>true);
 try{
  const first=q1.enqueue(a,payloadSpec,payload);
  assert.equal(q1.enqueue(a,payloadSpec,payload).id,first.id);
  assert.deepEqual(q1.inputStorage(a),{usedBytes:8,limitBytes:8,remainingBytes:0});
  assert.throws(()=>q1.enqueue({...a,projectId:"other"},payloadSpec,payload));
  q1.cancel(a,first.id);
  assert.equal(q1.inputStorage(a).usedBytes,8);
  assert.equal(q1.inputStorage(b).usedBytes,0);
 }finally{db1.close();}
 const db2=new DatabaseSync(file);
 try{
  const q2=createCreativeQueue(db2,lim,()=>true);
  assert.equal(q2.inputStorage(a).usedBytes,8);
  assert.throws(()=>q2.enqueue(a,{...payloadSpec,key:"two"},payload));
  assert.ok(q2.enqueue(b,payloadSpec,payload));
  assert.throws(()=>createCreativeQueue(db2,{...lim,tenantInputBytes:16}));
 }finally{db2.close();rmSync(dir,{recursive:true,force:true});}
});
