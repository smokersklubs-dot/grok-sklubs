import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeWorkerRegistry} from "../src/creative-compute-worker-registry.js";
import {selectCreativeCompute,type AdmissionFacts} from "../src/creative-compute-policy.js";

const profile={id:"linux-a",privateTenant:null,capacity:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0},engines:["blender-cpu","godot-linux"] as const};
test("operator provision, authenticated heartbeat, stale and revoked workers",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const r=createCreativeWorkerRegistry(db,()=>now,1000);
 const key=r.provision(profile);assert.throws(()=>r.provision(profile));
 assert.throws(()=>r.connect(profile.id,"0".repeat(64)));
 const session=r.connect(profile.id,key);
 assert.equal(r.eligible(profile.id,()=>true),null);
 r.heartbeat(profile.id,key,session,1,true);
 assert.equal(r.status().online,1);
 assert.equal(r.eligible(profile.id,()=>false),null);
 assert.equal(r.eligible(profile.id,()=>true)?.capacity.cpu,1);
 assert.throws(()=>r.heartbeat(profile.id,key,session,1,true));
 assert.ok(!JSON.stringify(r.status()).includes(key));
 now=2001;assert.equal(r.eligible(profile.id,()=>true),null);
 r.revoke(profile.id);assert.throws(()=>r.connect(profile.id,key));
 assert.equal(r.status().revoked,1);
});
test("persistent reconnect fences old session across database restart",t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-registry-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"queue.db");let db=new DatabaseSync(file);
 let r=createCreativeWorkerRegistry(db,()=>1000);
 const key=r.provision(profile),first=r.connect(profile.id,key);
 r.heartbeat(profile.id,key,first,1,true);const generation=r.generation(profile.id);assert.ok(generation);db.close();
 db=new DatabaseSync(file);try{
 r=createCreativeWorkerRegistry(db,()=>2000);
 const second=r.connect(profile.id,key);assert.notEqual(first,second);assert.equal(r.generation(profile.id),null);
 assert.throws(()=>r.heartbeat(profile.id,key,first,2,true));
 r.heartbeat(profile.id,key,second,1,true);assert.notEqual(r.generation(profile.id),generation);
 }finally{db.close();}
});
test("CPU-only immutable capabilities, no self-qualified GPU or capacity expansion",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());const r=createCreativeWorkerRegistry(db,()=>1000);
 assert.throws(()=>r.provision({...profile,capacity:{...profile.capacity,gpu:1,vramMiB:8192}}));
 assert.throws(()=>r.provision({...profile,engines:["nedo-cuda"]}));
 const key=r.provision(profile),session=r.connect(profile.id,key);
 r.heartbeat(profile.id,key,session,1,true);
 assert.equal(r.candidates(()=>false,()=>true).length,0);
 assert.equal(r.candidates(()=>true,()=>false)[0]?.capacityAvailable,false);
 assert.equal(r.candidates(()=>true,()=>true)[0]?.qualifiedEngines.includes("nedo-cuda"),false);
});
test("existing routing policy isolates private workers and requires guardian and lease",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());const r=createCreativeWorkerRegistry(db,()=>1000);
 const privateProfile={...profile,id:"private",privateTenant:"alice"};
 const key=r.provision(privateProfile),session=r.connect(privateProfile.id,key);r.heartbeat(privateProfile.id,key,session,1,true);
 const facts:AdmissionFacts={tenantId:"bob",authorized:true,quotaAvailable:true,browser:{qualifiedEngines:[],sessionTenantId:"bob"},guardian:{healthy:true,creativeCpuAllowed:true},power:{healthy:false,gpuAllowed:false},workers:r.candidates(()=>true,()=>true)};
 const req={operation:"blender-render" as const,tenantId:"bob",allowPrivateWorker:true,allowBrowser:false};
 assert.equal(selectCreativeCompute(req,facts).status,"deferred");
 const alice={...req,tenantId:"alice"};
 const scoped={...facts,tenantId:"alice"};
 assert.equal(selectCreativeCompute({...alice,allowPrivateWorker:false},scoped).status,"deferred");
 const decision=selectCreativeCompute(alice,scoped);
 assert.deepEqual(decision,{status:"candidate",engine:"blender-cpu",tier:"vps-cpu",workerId:"private",requiresLease:true,executionAuthorized:false});
 assert.equal(selectCreativeCompute(alice,{...scoped,guardian:{healthy:false,creativeCpuAllowed:false}}).status,"deferred");
});

test("expired worker cannot revive its generation with a late heartbeat",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const r=createCreativeWorkerRegistry(db,()=>now,1000);
 const key=r.provision(profile),first=r.connect(profile.id,key);
 r.heartbeat(profile.id,key,first,1,true);const generation=r.generation(profile.id);assert.ok(generation);
 now=2001;assert.equal(r.generation(profile.id),null);
 assert.throws(()=>r.heartbeat(profile.id,key,first,2,true));
 assert.equal(r.eligible(profile.id,()=>true),null);
 const next=r.connect(profile.id,key);assert.notEqual(first,next);
 assert.throws(()=>r.heartbeat(profile.id,key,first,3,true));
 r.heartbeat(profile.id,key,next,1,true);assert.notEqual(r.generation(profile.id),generation);
});
test("delayed first heartbeat and backward clock are refused",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=1000;const r=createCreativeWorkerRegistry(db,()=>now,1000);
 const key=r.provision(profile),first=r.connect(profile.id,key);
 now=2001;assert.throws(()=>r.heartbeat(profile.id,key,first,1,true));
 const next=r.connect(profile.id,key);
 now=2000;assert.throws(()=>r.heartbeat(profile.id,key,next,1,true));
 now=3001;r.heartbeat(profile.id,key,next,1,true);
 assert.equal(r.status().online,1);
});

test("reservation observation binds trusted hardware to current registry generation",t=>{
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 let now=10000;const r=createCreativeWorkerRegistry(db,()=>now,15000);
 const key=r.provision(profile),session=r.connect(profile.id,key);
 const measure=(id:string)=>({worker:id,observed_at_ms:now,guardian_green:true,cpu:8,ram:16384,storage:512});
 assert.equal(r.reservationObservation(profile.id,()=>true,measure),null);
 r.heartbeat(profile.id,key,session,1,true);
 const observed=r.reservationObservation(profile.id,()=>true,measure);
 assert.ok(observed);assert.equal(observed.generation,r.generation(profile.id));
 assert.deepEqual([observed.cpu,observed.ram,observed.gpu,observed.vram,observed.storage],[1,2048,0,0,512]);
 assert.equal(r.reservationObservation(profile.id,()=>false,measure),null);
 assert.equal(r.reservationObservation(profile.id,()=>true,id=>({...measure(id),observed_at_ms:now-5001})),null);
 assert.equal(r.reservationObservation(profile.id,()=>true,id=>({...measure(id),worker:"other"})),null);
 assert.equal(r.reservationObservation(profile.id,()=>true,id=>{r.connect(profile.id,key);return measure(id);}),null);
});
