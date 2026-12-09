import assert from "node:assert/strict";
import { test } from "node:test";
import { planWorkflowDraft } from "../src/workflow-preview.js";
import type { WorkflowDraft } from "../src/workflow-draft.js";

const draft = (): WorkflowDraft => ({
  id: "campaign", ownerId: "owner_1", status: "draft", version: 1,
  nodes: [
    { id: "trigger", kind: "trigger", label: "Every Monday" },
    { id: "agent", kind: "agent", label: "Write captions", config: { secretRef: "do_not_show" } },
    { id: "approve", kind: "approval", label: "Owner reviews" },
    { id: "publish", kind: "action", label: "Publish post" },
    { id: "report", kind: "report", label: "Summary" },
  ],
  edges: [
    { id: "a", source: "trigger", target: "agent" },
    { id: "b", source: "agent", target: "approve" },
    { id: "c", source: "approve", target: "publish" },
    { id: "d", source: "publish", target: "report" },
  ],
});

test("WF01.3: dry run reports ordering and flags sensitive operations", () => {
  const result = planWorkflowDraft(draft(), "owner_1", 1_000);
  assert.deepEqual(result.steps.map(s => s.nodeId), ["trigger", "agent", "approve", "publish", "report"]);
  assert.deepEqual(result.approvalNodes, ["approve", "publish"]);
  assert.equal(result.executable, false);
  assert.equal(result.mode, "dry-run");
  assert.ok(result.steps.every(s => s.state === "planned"));
  assert.equal(result.steps.find(s => s.nodeId === "publish")?.requiresOwnerApproval, true);
});

test("WF01.3: secrets and config are not leaked in preview steps", () => {
  const result = planWorkflowDraft(draft(), "owner_1");
  assert.ok(!JSON.stringify(result).includes("do_not_show"));
});

test("WF01.3: owner isolation prevents reading another tenant's workflow", () => {
  assert.throws(() => planWorkflowDraft(draft(), "owner_2"));
});

test("WF01.3: fingerprint is stable, content-addressed and changes with edits", () => {
  const first = draft();
  const a = planWorkflowDraft(first, "owner_1", 1_000);
  const b = planWorkflowDraft(first, "owner_1", 2_000);
  assert.equal(a.fingerprint, b.fingerprint);
  const changed = draft(); changed.nodes[0]!.label = "Every Friday";
  assert.notEqual(a.fingerprint, planWorkflowDraft(changed, "owner_1").fingerprint);
  assert.match(a.fingerprint, /^[a-f0-9]{64}$/);
});

test("WF01.3: rejects cyclic or unauthorized graph", () => {
  const changed = draft(); changed.edges.push({ id: "e", source: "report", target: "agent" });
  assert.throws(() => planWorkflowDraft(changed, "owner_1"));
  assert.throws(() => planWorkflowDraft({ ...draft(), status: "active" } as unknown as WorkflowDraft, "owner_1"));
});

test("WF01.3: preview is a snapshot, not mutable with original input", () => {
  const source = draft();
  const p = planWorkflowDraft(source, "owner_1");
  source.nodes[0]!.label = "Modified later";
  assert.equal(p.steps[0]!.label, "Every Monday");
});
