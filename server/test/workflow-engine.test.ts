import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// WF02 Workflow Studio — the persistent engine (workflow-engine.ts) with stand-in outside services: node validation, the
// run state machine, approvals bound to run + node + payload hash and revoked by an edit, retries with backoff, restart
// recovery, idempotency (no double execution after a crash), cancellation, limits, bounded loops, two-owner isolation.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wfengine-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "anon:anon-1";
delete process.env.HOSTED_MODE;

const { db, q } = await import("../src/db.js");
const { createWorkflowEngine, WorkflowRunError } = await import("../src/workflow-engine.js");
const { validateWorkflowGraph } = await import("../src/workflow-graph.js");
const { validateNodeConfig, fillTemplate, testCondition } = await import("../src/clientshared/workflownodes.js");
const { redact } = await import("../src/workflow-redact.js");
import type { ExecutorDeps } from "../src/workflow-executors.js";
import type { WorkflowDraft } from "../src/workflow-graph.js";

for (const [id, email] of [["u_alice", "alice@example.test"], ["u_bob", "bob@example.test"]]) {
  q.run("INSERT INTO users (id, email, name, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)", id, email, id, "x", Date.now());
}

let clock = 1_800_000_000_000;
const calls: Record<string, number> = {};
const count = (k: string) => { calls[k] = (calls[k] ?? 0) + 1; };
let agentFails = 0;
let hang: ((v: unknown) => void) | null = null;
const deps: ExecutorDeps = {
  async askAgent(_o, a) { count("agent"); if (agentFails > 0) { agentFails--; throw new Error("model overloaded"); } return { text: `answer to: ${a.prompt.slice(0, 40)}`, costUsd: 0.002, model: "mock-1", botName: "Juno" }; },
  async delegate() { count("delegate"); return { taskId: "bt_1" }; },
  async http(_o, a) { count("http"); return { status: 200, body: JSON.stringify({ items: [1, 2, 3] }), contentType: "application/json", ...(a.method === "GET" ? {} : {}) }; },
  async appCall() { count("app"); return { text: "sent", isError: false }; },
  async socialDraft() { count("social"); if (hang) await new Promise((r) => { hang = r; }); return { draftId: "sd_1" }; },
  async creation() { count("creation"); return { creationId: "cre_1", slug: "visuel" }; },
};
const engine = (instanceId = "A") => createWorkflowEngine({ db, deps, instanceId, clock: () => clock, limits: { backoffMs: 1000, leaseMs: 30_000 } });

let n = 0;
function draft(owner: string, nodes: { id: string; type: string; config?: Record<string, unknown> }[], edges: [string, string, string?][]): WorkflowDraft {
  return {
    id: `wf_${++n}`, ownerId: owner, version: 1, status: "draft", name: "Test",
    nodes: nodes.map((x) => ({ id: x.id, kind: x.type.split(".")[0] as WorkflowDraft["nodes"][number]["kind"], type: x.type, label: x.id, config: x.config ?? {} })),
    edges: edges.map(([s, t, h], i) => ({ id: `e${i}`, source: s, target: t, ...(h ? { sourceHandle: h } : {}) })),
  };
}
const AGENT = { botId: "b1", instructions: "Say hi to {{trigger.payload.name}}" };

test("node validation: required fields, ranges, options, unknown fields and cron", () => {
  assert.deepEqual(validateNodeConfig("agent.ask", { botId: "b", instructions: "x" }), []);
  assert.ok(validateNodeConfig("agent.ask", {}).some((p) => p.field === "botId" && p.problem === "required"));
  assert.ok(validateNodeConfig("logic.loop", { list: "{{x}}", maxIterations: 500 }).some((p) => p.problem === "out of range"));
  assert.ok(validateNodeConfig("data.http", { method: "TRACE", url: "https://a" }).some((p) => p.problem === "not an option"));
  assert.ok(validateNodeConfig("trigger.manual", { evil: 1 }).some((p) => p.problem === "unknown field"));
  assert.ok(validateNodeConfig("trigger.schedule", { cron: "every day" }).some((p) => p.problem === "invalid cron"));
  assert.deepEqual(validateNodeConfig("trigger.schedule", { cron: "0 9 * * 1-5" }), []);
  assert.deepEqual(validateNodeConfig("nope", {}), [{ field: "", problem: "unknown node type" }]);
  assert.equal(fillTemplate("Hi {{a.b}}!", { a: { b: "Léa" } }), "Hi Léa!");
  assert.deepEqual(fillTemplate("{{a}}", { a: [1, 2] }), [1, 2]);
  assert.equal(fillTemplate("{{__proto__.x}}", {}), undefined);
  assert.ok(testCondition("Urgent!", "contains", "urgent"));
  assert.equal(JSON.stringify(redact({ apiKey: "abc", h: "Bearer abcdefghijklmnop", accessToken: "x", maxTokens: 600 })), JSON.stringify({ apiKey: "[masqué]", h: "[masqué]", accessToken: "[masqué]", maxTokens: 600 }));
});

test("graph validation: one trigger, no cycle, known outputs, bounded loops only", () => {
  const ok = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "a", type: "agent.ask", config: AGENT }], [["t", "a"]]);
  assert.equal(validateWorkflowGraph(ok).ok, true);
  const two = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "t2", type: "trigger.webhook" }], [["t", "t2"]]);
  assert.ok(validateWorkflowGraph(two).errors.some((e) => e.includes("Exactly one trigger")));
  const cyc = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "a", type: "data.set", config: { fields: {} } }, { id: "b", type: "data.set", config: { fields: {} } }], [["t", "a"], ["a", "b"], ["b", "a"]]);
  assert.ok(validateWorkflowGraph(cyc).errors.some((e) => e.includes("cycle")));
  const badHandle = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "c", type: "logic.condition", config: { left: "x", op: "eq" } }, { id: "r", type: "report.summary", config: { title: "R" } }], [["t", "c"], ["c", "r", "maybe"]]);
  assert.ok(validateWorkflowGraph(badHandle).errors.some((e) => e.includes("unknown output")));
  const escape = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "l", type: "logic.loop", config: { list: "{{x}}", maxIterations: 3 } }, { id: "b", type: "data.set", config: { fields: {} } }, { id: "r", type: "report.summary", config: { title: "R" } }], [["t", "l"], ["l", "b", "each"], ["b", "r"], ["l", "r", "done"]]);
  assert.ok(validateWorkflowGraph(escape).errors.some((e) => /A loop body/.test(e)));
  const incomplete = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "a", type: "agent.ask" }], [["t", "a"]]);
  const v = validateWorkflowGraph(incomplete);
  assert.equal(v.ok, true, "an incomplete draft can be saved");
  assert.ok(v.issues.some((i) => i.nodeId === "a" && i.field === "botId"));
  assert.throws(() => engine().startRun("u_alice", { draft: incomplete, revision: 1, triggerType: "trigger.manual" }), /not ready/);
});

test("state machine: manual → agent → approval (waiting_approval) → approved → completed, with cost and report", async () => {
  const e = engine();
  const d = draft("u_alice", [
    { id: "t", type: "trigger.manual" }, { id: "a", type: "agent.ask", config: AGENT },
    { id: "h", type: "human.approval", config: { message: "OK? {{nodes.a.text}}" } }, { id: "r", type: "report.summary", config: { title: "Done", body: "{{nodes.a.text}}" } },
  ], [["t", "a"], ["a", "h"], ["h", "r"]]);
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual", payload: { name: "Léa" } });
  assert.equal(run.status, "queued");
  await e.drain();
  let r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "waiting_approval");
  const ap = r.approvals![0]!;
  assert.equal(ap.status, "pending");
  assert.match(JSON.stringify(ap.summary), /answer to: Say hi to Léa/);
  assert.throws(() => e.decide("u_alice", ap.id, true, "0".repeat(64)), /payload changed/);
  assert.throws(() => e.decide("u_bob", ap.id, true, ap.payloadHash), /not found/, "another owner cannot approve");
  e.decide("u_alice", ap.id, true, ap.payloadHash);
  await e.drain();
  r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "completed");
  assert.equal(r.steps!.length, 4);
  assert.ok(r.costUsd > 0.0019);
  assert.deepEqual((r.report as { title: string }[])[0]!.title, "Done");
  assert.throws(() => e.decide("u_alice", ap.id, true, ap.payloadHash), /approved/, "a decision is used once");
});

test("outside actions always wait for a bound approval; a rejection fails the run", async () => {
  const e = engine();
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "p", type: "data.http", config: { method: "POST", url: "https://api.example.test/send", body: "hi" } }], [["t", "p"]]);
  const before = calls.http ?? 0;
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" });
  await e.drain();
  assert.equal(e.getRun("u_alice", run.id)!.status, "waiting_approval");
  assert.equal(calls.http ?? 0, before, "nothing was sent before the approval");
  const ap = e.pendingApprovals("u_alice").find((a) => a.runId === run.id)!;
  e.decide("u_alice", ap.id, false, ap.payloadHash);
  await e.drain();
  assert.equal(e.getRun("u_alice", run.id)!.status, "failed");
  assert.equal(calls.http ?? 0, before);
});

test("editing the workflow revokes its pending approvals and cancels the waiting run", async () => {
  const e = engine();
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "h", type: "human.approval", config: { message: "go?" } }], [["t", "h"]]);
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" });
  await e.drain();
  const ap = e.getRun("u_alice", run.id)!.approvals![0]!;
  assert.equal(e.revokeForWorkflow("u_bob", d.id), 0, "another owner's edit revokes nothing");
  assert.equal(e.revokeForWorkflow("u_alice", d.id), 1);
  const r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "cancelled");
  assert.equal(r.approvals![0]!.status, "revoked");
  assert.throws(() => e.decide("u_alice", ap.id, true, ap.payloadHash), /revoked/);
});

test("retry with exponential backoff, then success", async () => {
  const e = engine();
  agentFails = 2;
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "a", type: "agent.ask", config: AGENT }], [["t", "a"]]);
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" });
  await e.drain();
  assert.equal(e.getRun("u_alice", run.id)!.status, "retrying");
  clock += 1000; await e.drain();
  assert.equal(e.getRun("u_alice", run.id)!.status, "retrying", "second failure: waits 2 s");
  clock += 1000; await e.drain();
  assert.equal(e.getRun("u_alice", run.id)!.status, "retrying");
  clock += 1000; await e.drain();
  const r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "completed");
  assert.equal(r.steps!.find((s) => s.nodeId === "a")!.attempt, 3);
});

test("restart recovery: a run leased by a dead process resumes; a finished effect is reused, never redone", async () => {
  const dead = engine("dead");
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "s", type: "social.draft", config: { title: "Post", text: "Hello" } }, { id: "r", type: "report.summary", config: { title: "R" } }], [["t", "s"], ["s", "r"]]);
  const { run } = dead.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" });
  // The dead process completed the social draft (effect recorded) but crashed before marking the step done.
  await dead.drain();
  const before = calls.social ?? 0;
  db.prepare("UPDATE workflow_steps SET status = 'running' WHERE run_id = ? AND node_id = 's'").run(run.id);
  db.prepare("DELETE FROM workflow_steps WHERE run_id = ? AND node_id = 'r'").run(run.id);
  db.prepare("UPDATE workflow_runs SET status = 'running', finished_at = NULL, lease_owner = 'dead', lease_until = ? WHERE id = ?").run(clock + 60_000, run.id);
  const fresh = engine("fresh");
  assert.equal(await fresh.tick(), 0, "the dead process's lease is still valid");
  assert.equal(fresh.recover(), 1);
  await fresh.drain();
  const r = fresh.getRun("u_alice", run.id)!;
  assert.equal(r.status, "completed");
  assert.equal(calls.social ?? 0, before, "the social draft was not created a second time");
  assert.ok(r.steps!.find((s) => s.nodeId === "s")!.logs.some((l) => l.includes("reused")));
});

test("idempotency: an effect cut off mid-call is « uncertain » and never retried blindly", async () => {
  const e = engine("crashy");
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "s", type: "social.draft", config: { title: "Post", text: "Hello" } }], [["t", "s"]]);
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" });
  hang = () => {};
  const pending = e.tick();
  await new Promise((r) => setTimeout(r, 20));
  const before = calls.social!;
  // The process "dies" here: its lease runs out without the effect being recorded.
  clock += 120_000;
  const other = engine("other");
  await other.drain();
  const r = other.getRun("u_alice", run.id)!;
  assert.equal(r.status, "failed");
  assert.match(r.error, /may or may not have happened/);
  assert.equal(calls.social, before, "not called again");
  const release = hang as unknown as (v: unknown) => void; hang = null; release(null);
  await pending;
});

test("idempotency keys: the same trigger occurrence never makes two runs", () => {
  const e = engine();
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }], []);
  const a = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.schedule", idempotencyKey: "cron:1" });
  const b = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.schedule", idempotencyKey: "cron:1" });
  assert.equal(a.run.id, b.run.id);
  assert.equal(b.created, false);
});

test("branches, bounded loop, wait and merge", async () => {
  const e = engine();
  const d = draft("u_alice", [
    { id: "t", type: "trigger.manual" },
    { id: "c", type: "logic.condition", config: { left: "{{trigger.payload.n}}", op: "gt", right: "2" } },
    { id: "yes", type: "data.set", config: { fields: { branch: "yes" } } },
    { id: "no", type: "data.set", config: { fields: { branch: "no" } } },
    { id: "l", type: "logic.loop", config: { list: "{{trigger.payload.items}}", maxIterations: 2 } },
    { id: "each", type: "data.set", config: { fields: { v: "{{item}}" } } },
    { id: "w", type: "logic.wait", config: { seconds: 30 } },
    { id: "m", type: "logic.merge" },
  ], [["t", "c"], ["c", "yes", "true"], ["c", "no", "false"], ["yes", "l"], ["l", "each", "each"], ["l", "w", "done"], ["w", "m"], ["no", "m"]]);
  const { run } = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual", payload: { n: 5, items: ["a", "b", "c"] } });
  await e.drain();
  let r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "running", "sleeping in the wait node");
  assert.equal(r.steps!.find((s) => s.nodeId === "no")!.status, "skipped");
  assert.deepEqual(r.steps!.filter((s) => s.nodeId === "each").map((s) => (s.output as { v: string }).v), ["a", "b"], "loop limited to 2 items");
  clock += 31_000; await e.drain();
  r = e.getRun("u_alice", run.id)!;
  assert.equal(r.status, "completed");
  assert.equal(r.steps!.find((s) => s.nodeId === "m")!.status, "completed");
});

test("cancellation, pause / resume, step limit and time limit", async () => {
  const e = engine();
  const d = draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "w", type: "logic.wait", config: { seconds: 60 } }], [["t", "w"]]);
  const a = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" }).run;
  await e.drain();
  assert.throws(() => e.cancel("u_bob", a.id), /not found/);
  assert.equal(e.cancel("u_alice", a.id).status, "cancelled");
  const b = e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" }).run;
  e.pause("u_alice", b.id);
  await e.drain();
  assert.equal(e.getRun("u_alice", b.id)!.status, "paused");
  e.resume("u_alice", b.id);
  await e.drain();
  assert.equal(e.getRun("u_alice", b.id)!.status, "running");
  const short = { ...draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "w", type: "logic.wait", config: { seconds: 600 } }], [["t", "w"]]), settings: { maxDurationSec: 60 } };
  const c = e.startRun("u_alice", { draft: short, revision: 1, triggerType: "trigger.manual" }).run;
  await e.drain();
  clock += 601_000; await e.drain();
  assert.match(e.getRun("u_alice", c.id)!.error, /Time limit/);
  const tiny = { ...draft("u_alice", [{ id: "t", type: "trigger.manual" }, { id: "x", type: "data.set", config: { fields: {} } }, { id: "y", type: "data.set", config: { fields: {} } }], [["t", "x"], ["x", "y"]]), settings: { maxSteps: 1 } };
  const s = e.startRun("u_alice", { draft: tiny, revision: 1, triggerType: "trigger.manual" }).run;
  await e.drain();
  assert.match(e.getRun("u_alice", s.id)!.error, /Step limit/);
});

test("two owners: runs, approvals and quotas are separate", async () => {
  const e = createWorkflowEngine({ db, deps, instanceId: "Q", clock: () => clock, limits: { maxQueuedPerOwner: 2 } });
  const d = draft("u_bob", [{ id: "t", type: "trigger.manual" }, { id: "h", type: "human.approval", config: { message: "?" } }], [["t", "h"]]);
  const r1 = e.startRun("u_bob", { draft: d, revision: 1, triggerType: "trigger.manual" }).run;
  e.startRun("u_bob", { draft: d, revision: 1, triggerType: "trigger.manual" });
  assert.throws(() => e.startRun("u_bob", { draft: d, revision: 1, triggerType: "trigger.manual" }), (err: unknown) => err instanceof WorkflowRunError && err.status === 429);
  assert.throws(() => e.startRun("u_alice", { draft: d, revision: 1, triggerType: "trigger.manual" }), /not found/, "a draft of another owner cannot be run");
  await e.drain();
  assert.equal(e.getRun("u_alice", r1.id), null);
  assert.ok(!e.listRuns("u_alice").some((r) => r.id === r1.id));
  assert.ok(!e.pendingApprovals("u_alice").some((a) => a.runId === r1.id));
  assert.equal(e.pendingApprovals("u_bob").length, 2);
});
