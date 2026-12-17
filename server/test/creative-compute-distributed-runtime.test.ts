import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {createServer,type Socket} from "node:net";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCreativeQueue,CM07_OUTPUT_RESERVATION_BYTES as slot} from "../src/creative-compute-queue.js";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";
import {createCreativeWorkerRegistry} from "../src/creative-compute-worker-registry.js";
const dir=mkdtempSync(join(tmpdir(),"cm07-distributed-"));
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="synthetic-cm07-distributed-secret";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;
const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
const units={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
type Request=Record<string,any>;
async function fixture(t:TestContext,path:string,handle:(x:Request,c:Socket)=>unknown){
 const server=createServer(c=>{let raw="";c.on("error",()=>{});c.on("data",b=>{raw+=b.toString();if(!raw.endsWith("\n"))return;
  try{const value=handle(JSON.parse(raw),c);if(!c.destroyed)c.end(JSON.stringify({ok:true,value})+"\n");}
  catch{if(!c.destroyed)c.end('{"ok":false,"error":"refused"}\n');}
 });});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(path,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));});
}
test("existing dispatcher selects a second qualified broker for new work after uncertain first stop",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const db=new DatabaseSync(join(dir,"queue.db"));t.after(()=>db.close());
 const queue=createCreativeQueue(db,{globalJobs:4,tenantJobs:2,tenantActive:1,maxRecords:20,capacity:{cpu:2,ramMiB:4096,gpu:0,vramMiB:0},tenantOutputBytes:slot,globalOutputBytes:2*slot},()=>true);
 const journal=createCentralLeaseJournal(db),registry=createCreativeWorkerRegistry(db,Date.now,30000);
 const enroll=(id:string)=>{const key=registry.provision({id,privateTenant:null,capacity:units,engines:["blender-cpu","godot-linux"]});const session=registry.connect(id,key);registry.heartbeat(id,key,session,1,true);return {id,key,session,generation:registry.generation(id)!};};
 const a=enroll("linux-a"),b=enroll("linux-b");
 const raw=Buffer.from(JSON.stringify({version:1,operation:"blender-render",shape:"sphere",color:"#aaccee",size:128,frames:4,format:"glb"})),digest=hash(raw);
 const scope1={tenantId:"alice",projectId:"one"},scope2={tenantId:"bob",projectId:"one"};
 const spec={key:"one",operation:"blender-render" as const,engine:"blender-cpu" as const,inputDigest:digest,priority:0 as const,units};
 const j1=queue.enqueue(scope1,spec,raw),j2=queue.enqueue(scope2,spec,raw);
 const seen:string[]=[],held=new Map<string,string>();
 const cp=join(dir,"central.sock"),ap=join(dir,"a.sock"),bp=join(dir,"b.sock");
 await fixture(t,cp,x=>{
  assert.equal(x.token,"c".repeat(32));assert.equal(x.generation,x.workerId===a.id?a.generation:b.generation);seen.push(x.op+":"+x.workerId);
  const lid="lease-"+x.workerId;
  if(x.op==="acquire-remote"){assert.equal(held.has(x.jobId),false);held.set(x.jobId,x.workerId);}
  else {assert.equal(held.get(x.jobId),x.workerId);assert.equal(x.leaseId,lid);}
  if(x.op==="release-remote"){assert.equal(x.workerId,b.id);held.delete(x.jobId);return true;}
  return {id:lid,jobId:x.jobId,workerId:x.workerId,expiresAt:Date.now()+30000};
 });
 await fixture(t,ap,(x,c)=>{
  assert.equal(x.token,"a".repeat(32));assert.equal(x.jobId,j1.id);seen.push(x.op+":linux-a");
  if(x.op==="run"){registry.revoke(a.id);c.destroy();return;}
  if(x.op==="stop")return false;
  throw Error("unexpected request");
 });
 const manifest=Buffer.from(JSON.stringify({version:1,operation:"blender-render",inputSha256:digest,artifacts:["model.glb","preview.png","scene.blend"].map(path=>({path,bytes:1,sha256:"a".repeat(64)}))}));
 await fixture(t,bp,x=>{
  assert.equal(x.token,"b".repeat(32));assert.equal(x.jobId,j2.id);seen.push(x.op+":linux-b");
  if(x.op==="run"){assert.equal(x.lease.workerId,b.id);return {exitCode:0};}
  if(x.op==="stop")return true;
  if(x.op==="manifest")return manifest.toString("base64");
  throw Error("unexpected request");
 });
 const runtime=createCreativeRuntime(queue,{enabled:true,central:{socketPath:cp,token:"c".repeat(32)},broker:{socketPath:join(dir,"local.sock"),token:"l".repeat(32)},journal,
  conversation:{authorize:()=>false,grant:()=>null,ready:()=>true},resolveDelivery:()=>null,authorizeDelivery:()=>false,authorizeExecution:()=>true,
  registry:{store:registry,qualified:()=>true},remote:[{id:a.id,generation:a.generation,broker:{socketPath:ap,token:"a".repeat(32)}},{id:b.id,generation:b.generation,broker:{socketPath:bp,token:"b".repeat(32)}}]});
 const signal=new AbortController().signal;
 const first=await runtime.runOne(signal);assert.equal(first.state,"quarantined");
 assert.equal(queue.read(scope1,j1.id).state,"quarantined");assert.equal(queue.usage().cpu,1);
 assert.equal(held.get(j1.id),a.id);assert.equal(seen.includes("run:linux-b"),false);
 const second=await runtime.runOne(signal);assert.equal(second.state,"succeeded");assert.equal(second.delivered,false);
 assert.equal(queue.read(scope2,j2.id).worker,b.id);assert.equal(queue.read(scope1,j1.id).state,"quarantined");
 assert.equal(held.get(j1.id),a.id);assert.equal(held.has(j2.id),false);
 assert.equal(seen.filter(x=>x==="run:linux-a").length,1);assert.equal(seen.filter(x=>x==="run:linux-b").length,1);
 assert.equal(queue.usage().cpu,1);
});
