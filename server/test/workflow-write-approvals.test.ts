import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfappr-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

// An unattended run never writes on its own. Local fake service only: no provider, no credential, no real network.
const hits: { method: string; url: string; body: string }[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = []; req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    hits.push({ method: req.method ?? "", url: req.url ?? "", body: Buffer.concat(chunks).toString() });
    if (req.url === "/boom") { res.writeHead(500); res.end("x"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end('{"ok":true}');
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
const base = `http://127.0.0.1:${port}`;
const count = (needle: string) => hits.filter((h) => `${h.method} ${h.url}`.includes(needle)).length;

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword } = await import("../src/auth.js");
const { runWorkflow } = await import("../src/workflow-runner.js");
const { writeApprovals, sweepWrites, WRITE_APPROVAL } = await import("../src/workflow-write-approvals.js");
const { q } = await import("../src/db.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("wa-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const other = users.create("wa-other@example.test", "Other", hashPassword("other-password-1"), "fr");
const cookie = `sklubot_session=${createSession(owner.id).token}`;
const otherCookie = `sklubot_session=${createSession(other.id).token}`;
let ip = 0;
async function call(method: string, url: string, body?: unknown, who = cookie) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who, "x-forwarded-for": `198.51.100.${++ip % 250}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json };
}
let n = 0;
function graph(method: string, url: string, input: unknown = { a: 1 }, body: unknown = { mode: "input" }, id = "wa" + ++n): WorkflowDraft {
  return { id, ownerId: owner.id, version: 1, status: "draft",
    nodes: [{ id: "s", kind: "trigger", label: "In", config: { input } }, { id: "c", kind: "action", label: "Envoi", config: { operation: { kind: "http", method, url, body, retries: 0 } } }, { id: "r", kind: "report", label: "Out" }],
    edges: [{ id: "e1", source: "s", target: "c" }, { id: "e2", source: "c", target: "r" }] };
}
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });

test("an unattended run holds a write: nothing is sent, the run is neither a success nor a failure", async () => {
  const d = graph("POST", `${base}/send`, { q: "sk_live_abcdef1234567890abcd", a: 1 });
  const r = await sched(d);
  assert.equal(count("POST /send"), 0);
  assert.equal(r.status, "awaiting_approval");
  assert.equal(r.steps[1]!.status, "waiting");
  assert.equal(r.steps[2]!.status, "skipped");
  assert.equal(r.result, null);
  const [a] = writeApprovals.list(owner.id, "pending").filter((x) => x.draftId === d.id);
  assert.ok(a);
  assert.equal(a!.method, "POST");
  assert.ok(!a!.preview.includes("sk_live_abcdef1234567890abcd"), "a secret-looking value is masked in the preview");
  // the same run again reuses the pending approval instead of piling up cards
  await sched(d);
  assert.equal(writeApprovals.list(owner.id, "pending").filter((x) => x.draftId === d.id).length, 1);
  assert.equal(count("POST /send"), 0);
});
test("a read in an unattended run is not held; the owner's own manual run is not held either", async () => {
  const get = await sched(graph("GET", `${base}/read`, {}, { mode: "none" }));
  assert.equal(get.status, "ok", get.error);
  assert.equal(count("GET /read"), 1);
  const manual = await runWorkflow(graph("POST", `${base}/manual`), owner.id, { source: "manual", revision: 1 });
  assert.equal(manual.status, "ok", manual.error);
  assert.equal(count("POST /manual"), 1);
});
test("approving sends that exact request once; a second answer (or a double click) sends nothing more", async () => {
  const d = graph("POST", `${base}/once`);
  await sched(d);
  const a = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d.id)!;
  const [first, second] = await Promise.all([
    call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" }),
    call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" }),
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 409]);
  assert.equal(count("POST /once"), 1, "one request, however many clicks");
  assert.equal(writeApprovals.get(owner.id, a.id)!.status, "done");
  const again = await call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" });
  assert.equal(again.status, 409);
  assert.equal(count("POST /once"), 1);
});
test("refusing sends nothing, ever; an expired approval cannot be used", async () => {
  const d = graph("DELETE", `${base}/refuse`, {}, { mode: "none" });
  await sched(d);
  const a = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d.id)!;
  assert.equal((await call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "refuse" })).status, 200);
  assert.equal((await call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" })).status, 409);
  const d2 = graph("PUT", `${base}/expire`);
  await sched(d2);
  const b = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d2.id)!;
  q.run("UPDATE workflow_write_approvals SET expires_at = ? WHERE id = ?", Date.now() - 1000, b.id);
  const late = await call("POST", `/workflow-approvals/${b.id}/decision`, { decision: "approve" });
  assert.equal(late.status, 409);
  assert.equal(writeApprovals.get(owner.id, b.id)!.status, "expired");
  assert.equal(count("DELETE /refuse") + count("PUT /expire"), 0);
});
test("new data means a new approval: an old approval never covers a different request", async () => {
  const d1 = graph("POST", `${base}/data`, { who: "a" }, { mode: "input" }, "same-draft");
  await sched(d1);
  const d2 = graph("POST", `${base}/data`, { who: "b" }, { mode: "input" }, "same-draft");
  await sched(d2);
  const pend = writeApprovals.list(owner.id, "pending").filter((x) => x.draftId === "same-draft");
  assert.equal(pend.length, 2);
  assert.notEqual(pend[0]!.preview, pend[1]!.preview);
});
test("a service error after approval is uncertain and is never sent again; a crash while sending becomes uncertain", async () => {
  const d = graph("POST", `${base}/boom`);
  await sched(d);
  const a = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d.id)!;
  const res = await call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" });
  assert.equal(res.json.approval.status, "uncertain");
  assert.match(res.json.approval.outcome, /incertain/);
  assert.equal(count("POST /boom"), 1);
  // reserved before the call, then the server stopped: the start-up sweep marks it uncertain, nothing is replayed
  const d2 = graph("POST", `${base}/crash`);
  await sched(d2);
  const b = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d2.id)!;
  q.run("UPDATE workflow_write_approvals SET status = 'sending' WHERE id = ?", b.id);
  assert.equal(sweepWrites(), 1);
  assert.equal(writeApprovals.get(owner.id, b.id)!.status, "uncertain");
  assert.equal((await call("POST", `/workflow-approvals/${b.id}/decision`, { decision: "approve" })).status, 409);
  assert.equal(count("POST /crash"), 0);
});
test("another account sees and decides nothing", async () => {
  const d = graph("POST", `${base}/private`);
  await sched(d);
  const a = writeApprovals.list(owner.id, "pending").find((x) => x.draftId === d.id)!;
  assert.equal((await call("GET", "/workflow-approvals", undefined, otherCookie)).json.approvals.length, 0);
  assert.equal((await call("POST", `/workflow-approvals/${a.id}/decision`, { decision: "approve" }, otherCookie)).status, 404);
  assert.equal(count("POST /private"), 0);
  assert.equal((await call("GET", "/workflow-approvals?status=bogus")).status, 400);
});
test("at most 20 writes wait at once; the next run fails clearly instead of piling up", async () => {
  const have = writeApprovals.list(owner.id, "pending").length;
  for (let i = have; i < WRITE_APPROVAL.maxPending; i++) await sched(graph("POST", `${base}/cap${i}`));
  const over = await sched(graph("POST", `${base}/over`));
  assert.equal(over.status, "error");
  assert.match(over.error, /Trop d'écritures/);
  assert.equal(writeApprovals.list(owner.id, "pending").length, WRITE_APPROVAL.maxPending);
  server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r()));
});
