import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash} from "node:crypto";
import {createServer} from "node:net";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import sharp from "sharp";
import {createCreativeQueue,CM07_OUTPUT_RESERVATION_BYTES as slot} from "../src/creative-compute-queue.js";
import {createCentralLeaseJournal} from "../src/creative-compute-lease-journal.js";
import {createCreativeWorkerRegistry} from "../src/creative-compute-worker-registry.js";
import {prepareConversationCompute} from "../src/creative-compute-conversation.js";
import {computeConversationScope,type DeliveryScope} from "../src/creative-compute-scope.js";
import {exportSceneGLB} from "../src/creative-glb.js";
import type {ExecutionGrant} from "../src/creative-compute-live.js";
const root=mkdtempSync(join(tmpdir(),"cm07-e2e-"));
process.env.DATA_DIR=root;process.env.SESSION_SECRET="synthetic-cm07-e2e-secret";process.env.NO_SCHEDULER="1";process.env.COMPUTER="browser";
delete process.env.DB_PATH;
const {users,bots,rows}=await import("../src/store.js");
const {q:appDb}=await import("../src/db.js");
const {createCreativeRuntime}=await import("../src/creative-compute-runtime.js");
const {openLibraryFile}=await import("../src/computer.js");
const hash=(b:Buffer)=>createHash("sha256").update(b).digest("hex");
const capacity={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
type Req=Record<string,any>;
async function socketFixture(t:TestContext,path:string,handle:(req:Req)=>unknown){
 const s=createServer(c=>{
  let raw="";c.on("data",b=>{raw+=b.toString();if(!raw.endsWith("\n"))return;
   try{c.end(JSON.stringify({ok:true,value:handle(JSON.parse(raw))})+"\n");}
   catch{c.end('{"ok":false,"error":"fixture-refused"}\n');}
  });c.on("error",()=>{});
 });
 await new Promise<void>((resolve,reject)=>{s.once("error",reject);s.listen(path,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>s.close(()=>resolve()));});
}
test("approved conversation -> runtime -> private sockets -> verified private delivery and scoped replay",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 // Actual app DB, file library, queue, registry and dispatcher. Synthetic worker
 // and central responses only; not a Docker, hardware or production test.
 const db=new DatabaseSync(join(root,"queue.sqlite"));t.after(()=>db.close());
 const queue=createCreativeQueue(db,{globalJobs:4,tenantJobs:2,tenantActive:1,maxRecords:20,capacity,tenantOutputBytes:slot,globalOutputBytes:2*slot},()=>true);
 const journal=createCentralLeaseJournal(db),registry=createCreativeWorkerRegistry(db,Date.now,30000);
 const worker={id:"contabo-linux",capacity,privateTenant:null,engines:["blender-cpu","godot-linux"] as const};
 const key=registry.provision(worker);const session=registry.connect(worker.id,key);registry.heartbeat(worker.id,key,session,1,true);
 const owner=users.create("cm07-e2e-owner@example.test","Owner","synthetic-hash");
 const other=users.create("cm07-e2e-other@example.test","Other","synthetic-hash");
 const bot=bots.create(owner.id,{name:"Creative",hidden:true}),bot2=bots.create(other.id,{name:"Creative",hidden:true});
 const scope:DeliveryScope={userId:owner.id,botId:bot.id,generation:bot.generation,thread:0};
 const scope2:DeliveryScope={userId:other.id,botId:bot2.id,generation:bot2.generation,thread:0};
 const same=(a:DeliveryScope,b:DeliveryScope)=>a.userId===b.userId&&a.botId===b.botId&&a.generation===b.generation&&a.thread===b.thread;
 const plan={operation:"blender-render",shape:"sphere",color:"#aaccee",size:128,frames:4,format:"glb"};
 const digest=prepareConversationCompute(plan).digest;
 const grant:ExecutionGrant={id:"approved",...scope,digest,expiresAt:Date.now()+120000};
 const scene={version:1,revision:1,title:"Synthetic study",materials:[{id:"clay",color:"#bca48d",metallic:0,roughness:.65}],objects:[{id:"sphere",name:"sphere",shape:"sphere",material:"clay",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],locked:false}],animation:{name:"Slide",duration:2,tracks:[{object:"sphere",keys:[{time:0,position:[0,0,0]},{time:2,position:[0,1,0]}]}]}};
 const glb=exportSceneGLB(scene).bytes,png=await sharp({create:{width:128,height:128,channels:3,background:"#aaccee"}}).png().toBuffer();
 const files=new Map([["model.glb",glb],["preview.png",png],["scene.blend",Buffer.from("BLENDER synthetic fixture; never open")]]);
 const manifest=Buffer.from(JSON.stringify({version:1,operation:plan.operation,inputSha256:digest,artifacts:[...files].map(([path,b])=>({path,bytes:b.length,sha256:hash(b)}))}));
 let target="",held=false,stopped=false,releaseCount=0;const ops:string[]=[];
 const central=join(root,"authority.sock"),broker=join(root,"broker.sock");
 const lease=()=>({id:"lease",jobId:target,workerId:worker.id,expiresAt:Date.now()+30000});
 await socketFixture(t,central,x=>{
  assert.equal(x.token,"c".repeat(32));assert.equal(x.jobId,target);assert.equal(x.workerId,worker.id);ops.push("central:"+x.op);
  if(x.op==="acquire"){assert.equal(held,false);assert.equal(x.cpu,1);assert.equal(x.ramMiB,2048);held=true;return lease();}
  assert.equal(x.leaseId,"lease");
  if(x.op==="renew"){assert.equal(held,true);return lease();}
  if(x.op==="release"){assert.equal(held,true);assert.equal(stopped,true);held=false;releaseCount++;return true;}
  throw Error("unexpected central request");
 });
 await socketFixture(t,broker,x=>{
  assert.equal(x.token,"b".repeat(32));assert.equal(x.jobId,target);ops.push("broker:"+x.op);
  if(x.op==="run"){assert.equal(held,true);assert.equal(x.lease.id,"lease");assert.equal(hash(Buffer.from(x.input,"base64")),digest);return {exitCode:0};}
  if(x.op==="stop"){assert.equal(held,true);stopped=true;return true;}
  if(x.op==="manifest"){assert.equal(stopped,true);return manifest.toString("base64");}
  if(x.op==="artifact"){assert.equal(stopped,true);assert.equal(held,false);return files.get(x.name)!.toString("base64");}
  throw Error("unexpected broker request");
 });
 const allowed=(s:DeliveryScope,id:string)=>same(s,scope)&&id===target;
 const runtime=createCreativeRuntime(queue,{enabled:true,central:{socketPath:central,token:"c".repeat(32)},broker:{socketPath:broker,token:"b".repeat(32)},journal,
  conversation:{authorize:s=>same(s,scope)||same(s,scope2),grant:(s,id)=>same(s,scope)&&id===grant.id?grant:null,ready:()=>true},
  resolveDelivery:id=>id===target?{scope,mode:"model"}:null,authorizeDelivery:allowed,
  authorizeExecution:j=>j.id===target&&j.tenant===owner.id&&j.project===computeConversationScope(scope).projectId&&j.digest===digest,
  registry:{store:registry,qualified:id=>id===worker.id}});
 const signal=new AbortController().signal;
 assert.throws(()=>runtime.conversation.submit(scope2,plan,grant.id));
 assert.throws(()=>runtime.conversation.submit(scope,{...plan,size:256},grant.id));
 const submitted=runtime.conversation.submit(scope,plan,grant.id);target=submitted.id;
 assert.equal(runtime.conversation.submit(scope,plan,grant.id).id,target);
 assert.throws(()=>runtime.conversation.status(scope2,target));
 process.env.CM07_DELIVERY_ENABLED="1";
 try{
  const result=await runtime.runOne(signal);
  assert.equal(result.state,"succeeded");assert.equal(result.delivered,true);
  assert.equal(releaseCount,1);assert.equal(queue.usage().cpu,0);assert.equal(queue.outputStorage(computeConversationScope(scope)).usedBytes,slot);
  const rec=appDb.get<{row_seq:number}>("SELECT row_seq FROM cm07_deliveries WHERE job_id=?",target);assert.ok(rec);
  const row=rows.get(bot.id,bot.generation,rec.row_seq);assert.equal(row?.body.kind,"message");
  if(row?.body.kind==="message"){
   assert.equal(row.body.attachments?.length,3);
   const asset=row.body.attachments?.find(a=>a.path.endsWith(".glb"));assert.ok(asset);
   const f=openLibraryFile(bot.id,asset.path);assert.equal(f.size,glb.length);
   const {closeSync}=await import("node:fs");closeSync(f.fd);
  }
  assert.equal(ops.indexOf("central:release")<ops.indexOf("broker:artifact"),true);
  await assert.rejects(runtime.deliver(scope2,target,"model",signal));
  const replay=await runtime.deliver(scope,target,"model",signal);assert.equal(replay.replayed,true);assert.equal(replay.rowSeq,rec.row_seq);
  assert.equal(appDb.get<{n:number}>("SELECT count(*) AS n FROM cm07_deliveries WHERE job_id=?",target)?.n,1);
 }finally{delete process.env.CM07_DELIVERY_ENABLED;}
});
