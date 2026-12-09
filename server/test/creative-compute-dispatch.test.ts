import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";
import {createCreativeQueue,type WorkerOffer} from "../src/creative-compute-queue.js";
import {createCreativeDispatcher,type DispatcherPorts} from "../src/creative-compute-dispatch.js";
const scope={tenantId:"alice",projectId:"one"};
const capacity={cpu:1,ramMiB:256,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"linux",engines:["blender-cpu"],capacity,privateTenant:null,production:true,paid:false};
const input=Buffer.from(JSON.stringify({version:1,operation:"blender-render",shape:"sphere",color:"#aaccee",size:128,frames:4,format:"glb"}));
function fixture(t:TestContext){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const q=createCreativeQueue(db,{globalJobs:2,tenantJobs:2,tenantActive:1,maxRecords:10,capacity},()=>true);
 const j=q.enqueue(scope,{key:"one",operation:"blender-render",engine:"blender-cpu",inputDigest:createHash("sha256").update(input).digest("hex"),priority:0,units:capacity});
 const calls:string[]=[];
 const ports:DispatcherPorts={acquire:async(job,w)=>{calls.push("acquire");return {id:"lease",jobId:job.id,workerId:w.id,expiresAt:Date.now()+60000};},renew:async l=>({...l,expiresAt:Date.now()+60000}),release:async()=>{calls.push("release");},readInput:async()=>input,run:async()=>{calls.push("run");return {exitCode:0};},stopAndConfirm:async()=>{calls.push("stop");return true;},verifyAndStage:async()=>{calls.push("verify");return "f".repeat(64);}};
 const journal=createCentralLeaseJournal(db);
 return {q,j,ports,calls,journal,run:()=>createCreativeDispatcher(q,ports,{enabled:true,tickMs:10,journal}).runOne(worker)};
}
test("disabled by default",async t=>{const f=fixture(t);assert.equal((await createCreativeDispatcher(f.q,f.ports).runOne(worker)).state,"disabled");assert.equal(f.q.read(scope,f.j.id).state,"queued");});
test("success only after stop and independent artifact verification",async t=>{const f=fixture(t);assert.equal((await f.run()).state,"succeeded");assert.deepEqual(f.calls,["acquire","run","stop","verify","release"]);assert.equal(f.q.usage().cpu,0);});
test("central denial does not run",async t=>{const f=fixture(t);f.ports.acquire=async()=>null;assert.equal((await f.run()).state,"failed");assert.deepEqual(f.calls,[]);});
test("ambiguous central acquisition quarantines",async t=>{const f=fixture(t);f.ports.acquire=async()=>{throw Error("lost");};assert.equal((await f.run()).state,"quarantined");assert.equal(f.q.usage().cpu,1);});
test("wrong input digest blocks launch",async t=>{const f=fixture(t);f.ports.readInput=async()=>Buffer.from("other");assert.equal((await f.run()).state,"failed");assert.deepEqual(f.calls,["acquire","release"]);});
test("unconfirmed stop retains reservation",async t=>{const f=fixture(t);f.ports.stopAndConfirm=async()=>false;assert.equal((await f.run()).state,"quarantined");assert.equal(f.q.usage().cpu,1);assert.deepEqual(f.calls,["acquire","run"]);});
test("verification failure never succeeds",async t=>{const f=fixture(t);f.ports.verifyAndStage=async()=>{throw Error("invalid");};assert.equal((await f.run()).state,"failed");assert.equal(f.q.read(scope,f.j.id).artifact,null);assert.ok(f.calls.includes("release"));});
test("cancel during execution stops and does not deliver",async t=>{const f=fixture(t);f.ports.run=async()=>{f.q.cancel(scope,f.j.id);return {exitCode:0};};assert.equal((await f.run()).state,"cancelled");assert.deepEqual(f.calls,["acquire","stop","release"]);});
test("lease identity mismatch is not trusted",async t=>{const f=fixture(t);f.ports.acquire=async()=>({id:"lease",jobId:"other",workerId:worker.id,expiresAt:Date.now()+60000});assert.equal((await f.run()).state,"quarantined");assert.equal(f.q.usage().cpu,1);});

test("enabled dispatcher without durable lease journal cannot claim",async t=>{const f=fixture(t);assert.equal((await createCreativeDispatcher(f.q,f.ports,{enabled:true}).runOne(worker)).state,"disabled");assert.equal(f.q.read(scope,f.j.id).state,"queued");});
test("release failure persists unresolved central hold and retains queue capacity",async t=>{const f=fixture(t);f.ports.release=async()=>{throw Error("lost acknowledgement");};assert.equal((await f.run()).state,"quarantined");assert.equal(f.q.usage().cpu,1);assert.equal(f.journal.unresolved()[0]?.phase,"release-pending");});
test("unknown acquire is recorded before remote side effect",async t=>{const f=fixture(t);f.ports.acquire=async()=>{assert.equal(f.journal.unresolved()[0]?.phase,"intent");throw Error("unknown");};assert.equal((await f.run()).state,"quarantined");assert.equal(f.journal.unresolved()[0]?.phase,"intent");});
test("confirmed release is recorded before local capacity returns",async t=>{const f=fixture(t);f.ports.release=async()=>{assert.equal(f.q.usage().cpu,1);assert.equal(f.journal.unresolved()[0]?.phase,"release-pending");};assert.equal((await f.run()).state,"succeeded");assert.equal(f.journal.unresolved().length,0);assert.equal(f.q.usage().cpu,0);});

test("central revocation after input read prevents worker launch",async t=>{const f=fixture(t);f.ports.renew=async()=>null;assert.equal((await f.run()).state,"failed");assert.deepEqual(f.calls,["acquire","release"]);});
test("central revocation after fast worker stop prevents artifact staging",async t=>{const f=fixture(t);f.ports.renew=async l=>f.calls.includes("stop")?null:{...l,expiresAt:Date.now()+60000};assert.equal((await f.run()).state,"failed");assert.deepEqual(f.calls,["acquire","run","stop","release"]);assert.equal(f.q.read(scope,f.j.id).artifact,null);});
test("central revocation during staging prevents success and delivery eligibility",async t=>{const f=fixture(t);f.ports.renew=async l=>f.calls.includes("verify")?null:{...l,expiresAt:Date.now()+60000};assert.equal((await f.run()).state,"failed");assert.equal(f.q.read(scope,f.j.id).artifact,null);assert.deepEqual(f.calls,["acquire","run","stop","verify","release"]);});
test("external abort during staging never commits success",async t=>{const f=fixture(t),abort=new AbortController();f.ports.verifyAndStage=async()=>{abort.abort();return "f".repeat(64);};const d=createCreativeDispatcher(f.q,f.ports,{enabled:true,tickMs:10,journal:f.journal});assert.equal((await d.runOne(worker,abort.signal)).state,"failed");assert.equal(f.q.read(scope,f.j.id).artifact,null);});

test("revoked grant before acquisition never reserves or runs",async t=>{const f=fixture(t);const d=createCreativeDispatcher(f.q,f.ports,{enabled:true,tickMs:10,journal:f.journal,authorizeExecution:()=>false});assert.equal((await d.runOne(worker)).state,"failed");assert.deepEqual(f.calls,[]);assert.equal(f.q.usage().cpu,0);});
test("grant revoked while worker runs forces stop and no artifact",async t=>{const f=fixture(t);let allowed=true;f.ports.run=async()=>{f.calls.push("run");allowed=false;return new Promise<{exitCode:number}>(()=>{});};const d=createCreativeDispatcher(f.q,f.ports,{enabled:true,tickMs:10,journal:f.journal,authorizeExecution:()=>allowed});assert.equal((await d.runOne(worker)).state,"failed");assert.deepEqual(f.calls,["acquire","run","stop","release"]);assert.equal(f.q.read(scope,f.j.id).artifact,null);});
test("grant revoked during verification refuses success",async t=>{const f=fixture(t);const d=createCreativeDispatcher(f.q,f.ports,{enabled:true,tickMs:10,journal:f.journal,authorizeExecution:()=>!f.calls.includes("verify")});assert.equal((await d.runOne(worker)).state,"failed");assert.equal(f.q.read(scope,f.j.id).artifact,null);});
test("grant revoked during central release refuses success without leaking capacity",async t=>{const f=fixture(t);const d=createCreativeDispatcher(f.q,f.ports,{enabled:true,tickMs:10,journal:f.journal,authorizeExecution:()=>!f.calls.includes("release")});assert.equal((await d.runOne(worker)).state,"failed");assert.equal(f.q.usage().cpu,0);assert.equal(f.journal.unresolved().length,0);assert.equal(f.q.read(scope,f.j.id).artifact,null);});
