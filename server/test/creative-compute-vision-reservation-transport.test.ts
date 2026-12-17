import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:net";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHeldVisionReservationPort,type HeldVisionReservationRequest} from "../src/creative-compute-central-reservation.js";

const token="t".repeat(32),now=10000;
const plan:HeldVisionReservationRequest={version:1,engine:"vision-cpu",jobId:"job1",workerId:"pc-a",tenantId:"alice",projectId:"one",grantId:"grant1",generation:"a".repeat(64),inputDigest:"b".repeat(64)};
async function fixture(t:TestContext,reply:unknown){
 const dir=mkdtempSync(join(tmpdir(),"vision-port-")),socketPath=join(dir,"central.sock"),requests:unknown[]=[];
 const server=createServer(s=>{let buf="";s.on("data",chunk=>{buf+=chunk.toString();if(buf.endsWith("\n")){requests.push(JSON.parse(buf));s.end(JSON.stringify(reply)+"\n");}});});
 await new Promise<void>((resolve,reject)=>{server.once("error",reject);server.listen(socketPath,resolve);});
 t.after(async()=>{await new Promise<void>(resolve=>server.close(()=>resolve()));rmSync(dir,{recursive:true,force:true});});
 return {requests,port:createHeldVisionReservationPort({socketPath,token},()=>now)};
}
test("existing Unix transport sends only scoped request, returns non-executable receipt",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const expected={id:"lease1",jobId:"job1",workerId:"pc-a",expiresAt:now+30000};
 const {port,requests}=await fixture(t,{ok:true,value:expected});
 assert.deepEqual(await port(plan,new AbortController().signal),{status:"held",lease:expected,executionAuthorized:false});
 assert.deepEqual(requests,[{op:"reserve-vision-held",request:plan,token}]);
});
test("definitive denial distinguished from invalid or mismatched response",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const a=await fixture(t,{ok:true,value:null});assert.deepEqual(await a.port(plan,new AbortController().signal),{status:"denied",executionAuthorized:false});
 const b=await fixture(t,{ok:true,value:{id:"lease1",jobId:"job1",workerId:"other",expiresAt:now+30000}});
 await assert.rejects(b.port(plan,new AbortController().signal));
 const c=await fixture(t,{ok:false,error:"reservation-refused"});await assert.rejects(c.port(plan,new AbortController().signal));
});
test("arbitrary resource values, extra fields, GPU, and cancelled request refused before transport",{skip:process.platform==="win32"?"Windows host: this runtime talks over Unix sockets (Linux)":false},async t=>{
 const {port,requests}=await fixture(t,{ok:true,value:null});
 for(const patch of [{cpu:99},{engine:"vision-gpu"},{generation:"bad"},{workerId:"contabo-linux"},{tenantId:"../other"}])
  await assert.rejects(port({...plan,...patch} as HeldVisionReservationRequest,new AbortController().signal));
 const controller=new AbortController();controller.abort();await assert.rejects(port(plan,controller.signal));
 assert.equal(requests.length,0);
});
