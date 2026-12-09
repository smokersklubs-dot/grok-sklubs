import assert from "node:assert/strict";
import { test } from "node:test";
import { addDraftConnection, removeDraftConnection, assertWorkflowOwner, validateWorkflowDraft, moveDraftNode, assignDraftAgent, eligibleDraftAgents, type WorkflowDraft } from "../src/workflow-draft.js";

const draft = (): WorkflowDraft => ({
  id: "workflow_1", ownerId: "user_1", version: 1, status: "draft",
  nodes: [
    { id: "start", kind: "trigger", label: "Daily schedule" },
    { id: "approval", kind: "approval", label: "Owner approval" },
    { id: "report", kind: "report", label: "Summary" },
  ],
  edges: [{ id: "edge_1", source: "start", target: "approval" }, { id: "edge_2", source: "approval", target: "report" }],
});
test("WF01: valid workflow draft returns topological order", () => {
  const result = validateWorkflowDraft(draft());
  assert.equal(result.ok, true);
  assert.deepEqual(result.order, ["start", "approval", "report"]);
});
test("WF01: cyclic graph is rejected", () => {
  const v = draft(); v.edges.push({ id: "edge_3", source: "report", target: "approval" });
  assert.equal(validateWorkflowDraft(v).ok, false);
});
test("WF01: missing node is rejected", () => {
  const v = draft(); v.edges[0]!.target = "missing";
  assert.equal(validateWorkflowDraft(v).ok, false);
});
test("WF01: disconnected node is rejected", () => {
  const v = draft(); v.edges = [];
  assert.equal(validateWorkflowDraft(v).ok, false);
});
test("WF01: owner isolation is enforced", () => {
  assert.doesNotThrow(() => assertWorkflowOwner(draft(), "user_1"));
  assert.throws(() => assertWorkflowOwner(draft(), "user_2"));
});
test("WF01: activation through the draft schema is rejected", () => {
  const v = { ...draft(), status: "active" };
  assert.equal(validateWorkflowDraft(v).ok, false);
});
test("WF01: invalid input is rejected without throwing", () => {
  assert.equal(validateWorkflowDraft(null).ok, false);
  assert.equal(validateWorkflowDraft({}).ok, false);
});


test("WF01: a new connection may create an additional dependency but never mutate the original", () => {
  const d = draft();
  const next = addDraftConnection(d, { id: "edge_3", source: "start", target: "report" });
  assert.equal(d.edges.length, 2);
  assert.equal(next.edges.length, 3);
  assert.equal(validateWorkflowDraft(next).ok, true);
  assert.equal(removeDraftConnection(next, "edge_3").edges.length, 2);
  assert.equal(next.edges.length, 3);
});
test("WF01: connection editing rejects duplicate pairs, cycles, trigger inputs and orphaned nodes", () => {
  const d = draft();
  assert.throws(() => addDraftConnection(d, { id: "edge_3", source: "start", target: "approval" }));
  assert.throws(() => addDraftConnection(d, { id: "edge_3", source: "report", target: "approval" }));
  assert.throws(() => addDraftConnection(d, { id: "edge_3", source: "report", target: "start" }));
  assert.throws(() => addDraftConnection(d, { id: "edge_3", source: "start", target: "missing" }));
  assert.throws(() => removeDraftConnection(d, "edge_1"));
  assert.throws(() => removeDraftConnection(d, "missing"));
  assert.equal(d.edges.length, 2);
});


test("WF01: moving a node changes presentation, not connections, and is JSON round-trip compatible", () => {
  const d=draft();
  const next=moveDraftNode(d,"approval",{x:280,y:160});
  assert.equal(d.nodes[1]!.position,undefined);
  assert.deepEqual(next.nodes[1]!.position,{x:280,y:160});
  assert.deepEqual(next.edges,d.edges);
  assert.deepEqual(validateWorkflowDraft(JSON.parse(JSON.stringify(next))),validateWorkflowDraft(d));
});
test("WF01: graph positions reject non-finite, negative, fractional, oversized and missing-node coordinates", () => {
  for (const p of [{x:NaN,y:0},{x:Infinity,y:0},{x:-1,y:0},{x:0.5,y:2},{x:0,y:4001}]) {
    const d=draft();d.nodes[0]!.position=p;
    assert.equal(validateWorkflowDraft(d).ok,false);
    assert.throws(()=>moveDraftNode(d,"start",p));
  }
  assert.throws(()=>moveDraftNode(draft(),"missing",{x:0,y:0}));
});


test("WF01: agent assignment is a draft reference, immutable and removable",()=>{
 const d=draft();d.nodes[1]!.kind="agent";
 const assigned=assignDraftAgent(d,"approval","agent_a");
 assert.equal(d.nodes[1]!.agentId,undefined);
 assert.equal(assigned.nodes[1]!.agentId,"agent_a");
 assert.equal(eligibleDraftAgents(assigned,id=>id==="agent_a"),true);
 assert.equal(eligibleDraftAgents(assigned,()=>false),false);
 assert.equal(eligibleDraftAgents(assignDraftAgent(assigned,"approval",null),()=>false),true);
 assert.throws(()=>assignDraftAgent(d,"start","agent_a"));
 assert.throws(()=>assignDraftAgent(d,"approval","../invalid"));
});
test("WF01: non-agent and malformed references are rejected",()=>{
 const d=draft();d.nodes[0]!.agentId="agent_a";assert.equal(validateWorkflowDraft(d).ok,false);
 d.nodes[0]!.agentId=undefined;d.nodes[1]!.kind="agent";d.nodes[1]!.agentId="";assert.equal(validateWorkflowDraft(d).ok,false);
});
