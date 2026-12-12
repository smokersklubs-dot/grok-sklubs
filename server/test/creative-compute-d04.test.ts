import test from "node:test";
import assert from "node:assert/strict";
import {parseD04Observation,d04AllowsCandidate,parseCentralCapabilities,createD04GuardianPort,readDistributedResourceStatus} from "../src/creative-compute-integration.js";
const now=100000;
const raw={enabled:true,state:"green",since:99,idle:.4,mem_available_gib:21,load1:3,sampled_at_ms:now-15000,sample_interval_ms:15000};
test("actual D04 sample clock, not state-change time",()=>{const g=parseD04Observation(raw)!;assert.equal(g.observedAt,85000);assert.equal(d04AllowsCandidate(g,now),true);assert.equal(d04AllowsCandidate(g,now+15001),false);});
test("legacy unclocked, disabled, stale and non-green snapshots deny admission",()=>{for(const patch of [{sampled_at_ms:undefined},{sample_interval_ms:undefined},{sampled_at_ms:now+1},{enabled:false},{state:"orange"},{state:"red"},{idle:null},{mem_available_gib:null},{sample_interval_ms:90000}])assert.equal(d04AllowsCandidate(parseD04Observation({...raw,...patch})??undefined,now),false);});
test("existing authenticated capability response exposes optional actual Guardian data",async()=>{const snapshot=parseCentralCapabilities({version:"0.9.4",api_version:"1",client:"sklubot",engine_reachable:true,queued:0,active:0,concurrency:1,guard:raw},"sklubot");const result=await createD04GuardianPort(async()=>snapshot,()=>now)(new AbortController().signal);assert.equal(result.creativeCpuAllowed,true);assert.equal(result.observedAt,85000);assert.equal(result.maxAgeMs,30000);});
test("no fabricated fresh time for legacy Guardian",async()=>{const snapshot=parseCentralCapabilities({version:"0.9.4",api_version:"1",client:"sklubot",engine_reachable:true,queued:0,active:0,concurrency:1,guard:{...raw,sampled_at_ms:undefined}},"sklubot");const result=await createD04GuardianPort(async()=>snapshot,()=>now)(new AbortController().signal);assert.equal(result.creativeCpuAllowed,false);assert.equal(result.observedAt,0);});


const queue={resourceSnapshot:()=>({observedAt:now,queued:2,priorityQueued:1,reservedJobs:0,quarantined:0,expiredUnreconciled:0,capacity:{cpu:2,ramMiB:512,gpu:0,vramMiB:0},reserved:{cpu:0,ramMiB:0,gpu:0,vramMiB:0},remaining:{cpu:2,ramMiB:512,gpu:0,vramMiB:0},executionAuthorized:false as const})};
test("supervisor view distinguishes measured guardian from logical reservations and unknown GPU",async()=>{
 const central=async()=>parseCentralCapabilities({version:"0.9.4",api_version:"1",client:"sklubot",engine_reachable:true,queued:0,active:0,concurrency:1,guard:raw},"sklubot");
 const v=await readDistributedResourceStatus(queue,{central},{now:()=>now});
 assert.equal(v.central.status,"reachable");assert.equal(v.guardian.cpuCandidate,true);
 assert.equal(v.guardian.idle,.4);assert.equal(v.power.state,"unknown");assert.equal(v.power.gpuCandidate,false);
 assert.equal(v.queue.queued,2);assert.equal(v.physicalInventoryVerified,false);assert.equal(v.executionAuthorized,false);
 const stale=await readDistributedResourceStatus(queue,{central,power:async()=>({observedAt:now,healthy:true,gpuAllowed:true})},{now:()=>now+31000});
 assert.equal(stale.guardian.state,"unknown");assert.equal(stale.power.state,"unknown");
});
test("central outage cannot fabricate a healthy resource snapshot",async()=>{
 const v=await readDistributedResourceStatus(queue,{central:async()=>{throw Error("offline");}},{now:()=>now});
 assert.equal(v.central.status,"unknown");assert.equal(v.guardian.cpuCandidate,false);assert.equal(v.executionAuthorized,false);
 assert.equal(v.queue.queued,2);
});

test("supervisor uses the supplied native registry aggregate, never grants resources",async()=>{
 const central=async()=>parseCentralCapabilities({version:"0.9.4",api_version:"1",client:"sklubot",engine_reachable:true,queued:0,active:0,concurrency:1,guard:raw},"sklubot");
 const registry={status:()=>({registered:2,online:1,revoked:0,executionAuthorized:false,tenant:"private"})};
 const view=await readDistributedResourceStatus(queue,{central},{now:()=>now,registry});
 assert.deepEqual(view.workers,{status:"available",registered:2,online:1,revoked:0,executionAuthorized:false});
 assert.equal(view.executionAuthorized,false);assert.equal(view.physicalInventoryVerified,false);
 const missing=await readDistributedResourceStatus(queue,{central},{now:()=>now});
 assert.equal(missing.workers.status,"unknown");assert.equal(missing.workers.online,null);
});
