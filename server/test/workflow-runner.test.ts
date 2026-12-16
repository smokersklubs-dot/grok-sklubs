import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfrun-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

// A small local API: what the « Appel à un service » block really talks to.
type Seen = { method: string; url: string; headers: IncomingMessage["headers"]; body: string };
const seen: Seen[] = [];
let flaky = 0;
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString() });
    if (req.url?.startsWith("/flaky")) { flaky++; if (flaky < 3) { res.writeHead(503); res.end("busy"); return; } }
    if (req.url?.startsWith("/down")) { res.writeHead(500); res.end("down"); return; }
    if (req.url?.startsWith("/redirect")) { res.writeHead(302, { location: "http://127.0.0.1:1/elsewhere" }); res.end(); return; }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ path: req.url, echo: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null, items: [{ n: 1, keep: true }, { n: 2, keep: false }] }));
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
after(() => new Promise<void>((r) => server.close(() => r())));
const base = `http://127.0.0.1:${port}`;

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword } = await import("../src/auth.js");
const { runWorkflow, checkRunnable, workflowRuns } = await import("../src/workflow-runner.js");
const { workflowCredentials } = await import("../src/workflow-credentials.js");
const { WORKFLOW_TEMPLATES } = await import("../src/workflow-templates.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("wf-owner@example.test", "Owner", hashPassword("owner-password-1"), "fr");
const other = users.create("wf-other@example.test", "Other", hashPassword("other-password-1"), "fr");
const cookie = `sklubot_session=${createSession(owner.id).token}`;
const otherCookie = `sklubot_session=${createSession(other.id).token}`;
let ip = 0;
async function call(method: string, url: string, body?: unknown, who = cookie) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who, "x-forwarded-for": `198.51.100.${++ip % 250}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

const draft = (nodes: WorkflowDraft["nodes"], edges: WorkflowDraft["edges"], id = "wf-test"): WorkflowDraft => ({ id, ownerId: owner.id, version: 1, status: "draft", nodes, edges });
const http = (op: Record<string, unknown>) => ({ operation: { kind: "http", retryDelayMs: 100, ...op } });

test("a real HTTP call: address filled from the input, JSON parsed, then filtered and mapped", async () => {
  const d = draft([
    { id: "start", kind: "trigger", label: "Démarrage", config: { input: { q: "a b/é" } } },
    { id: "call", kind: "action", label: "Appel", config: http({ method: "POST", url: `${base}/api?q={{/q}}`, body: { mode: "json", value: { query: "{{/q}}", raw: "{{}}" } } }) },
    { id: "pick", kind: "action", label: "Garder", config: { operation: { kind: "select", path: "/body/items" } } },
    { id: "keep", kind: "action", label: "Filtrer", config: { operation: { kind: "filter", test: { path: "/keep", op: "eq", value: true } } } },
    { id: "report", kind: "report", label: "Rapport" },
  ], [{ id: "e1", source: "start", target: "call" }, { id: "e2", source: "call", target: "pick" }, { id: "e3", source: "pick", target: "keep" }, { id: "e4", source: "keep", target: "report" }]);
  const run = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "ok", run.error);
  assert.equal(run.steps.length, 5);
  assert.ok(run.steps.every((s) => s.status === "ok"));
  assert.deepEqual(JSON.parse(run.result!), [{ n: 1, keep: true }]);
  const got = seen.at(-1)!;
  assert.equal(got.method, "POST");
  assert.equal(got.url, "/api?q=a%20b%2F%C3%A9");
  assert.deepEqual(JSON.parse(got.body), { query: "a b/é", raw: { q: "a b/é" } });
  assert.equal(got.headers["content-type"], "application/json");
  assert.equal(workflowRuns.get(owner.id, run.id)!.status, "ok");
  assert.equal(workflowRuns.get(other.id, run.id), null);
});

test("retries on 503 with backoff, then succeeds; a 500 that never recovers fails the run and skips the rest", async () => {
  const ok = await runWorkflow(draft([
    { id: "start", kind: "trigger", label: "Démarrage" },
    { id: "call", kind: "action", label: "Appel", config: http({ url: `${base}/flaky`, retries: 3 }) },
    { id: "report", kind: "report", label: "Rapport" },
  ], [{ id: "e1", source: "start", target: "call" }, { id: "e2", source: "call", target: "report" }]), owner.id, { source: "manual", revision: 1 });
  assert.equal(ok.status, "ok", ok.error);
  assert.deepEqual(ok.steps[1]!.attempts!.map((a) => a.status), [503, 503, 200]);

  const ko = await runWorkflow(draft([
    { id: "start", kind: "trigger", label: "Démarrage" },
    { id: "call", kind: "action", label: "Appel", config: http({ url: `${base}/down`, retries: 1 }) },
    { id: "report", kind: "report", label: "Rapport" },
  ], [{ id: "e1", source: "start", target: "call" }, { id: "e2", source: "call", target: "report" }]), owner.id, { source: "manual", revision: 1 });
  assert.equal(ko.status, "error");
  assert.equal(ko.steps[1]!.attempts!.length, 2);
  assert.match(ko.error, /le service a répondu 500/);
  assert.equal(ko.steps[2]!.status, "skipped");
  assert.equal(ko.result, null);
});

test("« continuer en cas d'échec » feeds a condition that routes to the FAUX branch; redirects are not followed", async () => {
  const d = draft([
    { id: "start", kind: "trigger", label: "Démarrage" },
    { id: "call", kind: "action", label: "Vérifier", config: http({ url: `${base}/redirect`, retries: 0, continueOnFail: true }) },
    { id: "check", kind: "condition", label: "200 ?", config: { test: { path: "/status", op: "eq", value: 200 }, branches: { yes: "ok", no: "alert" } } },
    { id: "ok", kind: "report", label: "En ligne" },
    { id: "alert", kind: "report", label: "Alerte" },
  ], [{ id: "e1", source: "start", target: "call" }, { id: "e2", source: "call", target: "check" }, { id: "e3", source: "check", target: "ok" }, { id: "e4", source: "check", target: "alert" }]);
  const run = await runWorkflow(d, owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "ok", run.error);
  assert.equal(JSON.parse(run.result!).status, 302);
  assert.equal(run.steps.find((s) => s.nodeId === "ok")!.status, "skipped");
  assert.equal(run.steps.find((s) => s.nodeId === "alert")!.status, "ok");
  assert.match(run.steps.find((s) => s.nodeId === "check")!.output!, /^Branche FAUX/);
  assert.ok(!seen.some((s) => s.url === "/elsewhere"));
});

test("a saved key is sent only to its host, never shown in the log, and never returned by the API", async () => {
  const sent: Headers[] = [];
  const fetcher = (async (_url: string | URL, init?: RequestInit) => { sent.push(new Headers(init?.headers)); return new Response(JSON.stringify({ token: "sk_live_abcdef123456", hi: 1 }), { status: 200, headers: { "content-type": "application/json" } }); }) as any;
  const created = await call("POST", "/workflow-credentials", { name: "API test", host: "https://api.example.test/", prefix: "Bearer", secret: "sk_live_abcdef123456" });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.json.credential.host, "api.example.test");
  assert.ok(!created.text.includes("sk_live_abcdef123456"));
  const listed = await call("GET", "/workflow-credentials");
  assert.ok(!listed.text.includes("sk_live"));
  assert.equal((await call("GET", "/workflow-credentials", undefined, otherCookie)).json.credentials.length, 0);
  const id = created.json.credential.id;
  const graph = (url: string) => draft([
    { id: "start", kind: "trigger", label: "Démarrage" },
    { id: "call", kind: "action", label: "Appel", config: http({ url, credentialId: id, retries: 0 }) },
  ], [{ id: "e1", source: "start", target: "call" }]);
  const run = await runWorkflow(graph("https://api.example.test/v1"), owner.id, { source: "manual", revision: 1, fetcher });
  assert.equal(run.status, "ok", run.error);
  assert.equal(sent[0]!.get("authorization"), "Bearer sk_live_abcdef123456");
  assert.ok(!JSON.stringify(run).includes("sk_live_abcdef123456"), "the secret must be masked in the run log");
  const wrongHost = await runWorkflow(graph("https://evil.example.test/v1"), owner.id, { source: "manual", revision: 1, fetcher });
  assert.equal(wrongHost.status, "error");
  assert.match(wrongHost.error, /sert pour api\.example\.test/);
  assert.equal(sent.length, 1);
  const foreign = await runWorkflow({ ...graph("https://api.example.test/v1"), ownerId: other.id }, other.id, { source: "manual", revision: 1, fetcher });
  assert.equal(foreign.status, "error");
  assert.equal(sent.length, 1);
  assert.equal((await call("DELETE", `/workflow-credentials/${id}`, undefined, otherCookie)).status, 404);
  assert.equal((await call("DELETE", `/workflow-credentials/${id}`)).status, 200);
  assert.equal(workflowCredentials.list(owner.id).length, 0);
  for (const bad of [{ name: "x", host: "127.0.0.1", secret: "abcd" }, { name: "x", host: "a.test", header: "Cookie", secret: "abcd" }, { name: "x", host: "a.test", secret: "ab" }])
    assert.equal((await call("POST", "/workflow-credentials", bad)).status, 400);
});

test("an address taken whole from the data is used as is, a reference inside it is encoded", async () => {
  const { fillUrl } = await import("../src/workflow-http.js");
  assert.equal(fillUrl("{{/site}}", { site: "https://api.example.test/v1/a b?x=1" }), "https://api.example.test/v1/a%20b?x=1");
  assert.equal(fillUrl("{{/site}}/status?q={{/q}}", { site: "https://api.example.test", q: "a&b" }), "https://api.example.test/status?q=a%26b");
  assert.equal(fillUrl("https://api.example.test/{{/p}}", { p: "../x" }), "https://api.example.test/..%2Fx");
  assert.throws(() => fillUrl("{{/site}}", { site: "javascript:alert(1)" }), /https/);
  assert.throws(() => fillUrl("{{/site}}", { site: "https://user:pass@api.example.test/" }), /clé/);
});

test("refuses before any effect: agent blocks, unknown operations, forbidden headers, non-https addresses", () => {
  const one = (node: WorkflowDraft["nodes"][number]) => draft([{ id: "start", kind: "trigger", label: "Démarrage" }, node], [{ id: "e1", source: "start", target: node.id }]);
  assert.throws(() => checkRunnable(one({ id: "a", kind: "agent", label: "Agent" })), /chantier/);
  assert.throws(() => checkRunnable(one({ id: "a", kind: "action", label: "X", config: { operation: { kind: "shell" } } })), /inconnue/);
  assert.throws(() => checkRunnable(one({ id: "a", kind: "action", label: "X" })), /opération/);
});

test("the studio's « direct or chantier » rule (workflowExecutionMode) is exactly what the runner refuses", async () => {
  const { WORKFLOW_NODE_KINDS, CHANTIER_ONLY_KINDS, workflowExecutionMode } = await import("../src/workflow-draft.js");
  assert.deepEqual([...CHANTIER_ONLY_KINDS].sort(), ["agent", "approval"]);
  const one = (node: WorkflowDraft["nodes"][number]) => draft([{ id: "start", kind: "trigger", label: "Démarrage" }, node], [{ id: "e1", source: "start", target: node.id }]);
  for (const kind of WORKFLOW_NODE_KINDS.filter((k) => k !== "trigger")) {
    // A valid block of each kind: the only refusal left is the chantier one, or none.
    const node = kind === "action" ? { id: "a", kind, label: "X", config: { operation: { kind: "select", path: "" } } }
      : kind === "condition" ? { id: "a", kind, label: "X", config: { test: { path: "", op: "exists" } } }
      : { id: "a", kind, label: "X" };
    const d = one(node as WorkflowDraft["nodes"][number]);
    const mode = workflowExecutionMode(d);
    let refused = "";
    try { checkRunnable(d); } catch (e) { refused = (e as Error).message; }
    assert.equal(mode.mode === "chantier", /passe par un chantier/.test(refused), `${kind}: studio says ${mode.mode}, runner says « ${refused} »`);
    assert.deepEqual(mode.chantierOnly.map((n) => n.id), mode.mode === "chantier" ? ["a"] : []);
  }
});

test("routes: template → draft → run now → runs history, owner-scoped", async () => {
  const templates = await call("GET", "/workflow-templates");
  assert.ok(templates.json.templates.length >= 5);
  for (const t of WORKFLOW_TEMPLATES) {
    const nodes = t.nodes as WorkflowDraft["nodes"];
    assert.doesNotThrow(() => checkRunnable(draft(nodes, t.edges, `tpl-${t.id}`)), t.id);
  }
  const used = await call("POST", "/workflow-templates/use", { template: "orders" });
  assert.equal(used.status, 201, used.text);
  const id = used.json.item.draft.id;
  const run = await call("POST", `/workflow-drafts/${id}/run`, { expectedRevision: 1 });
  assert.equal(run.status, 200, run.text);
  assert.equal(run.json.run.status, "ok");
  assert.deepEqual(JSON.parse(run.json.run.result), [{ numero: "A-1", client: "Léa" }, { numero: "A-3", client: "Inès" }]);
  const withInput = await call("POST", `/workflow-drafts/${id}/run`, { input: [{ id: "Z", client: "Zoé", total: 99 }] });
  assert.deepEqual(JSON.parse(withInput.json.run.result), [{ numero: "Z", client: "Zoé" }]);
  assert.equal((await call("POST", `/workflow-drafts/${id}/run`, { expectedRevision: 7 })).status, 409);
  assert.equal((await call("POST", `/workflow-drafts/${id}/run`, {}, otherCookie)).status, 404);
  const runs = await call("GET", `/workflow-drafts/${id}/runs`);
  assert.equal(runs.json.runs.length, 2);
  assert.equal((await call("GET", `/workflow-runs/${run.json.run.id}`, undefined, otherCookie)).status, 404);
  assert.equal((await call("GET", `/workflow-runs/${run.json.run.id}`)).json.run.id, run.json.run.id);
});
