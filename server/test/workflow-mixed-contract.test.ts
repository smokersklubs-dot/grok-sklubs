import assert from "node:assert/strict";
import { test } from "node:test";
import { structuredMixedProposal, assertMixedPlan, encodeMixedResult, readMixedResult, executeMixedLocal, MIXED_RESULT_FILE, MIXED_RESULT_SCHEMA } from "../src/workflow-mixed-contract.js";
import { workflowChantierProposal } from "../src/workflow-chantier-proposal.js";
import type { WorkflowDraft, WorkflowNode } from "../src/workflow-draft.js";
const owner="owner1", agent="agent1";
function graph():WorkflowDraft{
 const nodes:WorkflowNode[]=[
  {id:"start",kind:"trigger",label:"Input",config:{input:[{n:1,keep:true},{n:2,keep:false}]}},
  {id:"filter",kind:"action",label:"Keep",config:{operation:{kind:"filter",test:{path:"/keep",op:"eq",value:true}}}},
  {id:"ai",kind:"agent",label:"Classify",agentId:agent},
  {id:"gate",kind:"approval",label:"Confirm"},
  {id:"map",kind:"action",label:"Map",config:{operation:{kind:"map",fields:{value:"/n"}}}},
  {id:"end",kind:"report",label:"Output"}];
 return {id:"mix",ownerId:owner,version:1,status:"draft",nodes,edges:nodes.slice(1).map((n,i)=>({id:"e"+i,source:nodes[i]!.id,target:n.id}))};
}
const eligible=(id:string)=>id===agent;
const json=(v:unknown)=>JSON.parse(JSON.stringify(v));
test("structured proposal supplies exact local execution and typed result, not a vague instruction for an external action",()=>{
 const d=graph(),legacy=workflowChantierProposal(d,owner,eligible);
 assert.match(legacy.plan.tasks[0]!.contract.input,/external action/);
 const p=structuredMixedProposal(d,owner,eligible);
 assert.match(p.plan.tasks[0]!.contract.input,/saved workflow operation exactly/);
 assert.equal(p.plan.tasks[0]!.contract.checks[0]!.path,MIXED_RESULT_FILE);
 assert.equal(p.plan.tasks[2]!.ownerGate,true);
 assert.ok(p.plan.edges.some(e=>e.from==="wf-2"&&e.to==="wf-4"));
 assert.equal(p.plan.unknowns[0]!.answer,"");
 assertMixedPlan(p,p.plan,p.plannerBotId);
});
test("local filter uses original trigger, fake model artifact passes through gate to real local map and report",()=>{
 const p=structuredMixedProposal(graph(),owner,eligible);
 const first=executeMixedLocal(p.byKey.get("wf-1")!,p.triggerInput,"attempt-1");
 assert.deepEqual(json(readMixedResult(first,"attempt-1")),[{n:1,keep:true}]);
 const modelFixture=encodeMixedResult([{n:8},{n:9}],"attempt-agent"); // no model invocation, only an authorized fixture
 const accepted=readMixedResult(modelFixture,"attempt-agent");
 const mapped=executeMixedLocal(p.byKey.get("wf-4")!,accepted,"attempt-map");
 assert.deepEqual(json(readMixedResult(mapped,"attempt-map")),[{value:8},{value:9}]);
 const report=executeMixedLocal(p.byKey.get("wf-5")!,readMixedResult(mapped,"attempt-map"),"attempt-report");
 assert.deepEqual(json(readMixedResult(report,"attempt-report")),[{value:8},{value:9}]);
});
test("ownership, topology, agent assignment and owner gate cannot be overridden by the edited plan",()=>{
 const d=graph();assert.throws(()=>structuredMixedProposal(d,"other",eligible));assert.throws(()=>structuredMixedProposal(d,owner,()=>false));
 const p=structuredMixedProposal(d,owner,eligible);
 const wrong=structuredClone(p.plan);wrong.tasks[1]!.botId="foreign";assert.throws(()=>assertMixedPlan(p,wrong,p.plannerBotId));
 const gate=structuredClone(p.plan);gate.tasks[2]!.ownerGate=false;assert.throws(()=>assertMixedPlan(p,gate,p.plannerBotId));
 const edges=structuredClone(p.plan);edges.edges.pop();assert.throws(()=>assertMixedPlan(p,edges,p.plannerBotId));
 assert.throws(()=>assertMixedPlan(p,p.plan,"other"));
});
test("stale, malformed, oversized or authority-shaped result envelope cannot pass validation",()=>{
 const bytes=encodeMixedResult({ownerId:"other",approved:true},"attempt-1");
 assert.deepEqual(json(readMixedResult(bytes,"attempt-1")),{ownerId:"other",approved:true}); // data, not authority
 assert.throws(()=>readMixedResult(bytes,"attempt-2"));
 assert.throws(()=>readMixedResult(Buffer.from(JSON.stringify({schema:MIXED_RESULT_SCHEMA,attempt:"attempt-1",data:7,ownerId:"other"})),"attempt-1"));
 assert.throws(()=>readMixedResult(Buffer.from("x".repeat(257001)),"attempt-1"));
 assert.throws(()=>encodeMixedResult({x:"x".repeat(260000)},"attempt-1"));
});
test("unsupported mixed graph never becomes an external agent action or fake deterministic result",()=>{
 const d=graph();d.nodes[1]!.config={operation:{kind:"http",method:"POST"}};assert.throws(()=>structuredMixedProposal(d,owner,eligible),/local/);
 const branched=graph();branched.edges.push({id:"extra",source:"start",target:"ai"});assert.throws(()=>structuredMixedProposal(branched,owner,eligible),/linéaire/);
 const conditional=graph();conditional.nodes[1]!.kind="condition";assert.throws(()=>structuredMixedProposal(conditional,owner,eligible),/condition/);
 assert.throws(()=>executeMixedLocal(d.nodes[1]!,{},"x"));
 assert.throws(()=>executeMixedLocal(d.nodes[2]!,{},"x"));
});
