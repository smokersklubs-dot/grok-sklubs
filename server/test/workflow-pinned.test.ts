import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfpin-"));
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
    if (req.url === "/bad") { res.writeHead(400, { "content-type": "application/json" }); res.end('{"no":1}'); return; }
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

const owner = users.create("pin-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const post = (id: string, label: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, ...extra } });
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "pn" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string; error?: string; uncertain?: boolean }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;



const man = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "manual", revision: 1 });

test("a pinned block answers with its fixed data in a manual run, without any call", async () => {
  const w = { ...post("w", "Envoi", `${base}/pin`), config: { ...post("w", "Envoi", `${base}/pin`).config, pinned: { id: 42, ok: true } } };
  const d = wf([trig({ a: 1 }), w, pick("p", "/id"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const run = await man(d);
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/pin"), 0, "the pinned write was not sent");
  assert.equal(JSON.parse(run.result!), 42);
  assert.equal(stepOf(run, "w").status, "ok");
  assert.match(stepOf(run, "w").output!, /^Données épinglées/);
  assert.equal((run.steps.find((s) => s.nodeId === "w") as { pinned?: boolean }).pinned, true);
});

test("a scheduled run never uses the pin: the real block runs (a write waits for approval)", async () => {
  const w = { ...post("w", "Envoi", `${base}/pin2`), config: { ...post("w", "Envoi", `${base}/pin2`).config, pinned: { fake: true } } };
  const d = wf([trig({ a: 1 }), w, rep], [["t", "w"], ["w", "r"]]);
  const run = await sched(d);
  assert.equal(run.status, "awaiting_approval");
  assert.equal(posts("/pin2"), 0);
  assert.ok(!JSON.stringify(run).includes("fake"), "the pinned value is not what the run produced");
});

test("pinned data is refused when it cannot be a test value", async () => {
  const bigPin = { ...post("w", "Envoi", `${base}/x`), config: { ...post("w", "Envoi", `${base}/x`).config, pinned: "x".repeat(120_000) } };
  await assert.rejects(man(wf([trig({}), bigPin, rep], [["t", "w"], ["w", "r"]])), /épinglées/);
  const onReport = { ...rep, config: { pinned: { a: 1 } } };
  await assert.rejects(man(wf([trig({}), onReport as never], [["t", "r"]])), /seules les étapes de traitement/);
});

test("close the fixture server", () => { server.close(); server.closeAllConnections?.(); });
