import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfflow-"));
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";

const seen: { method: string; url: string; body: string }[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    seen.push({ method: req.method ?? "", url: req.url ?? "", body: Buffer.concat(chunks).toString() });
    if (req.url?.startsWith("/fail")) { res.writeHead(500); res.end("down"); return; }
    if (req.url?.startsWith("/drop")) { req.socket.destroy(); return; }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ path: req.url, got: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null }));
  });
});
const port: number = await new Promise((r) => { server.listen(0, "127.0.0.1", () => r((server.address() as { port: number }).port)); });
const base = `http://127.0.0.1:${port}`;

const { evaluateWorkflowData: ev } = await import("../src/workflow-data.js");
const { runWorkflow, checkRunnable } = await import("../src/workflow-runner.js");
const { writeApprovals } = await import("../src/workflow-write-approvals.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
import type { WorkflowDraft } from "../src/workflow-draft.js";

const owner = users.create("wf-flow@example.test", "Owner", hashPassword("owner-password-1"), "fr");
let n = 0;
const wf = (nodes: WorkflowDraft["nodes"], edges: [string, string][]): WorkflowDraft => ({ id: "wf-flow-" + ++n, ownerId: owner.id, version: 1, status: "draft", nodes, edges: edges.map(([source, target], i) => ({ id: "e" + i, source, target })) });
const trig = (input: unknown) => ({ id: "t", kind: "trigger" as const, label: "Départ", config: { input } });
const rep = (id: string, label = id) => ({ id, kind: "report" as const, label });
const http = (id: string, label: string, op: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ id, kind: "action" as const, label, config: { operation: { kind: "http", retries: 0, retryDelayMs: 100, ...op }, ...extra } });
const cond = (c: unknown) => ev({ a: 1 }, { kind: "condition", test: c });

test("conditions: ET / OU, contains, startsWith, in, empty, notExists — bounded and strict", () => {
  const item = { nom: "Ana Dupont", pays: "FR", total: 30, tags: [], note: "" };
  const t = (test: unknown) => ev(item, { kind: "condition", test });
  assert.equal(t({ all: [{ path: "/pays", op: "eq", value: "FR" }, { path: "/total", op: "gte", value: 30 }] }), true);
  assert.equal(t({ all: [{ path: "/pays", op: "eq", value: "FR" }, { path: "/total", op: "gt", value: 30 }] }), false);
  assert.equal(t({ any: [{ path: "/pays", op: "eq", value: "BE" }, { path: "/nom", op: "contains", value: "Dup" }] }), true);
  assert.equal(t({ path: "/nom", op: "startsWith", value: "ana" }), false);
  assert.equal(t({ path: "/nom", op: "startsWith", value: "ana", ignoreCase: true }), true);
  assert.equal(t({ path: "/nom", op: "endsWith", value: "pont" }), true);
  assert.equal(t({ path: "/pays", op: "in", value: ["BE", "FR"] }), true);
  assert.equal(t({ path: "/tags", op: "empty" }), true);
  assert.equal(t({ path: "/note", op: "empty" }), true);
  assert.equal(t({ path: "/absent", op: "empty" }), true);
  assert.equal(t({ path: "/nom", op: "notEmpty" }), true);
  assert.equal(t({ path: "/absent", op: "notExists" }), true);
  assert.equal(t({ path: "/total", op: "contains", value: "3" }), false, "contains only reads text");
  assert.throws(() => t({ all: [] }));
  assert.throws(() => t({ all: [{ path: "/a", op: "exists" }], any: [{ path: "/a", op: "exists" }] }));
  assert.throws(() => t({ all: Array.from({ length: 11 }, () => ({ path: "/a", op: "exists" })) }));
  assert.throws(() => t({ path: "/a", op: "in", value: [] }));
  assert.throws(() => t({ path: "/a", op: "regex", value: "(a+)+$" }), "no regular expressions: nothing to backtrack on");
  assert.equal(cond({ path: "/a", op: "eq", value: 1 }), true, "old tests still work");
});

const switchDraft = (input: unknown, extra: Record<string, unknown> = {}) => wf([
  trig(input),
  { id: "sw", kind: "condition", label: "Aiguillage", config: { cases: [{ test: { path: "/total", op: "gte", value: 100 }, target: "gros" }, { test: { path: "/pays", op: "eq", value: "BE" }, target: "belge" }], default: "autre", ...extra } },
  rep("gros", "Gros"), rep("belge", "Belge"), rep("autre", "Autre"),
], [["t", "sw"], ["sw", "gros"], ["sw", "belge"], ["sw", "autre"]]);
const ranOf = (run: Awaited<ReturnType<typeof runWorkflow>>) => run.steps.filter((s) => s.status === "ok" && ["gros", "belge", "autre"].includes(s.nodeId)).map((s) => s.nodeId);

test("switch: first matching case wins, default catches the rest, no default means nothing follows", async () => {
  for (const [input, want] of [[{ total: 150, pays: "BE" }, ["gros"]], [{ total: 5, pays: "BE" }, ["belge"]], [{ total: 5, pays: "FR" }, ["autre"]]] as const) {
    const run = await runWorkflow(switchDraft(input), owner.id, { source: "manual", revision: 1 });
    assert.equal(run.status, "ok", run.error);
    assert.deepEqual(ranOf(run), want);
  }
  const none = await runWorkflow(wf([trig({ total: 1 }), { id: "sw", kind: "condition", label: "Aiguillage", config: { cases: [{ test: { path: "/total", op: "gt", value: 9 }, target: "gros" }] } }, rep("gros", "Gros"), rep("autre", "Autre")], [["t", "sw"], ["sw", "gros"], ["sw", "autre"]]), owner.id, { source: "manual", revision: 1 });
  assert.equal(none.status, "ok", none.error);
  assert.deepEqual(ranOf(none), []);
  assert.ok(none.steps.find((s) => s.nodeId === "sw")!.output!.startsWith("Aucun cas : rien ne suit"));
});

test("switch: bad wiring is refused before anything runs", () => {
  assert.throws(() => checkRunnable(switchDraft({}, { cases: [{ test: { path: "/a", op: "exists" }, target: "gros" }, { test: { path: "/b", op: "exists" }, target: "gros" }] })), /sortie différente/);
  assert.throws(() => checkRunnable(switchDraft({}, { default: "gros" })), /sortie différente/, "the default cannot also be a case");
  assert.throws(() => checkRunnable(switchDraft({}, { cases: [{ test: { path: "/a", op: "exists" }, target: "ailleurs" }] })), /sortie différente/);
  assert.throws(() => checkRunnable(switchDraft({}, { cases: [{ test: { path: "/a", op: "regex", value: "x" }, target: "gros" }] })), /test de cas invalide/);
  assert.throws(() => checkRunnable(switchDraft({}, { cases: [] })));
});

test("on error: continue passes { error } on; stop is the default; a write of unknown outcome never continues", async () => {
  const make = (extra: Record<string, unknown>, op: Record<string, unknown> = { method: "GET", url: `${base}/fail` }) => wf([
    trig({}), http("call", "Appel", op, extra),
    { id: "chk", kind: "condition", label: "Erreur ?", config: { test: { path: "/error", op: "exists" }, branches: { yes: "alerte", no: "fin" } } },
    rep("alerte", "Alerte"), rep("fin", "Fin"),
  ], [["t", "call"], ["call", "chk"], ["chk", "alerte"], ["chk", "fin"]]);
  const stopped = await runWorkflow(make({}), owner.id, { source: "manual", revision: 1 });
  assert.equal(stopped.status, "error");
  const go = await runWorkflow(make({ onError: "continue" }), owner.id, { source: "manual", revision: 1 });
  assert.equal(go.status, "ok", go.error);
  assert.equal(go.steps.find((s) => s.nodeId === "call")!.status, "error", "the failure stays visible");
  assert.equal(go.steps.find((s) => s.nodeId === "call")!.ignored, true);
  assert.equal(go.steps.find((s) => s.nodeId === "alerte")!.status, "ok");
  assert.equal(go.steps.find((s) => s.nodeId === "fin")!.status, "skipped");
  const before = seen.length;
  const unsure = await runWorkflow(make({ onError: "continue" }, { method: "POST", url: `${base}/drop`, body: { mode: "json", value: { a: 1 } } }), owner.id, { source: "manual", revision: 1 });
  assert.equal(unsure.status, "error", "an uncertain write stops the run even with continue");
  assert.equal(seen.length - before, 1, "and is sent once");
  assert.throws(() => checkRunnable(wf([trig({}), { id: "x", kind: "report", label: "R", config: { onError: "continue" } }], [["t", "x"]])), /en cas d'erreur/);
  assert.throws(() => checkRunnable(make({ onError: "ignore" })), /en cas d'erreur/);
});

const loop = (input: unknown, op: Record<string, unknown>, each: unknown = {}) => wf([trig(input), http("each", "Pour chacun", op, { each }), rep("r", "Rapport")], [["t", "each"], ["each", "r"]]);

test("for each: one call per item, in order, results as a list", async () => {
  const before = seen.length;
  const run = await runWorkflow(loop([{ id: 1 }, { id: 2 }, { id: 3 }], { method: "GET", url: `${base}/item/{{/id}}` }), owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "ok", run.error);
  assert.deepEqual(seen.slice(before).map((s) => s.url), ["/item/1", "/item/2", "/item/3"]);
  const out = JSON.parse(run.result!) as { body: { path: string } }[];
  assert.equal(out.length, 3);
  assert.equal(run.steps.find((s) => s.nodeId === "each")!.output!.startsWith("3 appel(s)"), true);
  const empty = await runWorkflow(loop([], { method: "GET", url: `${base}/x` }), owner.id, { source: "manual", revision: 1 });
  assert.equal(empty.status, "ok"); assert.equal(empty.result, "[]");
});

test("for each: refused before any call when the input is not a list, too long, or one item cannot be built", async () => {
  const before = seen.length;
  const a = await runWorkflow(loop({ id: 1 }, { method: "GET", url: `${base}/x` }), owner.id, { source: "manual", revision: 1 });
  assert.equal(a.status, "error"); assert.match(a.error, /attend une liste/);
  const b = await runWorkflow(loop(Array.from({ length: 21 }, (_, i) => ({ id: i })), { method: "GET", url: `${base}/x/{{/id}}` }), owner.id, { source: "manual", revision: 1 });
  assert.equal(b.status, "error"); assert.match(b.error, /21 éléments/);
  const c = await runWorkflow(loop([{ id: 1 }, { nom: "sans id" }], { method: "GET", url: `${base}/x/{{/id}}` }), owner.id, { source: "manual", revision: 1 });
  assert.equal(c.status, "error"); assert.match(c.error, /Élément 2/);
  const d = await runWorkflow(loop([{ id: 1 }, { id: 2 }, { id: 3 }], { method: "GET", url: `${base}/x/{{/id}}` }, { max: 2 }), owner.id, { source: "manual", revision: 1 });
  assert.equal(d.status, "error"); assert.match(d.error, /2 au plus/);
  assert.equal(seen.length, before, "nothing was sent");
  assert.throws(() => checkRunnable(loop([], { method: "GET", url: `${base}/x` }, { max: 21 })), /pour chaque élément/);
  assert.throws(() => checkRunnable(loop([], { method: "GET", url: `${base}/x` }, { max: 2, extra: 1 })), /pour chaque élément/);
  assert.throws(() => checkRunnable(wf([trig([]), { id: "s", kind: "action", label: "S", config: { operation: { kind: "select", path: "" }, each: {} } }], [["t", "s"]])), /pour chaque élément/);
});

test("for each: a manual write loop stops at the first failure and says how many were already sent; nothing is replayed", async () => {
  const before = seen.length;
  const run = await runWorkflow(loop([{ u: "ok1" }, { u: "fail" }, { u: "ok3" }], { method: "POST", url: `${base}/{{/u}}`, body: { mode: "json", value: { x: "{{/u}}" } } }), owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "error");
  assert.match(run.error, /Élément 2\/3/);
  assert.match(run.error, /1 déjà envoyé/);
  assert.deepEqual(seen.slice(before).map((s) => s.url), ["/ok1", "/fail"], "the third item is never sent, the second never retried");
});

test("for each: unattended writes are all held for approval, none sent; the cap is checked before holding any", async () => {
  const before = seen.length;
  const op = { method: "POST", url: `${base}/w/{{/id}}`, body: { mode: "json", value: { id: "{{/id}}" } } };
  const run = await runWorkflow(loop([{ id: 1 }, { id: 2 }, { id: 3 }], op), owner.id, { source: "schedule", revision: 1 });
  assert.equal(run.status, "awaiting_approval", run.error);
  assert.equal(seen.length, before);
  assert.equal(writeApprovals.list(owner.id, "pending").length, 3);
  const many = await runWorkflow(loop(Array.from({ length: 18 }, (_, i) => ({ id: 100 + i })), op, { max: 20 }), owner.id, { source: "schedule", revision: 1 });
  assert.equal(many.status, "error"); assert.match(many.error, /dépasseraient la limite/);
  assert.equal(writeApprovals.list(owner.id, "pending").length, 3, "no partial holds");
  assert.equal(seen.length, before);
});

test("calls per run are capped (100), across blocks", async () => {
  const list = Array.from({ length: 20 }, (_, i) => ({ id: i }));
  const nodes: WorkflowDraft["nodes"] = [trig(list)];
  const edges: [string, string][] = [];
  for (let i = 0; i < 6; i++) { nodes.push(http("l" + i, "Boucle " + i, { method: "GET", url: `${base}/c/${i}/{{/id}}` }, { each: {} }), { id: "m" + i, kind: "action", label: "Garder " + i, config: { operation: { kind: "select", path: "" } } }); }
  // each loop needs the original list: chain through select of the trigger via named refs is not needed — feed them all from the trigger.
  for (let i = 0; i < 6; i++) { edges.push(["t", "l" + i], ["l" + i, "m" + i]); }
  const run = await runWorkflow(wf(nodes, edges), owner.id, { source: "manual", revision: 1 });
  assert.equal(run.status, "error"); assert.match(run.error, /100 appels/);
});

test("a long result marks the step as partial (the live preview must say so)", async () => {
  const rows = Array.from({ length: 400 }, (_, i) => ({ id: i, nom: "client " + i }));
  const run = await runWorkflow(wf([trig(rows), { id: "s", kind: "action", label: "Tri", config: { operation: { kind: "sort", path: "/id" } } }, rep("r", "Rapport")], [["t", "s"], ["s", "r"]]), owner.id, { source: "manual", revision: 1 });
  assert.equal(run.steps.find((s) => s.nodeId === "s")!.partial, true);
  const small = await runWorkflow(wf([trig([{ id: 1 }]), rep("r", "Rapport")], [["t", "r"]]), owner.id, { source: "manual", revision: 1 });
  assert.equal(small.steps.find((s) => s.nodeId === "t")!.partial, undefined);
});

test("close fixtures", async () => { server.closeAllConnections?.(); await new Promise<void>((r) => server.close(() => r())); });
after(() => { server.closeAllConnections?.(); server.close(); });
