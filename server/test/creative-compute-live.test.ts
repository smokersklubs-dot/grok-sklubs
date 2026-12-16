import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createCreativeQueue,type WorkerOffer} from "../src/creative-compute-queue.js";
import {prepareConversationCompute} from "../src/creative-compute-conversation.js";
import {computeConversationScope} from "../src/creative-compute-scope.js";
import {createConversationComputeService,type ConversationComputePorts,type ExecutionGrant} from "../src/creative-compute-live.js";
const s={userId:"alice",botId:"bot",generation:1,thread:0};
const p={operation:"blender-render",shape:"sphere",color:"#aaccee",size:128,frames:4,format:"glb"};
const capacity={cpu:1,ramMiB:2048,gpu:0,vramMiB:0};
const worker:WorkerOffer={id:"linux",engines:["blender-cpu"],capacity,privateTenant:null,production:true,paid:false};
function fixture(t:TestContext){
 const db=new DatabaseSync(":memory:");t.after(()=>db.close());
 const q=createCreativeQueue(db,{globalJobs:4,tenantJobs:2,tenantActive:1,maxRecords:10,capacity},()=>true);
 const g:ExecutionGrant={id:"approved",...s,digest:prepareConversationCompute(p).digest,expiresAt:2000};
 const ports:ConversationComputePorts={authorize:scope=>scope.userId==="alice"&&scope.botId==="bot"&&scope.generation===1,grant:()=>g,ready:()=>true};
 const service=createConversationComputeService(q,ports,{enabled:true,clock:()=>1000});
 return {q,db,g,ports,service};
}
test("disabled or unready service does not enqueue",t=>{const f=fixture(t);assert.throws(()=>createConversationComputeService(f.q,f.ports).submit(s,p,"approved"));f.ports.ready=()=>false;assert.throws(()=>f.service.submit(s,p,"approved"));assert.equal(f.q.list(computeConversationScope(s)).length,0);});
test("approved request and immutable bytes inserted together, replay same ID",t=>{const f=fixture(t);const j=f.service.submit(s,p,"approved");assert.equal(j.state,"queued");assert.equal(f.service.submit(s,p,"approved").id,j.id);assert.equal(f.q.readInput(computeConversationScope(s),j.id).toString(),JSON.stringify(prepareConversationCompute(p).plan));assert.equal(Object.hasOwn(j,"worker"),false);assert.equal(Object.hasOwn(j,"digest"),false);});
test("reject modified plan, identity, stale generation and expired or wrong grant",t=>{const f=fixture(t);for(const scope of [{...s,userId:"bob"},{...s,generation:2},{...s,thread:1}])assert.throws(()=>f.service.submit(scope,p,"approved"));assert.throws(()=>f.service.submit(s,{...p,size:256},"approved"));assert.throws(()=>f.service.submit(s,p,"different"));f.g.expiresAt=999;assert.throws(()=>f.service.submit(s,p,"approved"));});
test("unsupported operation never gets into server lane",t=>{const f=fixture(t);const raw={...p,operation:"nedo-cloth"};f.g.digest=prepareConversationCompute(raw).digest;assert.throws(()=>f.service.submit(s,raw,"approved"));});
test("cross-account reads and cancellation denied, active cancellation is not completion",t=>{const f=fixture(t);const j=f.service.submit(s,p,"approved");assert.throws(()=>f.service.status({...s,userId:"bob"},j.id));assert.throws(()=>f.service.cancel({...s,generation:2},j.id));const c=f.q.claim(worker)!;f.q.start(j.id,worker,c.token);assert.equal(f.service.cancel(s,j.id).state,"cancel-requested");assert.equal(f.q.usage().cpu,1);f.q.finish(j.id,worker.id,c.token,"cancelled",null,true);assert.equal(f.service.status(s,j.id).state,"cancelled");});
test("tampered persisted input is refused",t=>{const f=fixture(t);const j=f.service.submit(s,p,"approved");f.db.prepare("UPDATE cm07_inputs SET bytes=? WHERE job_id=?").run(Buffer.from("tampered"),j.id);assert.throws(()=>f.q.readInput(computeConversationScope(s),j.id));});
test("progress watch emits actual state and terminates on queued cancellation",async t=>{const f=fixture(t),j=f.service.submit(s,p,"approved"),c=new AbortController();const watch=f.service.watch(s,j.id,c.signal,100);assert.equal((await watch.next()).value?.state,"queued");f.service.cancel(s,j.id);assert.equal((await watch.next()).value?.state,"cancelled");assert.equal((await watch.next()).done,true);});
test("watch rechecks authorization on each emission",async t=>{const f=fixture(t),j=f.service.submit(s,p,"approved"),watch=f.service.watch(s,j.id,new AbortController().signal,100);await watch.next();f.ports.authorize=()=>false;await assert.rejects(watch.next());});
