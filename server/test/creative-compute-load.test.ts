import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {performance} from "node:perf_hooks";
import {createCreativeQueue,type QueueLimits,type WorkerOffer} from "../src/creative-compute-queue.js";
const units={cpu:1,ramMiB:128,gpu:0,vramMiB:0};
const limits:QueueLimits={globalJobs:100,tenantJobs:2,tenantActive:1,maxRecords:500,capacity:{cpu:4,ramMiB:512,gpu:0,vramMiB:0}};
const worker:WorkerOffer={id:"synthetic-linux",engines:["blender-cpu"],capacity:limits.capacity,privateTenant:null,production:true,paid:false};
const scope=(i:number)=>({tenantId:"tenant-"+i,projectId:"project"});
for(const count of [1,5,10,25,100]){
 test("synthetic persisted queue load: "+count+" tenants",t=>{
  const dir=mkdtempSync(join(tmpdir(),"cm07-load-"));const db=new DatabaseSync(join(dir,"queue.db"));t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  const q=createCreativeQueue(db,limits,()=>true),started=performance.now();
  for(let i=0;i<count;i++)q.enqueue(scope(i),{key:"one",operation:"blender-render",engine:"blender-cpu",inputDigest:"a".repeat(64),priority:0,units});
  const unique=new Set<string>();let peak=0;
  while(unique.size<count){
   const batch=[];
   for(let i=0;i<5;i++){const c=q.claim(worker);if(!c)break;assert.equal(unique.has(c.job.id),false);unique.add(c.job.id);q.start(c.job.id,worker,c.token);batch.push(c);}
   assert.ok(batch.length>0&&batch.length<=4);peak=Math.max(peak,q.usage().cpu);
   assert.ok(q.usage().cpu<=4&&q.usage().ramMiB<=512);
   for(const c of batch){q.heartbeat(c.job.id,worker.id,c.token,50);q.finish(c.job.id,worker.id,c.token,"failed",null,true);}
  }
  assert.equal(q.usage().cpu,0);
  for(let i=0;i<count;i++){const list=q.list(scope(i));assert.equal(list.length,1);assert.equal(list[0].state,"failed");assert.equal(list[0].tenant,scope(i).tenantId);}
  console.log(JSON.stringify({kind:"synthetic-queue-only",tenants:count,jobs:unique.size,peakSlots:peak,elapsedMs:Math.round(performance.now()-started),productionQualified:false}));
 });
}
