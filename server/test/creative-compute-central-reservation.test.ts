import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:net";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createCentralReservationPorts,readCentralLeaseConfig} from "../src/creative-compute-central-reservation.js";
import {createCreativeQueue,type WorkerOffer} from "../src/creative-compute-queue.js";
import {DatabaseSync} from "node:sqlite";
const units={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"contabo-linux",engines:["blender-cpu"],capacity:units,privateTenant:null,production:true,paid:false};
async function fixture(t:TestContext,reply:(raw:Record<string,unknown>)=>unknown){
 const dir=mkdtempSync(join(tmpdir(),"cm07-unix-")),path=join(dir,"authority.sock");
 const server=createServer(conn=>{let input="";conn.on("data",b=>{input+=b.toString();if(input.endsWith("\n")){const raw=JSON.parse(input);conn.end(JSON.stringify(reply(raw))+"\n");}});});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(path,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});});
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const queue=createCreativeQueue(db,{globalJobs:2,tenantJobs:2,tenantActive:1,maxRecords:10,capacity:units},()=>true);
 queue.enqueue({tenantId:"alice",projectId:"one"},{key:"one",operation:"blender-render",engine:"blender-cpu",inputDigest:"a".repeat(64),priority:0,units});
 return {ports:createCentralReservationPorts({socketPath:path,token:"s".repeat(32)},()=>1000),job:queue.claim(worker)!.job,signal:new AbortController().signal};
}
test("private socket acquire renew release, no user payload or stop override",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const seen:Record<string,unknown>[]=[];
 const f=await fixture(t,raw=>{seen.push(raw);return {ok:true,value:raw.op==="release"?true:{id:"lease",jobId:raw.jobId,workerId:raw.workerId,expiresAt:31000}};});
 const l=await f.ports.acquire(f.job,worker,f.signal);assert.ok(l);
 assert.equal((await f.ports.renew(l,f.signal))?.id,"lease");await f.ports.release(l,f.signal);
 assert.deepEqual(seen.map(r=>r.op),["acquire","renew","release"]);
 assert.equal(Object.hasOwn(seen[0],"tenant"),false);assert.equal(Object.hasOwn(seen[2],"stopConfirmed"),false);
});
test("explicit denial differs from ambiguous failure",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{const f=await fixture(t,raw=>raw.op==="acquire"?{ok:true,value:null}:{ok:false,error:"reservation-refused"});assert.equal(await f.ports.acquire(f.job,worker,f.signal),null);await assert.rejects(f.ports.release({id:"lease",jobId:f.job.id,workerId:worker.id,expiresAt:31000},f.signal));});
test("refuse mismatched lease and private or GPU workers",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{const f=await fixture(t,()=>({ok:true,value:{id:"lease",jobId:"other",workerId:worker.id,expiresAt:31000}}));await assert.rejects(f.ports.acquire(f.job,worker,f.signal));await assert.rejects(f.ports.acquire(f.job,{...worker,privateTenant:"alice"},f.signal));});
test("missing config is disabled and invalid config refuses",()=>{assert.equal(readCentralLeaseConfig({}),null);assert.throws(()=>readCentralLeaseConfig({CM07_CENTRAL_SOCKET:"/run/authority.sock"}));});
