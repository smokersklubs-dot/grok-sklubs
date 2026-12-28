import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "ollobu-workflow-evidence-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "test-secret-test-secret-workflow-evidence";
process.env.NO_SCHEDULER = "1";
delete process.env.DB_PATH;
const { runWorkflow, workflowRuns } = await import("../src/workflow-runner.js");
const { writeApprovals } = await import("../src/workflow-write-approvals.js");
const { users } = await import("../src/store.js");
const { hashPassword, seal } = await import("../src/auth.js");
const { db, q } = await import("../src/db.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";
const owner = users.create("workflow-evidence@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const outsider = users.create("workflow-evidence-other@example.test", "Other", hashPassword("other-password-1"), "fr");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
let serial = 0;
const report = { id: "r", kind: "report" as const, label: "Report" };
const gate = { id: "g", kind: "approval" as const, label: "Review" };
const trigger = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Start", config: { input } });
const write = (url: string, each = false) => ({ id: "w", kind: "action" as const, label: "Write", config: {
  operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } },
  ...(each ? { each: { max: 5 } } : {})
} });
function graph(nodes: WorkflowDraft["nodes"]): WorkflowDraft {
  return { id: "evidence-" + (++serial), ownerId: owner.id, version: 1, status: "draft", nodes,
    edges: nodes.slice(1).map((n, i) => ({ id: "edge" + i, source: nodes[i]!.id, target: n.id })) };
}
const schedule = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pending = (d: WorkflowDraft) => writeApprovals.list(owner.id, "pending").filter(a => a.draftId === d.id);
let calls = 0;
const fake = async () => { calls++; return new Response('{"ok":true}', { status: 200, headers: { "content-type": "application/json" } }); };
const loop = () => graph([trigger([{ id: 1 }, { id: 2 }]), write("https://fixture.example.test/order/{{/id}}", true), report]);

test("missing earlier response in an approval loop prevents the next write, and no tenant can approve it for the owner", async () => {
  const d = loop(), run = await schedule(d), [first, second] = pending(d);
  assert.equal(run.status, "awaiting_approval");
  const before = calls;
  await writeApprovals.decide(owner.id, first!.id, "approve", fake);
  assert.equal(calls, before + 1);
  q.run("UPDATE workflow_write_approvals SET result_enc=NULL WHERE id=? AND owner_id=?", first!.id, owner.id);
  await assert.rejects(() => writeApprovals.decide(outsider.id, second!.id, "approve", fake), /introuvable/);
  await assert.rejects(() => writeApprovals.decide(owner.id, second!.id, "approve", fake), /réponse.*introuvable|illisible/);
  const stopped = workflowRuns.get(owner.id, run.id)!;
  assert.equal(stopped.status, "error");
  assert.equal(stopped.steps.find(s => s.nodeId === "r")?.status, "skipped");
  assert.equal(stopped.resultSha256, null);
  assert.equal(calls, before + 1);
});

test("response corrupted while the last approved write is in flight never becomes a fabricated null result", async () => {
  const d = loop(), run = await schedule(d), [first, second] = pending(d);
  const before = calls;
  await writeApprovals.decide(owner.id, first!.id, "approve", fake);
  await writeApprovals.decide(owner.id, second!.id, "approve", async () => {
    q.run("UPDATE workflow_write_approvals SET result_enc=? WHERE id=? AND owner_id=?", seal('{"secrets":[]}'), first!.id, owner.id);
    return fake();
  });
  const stopped = workflowRuns.get(owner.id, run.id)!;
  assert.equal(stopped.status, "error");
  assert.equal(stopped.steps.find(s => s.nodeId === "r")?.status, "skipped");
  assert.equal(stopped.result, null);
  assert.equal(stopped.resultSha256, null);
  assert.equal(calls, before + 2, "both approved requests were sent once; neither is replayed");
});

test("a sealed request copied from another approval cannot authorize a different external write", async () => {
  const a = graph([trigger({ x: 1 }), write("https://fixture.example.test/one"), report]);
  const b = graph([trigger({ x: 2 }), write("https://fixture.example.test/two"), report]);
  const ra = await schedule(a); await schedule(b);
  const [aa] = pending(a), [ab] = pending(b);
  const otherRequest = q.get<{ request_enc: string }>("SELECT request_enc FROM workflow_write_approvals WHERE owner_id=? AND id=?", owner.id, ab!.id)!.request_enc;
  q.run("UPDATE workflow_write_approvals SET request_enc=? WHERE owner_id=? AND id=?", otherRequest, owner.id, aa!.id);
  const before = calls;
  const answer = await writeApprovals.decide(owner.id, aa!.id, "approve", fake);
  assert.equal(answer.status, "failed");
  assert.equal(calls, before);
  assert.equal(workflowRuns.get(owner.id, ra.id)?.status, "error");
  await writeApprovals.decide(owner.id, ab!.id, "refuse", fake);
});

test("malformed sealed validation is closed without a stuck sending state, and changed data is not approved", async () => {
  for (const payload of ["not-json", '{"gate":true,"value":{"changed":true}}']) {
    const d = graph([trigger({ original: true }), gate, report]);
    const run = await schedule(d), [a] = pending(d), before = calls;
    q.run("UPDATE workflow_write_approvals SET request_enc=? WHERE owner_id=? AND id=?", seal(payload), owner.id, a!.id);
    const answer = await writeApprovals.decide(owner.id, a!.id, "approve", fake);
    assert.equal(answer.status, "failed");
    assert.equal(workflowRuns.get(owner.id, run.id)?.status, "error");
    assert.equal(calls, before);
  }
});

test("a genuine null validation is resumed exactly once without an external call", async () => {
  const d = graph([trigger(null), gate, report]), run = await schedule(d), [a] = pending(d), before = calls;
  const answer = await writeApprovals.decide(owner.id, a!.id, "approve", fake);
  assert.equal(answer.status, "done");
  const finished = workflowRuns.get(owner.id, run.id)!;
  assert.equal(finished.status, "ok");
  assert.equal(finished.result, "null");
  assert.ok(finished.resultSha256);
  await assert.rejects(() => writeApprovals.decide(owner.id, a!.id, "approve", fake), /déjà reçu/);
  assert.equal(calls, before);
});
