import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { WorkflowDraft } from "../src/workflow-draft.js";
const dir=mkdtempSync(join(tmpdir(),"ollobu-integrated-workflow-"));
process.env.DATA_DIR=dir;process.env.SESSION_SECRET="fixture-combined-workflow-secret";process.env.NO_SCHEDULER="1";
delete process.env.DB_PATH;
const {runWorkflow,workflowRuns}=await import("../src/workflow-runner.js");
const {writeApprovals}=await import("../src/workflow-write-approvals.js");
const {users}=await import("../src/store.js");
const {hashPassword}=await import("../src/auth.js");
const {db}=await import("../src/db.js");
const owner=users.create("combined@example.test","Owner",hashPassword("fixture-password-1"),"fr");
const outsider=users.create("combined-other@example.test","Other",hashPassword("fixture-password-2"),"fr");
after(()=>{db.close();rmSync(dir,{recursive:true,force:true,maxRetries:10,retryDelay:100})});
const input={
  a:[{id:"A",name:"Alpha"},{id:"B",name:"Beta"},{id:"C",name:"Charlie"}],
  b:[{sku:"C",price:30},{sku:"A",price:10},{sku:"B",price:20}],
  c:[{ref:"B",stock:2},{ref:"C",stock:3},{ref:"A",stock:1}],
  region:"FR"
};
const expected=input.a.map(a=>({key:a.id,catalog:a,price:input.b.find(b=>b.sku===a.id),stock:input.c.find(c=>c.ref===a.id)}));
let serial=0;
function graph(sample:unknown=input,requiredType="array",missing=false):WorkflowDraft{
  const nodes:WorkflowDraft["nodes"]=[
    {id:"start",kind:"trigger",label:"Sources",config:{input:sample}},
    ...["c","a","b"].map(id=>({id,kind:"action" as const,label:"Same source label",config:{operation:{kind:"select",path:"/"+id}}})),
    {id:"joined",kind:"action",label:"Join independent keys",config:{operation:{kind:"join",mode:"strict",sources:[{nodeId:"a",path:"/id",as:"catalog"},{nodeId:"b",path:"/sku",as:"price"},{nodeId:"c",path:"/ref",as:"stock"}]}}},
    {id:"write",kind:"action",label:"Submit exact approved rows",config:{operation:{kind:"http",method:"POST",url:"https://fixture.example.test/orders",retries:0,body:{mode:"json",value:{rows:"{{#joined}}",region:missing?"{{#start/missing}}":"{{#start/region}}"}},requiredFields:[{path:"/rows",type:requiredType},{path:"/region",type:"string"}]}}},
    {id:"report",kind:"report",label:"Report"}
  ];
  const pairs=[["start","c"],["start","a"],["start","b"],["b","joined"],["a","joined"],["c","joined"],["joined","write"],["write","report"]];
  return {id:"combined-"+(++serial),ownerId:owner.id,version:1,status:"draft",nodes,edges:pairs.map(([source,target],i)=>({id:"e"+i,source:source!,target:target!}))};
}
const seen:unknown[]=[];
const fake=async(_url:string|URL,init?:RequestInit)=>{seen.push(JSON.parse(String(init?.body)));return new Response('{"ok":true}',{status:200,headers:{"content-type":"application/json"}})};
test("actual runner A/B/C joins by key, stable typed mapping is sealed, owner approval sends exactly once and then releases report",async()=>{
  const d=graph(),before=seen.length;
  const run=await runWorkflow(d,owner.id,{source:"schedule",revision:1,fetcher:fake as any});
  assert.equal(run.status,"awaiting_approval",run.error);
  assert.equal(seen.length,before);
  assert.equal(run.steps.find(s=>s.nodeId==="report")?.status,"skipped");
  const cards=writeApprovals.list(owner.id,"pending").filter(a=>a.runId===run.id);
  assert.equal(cards.length,1);
  await assert.rejects(()=>writeApprovals.decide(outsider.id,cards[0]!.id,"approve",fake as any),/introuvable/i);
  const responses=await Promise.allSettled([writeApprovals.decide(owner.id,cards[0]!.id,"approve",fake as any),writeApprovals.decide(owner.id,cards[0]!.id,"approve",fake as any)]);
  assert.equal(responses.filter(r=>r.status==="fulfilled").length,1);
  assert.deepEqual(seen.slice(before),[{rows:expected,region:"FR"}]);
  const final=workflowRuns.get(owner.id,run.id)!;
  assert.equal(final.status,"ok",final.error);assert.ok(final.resultSha256);
  assert.equal(final.steps.find(s=>s.nodeId==="report")?.status,"ok");
  assert.equal(workflowRuns.get(outsider.id,run.id),null);
});
test("duplicate key, missing key or required wrong type/stable missing cannot create an approval or send",async()=>{
  const before=seen.length;
  const cases=[graph({...input,b:[{sku:"A"},{sku:"A"},{sku:"C"}]}),graph({...input,c:input.c.slice(0,2)}),graph(input,"object"),graph(input,"array",true)];
  for(const d of cases){
    const run=await runWorkflow(d,owner.id,{source:"schedule",revision:1,fetcher:fake as any});
    assert.equal(run.status,"error",run.error);
    assert.equal(writeApprovals.list(owner.id,"pending").filter(a=>a.runId===run.id).length,0);
    assert.equal(run.steps.find(s=>s.nodeId==="report")?.status,"skipped");
  }
  assert.equal(seen.length,before);
});
test("test mode with a sample reaches join but refuses a real external write; no durable approval or fake success",async()=>{
  const d=graph(),before=seen.length;
  const run=await runWorkflow(d,owner.id,{source:"test",revision:1,fetcher:fake as any});
  assert.equal(run.status,"error");
  assert.equal(run.steps.find(s=>s.nodeId==="joined")?.status,"ok");
  assert.equal(run.steps.find(s=>s.nodeId==="write")?.status,"error");
  assert.equal(workflowRuns.get(owner.id,run.id),null);
  assert.equal(writeApprovals.list(owner.id,"pending").filter(a=>a.runId===run.id).length,0);
  assert.equal(seen.length,before);
});
