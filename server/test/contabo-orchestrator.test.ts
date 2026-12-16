import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test, type TestContext } from "node:test";
import { Hono } from "hono";
import { registerContaboChatRoutes } from "../src/contabo-chat-routes.js";
import { orchestratorTurn, readOrchestratorConfig, type TurnEvent } from "../src/contabo-orchestrator.js";

// SKLUBOT as a client of the central intelligence, against a loopback fake of the orchestrator's universal API.
// Synthetic texts and keys only.
type Env = { Variables: { user: { id: string } } };
const OPERATOR = "fixture-operator";
const KEY = "orchestrator-client-fixture-key-not-real";
const BASE = "/api/qualification/contabo/chat";
const JOB = "a".repeat(32);

type Ev = [string, unknown];
type Fake = { port: number; jobs: Record<string, unknown>[]; closed: number; set: (events: Ev[], opts?: { delayMs?: number; status?: number }) => void };

async function orchestrator(t: TestContext, caps: Record<string, unknown> = {}): Promise<Fake> {
  const jobs: Record<string, unknown>[] = [];
  let script: Ev[] = [], delayMs = 0, createStatus = 202;
  const state = { closed: 0 };
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      let body = "";
      for await (const chunk of req) body += String(chunk);
      if (req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401, { "content-type": "application/json" }).end('{"error":"unauthorized"}'); return; }
      if (req.url === "/v1/capabilities") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: "0.7.0", model: "qwen4-35b-a3b", modes: ["DEEP_THINK", "FAST", "THINK", "WORK"], tools: ["code.python"], queued: 1, active: 0, ...caps }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/jobs") {
        jobs.push(JSON.parse(body));
        res.writeHead(createStatus, { "content-type": "application/json" }).end(createStatus === 202 ? JSON.stringify({ id: JOB, status: "queued" }) : '{"error":"mode_not_available"}');
        return;
      }
      if (req.url === `/v1/jobs/${JOB}/stream?cancel_on_disconnect=1`) {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
        res.on("close", () => { if (!res.writableEnded) state.closed++; });
        for (const [event, data] of script) {
          if (res.destroyed) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
          if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
        }
        res.end();
        return;
      }
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"not_found"}');
    })().catch(() => res.destroy());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); });
  return {
    port: (server.address() as { port: number }).port, jobs, get closed() { return state.closed; },
    set: (events, opts = {}) => { script = events; delayMs = opts.delayMs ?? 0; createStatus = opts.status ?? 202; },
  };
}
const config = (port: number) => ({ host: "127.0.0.1", port, token: KEY, timeoutMs: 20_000 });
const done = (status: string, result: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): Ev =>
  ["done", { id: JOB, status, result, metrics: { tokens: 20, engine_seconds: 8, seconds: 9 }, ...extra }];

test("a conversation turn goes through the orchestrator with its history and is relayed live", async (t) => {
  const o = await orchestrator(t);
  o.set([["phase", { stage: "answer", thinking: true }], ["thinking", { text: "je pense" }], ["delta", { text: "Bonjour " }], ["delta", { text: "Jean" }],
    done("succeeded", { answer: "Bonjour Jean", truncated: false })]);
  const seen: TurnEvent[] = [];
  const turns = [{ role: "user" as const, content: "Je suis Jean" }, { role: "assistant" as const, content: "Enchanté" }, { role: "user" as const, content: "Salue-moi" }];
  const r = await orchestratorTurn(config(o.port), turns, "think", (e) => seen.push(e));
  assert.deepEqual(o.jobs[0], { objective: "Salue-moi", mode: "THINK", priority: "interactive", history: turns.slice(0, 2) });
  assert.deepEqual(seen, [{ type: "phase", phase: "answer", label: "" }, { type: "thinking", text: "je pense" }, { type: "answer", text: "Bonjour " }, { type: "answer", text: "Jean" }]);
  assert.deepEqual([r.answer, r.via, r.job, r.completionTokens, r.tokensPerSecond, r.mode], ["Bonjour Jean", "orchestrator", "aaaaaaaa", 20, 2.5, "think"]);
  assert.ok(r.firstTokenMs !== null);
});

test("WORK + CODE asks for the Python tool, shows the progress and delivers the executed code", async (t) => {
  const o = await orchestrator(t);
  o.set([["event", { type: "status", data: { status: "queued" } }], ["phase", { stage: "solution", thinking: false }],
    ["event", { type: "tool", data: { tool: "code.python", run: 1, passed: 6, total: 6 } }],
    done("succeeded", { answer: "```python\ndef f(): ...\n```", execution: { passed: true, runs: [{}] } })]);
  const seen: TurnEvent[] = [];
  const r = await orchestratorTurn(config(o.port), [{ role: "user", content: "Écris une fonction f" }], "code", (e) => seen.push(e));
  assert.deepEqual(o.jobs[0], { objective: "Écris une fonction f", mode: "WORK", priority: "interactive", requested_tools: ["code.python"] });
  assert.deepEqual(seen.map((e) => e.type), ["progress", "phase", "progress", "answer"]);
  assert.match(JSON.stringify(seen[2]), /6\/6 tests réussis/);
  assert.deepEqual(r.execution, { passed: true, runs: 1 });
  const work = await orchestrator(t);
  work.set([done("succeeded", { answer: "plan" })]);
  await orchestratorTurn(config(work.port), [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }], "work", () => {});
  assert.equal(work.jobs[0].history, undefined);  // a WORK mission is the last message only
});

test("a failed or refused job is an error with the orchestrator's code, never a silent answer", async (t) => {
  const o = await orchestrator(t);
  o.set([done("failed", { answer: "partiel" }, { error: "code_tests_failed" })]);
  await assert.rejects(orchestratorTurn(config(o.port), [{ role: "user", content: "x" }], "code", () => {}),
    (e: { code: string; detail: string }) => e.code === "job_failed" && e.detail === "code_tests_failed");
  o.set([], { status: 400 });
  await assert.rejects(orchestratorTurn(config(o.port), [{ role: "user", content: "x" }], "fast", () => {}),
    (e: { code: string; detail: string }) => e.code === "orchestrator_refused" && e.detail === "mode_not_available");
  await assert.rejects(orchestratorTurn({ ...config(o.port), token: "y".repeat(40) }, [{ role: "user", content: "x" }], "fast", () => {}), /orchestrator_unauthorized/);
  o.set([["delta", { text: "à moitié" }]]);
  await assert.rejects(orchestratorTurn(config(o.port), [{ role: "user", content: "x" }], "fast", () => {}), /orchestrator_response_invalid/);
});

test("stopping closes the stream, which cancels the job on the orchestrator", async (t) => {
  const o = await orchestrator(t);
  o.set(Array.from({ length: 40 }, (): Ev => ["delta", { text: "." }]), { delayMs: 30 });
  const controller = new AbortController();
  let got = 0;
  await assert.rejects(orchestratorTurn(config(o.port), [{ role: "user", content: "long" }], "fast", (e) => { if (e.type === "answer" && ++got === 2) controller.abort(); }, controller.signal), /probe_cancelled/);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(o.closed, 1);
});

test("configuration: absent means the gateway path, invalid is refused", () => {
  assert.equal(readOrchestratorConfig({}), null);
  assert.deepEqual(readOrchestratorConfig({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: KEY }),
    { host: "ai-orchestrator", port: 8000, token: KEY, timeoutMs: 21600000 });
  for (const env of [{ CONTABO_ORCHESTRATOR_HOST: "http://x", CONTABO_ORCHESTRATOR_TOKEN: KEY }, { CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "court" }]) {
    assert.throws(() => readOrchestratorConfig(env), /orchestrator_configuration_invalid/);
  }
});

test("the chat routes use the orchestrator when it is configured and offer only the modes it allows", async (t) => {
  const o = await orchestrator(t, { tools: [] });
  const env: Record<string, string> = { CONTABO_PILOT_ENABLED: "1", CONTABO_PILOT_OPERATOR_ID: OPERATOR, CONTABO_PILOT_TOKEN: "x".repeat(40),
    CONTABO_ORCHESTRATOR_HOST: "127.0.0.1", CONTABO_ORCHESTRATOR_PORT: String(o.port), CONTABO_ORCHESTRATOR_TOKEN: KEY };
  const a = new Hono<Env>();
  const api = new Hono<Env>();
  api.use("*", async (c, next) => { c.set("user", { id: OPERATOR }); await next(); });
  registerContaboChatRoutes(api, () => env, () => null);
  a.route("/api", api);
  const state = await (await a.request(BASE + "/state")).json() as Record<string, unknown>;
  assert.deepEqual([state.state, state.via, state.modes, state.queued], ["ready", "orchestrator", ["fast", "think", "deep", "work"], 1]);
  o.set([["delta", { text: "Salut" }], done("succeeded", { answer: "Salut" })]);
  const r = await a.request(BASE + "/stream", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "x" }], mode: "work" }) });
  const text = await r.text();
  assert.match(text, /event: answer/);
  assert.match(text, /"via":"orchestrator"/);
  assert.equal(o.jobs[0].mode, "WORK");
  delete env.CONTABO_ORCHESTRATOR_HOST;  // gateway path: no WORK there
  const refused = await a.request(BASE + "/stream", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content: "x" }], mode: "work" }) });
  assert.equal(refused.status, 400);
});
