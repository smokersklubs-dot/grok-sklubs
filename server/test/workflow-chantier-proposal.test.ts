import assert from "node:assert/strict";
import { test } from "node:test";
import { workflowChantierProposal } from "../src/workflow-chantier-proposal.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";
function draft():WorkflowDraft{return {id:"wf",ownerId:"owner",version:1,status:"draft",nodes:[
{id:"start",kind:"trigger",label:"Manual"},{id:"a",kind:"agent",label:"Research",agentId:"aa"},
{id:"b",kind:"agent",label:"Write",agentId:"bb"},{id:"c",kind:"agent",label:"Review",agentId:"cc"}],edges:[
{id:"e1",source:"start",target:"a"},{id:"e2",source:"start",target:"b"},{id:"e3",source:"a",target:"c"},{id:"e4",source:"b",target:"c"}]};}
test("WF03: native proposal preserves assigned agents and joins without authorizing execution",()=>{
 const d=draft(),p=workflowChantierProposal(d,"owner",()=>true);
 assert.deepEqual(p.plan.tasks.map(t=>t.botId),["aa","bb","cc"]);
 assert.deepEqual(p.plan.edges.map(e=>[e.from,e.to]),[["wf-1","wf-3"],["wf-2","wf-3"]]);
 assert.equal(p.plan.unknowns[0]!.answer,"");
 assert.ok(p.plan.tasks.every(t=>!t.contract.output&&!t.contract.checks.length));
 assert.equal(p.plan.maxAttempts,1);assert.equal(d.status,"draft");
});
test("WF03: proposal rejects foreign ownership, unavailable agents and agent blocks without an agent",()=>{
 assert.throws(()=>workflowChantierProposal(draft(),"other",()=>true));
 assert.throws(()=>workflowChantierProposal(draft(),"owner",id=>id!=="cc"));
 const d=draft();d.nodes[1]!.agentId=undefined;d.nodes[2]!.agentId=undefined;d.nodes[3]!.agentId=undefined;
 assert.throws(()=>workflowChantierProposal(d,"owner",()=>true),/at least one block/);
 const e=draft();e.nodes[1]!.agentId=undefined;assert.throws(()=>workflowChantierProposal(e,"owner",()=>true),/assigned agent/);
});
test("WF03 (owner decision 14 Dec 2026): actions, reports, conditions, approvals and settings map onto native tasks",()=>{
 const d:WorkflowDraft={id:"wf",ownerId:"owner",version:1,status:"draft",nodes:[
  {id:"start",kind:"trigger",label:"Manual",config:{schedule:"daily"}},
  {id:"a",kind:"agent",label:"Draft the post",agentId:"aa",config:{tone:"short"}},
  {id:"c",kind:"condition",label:"Post is ready"},
  {id:"g",kind:"approval",label:"Publish?"},
  {id:"x",kind:"action",label:"Publish on Facebook",agentId:"bb",config:{connector:"facebook"}},
  {id:"r",kind:"report",label:"Weekly summary"}],edges:[
  {id:"e1",source:"start",target:"a"},{id:"e2",source:"a",target:"c"},{id:"e3",source:"c",target:"g"},{id:"e4",source:"g",target:"x"},{id:"e5",source:"x",target:"r"}]};
 const p=workflowChantierProposal(d,"owner",()=>true);
 const by=(k:string)=>p.plan.tasks.find(t=>t.key===p.nodeKeys[k])!;
 assert.equal(p.plannerBotId,"aa");
 assert.equal(by("c").botId,"aa","a condition is evaluated by the planner agent");
 assert.match(by("c").contract.input,/condition\.txt/);
 assert.equal(by("c").condition,true,"a condition task stops its branch on FALSE");
 assert.equal(by("c").contract.checks[0]?.path,"condition.txt");
 assert.equal(by("g").ownerGate,true);assert.equal(by("g").botId,"aa");
 assert.equal(by("x").botId,"bb");assert.match(by("x").contract.input,/external action[\s\S]*"connector":"facebook"[\s\S]*asking the owner/);
 assert.match(by("a").contract.input,/"tone":"short"/);
 assert.equal(by("r").botId,"bb","a report without its own agent goes to the nearest agent before it");
 const edges=p.plan.edges.map(e=>e.from+">"+e.to);
 assert.ok(edges.includes(p.nodeKeys.c+">"+p.nodeKeys.x),"what reaches an approval passes on to the task after it");
 assert.ok(edges.includes(p.nodeKeys.g+">"+p.nodeKeys.x),"the approval still orders what follows");
 assert.equal(p.plan.tasks.filter(t=>t.ownerGate).length,1);
});
test("WF03: a condition with two outputs keeps its TRUE and FALSE branches",()=>{
 const d:WorkflowDraft={id:"wf",ownerId:"owner",version:1,status:"draft",nodes:[
  {id:"start",kind:"trigger",label:"Manual"},
  {id:"a",kind:"agent",label:"Count the stock",agentId:"aa"},
  {id:"c",kind:"condition",label:"Stock is low",config:{test:{path:"/stock",op:"lt",value:10},branches:{yes:"buy",no:"wait"}}},
  {id:"buy",kind:"action",label:"Order more"},
  {id:"wait",kind:"report",label:"Nothing to order"}],edges:[
  {id:"e0",source:"start",target:"a"},{id:"e1",source:"a",target:"c"},{id:"e2",source:"c",target:"buy"},{id:"e3",source:"c",target:"wait"}]};
 const p=workflowChantierProposal(d,"owner",()=>true);
 const c=p.plan.tasks.find(t=>t.key===p.nodeKeys.c)!;
 assert.deepEqual(c.branches,{yes:p.nodeKeys.buy,no:p.nodeKeys.wait});
});
