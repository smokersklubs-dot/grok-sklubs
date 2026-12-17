import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync,chmodSync,writeFileSync,lstatSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createConnection} from "node:net";
import {createCreativeWorkerRegistry} from "../src/creative-compute-worker-registry.js";
import {startCreativeWorkerTransport,createCreativeWorkerTransportClient} from "../src/creative-compute-worker-transport.js";

const profile={id:"linux-a",privateTenant:null,capacity:{cpu:1,ramMiB:2048,gpu:0,vramMiB:0},engines:["blender-cpu"] as const};
const signal=()=>new AbortController().signal;
async function fixture(t:TestContext){
 const dir=mkdtempSync(join(tmpdir(),"cm07-wire-")),path=join(dir,"worker.sock");
 const db=new DatabaseSync(":memory:");let now=1000;
 const registry=createCreativeWorkerRegistry(db,()=>now,1000),key=registry.provision(profile);
 const service=await startCreativeWorkerTransport(registry,path);
 t.after(async()=>{await service.close();db.close();rmSync(dir,{recursive:true,force:true});});
 return {registry,key,path,client:createCreativeWorkerTransportClient(path,profile.id,key),advance:(n:number)=>{now+=n;}};
}
test("private socket authenticates reconnect and heartbeat; old session cannot revive",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const f=await fixture(t);assert.equal(lstatSync(f.path).mode&0o777,0o600);
 const wrong=createCreativeWorkerTransportClient(f.path,profile.id,"0".repeat(64));
 await assert.rejects(wrong.connect(signal()));
 const a=await f.client.connect(signal());
 await f.client.heartbeat(a,1,true,signal());assert.equal(f.registry.status().online,1);
 await assert.rejects(f.client.heartbeat(a,1,true,signal()));
 f.advance(1001);assert.equal(f.registry.status().online,0);
 await assert.rejects(f.client.heartbeat(a,2,true,signal()));
 const b=await f.client.connect(signal());assert.notEqual(a,b);
 await assert.rejects(f.client.heartbeat(a,3,true,signal()));
 await f.client.heartbeat(b,1,true,signal());assert.equal(f.registry.status().online,1);
 f.registry.revoke(profile.id);await assert.rejects(f.client.heartbeat(b,2,true,signal()));
});
function raw(path:string,payload:string){return new Promise<string>((resolve,reject)=>{
 const socket=createConnection({path});let out="";
 socket.on("connect",()=>socket.end(payload));
 socket.on("data",b=>out+=b.toString());socket.on("error",reject);
 socket.on("close",()=>resolve(out));
});}
test("transport refuses extra fields, multiple frames, enrollment and oversized requests",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const f=await fixture(t);
 const base={id:profile.id,key:f.key,op:"connect"};
 for(const body of [{...base,capacity:999},{...base,op:"provision"},{...base,op:"run"}]){
  assert.deepEqual(JSON.parse(await raw(f.path,JSON.stringify(body)+"\n")),{ok:false});
 }
 const frame=JSON.stringify(base)+"\n";
 assert.deepEqual(JSON.parse(await raw(f.path,frame+frame)),{ok:false});
 assert.equal(f.registry.generation(profile.id),null);
 assert.equal(await raw(f.path,"x".repeat(4096)+"\n"),"");
 assert.equal(f.registry.status().online,0);
});
test("unsafe directory and existing socket path refused without deleting file",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"cm07-wire-deny-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const r=createCreativeWorkerRegistry(db),path=join(dir,"worker.sock");
 chmodSync(dir,0o755);await assert.rejects(startCreativeWorkerTransport(r,path));
 chmodSync(dir,0o700);writeFileSync(path,"keep");
 await assert.rejects(startCreativeWorkerTransport(r,path));assert.ok(lstatSync(path).isFile());
});
