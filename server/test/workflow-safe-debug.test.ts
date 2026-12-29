import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
process.env.DATA_DIR = mkdtempSync(join(tmpdir(),"ollobu-workflow-test-"));
process.env.SESSION_SECRET = "test-workflow-debug-fixture-only";
const { users } = await import("../src/store.js");
const { runWorkflow, workflowRuns } = await import("../src/workflow-runner.js");
const { writeApprovals } = await import("../src/workflow-write-approvals.js");
import type { WorkflowDraft, WorkflowNode } from "../src/workflow-draft.js";
const owner = users.create("workflow-test-owner@example.test","Owner","fixture","fr");
const other = users.create("workflow-test-other@example.test","Other","fixture","fr");
let counter=0;
function chain(blocks: WorkflowNode[]): WorkflowDraft {
 const nodes:WorkflowNode[] = [{id:"start",kind:"trigger",label:"Input",config:{input:{n:7}}},...blocks];
 return {id:"test-"+(++counter),ownerId:owner.id,version:1,status:"draft",nodes,edges:nodes.slice(1).map((n,i)=>({id:"edge"+i,source:nodes[i]!.id,target:n.id}))};
}
const http=(pinned?:unknown, extra:Record<string,unknown>={}):WorkflowNode=>({id:"call",kind:"action",label:"HTTP",config:{operation:{kind:"http",method:"POST",url:"https://example.test/never-send",body:{mode:"input"}},...(pinned!==undefined ? {pinned}:{}),...extra}});
const approval:WorkflowNode={id:"approval",kind:"approval",label:"Approve"};
const report:WorkflowNode={id:"out",kind:"report",label:"Output"};
let externalCalls=0;
const fetcher=async()=>{externalCalls++;throw Error("unexpected external call");};
const debug=(draft:WorkflowDraft,until?:string,input?:unknown)=>runWorkflow(draft,owner.id,{revision:1,source:"test",...(until?{until}:{}),...(input!==undefined?{input}:{}),fetcher:fetcher as never});
const noEffects=(d:WorkflowDraft,runId:string)=>{assert.equal(externalCalls,0);assert.equal(workflowRuns.get(owner.id,runId),null);assert.equal(workflowRuns.list(owner.id,d.id).length,0);assert.equal(writeApprovals.list(owner.id,"pending").filter(a=>a.draftId===d.id).length,0);};
test("test mode uses sample input and exact saved mocks, simulates validation, and leaves no run or approval in production history",async()=>{
 const d=chain([http({n:12}),approval,report]);const r=await debug(d,undefined,{n:5});
 assert.equal(r.source,"test");assert.equal(r.status,"ok");assert.deepEqual(JSON.parse(r.result!),{n:12});
 const call=r.steps.find(s=>s.nodeId==="call")!;assert.equal(call.pinned,true);assert.deepEqual(JSON.parse(call.input!),{n:5});
 assert.equal(r.steps.find(s=>s.nodeId==="approval")?.simulated,true);noEffects(d,r.id);
});
test("an unmocked external block stops even with continue-on-error and dispatches nothing",async()=>{
 const d=chain([http(undefined,{onError:"continue"}),report]);const r=await debug(d);
 assert.equal(r.status,"error");assert.match(r.error,/échantillon/i);assert.equal(r.steps.find(s=>s.nodeId==="out")?.status,"skipped");noEffects(d,r.id);
});
test("execute only the requested block, ignoring downstream external actions",async()=>{
 const d=chain([report,http()]);const r=await debug(d,"out",{n:9});
 assert.equal(r.status,"ok");assert.deepEqual(JSON.parse(r.result!),{n:9});assert.equal(r.steps.find(s=>s.nodeId==="call")?.status,"skipped");noEffects(d,r.id);
});
test("mocked connector requires no live authorization or provider connection",async()=>{
 const d=chain([{id:"connector",kind:"action",label:"Connector",config:{operation:{kind:"connector_read",bot_id:"b",capability_id:"fixture:read",schema_hash:"a".repeat(64),input:{}},pinned:{rows:3}}},report]);const r=await debug(d);
 assert.equal(r.status,"ok");assert.deepEqual(JSON.parse(r.result!),{rows:3});noEffects(d,r.id);
});
test("simulation rejects another account and invalid target before any action",async()=>{
 const d=chain([http(),report]);await assert.rejects(runWorkflow(d,other.id,{source:"test",revision:1}));
 await assert.rejects(debug(d,"missing"));assert.equal(externalCalls,0);assert.equal(workflowRuns.list(owner.id,d.id).length,0);
});
test("test mode follows actual IF branches and reports an unreachable target instead of a false success",async()=>{
 const d=chain([{id:"condition",kind:"condition",label:"IF",config:{test:{path:"/n",op:"eq",value:7},branches:{yes:"yes",no:"no"}}},{id:"yes",kind:"report",label:"Yes"},{id:"no",kind:"report",label:"No"}]);
 d.edges=[{id:"e1",source:"start",target:"condition"},{id:"e2",source:"condition",target:"yes"},{id:"e3",source:"condition",target:"no"}];
 const r=await debug(d,"yes",{n:7});assert.equal(r.status,"ok");assert.deepEqual(JSON.parse(r.result!),{n:7});assert.equal(r.steps.find(s=>s.nodeId==="no")?.status,"skipped");noEffects(d,r.id);
 const notReached=await debug(d,"yes",{n:2});assert.equal(notReached.status,"error");assert.match(notReached.error,/pas été atteint/i);noEffects(d,notReached.id);
});
test("authenticated test endpoint checks saved revision and ownership, never records a live execution",async()=>{
 const { api }=await import("../src/routes.js");
 const {createSession}=await import("../src/auth.js");
 const {db}=await import("../src/db.js");
 const {createWorkflowDraftStore}=await import("../src/workflow-draft-store.js");
 const d=chain([http({n:12}),report]);
 createWorkflowDraftStore(db).create(owner.id,d);
 const call=async(userId:string,body:unknown,locale="fr")=>api.request("/workflow-drafts/"+d.id+"/test",{method:"POST",headers:{"content-type":"application/json",cookie:"sklubot_session="+createSession(userId).token,"x-forwarded-for":"198.51.100.18","x-sklubot-locale":locale},body:JSON.stringify(body)});
 assert.equal((await call(other.id,{expectedRevision:1})).status,404);
 assert.equal((await call(owner.id,{expectedRevision:2})).status,409);
 for(const [locale,error] of [["fr","Bloc introuvable dans ce workflow."],["en","Block not found in this workflow."]]){
 const refusal=await call(owner.id,{expectedRevision:1,until:"missing"},locale);assert.equal(refusal.status,400);assert.equal((await refusal.json() as {error:string}).error,error);
 }
 const res=await call(owner.id,{expectedRevision:1,input:{n:2}});
 assert.equal(res.status,200);const payload=await res.json() as {run:Awaited<ReturnType<typeof debug>>};
 assert.equal(payload.run.source,"test");assert.equal(payload.run.status,"ok");noEffects(d,payload.run.id);
});
