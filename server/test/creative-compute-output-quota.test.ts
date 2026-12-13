import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createCreativeQueue,CM07_OUTPUT_RESERVATION_BYTES as slot,type WorkerOffer} from "../src/creative-compute-queue.js";
const a={tenantId:"alice",projectId:"one"},b={tenantId:"bob",projectId:"one"},units={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"linux",engines:["blender-cpu"],capacity:units,privateTenant:null,production:true,paid:false};
const limits={globalJobs:8,tenantJobs:4,tenantActive:1,maxRecords:20,capacity:units,tenantOutputBytes:slot,globalOutputBytes:2*slot};
const spec=(key:string)=>({key,operation:"blender-render" as const,engine:"blender-cpu" as const,inputDigest:"a".repeat(64),priority:0 as const,units});
test("default zero capacity refuses storage-aware claim",t=>{const db=new DatabaseSync(":memory:");t.after(()=>db.close());const q=createCreativeQueue(db,{...limits,tenantOutputBytes:0,globalOutputBytes:0},()=>true);q.enqueue(a,spec("a"));assert.equal(q.claim(worker,30000,true),null);assert.equal(q.usage().cpu,0);});
test("tenant quota spans projects, retained results and restarts",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-output-quota-")),file=join(dir,"queue.db");t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(file);const q=createCreativeQueue(db,limits,()=>true);
 const j=q.enqueue(a,spec("a"));const c=q.claim(worker,30000,true)!;assert.equal(c.job.id,j.id);q.start(j.id,worker,c.token);q.finish(j.id,worker.id,c.token,"succeeded","b".repeat(64),true);
 q.enqueue({...a,projectId:"other"},spec("next"));assert.equal(q.claim(worker,30000,true),null);assert.equal(q.outputStorage(a).usedBytes,slot);db.close();
 const db2=new DatabaseSync(file);try{const q2=createCreativeQueue(db2,limits,()=>true);assert.equal(q2.outputStorage(a).usedBytes,slot);assert.equal(q2.outputStorage(b).usedBytes,0);
 const j2=q2.enqueue(b,spec("b"));const c2=q2.claim(worker,30000,true)!;assert.equal(c2.job.id,j2.id);q2.finish(j2.id,worker.id,c2.token,"failed",null,true);
 q2.enqueue({tenantId:"carol",projectId:"one"},spec("c"));assert.equal(q2.claim(worker,30000,true),null);assert.throws(()=>createCreativeQueue(db2,{...limits,globalOutputBytes:3*slot}));
 }finally{db2.close();}
});
test("uncertain jobs keep output hold, legacy dispatched rows conservatively backfilled",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-output-legacy-")),file=join(dir,"queue.db");t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let now=1000;const db=new DatabaseSync(file),q=createCreativeQueue(db,limits,()=>true,()=>now);const j=q.enqueue(a,spec("a"));const c=q.claim(worker,1000)!;q.start(j.id,worker,c.token);now+=2000;q.recover();db.close();
 const db2=new DatabaseSync(file);try{const k=createCreativeQueue(db2,limits,()=>true,()=>now);assert.equal(k.outputStorage(a).usedBytes,slot);assert.equal(k.read(a,j.id).state,"quarantined");k.reconcileStopped(j.id,worker.id,true);k.enqueue(a,spec("a2"));assert.equal(k.claim(worker,30000,true),null);}finally{db2.close();}
});
