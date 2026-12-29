import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
const origin="https://workflow.example.test";
process.env.DATA_DIR=mkdtempSync(path.join(tmpdir(),"ollobu-wf-record-"));
process.env.PUBLIC_URL=origin;
process.env.SESSION_SECRET="fixture-only-test-secret-value";
process.env.NO_SCHEDULER="1";
process.env.COMPUTER="browser";
process.env.EMAIL_VERIFICATION="0";
delete process.env.HOSTED_MODE;
const {api}=await import("../src/routes.js");
const {users,bots,pages}=await import("../src/store.js");
const {createSession,SESSION_COOKIE}=await import("../src/auth.js");
const {publishPage}=await import("../src/agent/pagetools.js");
const {initComputer}=await import("../src/computer.js");
const {runWorkflow,workflowRuns}=await import("../src/workflow-runner.js");
const {writeApprovals}=await import("../src/workflow-write-approvals.js");
const {config}=await import("../src/config.js");
await initComputer();
function account(name:string){const user=users.create(name+"@example.test",name,"fixture-hash","fr");const bot=bots.create(user.id,{name:"Fixture"});return {user,bot,cookie:`${SESSION_COOKIE}=${createSession(user.id).token}`};}
const owner=account("Owner"),other=account("Other");
const created=publishPage({name:"artifact-contacts",title:"Contacts fictifs",html:"<h1>Contacts fictifs</h1>",visibility:"private"},owner,true);assert.ok(!created.isError,created.content);
const page=pages.forPath(owner.bot.id,"artifacts/artifact-contacts.html",origin)!;
const recordPath=`/pages/${page.token}/records/personal/contacts`;
async function call(who:typeof owner,method:string,url:string,body?:unknown){const r=await api.request(url,{method,headers:{cookie:who.cookie,origin,host:"workflow.example.test","content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,json:await r.json() as any};}
import type {WorkflowDraft} from "../src/workflow-draft.js";
function graph(id:string,userId=owner.user.id,mode="upsert",extra:Record<string,unknown>={},gate=false):WorkflowDraft{const nodes:WorkflowDraft["nodes"]=[{id:"start",kind:"trigger",label:"Start"}];if(gate)nodes.push({id:"approve",kind:"approval",label:"Valider le stockage des contacts"});nodes.push({id:"record",kind:"action",label:"Contacts",config:{operation:{kind:"artifact_record",mode,pageToken:page.token,collection:"contacts",keyPath:"/id",...(mode==="upsert"?{valuePath:"/contact"}:{}),...extra}}});return{id,ownerId:userId,version:1,status:"draft",nodes,edges:nodes.slice(1).map((n,i)=>({id:`e${i}`,source:nodes[i]!.id,target:n.id}))};}
const input=(id:string,name="Alpha",rev?:number)=>({id,contact:{name,city:"Lyon"},...(rev===undefined?{}:{revision:rev})});
async function run(d:WorkflowDraft,v:unknown){return runWorkflow(d,d.ownerId,{source:"manual",revision:1,input:v});}

test("real Hono draft/run writes same native artifact record, replay is unchanged, updated only with CAS",async()=>{
 const d=graph("contact-flow");assert.equal((await call(owner,"POST","/workflow-drafts",d)).status,201);
 const a=await call(owner,"POST",`/workflow-drafts/${d.id}/run`,{expectedRevision:1,input:input("alpha")});assert.equal(a.status,200,JSON.stringify(a.json));assert.equal(a.json.run.status,"ok",a.json.run.error);assert.deepEqual(JSON.parse(a.json.run.result),{found:true,changed:true,id:"alpha",revision:1});
 const stored=await call(owner,"GET",`${recordPath}/alpha`);assert.equal(stored.status,200);assert.deepEqual(stored.json.value,{name:"Alpha",city:"Lyon"});
 const again=await call(owner,"POST",`/workflow-drafts/${d.id}/run`,{expectedRevision:1,input:{id:"alpha",contact:{city:"Lyon",name:"Alpha"}}});assert.deepEqual(JSON.parse(again.json.run.result),{found:true,changed:false,id:"alpha",revision:1});
 const conflict=await run(d,input("alpha","Beta"));assert.equal(conflict.status,"error");
 const cas=graph("cas",owner.user.id,"upsert",{expectedRevisionPath:"/revision"});const update=await run(cas,input("alpha","Beta",1));assert.equal(update.status,"ok",update.error);assert.equal(JSON.parse(update.result!).revision,2);
 const stale=await run(cas,input("alpha","Gamma",1));assert.equal(stale.status,"error");
 const get=await run(graph("read",owner.user.id,"get"),{id:"alpha"});assert.equal(get.status,"ok",get.error);assert.equal(JSON.parse(get.result!).record.value.name,"Beta");
});
test("owner isolation, missing record, and test mode cannot write real records",async()=>{
 const foreign=graph("foreign",other.user.id);await assert.rejects(run(foreign,input("foreign")),/introuvable/);
 const missing=await run(graph("read-missing",owner.user.id,"get"),{id:"does-not-exist"});assert.deepEqual(JSON.parse(missing.result!),{found:false,record:null});
 const d=graph("test-no-write");const r=await runWorkflow(d,owner.user.id,{source:"test",revision:1,input:input("test")});assert.equal(r.status,"error");assert.equal((await call(owner,"GET",`${recordPath}/test`)).status,404);
});
test("scheduled write holds for explicit gate; direct unattended write refused; refuse and approve",async()=>{
 const unsafe=await runWorkflow(graph("unsafe"),owner.user.id,{source:"schedule",revision:1,input:input("unsafe")});assert.equal(unsafe.status,"error");assert.equal((await call(owner,"GET",`${recordPath}/unsafe`)).status,404);
 const gated=graph("gated",owner.user.id,"upsert",{},true);const held=await runWorkflow(gated,owner.user.id,{source:"schedule",revision:1,input:input("declined")});assert.equal(held.status,"awaiting_approval");const pending=writeApprovals.list(owner.user.id,"pending").find(a=>a.runId===held.id)!;await writeApprovals.decide(owner.user.id,pending.id,"refuse");assert.equal((await call(owner,"GET",`${recordPath}/declined`)).status,404);
 const next=await runWorkflow(gated,owner.user.id,{source:"schedule",revision:1,input:input("approved")});const approved=writeApprovals.list(owner.user.id,"pending").find(a=>a.runId===next.id)!;await writeApprovals.decide(owner.user.id,approved.id,"approve");assert.equal(workflowRuns.get(owner.user.id,next.id)?.status,"ok");assert.equal((await call(owner,"GET",`${recordPath}/approved`)).status,200);
});
test("concurrent CAS updates are serialized, one winner, durable row readable by new process",async()=>{
 const d=graph("race",owner.user.id,"upsert",{expectedRevisionPath:"/revision"});assert.equal((await run(d,input("race","Seed",0))).status,"ok");
 const results=await Promise.all([run(d,input("race","A",1)),run(d,input("race","B",1))]);assert.deepEqual(results.map(r=>r.status).sort(),["error","ok"]);
 const r=spawnSync(process.execPath,["--input-type=module","-e",`import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync(process.argv[1],{readOnly:true}); const r=db.prepare("SELECT revision,payload FROM artifact_records WHERE page=? AND principal=? AND scope='personal' AND collection='contacts' AND id='race'").get(process.argv[2],process.argv[3]); console.log(JSON.stringify(r)); db.close();`,config.dbPath,page.token,owner.user.id],{encoding:"utf8",timeout:10000});assert.equal(r.status,0,r.stderr);const saved=JSON.parse(r.stdout!);assert.equal(saved.revision,2);assert.ok(["A","B"].includes(JSON.parse(saved.payload).name));
});
test("limits, absent mappings and secrets reject before a write",async()=>{
 const d=graph("bounded");for(const v of [{id:"x",contact:{name:"x".repeat(70000)}},{id:"missing"},{id:"bad/key",contact:{}},{id:"secret",contact:{password:"not-a-real-password"}},{id:"key",contact:{note:"sk-aaaaaaaaaaaaaaaaaaaaaaaaaaa"}}]){const r=await run(d,v);assert.equal(r.status,"error",JSON.stringify(r));}
 assert.equal((await call(owner,"GET",`${recordPath}/secret`)).status,404);
});
