import assert from "node:assert/strict";
import { test } from "node:test";
import { addDraftConnection, removeDraftConnection, assertWorkflowOwner, validateWorkflowDraft, type WorkflowDraft } from "../src/workflow-draft.js";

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
