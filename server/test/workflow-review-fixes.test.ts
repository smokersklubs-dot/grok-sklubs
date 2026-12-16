import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfreview-"));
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

const owner = users.create("rv-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const post = (id: string, label: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, ...extra } });
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][], id = "rv" + ++n): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const pick = (id: string, p: string) => ({ id, kind: "action" as const, label: "Garder " + id, config: { operation: { kind: "select", path: p } } });
const rep = { id: "r", kind: "report" as const, label: "Rapport" };
const sched = (d: WorkflowDraft) => runWorkflow(d, owner.id, { source: "schedule", revision: 1 });
const pendingOf = (draftId: string) => writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === draftId);
const stepOf = (run: { steps: { nodeId: string; status: string; output?: string; error?: string; uncertain?: boolean }[] }, id: string) => run.steps.find((s) => s.nodeId === id)!;


const { sweepWrites } = await import("../src/workflow-write-approvals.js");
const { workflowCredentials } = await import("../src/workflow-credentials.js");
const loop = (id: string, url: string, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label: "Boucle " + id, config: { operation: { kind: "http", method: "POST", url, retries: 0, body: { mode: "input" } }, each: {}, ...extra } });
const runOf = (id: string) => workflowRuns.get(owner.id, id)!;

test("a restart during the send closes the run instead of leaving it waiting forever", async () => {
  const d = wf([trig({ a: 1 }), post("w", "Envoi", `${base}/rs`), rep], [["t", "w"], ["w", "r"]]);
  const held = await sched(d);
  const [a] = pendingOf(d.id);
  q.run("UPDATE workflow_write_approvals SET status = 'sending' WHERE id = ?", a!.id); // the server stopped mid-call
  sweepWrites();
  writeApprovals.list(owner.id);
  const run = runOf(held.id);
  assert.equal(run.status, "error");
  assert.ok(run.endedAt);
  assert.match(run.error, /arrêté pendant l'envoi|inconnu|vérifie/i);
  assert.equal(posts("/rs"), 0, "nothing was replayed");
});

test("a key the service echoes back stays masked after the resume", async () => {
  const cred = workflowCredentials.create(owner.id, { name: "k", host: "api.example.test", prefix: "Bearer", secret: "k9Zq7TxPlain42" });
  const d = wf([trig({ a: 1 }), { id: "w", kind: "action", label: "Envoi", config: { operation: { kind: "http", method: "POST", url: "https://api.example.test/echo", retries: 0, body: { mode: "input" }, credentialId: cred.id } } }, rep], [["t", "w"], ["w", "r"]]);
  const held = await sched(d);
  const fetcher = (async () => new Response(JSON.stringify({ echoed: "Bearer k9Zq7TxPlain42" }), { status: 200, headers: { "content-type": "application/json" } })) as never;
  await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "approve", fetcher);
  const run = runOf(held.id);
  assert.equal(run.status, "ok", run.error);
  assert.ok(!JSON.stringify(run).includes("k9Zq7TxPlain42"), "the key never shows in the result or the steps");
});

test("held loop writes count toward the 100-call cap of the run", async () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ k: "i" + i }));
  const nodes: WorkflowDraft["nodes"] = [trig(items)]; const edges: [string, string][] = []; let prev = "t";
  for (let b = 0; b < 6; b++) { nodes.push(loop("L" + b, `${base}/cap${b}`)); edges.push([prev, "L" + b]); prev = "L" + b; }
  const d = wf(nodes, edges);
  let held = await sched(d);
  for (let round = 0; round < 6 && held.status === "awaiting_approval"; round++) {
    for (const a of pendingOf(d.id)) await writeApprovals.decide(owner.id, a.id, "approve");
    held = runOf(held.id);
  }
  assert.equal(held.status, "error", "the 6th block exceeds 100 calls");
  assert.match(held.error, /100 appels/);
  const sent = hits.filter((h) => h.url.startsWith("/cap")).length;
  assert.ok(sent <= 100, `${sent} writes sent`);
});

test("replacing one write of a loop replaces the whole block: the rest is never sent", async () => {
  const mk = (list: unknown[]) => wf([trig(list), loop("L", `${base}/part/{{/k}}`), rep], [["t", "L"], ["L", "r"]], "rv-part");
  const run1 = await sched(mk([{ k: "a" }, { k: "b" }, { k: "c" }]));
  const run2 = await sched(mk([{ k: "a" }]));
  assert.equal(run2.status, "awaiting_approval");
  assert.equal(runOf(run1.id).status, "error");
  assert.deepEqual(writeApprovals.list(owner.id, "pending").filter((a) => a.draftId === "rv-part").length, 1, "only the newer run waits");
  assert.equal(posts("/part/"), 0);
});

test("a daily loop of 12 identical items is not locked out by yesterday's run", async () => {
  const items = Array.from({ length: 12 }, () => ({ k: "same" }));
  const mk = () => wf([trig(items), loop("L", `${base}/daily/{{/k}}`), rep], [["t", "L"], ["L", "r"]], "rv-daily");
  const first = await sched(mk());
  const second = await sched(mk());
  assert.equal(second.status, "awaiting_approval", second.error);
  assert.equal(runOf(first.id).status, "error");
  assert.equal(pendingOf("rv-daily").length, 12);
});

test("deleting a workflow cancels what it waits for", async () => {
  const d = wf([trig({ a: 1 }), post("w", "Envoi", `${base}/del`), rep], [["t", "w"], ["w", "r"]]);
  const held = await sched(d);
  const [a] = pendingOf(d.id);
  writeApprovals.cancelForDraft(owner.id, d.id);
  await assert.rejects(writeApprovals.decide(owner.id, a!.id, "approve"), /déjà reçu une réponse|expiré/);
  assert.equal(posts("/del"), 0);
  assert.equal(runOf(held.id).status, "error");
});

test("« continuer malgré l'erreur » behaves the same for a held write that fails", async () => {
  const d = wf([trig({ a: 1 }), post("w", "Envoi", `${base}/bad`, { onError: "continue" }), pick("p", "/error/message"), rep], [["t", "w"], ["w", "p"], ["p", "r"]]);
  const held = await sched(d);
  await writeApprovals.decide(owner.id, pendingOf(d.id)[0]!.id, "approve");
  const run = runOf(held.id);
  assert.equal(run.status, "ok", run.error + JSON.stringify(run.steps.map((x) => [x.nodeId, x.status, x.error])));
  assert.equal(stepOf(run, "w").status, "error");
  assert.equal(posts("/bad"), 1);
});

test("a manual loop that fails after sending some writes does not continue as a success", async () => {
  const d = wf([trig([{ k: "ok1" }, { k: "ok2" }, { k: "boom" }]), loop("L", `${base}/m/{{/k}}`.replace("/m/{{/k}}", "/mixed/{{/k}}"), { onError: "continue" }), rep], [["t", "L"], ["L", "r"]]);
  // /mixed/boom answers 200 on the fake service; use /boom path through the template instead
  const d2 = wf([trig([{ k: "a" }, { k: "b" }, { k: "x" }]), { ...loop("L", `${base}/{{/k}}`, { onError: "continue" }) }, rep], [["t", "L"], ["L", "r"]]);
  void d;
  const run = await runWorkflow(d2, owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "ok"); // /a /b /x all answer 200 on the fake service: nothing failed
  const d3 = wf([trig([{ k: "a" }, { k: "b" }, { k: "boom" }]), loop("L", `${base}/{{/k}}`, { onError: "continue" }), rep], [["t", "L"], ["L", "r"]]);
  const run3 = await runWorkflow(d3, owner.id, { source: "manual", revision: 1 });
  assert.equal(run3.status, "error", "2 writes were sent: the run says so instead of continuing");
  assert.match(run3.error, /déjà envoyé/);
});

test("an expired write of a block that already sent another says so", async () => {
  const d = wf([trig([{ k: "p" }, { k: "q" }]), loop("L", `${base}/exp/{{/k}}`), rep], [["t", "L"], ["L", "r"]]);
  const held = await sched(d);
  const [a, b] = pendingOf(d.id);
  await writeApprovals.decide(owner.id, a!.id, "approve");
  q.run("UPDATE workflow_write_approvals SET expires_at = 1 WHERE id = ?", b!.id);
  writeApprovals.list(owner.id);
  const run = runOf(held.id);
  assert.equal(run.status, "error");
  assert.match(run.error, /1 écriture déjà envoyée/);
  assert.ok(!/rien n'a été envoyé/.test(run.error.replace(/jamais rejoué/g, "")));
});

test("the answers kept for the resume are dropped once the block is settled", async () => {
  const d = wf([trig({ a: 1 }), post("w", "Envoi", `${base}/purge`), rep], [["t", "w"], ["w", "r"]]);
  await sched(d);
  const [a] = pendingOf(d.id);
  await writeApprovals.decide(owner.id, a!.id, "approve");
  const row = q.get<{ result_enc: string | null; resume_enc: string | null }>("SELECT result_enc, resume_enc FROM workflow_write_approvals WHERE id = ?", a!.id)!;
  assert.equal(row.result_enc, null);
  assert.equal(row.resume_enc, null);
});

test("the approval preview shows the headers and the saved key's name, never a secret value", async () => {
  const cred = workflowCredentials.create(owner.id, { name: "Ma clé CRM", host: "api.example.test", prefix: "Bearer", secret: "sk_live_abcdef123456" });
  const w = { id: "w", kind: "action" as const, label: "Envoi", config: { operation: { kind: "http", method: "POST", url: "https://api.example.test/prev", retries: 0, body: { mode: "input" }, credentialId: cred.id, headers: { "X-Source": "sklubot", "X-Token": "sk_live_zzzzzzzzzzzz9999" } } } };
  const d = wf([trig({ a: 1 }), w, rep], [["t", "w"], ["w", "r"]]);
  await sched(d);
  const [a] = pendingOf(d.id);
  assert.match(a!.preview, /X-Source: sklubot/);
  assert.match(a!.preview, /Clé enregistrée : Ma clé CRM \(api\.example\.test\)/);
  assert.ok(!a!.preview.includes("sk_live_zzzzzzzzzzzz9999") && !a!.preview.includes("sk_live_abcdef123456"), "no secret value in the preview");
});

test("Basic auth: « utilisateur:mot de passe » is encoded for the service and every form of it stays masked", async () => {
  const cred = workflowCredentials.create(owner.id, { name: "Basic", host: "api.example.test", prefix: "Basic", secret: "ana:Tr0ub4dor&3" });
  const sent: Headers[] = [];
  const fetcher = (async (_u: string | URL, init?: RequestInit) => { sent.push(new Headers(init?.headers)); return new Response(JSON.stringify({ echo: "ana:Tr0ub4dor&3", b64: Buffer.from("ana:Tr0ub4dor&3").toString("base64") }), { status: 200, headers: { "content-type": "application/json" } }); }) as never;
  const d = wf([trig({ a: 1 }), { id: "w", kind: "action", label: "Appel", config: { operation: { kind: "http", method: "GET", url: "https://api.example.test/me", retries: 0, credentialId: cred.id } } }, rep], [["t", "w"], ["w", "r"]]);
  const run = await runWorkflow(d, owner.id, { source: "manual", revision: 1, fetcher });
  assert.equal(run.status, "ok", run.error);
  assert.equal(sent[0]!.get("authorization"), "Basic " + Buffer.from("ana:Tr0ub4dor&3").toString("base64"));
  const all = JSON.stringify(run);
  assert.ok(!all.includes("Tr0ub4dor") && !all.includes(Buffer.from("ana:Tr0ub4dor&3").toString("base64")), "neither the password nor its encoded form shows");
  // A token pasted already encoded (no « : ») is sent unchanged.
  const pre = workflowCredentials.create(owner.id, { name: "Basic déjà encodé", host: "api.example.test", prefix: "Basic", secret: "YW5hOnNlY3JldA==" });
  assert.equal(workflowCredentials.secret(owner.id, pre.id)!.value, "Basic YW5hOnNlY3JldA==");
});

test("close the fixture server", () => { server.close(); server.closeAllConnections?.(); });
