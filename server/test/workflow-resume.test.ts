import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfresume-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

// Local fake service only. It answers { got: <body> } so the blocks after a write have something to read.
const hits: { method: string; url: string; body: string }[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = []; req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks).toString();
    hits.push({ method: req.method ?? "", url: req.url ?? "", body });
    if (req.url === "/boom") { res.writeHead(500); res.end("x"); return; }
    if (req.url === "/drop") { req.socket.destroy(); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ got: body ? JSON.parse(body) : null, url: req.url }));
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
const base = `http://127.0.0.1:${port}`;
const posts = (needle: string) => hits.filter((h) => h.method === "POST" && h.url.includes(needle)).length;

const { runWorkflow, workflowRuns } = await import("../src/workflow-runner.js");
const { writeApprovals } = await import("../src/workflow-write-approvals.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("wr-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const post = (id: string, label: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, ...extra } });
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "wr" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string; error?: string; uncertain?: boolean }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;

test("approving the write resumes the graph after it, with the service's answer", async () => {
  const d = wf([trig({ id: 7 }), post("w", "Envoi", `${base}/ok`), pick("p", "/body/got"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const held = await sched(d);
  assert.equal(held.status, "awaiting_approval");
  assert.equal(posts("/ok"), 0);
  const [a] = pendingOf(d.id);
  const res = await writeApprovals.decide(owner.id, a!.id, "approve");
  assert.equal(res.status, "done");
  assert.equal(posts("/ok"), 1);
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "ok", run.error);
  assert.deepEqual(JSON.parse(run.result!), { id: 7 }, "the block after the write read the answer");
  assert.ok(run.endedAt);
  assert.deepEqual(run.steps.map((s) => [s.nodeId, s.status]), [["t", "ok"], ["w", "ok"], ["p", "ok"], ["r", "ok"]]);
  assert.match(stepOf(run, "w").output!, /^Envoyé après ton approbation/);
  await assert.rejects(() => writeApprovals.decide(owner.id, a!.id, "approve"), /déjà reçu une réponse/);
  assert.equal(posts("/ok"), 1);
});

test("refusing stops the run for good: nothing is sent and nothing after the write runs", async () => {
  const d = wf([trig({ id: 1 }), post("w", "Envoi", `${base}/no`), pick("p", "/body"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const held = await sched(d);
  await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "refuse");
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "error");
  assert.match(run.error, /refusée/);
  assert.equal(stepOf(run, "w").status, "error");
  assert.equal(stepOf(run, "p").status, "skipped");
  assert.equal(posts("/no"), 0);
});

test("a write that fails or whose outcome is unknown ends the run; it is never sent again", async () => {
  const f = wf([trig({ id: 1 }), post("w", "Envoi", `${base}/boom`), pick("p", "/body"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const hf = await sched(f);
  await writeApprovals.decide(owner.id, pendingOf(f.id)[0]!.id, "approve");
  const rf = workflowRuns.get(owner.id, hf.id)!;
  assert.equal(rf.status, "error");
  assert.equal(stepOf(rf, "p").status, "skipped");
  const u = wf([trig({ id: 1 }), post("w", "Envoi", `${base}/drop`), pick("p", "/body"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const hu = await sched(u);
  const before = posts("/drop");
  await writeApprovals.decide(owner.id, pendingOf(u.id)[0]!.id, "approve");
  const ru = workflowRuns.get(owner.id, hu.id)!;
  assert.equal(ru.status, "error");
  assert.equal(stepOf(ru, "w").uncertain, true);
  assert.equal(posts("/drop") - before, 1, "sent once, never retried");
});

test("two writes in a row: the second waits for its own approval and can use the first answer", async () => {
  const second = { ...post("w2", "Second", `${base}/second`), config: { operation: { kind: "http", method: "POST", url: `${base}/second`, retries: 0, body: { mode: "json", value: { from: "{{/body/url}}" } } } } };
  const d = wf([trig({ id: 1 }), post("w1", "Premier", `${base}/first`), second, rep], [["t", "w1"], ["w1", "w2"], ["w2", "r"]]);
  const held = await sched(d);
  await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "approve");
  const mid = workflowRuns.get(owner.id, held.id)!;
  assert.equal(mid.status, "awaiting_approval", "the run waits again for the second write");
  assert.equal(posts("/second"), 0);
  const [b] = pendingOf(d.id);
  assert.equal(b!.nodeId, "w2");
  await writeApprovals.decide(owner.id, b!.id, "approve");
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/first"), 1); assert.equal(posts("/second"), 1);
  assert.deepEqual(JSON.parse(hits.find((h) => h.url === "/second")!.body), { from: "/first" });
  assert.deepEqual(run.steps.map((s) => s.status), ["ok", "ok", "ok", "ok"]);
});

test("a loop of writes: the run resumes only when every item was approved and sent, with the list of answers in order", async () => {
  const d = wf([trig([{ k: "a" }, { k: "b" }, { k: "c" }]), { ...post("w", "Boucle", `${base}/loop/{{/k}}`, { each: { max: 5 } }), config: { operation: { kind: "http", method: "POST", url: `${base}/loop/{{/k}}`, retries: 0, body: { mode: "input" } }, each: { max: 5 } } }, rep], [["t", "w"], ["w", "r"]]);
  const held = await sched(d);
  const cards = pendingOf(d.id);
  assert.equal(cards.length, 3);
  await writeApprovals.decide(owner.id, cards[0]!.id, "approve");
  await writeApprovals.decide(owner.id, cards[1]!.id, "approve");
  assert.equal(workflowRuns.get(owner.id, held.id)!.status, "awaiting_approval", "one item still waits");
  await writeApprovals.decide(owner.id, cards[2]!.id, "approve");
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "ok", run.error);
  const list = JSON.parse(run.result!) as { body: { url: string } }[];
  assert.equal(list.length, 3);
  assert.deepEqual(hits.filter((h) => h.url.startsWith("/loop/")).map((h) => h.url).sort(), ["/loop/a", "/loop/b", "/loop/c"]);
});

test("a loop: one refusal cancels the other waiting writes and stops the run; nothing more is sent", async () => {
  const d = wf([trig([{ k: "x" }, { k: "y" }, { k: "z" }]), { id: "w", kind: "action", label: "Boucle", config: { operation: { kind: "http", method: "POST", url: `${base}/cancel/{{/k}}`, retries: 0, body: { mode: "input" } }, each: {} } }, rep], [["t", "w"], ["w", "r"]]);
  const held = await sched(d);
  const cards = pendingOf(d.id);
  await writeApprovals.decide(owner.id, cards[0]!.id, "approve");
  await writeApprovals.decide(owner.id, cards[1]!.id, "refuse");
  assert.equal(pendingOf(d.id).length, 0, "the third card was cancelled");
  assert.equal(workflowRuns.get(owner.id, held.id)!.status, "error");
  assert.equal(posts("/cancel/"), 1, "only the approved item went out");
  await assert.rejects(() => writeApprovals.decide(owner.id, cards[2]!.id, "approve"), /déjà reçu une réponse/);
  assert.equal(posts("/cancel/"), 1);
});

test("the same request waiting from an older run is replaced by the newer run; only the newer one resumes", async () => {
  const d = wf([trig({ same: true }), post("w", "Envoi", `${base}/daily`), rep], [["t", "w"], ["w", "r"]]);
  const first = await sched(d);
  const second = await sched(d);
  const cards = pendingOf(d.id);
  assert.equal(cards.length, 1);
  const old = workflowRuns.get(owner.id, first.id)!;
  assert.equal(old.status, "error");
  assert.match(old.error, /Remplacée/);
  await writeApprovals.decide(owner.id, cards[0]!.id, "approve");
  assert.equal(workflowRuns.get(owner.id, second.id)!.status, "ok");
  assert.equal(workflowRuns.get(owner.id, first.id)!.status, "error");
  assert.equal(posts("/daily"), 1);
});

test("an approval that expires closes its run: nothing is sent, nothing continues", async () => {
  const d = wf([trig({ id: 1 }), post("w", "Envoi", `${base}/late`), pick("p", "/body"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const held = await sched(d);
  q.run("UPDATE workflow_write_approvals SET expires_at = ? WHERE draft_id = ?", Date.now() - 1000, d.id);
  assert.equal(pendingOf(d.id).length, 0);
  const run = workflowRuns.get(owner.id, held.id)!;
  assert.equal(run.status, "error");
  assert.match(run.error, /expirée/);
  assert.equal(posts("/late"), 0);
});

test("close fixtures", async () => { server.closeAllConnections?.(); await new Promise<void>((r) => server.close(() => r())); });
