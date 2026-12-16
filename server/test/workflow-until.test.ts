import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfuntil-"));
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

const owner = users.create("until-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const post = (id: string, label: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, ...extra } });
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "pn" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string; error?: string; uncertain?: boolean }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;



const man = (d: WorkflowDraft, until?: string) => runWorkflow(d, owner.id, { source: "manual", revision: 1, ...(until ? { until } : {}) });

test("« jusqu'à ce bloc » n'exécute que ce bloc et ses ancêtres", async () => {
  const d = wf([trig({ id: 7 }), pick("a", "/id"), post("w", "Envoi", `${base}/later`), rep], [["t", "a"], ["a", "w"], ["w", "r"]]);
  const run = await man(d, "a");
  assert.equal(run.status, "ok", run.error);
  assert.equal(JSON.parse(run.result!), 7);
  assert.equal(posts("/later"), 0, "le bloc d'écriture après la cible n'est pas parti");
  assert.deepEqual(run.steps.map((s) => [s.nodeId, s.status]), [["t", "ok"], ["a", "ok"], ["w", "skipped"], ["r", "skipped"]]);
});

test("un bloc d'une autre branche n'est pas exécuté", async () => {
  const d = wf([trig({ id: 1 }), pick("a", "/id"), post("w", "Autre", `${base}/side`), rep], [["t", "a"], ["t", "w"], ["a", "r"], ["w", "r"]]);
  const run = await man(d, "a");
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/side"), 0);
  assert.equal(run.steps.find((s) => s.nodeId === "w")!.status, "skipped");
});

test("sans « until », le workflow complet s'exécute comme avant", async () => {
  const d = wf([trig({ id: 3 }), post("w", "Envoi", `${base}/full`), rep], [["t", "w"], ["w", "r"]]);
  const run = await man(d);
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/full"), 1);
});

test("fermer le serveur de test", () => { server.close(); server.closeAllConnections?.(); });
