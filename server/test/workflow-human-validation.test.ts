import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfgate-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

// WF04 — the « Validation humaine » block is run by the direct runner as a pause (no chantier needed for it).
// Local fake service only: it answers { got: <body> }.
const hits: { method: string; url: string; body: string }[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = []; req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString();
    hits.push({ method: req.method ?? "", url: req.url ?? "", body });
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ got: body ? JSON.parse(body) : null }));
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
after(() => new Promise<void>((r) => server.close(() => r())));
const base = `http://127.0.0.1:${port}`;
const posts = (needle: string) => hits.filter((h) => h.method === "POST" && h.url.includes(needle)).length;

const { runWorkflow, workflowRuns, checkRunnable } = await import("../src/workflow-runner.js");
const { writeApprovals, GATE_METHOD } = await import("../src/workflow-write-approvals.js");
const { workflowExecutionMode } = await import("../src/workflow-draft.js");
const { workflowChantierProposal } = await import("../src/workflow-chantier-proposal.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { q, db } = await import("../src/db.js");
const { createWorkflowDraftStore } = await import("../src/workflow-draft-store.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("gate-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const other = users.create("gate-other@example.test", "Other", hashPassword("other-password-1"), "fr");
let n = 0;
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "gate" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const gate = { id: "g", kind: "approval" as const, label: "Relire avant envoi" };
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const post = (id: string, url: string) => ({ id, kind: "action" as const, label: "Envoi", config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } } } });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;

test("a graph with a human validation block now runs directly (agent blocks still go through a chantier)", () => {
  const d = wf([trig({}), gate, rep], [["t", "g"], ["g", "r"]]);
  assert.equal(workflowExecutionMode(d).mode, "direct");
  assert.doesNotThrow(() => checkRunnable(d));
  const withAgent = wf([trig({}), { id: "a", kind: "agent", label: "Rédiger", agentId: "bot1" }, gate, rep], [["t", "a"], ["a", "g"], ["g", "r"]]);
  assert.equal(workflowExecutionMode(withAgent).mode, "chantier");
  assert.throws(() => checkRunnable(withAgent), /chantier/);
  // In a chantier, the same block stays an owner gate.
  const p = workflowChantierProposal(withAgent, owner.id, () => true);
  assert.equal(p.plan.tasks.find((t) => t.title.startsWith("Approval"))?.ownerGate, true);
});

test("manual run: the run pauses at the block, nothing after it runs; validating continues with the same data", async () => {
  const d = wf([trig({ order: { id: 42, total: 19.5 } }), pick("p", "/order"), gate, rep], [["t", "p"], ["p", "g"], ["g", "r"]]);
  const held = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  assert.equal(held.status, "awaiting_approval");
  assert.equal(held.endedAt, null);
  assert.equal(stepOf(held, "g").status, "waiting");
  assert.match(stepOf(held, "g").output!, /En attente de ta validation/);
  assert.equal(stepOf(held, "r").status, "skipped");
  assert.equal(held.result, null);
  const cards = pendingOf(d.id);
  assert.equal(cards.length, 1);
  assert.equal(cards[0]!.method, GATE_METHOD);
  assert.equal(cards[0]!.host, "");
  assert.equal(cards[0]!.nodeLabel, "Relire avant envoi");
  assert.match(cards[0]!.preview, /"id":42/);
  // Another account can neither see nor answer it.
  assert.equal(writeApprovals.list(other.id).length, 0);
  await assert.rejects(() => writeApprovals.decide(other.id, cards[0]!.id, "approve"), /introuvable/);

  const res = await writeApprovals.decide(owner.id, cards[0]!.id, "approve");
  assert.equal(res.status, "done");
  assert.match(res.outcome, /Validée/);
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "ok", run.error);
  assert.ok(run.endedAt);
  assert.deepEqual(JSON.parse(run.result!), { id: 42, total: 19.5 });
  assert.deepEqual(run.steps.map((s) => [s.nodeId, s.status]), [["t", "ok"], ["p", "ok"], ["g", "ok"], ["r", "ok"]]);
  assert.match(stepOf(run, "g").output!, /^Validé par toi/);
  await assert.rejects(() => writeApprovals.decide(owner.id, cards[0]!.id, "approve"), /déjà reçu une réponse/);
});

test("refusing stops the run for good: the blocks after the validation never run", async () => {
  const d = wf([trig({ id: 1 }), gate, post("w", `${base}/after-refuse`), rep], [["t", "g"], ["g", "w"], ["w", "r"]]);
  const held = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  const res = await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "refuse");
  assert.equal(res.status, "refused");
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "error");
  assert.match(run.error, /validation refusée/);
  assert.equal(stepOf(run, "g").status, "error");
  assert.equal(stepOf(run, "w").status, "skipped");
  assert.equal(posts("/after-refuse"), 0);
});

test("no answer: the validation expires and the run is closed, nothing after it runs", async () => {
  const d = wf([trig({ id: 2 }), gate, rep], [["t", "g"], ["g", "r"]]);
  const held = await runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
  const [card] = pendingOf(d.id);
  q.run("UPDATE workflow_write_approvals SET expires_at = ? WHERE id = ?", Date.now() - 1, card!.id);
  writeApprovals.reconcile();
  assert.equal(writeApprovals.get(owner.id, card!.id)!.status, "expired");
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "error");
  assert.match(run.error, /validation expirée/);
  await assert.rejects(() => writeApprovals.decide(owner.id, card!.id, "approve"), /expiré/);
});

test("scheduled run: validation first, then the external write after it is still held for its own approval", async () => {
  const d = wf([trig({ msg: "bonjour" }), gate, post("w", `${base}/after-gate`), rep], [["t", "g"], ["g", "w"], ["w", "r"]]);
  const held = await runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
  await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "approve");
  let run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "awaiting_approval", "the write after the validation waits for its own approval");
  assert.equal(posts("/after-gate"), 0);
  const [write] = pendingOf(d.id);
  assert.equal(write!.method, "POST");
  await writeApprovals.decide(owner.id, write!.id, "approve");
  assert.equal(posts("/after-gate"), 1);
  run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "ok", run.error);
  assert.deepEqual(JSON.parse(hits.filter((h) => h.url === "/after-gate")[0]!.body), { msg: "bonjour" });
});

test("a repeated scheduled run replaces the identical waiting validation instead of piling cards up", async () => {
  const d = wf([trig({ day: "lundi" }), gate, rep], [["t", "g"], ["g", "r"]]);
  const first = await runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
  const second = await runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
  assert.equal(pendingOf(d.id).length, 1);
  assert.equal(workflowRuns.get(owner.id, first.id)!.status, "error");
  assert.equal(workflowRuns.get(owner.id, second.id)!.status, "awaiting_approval");
});

test("a reused workflow (sub-workflow) may not contain a human validation", async () => {
  const store = createWorkflowDraftStore(db);
  const child = wf([trig({}), gate, rep], [["t", "g"], ["g", "r"]], "gate-child");
  store.create(owner.id, child);
  const parent = wf([trig({}), { id: "s", kind: "action", label: "Réutiliser", config: { operation: { kind: "subworkflow", draftId: "gate-child" } } }, rep], [["t", "s"], ["s", "r"]]);
  await assert.rejects(() => runWorkflow(parent, owner.id, { source: "manual", revision: 1 }), /validation humaine/);
  assert.equal(pendingOf("gate-child").length, 0);
});
