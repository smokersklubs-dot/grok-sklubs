import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfsub-"));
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
const { q, db } = await import("../src/db.js");
const { createWorkflowDraftStore } = await import("../src/workflow-draft-store.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("sub-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const post = (id: string, label: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, ...extra } });
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "pn" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string; error?: string; uncertain?: boolean }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;



const store = createWorkflowDraftStore(db);
const other = users.create("sub-other@example.test", "Autre", hashPassword("other-password-1"), "fr");
const man = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "manual", revision: 1 });
const sub = (id: string, draftId: string) => ({ id, kind: "action" as const, label: "Réutiliser " + id, config: { operation: { kind: "subworkflow", draftId } } });
const save = (d: WorkflowDraft, who = owner.id) => { store.create(who, { ...d, ownerId: who }); return d; };
const mapChild = (id: string) => wf([trig({}), { id: "m", kind: "action" as const, label: "Numéro", config: { operation: { kind: "select", path: "/client" } } }, rep], [["t", "m"], ["m", "r"]], id);

test("un workflow réutilisé transforme les données du parent", async () => {
  save(mapChild("child-ok"));
  const parent = wf([trig({ id: "A-1", client: "Léa", extra: 1 }), sub("s", "child-ok"), rep], [["t", "s"], ["s", "r"]]);
  const run = await man(parent);
  assert.equal(run.status, "ok", run.error);
  assert.equal(JSON.parse(run.result!), "Léa");
  assert.match(stepOf(run, "s").output!, /^Workflow réutilisé/);
});

test("refus : soi-même, workflow absent, workflow d'un autre compte, workflow qui appelle un service ou un autre sous-workflow", async () => {
  const self = wf([trig({}), sub("s", "me"), rep], [["t", "s"], ["s", "r"]], "me");
  await assert.rejects(() => man(self), /lui-même/);
  await assert.rejects(() => man(wf([trig({}), sub("s", "absent"), rep], [["t", "s"], ["s", "r"]])), /n'existe plus/);
  save(mapChild("child-other"), other.id);
  await assert.rejects(() => man(wf([trig({}), sub("s", "child-other"), rep], [["t", "s"], ["s", "r"]])), /n'existe plus/);
  save(wf([trig({}), post("w", "Envoi", `${base}/nope`), rep], [["t", "w"], ["w", "r"]], "child-http"));
  await assert.rejects(() => man(wf([trig({}), sub("s", "child-http"), rep], [["t", "s"], ["s", "r"]])), /traitement de données/);
  save(wf([trig({}), sub("x", "child-ok"), rep], [["t", "x"], ["x", "r"]], "child-nested"));
  await assert.rejects(() => man(wf([trig({}), sub("s", "child-nested"), rep], [["t", "s"], ["s", "r"]])), /traitement de données/);
  assert.equal(posts("/nope"), 0);
});

test("une erreur dans le workflow réutilisé arrête le parent avec un message clair", async () => {
  save(wf([trig({}), { id: "x", kind: "action" as const, label: "Trier", config: { operation: { kind: "sort", path: "/a" } } }, rep], [["t", "x"], ["x", "r"]], "child-bad"));
  const run = await man(wf([trig({ pas: "une liste" }), sub("s", "child-bad"), rep], [["t", "s"], ["s", "r"]]));
  assert.equal(run.status, "error");
  assert.match(run.error, /Sous-workflow/);
});

test("fermer le serveur de test", () => { server.close(); server.closeAllConnections?.(); });
