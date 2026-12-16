import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfoff-"));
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

const owner = users.create("off-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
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
const off = (b: ReturnType<typeof post>) => ({ ...b, config: { ...b.config, disabled: true } });

test("un bloc désactivé n'envoie rien et laisse passer les données", async () => {
  const d = wf([trig({ id: 9 }), off(post("w", "Envoi", `${base}/off`)), pick("p", "/id"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const run = await man(d);
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/off"), 0);
  assert.equal(JSON.parse(run.result!), 9);
  assert.match(stepOf(run, "w").output!, /^Bloc désactivé/);
});

test("désactivé reste vrai en exécution automatique : aucune approbation, aucun envoi", async () => {
  const d = wf([trig({ id: 1 }), off(post("w", "Envoi", `${base}/offs`)), rep], [["t", "w"], ["w", "r"]]);
  const run = await sched(d);
  assert.equal(run.status, "ok", run.error);
  assert.equal(posts("/offs"), 0);
  assert.equal(pendingOf(d.id).length, 0);
});

test("« désactivé » et la note sont validés", async () => {
  const bad = wf([trig({}), { ...rep, config: { disabled: true } }], [["t", "r"]]);
  await assert.rejects(() => man(bad), /désactivé/);
  const longNote = wf([trig({}), { ...pick("a", "/id"), config: { ...pick("a", "/id").config, note: "x".repeat(501) } }, rep], [["t", "a"], ["a", "r"]]);
  await assert.rejects(() => man(longNote), /note/);
  const ok = wf([trig({ id: 2 }), { ...pick("a", "/id"), config: { ...pick("a", "/id").config, note: "Prend l'identifiant" } }, rep], [["t", "a"], ["a", "r"]]);
  assert.equal((await man(ok)).status, "ok");
});

test("fermer le serveur de test", () => { server.close(); server.closeAllConnections?.(); });
