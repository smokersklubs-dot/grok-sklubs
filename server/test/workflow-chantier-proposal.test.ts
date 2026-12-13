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
test("WF03: proposal rejects foreign ownership, unavailable agents and unsupported nodes/settings",()=>{
 assert.throws(()=>workflowChantierProposal(draft(),"other",()=>true));
 assert.throws(()=>workflowChantierProposal(draft(),"owner",id=>id!=="cc"));
 const d=draft();d.nodes[1]!.agentId=undefined;assert.throws(()=>workflowChantierProposal(d,"owner",()=>true));
 d.nodes[1]!.kind="action";assert.throws(()=>workflowChantierProposal(d,"owner",()=>true));
 const x=draft();x.nodes[0]!.config={schedule:"daily"};assert.throws(()=>workflowChantierProposal(x,"owner",()=>true));
});
