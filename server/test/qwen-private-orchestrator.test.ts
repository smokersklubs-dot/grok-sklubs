import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// « Qwen (serveur privé) » through the central orchestrator (D02), against a loopback fake of the orchestrator's
// universal API (smokersklubs-dot/contabo orchestrator/server.py 0.8.1). Synthetic texts and keys only.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-qwen-orch-test-"));
process.env.SESSION_SECRET = "qwen-orchestrator-test-secret-qwen-orchestrator-test";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const qp = await import("../src/qwen-private.js");
const { HISTORY_TURNS } = await import("../src/contabo-orchestrator.js");
const { users } = await import("../src/store.js");
const { ProviderError } = await import("../src/llm/index.js");

const KEY = "orchestrator-client-fixture-key-not-real";
const JOB = "b".repeat(32);
type Mode = "ok" | "busy" | "budget" | "failed" | "deny" | "slow" | "tool";
type Fake = { server: Server; port: number; jobs: Record<string, any>[]; streams: string[]; closed: () => number; cancellations: string[] };

async function fakeOrchestrator(mode: Mode = "ok"): Promise<Fake> {
  const jobs: Record<string, any>[] = [], streams: string[] = [];
  let closed = 0;
  const cancellations: string[] = [];
  const server = createServer((req: IncomingMessage, res) => {
    void (async () => {
      let body = "";
      for await (const c of req) body += String(c);
      if (mode === "deny" || req.headers.authorization !== `Bearer ${KEY}`) { res.writeHead(401, { "content-type": "application/json" }).end('{"error":"unauthorized"}'); return; }
      if (req.url === "/v1/capabilities") {
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: "0.9.9", model: "qwen4-35b-a3b", models: ["deepseek-9b", "kimi-k3-9b", "qwen4-35b-a3b"], modes: ["DEEP_THINK", "FAST", "THINK", "WORK"], tools: [], queued: 0, active: 0 }));
        return;
      }
      if (req.method === "POST" && req.url === "/v1/jobs") {
        jobs.push(JSON.parse(body));
        if (mode === "busy" || mode === "budget") { res.writeHead(429, { "content-type": "application/json" }).end(JSON.stringify({ error: mode === "busy" ? "client_queue_full" : "daily_budget_exhausted" })); return; }
        res.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ id: JOB, status: "queued" }));
        return;
      }
      if (req.method === "POST" && req.url === `/v1/jobs/${JOB}/cancel`) {
        cancellations.push(req.url);
        res.writeHead(200, { "content-type": "application/json" }).end('{"status":"cancelled"}');
        return;
      }
      if (req.url?.startsWith(`/v1/jobs/${JOB}/stream`)) {
        streams.push(req.url);
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
        res.on("close", () => { if (!res.writableEnded) closed++; });
        const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        res.write(": ping\n\n");
        if (mode === "slow") { for (let i = 0; i < 100 && !res.destroyed; i++) { send("delta", { text: "mot " }); await new Promise((r) => setTimeout(r, 30)); } return; }
        send("phase", { stage: "answer", thinking: true });
        send("thinking", { text: "Je réfléchis" });
        if (mode === "tool") send("delta", { text: '<tool_call>{"name":"web_search","arguments":{"query":"carton"}}</tool_call>' });
        else { send("delta", { text: "Bonjour " }); send("delta", { text: "!" }); }
        if (mode === "failed") send("done", { id: JOB, status: "failed", error: "budget_exhausted", result: null, metrics: { tokens: 5 } });
        else send("done", { id: JOB, status: "succeeded", result: { answer: mode === "tool" ? '<tool_call>{"name":"web_search","arguments":{"query":"carton"}}</tool_call>' : "Bonjour !", truncated: false }, metrics: { tokens: 21, engine_seconds: 4, seconds: 5 } });
        res.end();
        return;
      }
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"not_found"}');
    })().catch(() => res.destroy());
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port, jobs, streams, cancellations, closed: () => closed };
}
const via = (port: number, extra: Record<string, string> = {}) =>
  qp._setQwenEnv(() => ({ CONTABO_ORCHESTRATOR_HOST: "127.0.0.1", CONTABO_ORCHESTRATOR_PORT: String(port), CONTABO_ORCHESTRATOR_TOKEN: KEY,
    CONTABO_ORCHESTRATOR_TIMEOUT_MS: "20000", ...extra }));
const stop = (o: Fake) => { o.server.closeAllConnections(); o.server.close(); qp._setQwenEnv(null); };

const owner = users.create("owner-orch@example.com", "Owner", "unused", "fr");

test("settings: the orchestrator is used only when configured, and invalid settings are named, never guessed", () => {
  assert.equal(qp.qwenOrchestrator({}), null);
  assert.equal(qp.qwenOrchestrator({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "short" }), "invalid");
  assert.equal(qp.qwenOrchestrator({ CONTABO_ORCHESTRATOR_HOST: "http://evil.example", CONTABO_ORCHESTRATOR_TOKEN: KEY }), "invalid");
  const ok = qp.qwenOrchestrator({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: KEY });
  assert.ok(ok && ok !== "invalid" && ok.host === "ai-orchestrator" && ok.port === 8000);
});

test("a bot's turn becomes a job of the central orchestrator: persona as instructions, history, streamed, cancel on close", async () => {
  const o = await fakeOrchestrator();
  try {
    via(o.port);
    assert.equal(qp.qwenProvider.available(), true);
    const status = await qp.qwenStatus(true);
    assert.equal(status.state, "ready");
    assert.deepEqual(status.models, ["deepseek-9b", "kimi-k3-9b", "qwen4-35b-a3b"]);
    const choices = await qp.qwenModelChoices(owner.id, "fr");
    assert.deepEqual(choices.map((c) => c.ref), ["qwenprive:qwen4-35b-a3b", "qwenprive:deepseek-9b", "qwenprive:kimi-k3-9b"]);
    const choice = choices[0];
    assert.equal(choice?.unavailable, undefined);
    const texts: string[] = [], thoughts: string[] = [];
    let alive = 0;
    const res = await qp.qwenProvider.runTurn({
      model: "qwen4-35b-a3b", system: "Tu es Grok, un bot de démonstration.", effort: "high",
      onText: (d) => texts.push(d), onReasoning: (d) => thoughts.push(d), onActivity: () => { alive++; },
      tools: [{ name: "web_search", description: "x", inputSchema: { type: "object", properties: {} } }],
      messages: [
        { role: "user", content: [{ type: "text", text: "Je m'appelle Camille." }] },
        { role: "assistant", content: [{ type: "text", text: "Enchanté Camille." }] },
        { role: "user", content: [{ type: "text", text: "Salue-moi." }] },
      ],
    });
    assert.equal(texts.join(""), "Bonjour !");
    assert.deepEqual(thoughts, ["Je réfléchis"]);
    assert.ok(alive >= 3, "keep-alive pings and events are signs of life");
    assert.deepEqual(res.content, [{ type: "text", text: "Bonjour !" }]);
    assert.equal(res.usage.costUsd, 0);
    assert.equal(res.usage.outputTokens, 21);
    const job = o.jobs[0];
    assert.equal(job.mode, "THINK");
    assert.equal(job.objective, "Salue-moi.");
    assert.equal(job.priority, "interactive");
    assert.equal(job.workspace_id, "sklubs-private", "unscoped turns excluded even without any brand in the objective");
    assert.equal(job.model, "qwen4-35b-a3b");
    assert.equal(res.model, "qwen4-35b-a3b");
    assert.ok(job.max_tokens >= 64 && job.max_tokens <= 32768);
    assert.match(job.instructions, /^Tu es Grok, un bot de démonstration\./);
    assert.match(job.instructions, /# Tools/);
    assert.match(job.instructions, /"name":"web_search"/);
    assert.deepEqual(job.history, [{ role: "user", content: "Je m'appelle Camille." }, { role: "assistant", content: "Enchanté Camille." }]);
    assert.deepEqual(o.streams, [`/v1/jobs/${JOB}/stream?cancel_on_disconnect=1`]);
    // A light effort is FAST (no reasoning).
    await qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], messages: [{ role: "user", content: [{ type: "text", text: "Vite" }] }] });
    assert.equal(o.jobs[1].mode, "FAST");
    assert.equal(o.jobs[1].instructions, undefined);
    assert.equal(job.subject, undefined, "no account given: never the owner's GPU");
    // The owner's own turn is marked for the owner's GPU; another account's turn is not.
    const other = users.create("member-orch@example.com", "Member", "unused", "fr");
    const quick = (userId: string) => qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], userId, messages: [{ role: "user", content: [{ type: "text", text: "Vite" }] }] });
    await quick(owner.id);
    await quick(other.id);
    assert.equal(o.jobs[2].subject, "owner");
    assert.equal(o.jobs[2].workspace_id, "sklubs-private");
    assert.equal(o.jobs[3].workspace_id, "sklubs-private", "other companions also opt out, independently of GPU routing");
    assert.equal(o.jobs[3].subject, undefined);
  } finally { stop(o); }
});

test("the chosen model goes into the job; an unknown id keeps the default", async () => {
  const o = await fakeOrchestrator();
  try {
    via(o.port);
    const base = { system: "", effort: "low" as const, tools: [], messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "?" }] }] };
    const chosen = await qp.qwenProvider.runTurn({ ...base, model: "kimi-k3-9b" });
    assert.equal(chosen.model, "kimi-k3-9b");
    assert.equal(o.jobs[0].model, "kimi-k3-9b");
    const fallback = await qp.qwenProvider.runTurn({ ...base, model: "inconnu" });
    assert.equal(fallback.model, "qwen4-35b-a3b");
    assert.equal(o.jobs[1].model, "qwen4-35b-a3b");
  } finally { stop(o); }
});

test("the history sent never exceeds what the orchestrator keeps (raised limit), still starting with the user", async () => {
  const o = await fakeOrchestrator();
  try {
    via(o.port);
    const messages = Array.from({ length: 61 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: [{ type: "text" as const, text: `t${i}` }] }));
    await qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], messages });
    const h = o.jobs[0].history as { role: string; content: string }[];
    assert.equal(h.length, 60, "under the raised limit, the whole history goes through");
    assert.equal(h[0].role, "user");
    assert.equal(h.at(-1)!.role, "assistant");
    assert.equal(o.jobs[0].objective, "t60");
    // Past the raised limit, the oldest pairs still go first and the turn still starts with the user.
    const many = Array.from({ length: HISTORY_TURNS + 3 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", content: [{ type: "text" as const, text: `t${i}` }] }));
    await qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], messages: many });
    const capped = o.jobs[1].history as { role: string; content: string }[];
    assert.equal(capped.length, HISTORY_TURNS);
    assert.equal(capped[0].role, "user");
    assert.equal(o.jobs[1].objective, `t${HISTORY_TURNS + 2}`);
  } finally { stop(o); }
});

test("closing a turn (the user stops) closes the stream, which cancels the job on the orchestrator", async () => {
  const o = await fakeOrchestrator("slow");
  try {
    via(o.port);
    const ctl = new AbortController();
    let n = 0;
    const turn = qp.qwenProvider.runTurn({ model: "qwen4-35b-a3b", system: "", effort: "low", tools: [], signal: ctl.signal,
      onText: () => { if (++n === 3) ctl.abort(new Error("stopped by the user")); }, messages: [{ role: "user", content: [{ type: "text", text: "Raconte" }] }] });
    await assert.rejects(turn, /stopped by the user/);
    for (let i = 0; i < 50 && o.closed() === 0; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(o.closed(), 1);
    assert.deepEqual(o.cancellations, [`/v1/jobs/${JOB}/cancel`]);
  } finally { stop(o); }
});

test("never a dead end: queue full retried, daily budget and refusals go to the backup model, down named", async () => {
  const req = { model: "qwen4-35b-a3b", system: "", effort: "low" as const, tools: [], messages: [{ role: "user" as const, content: [{ type: "text" as const, text: "?" }] }] };
  for (const [mode, check] of [
    ["busy", (e: any) => e.transient && e.status === 429],
    ["budget", (e: any) => !e.transient && e.status === 429 && /daily budget/.test(e.message)],
    ["failed", (e: any) => !e.transient && e.status === 502 && /budget_exhausted/.test(e.message)],
    ["deny", (e: any) => !e.transient && e.status === 401 && /CONTABO_ORCHESTRATOR_TOKEN/.test(e.message)],
  ] as [Mode, (e: any) => boolean][]) {
    const o = await fakeOrchestrator(mode);
    try {
      via(o.port);
      await assert.rejects(qp.qwenProvider.runTurn(req), (e: unknown) => e instanceof ProviderError && check(e), mode);
    } finally { stop(o); }
  }
  const o = await fakeOrchestrator();
  stop(o);
  via(o.port); // closed: nothing listens
  await assert.rejects(qp.qwenProvider.runTurn(req), (e: unknown) => e instanceof ProviderError && !e.transient && e.status === 503);
  assert.equal((await qp.qwenStatus(true)).state, "unreachable");
  qp._setQwenEnv(null);
});

test("invalid orchestrator settings never fall back silently to the direct gateway", async () => {
  qp._setQwenEnv(() => ({ CONTABO_ORCHESTRATOR_HOST: "ai-orchestrator", CONTABO_ORCHESTRATOR_TOKEN: "short", QWEN_GATEWAY_TOKEN: "t".repeat(40) }));
  try {
    assert.equal(qp.qwenProvider.available(), false);
    assert.equal((await qp.qwenStatus(true)).state, "invalid");
  } finally { qp._setQwenEnv(null); }
});


test("MA03: background agent inference is sent as background to the same orchestrator",async()=>{const o=await fakeOrchestrator();try{via(o.port);const input={model:"qwen4-35b-a3b",system:"",effort:"low" as const,tools:[],messages:[{role:"user" as const,content:[{type:"text" as const,text:"synthetic task"}]}]};await qp.qwenProvider.runTurn({...input,executionPriority:"background"});await qp.qwenProvider.runTurn({...input,executionPriority:"interactive"});assert.deepEqual(o.jobs.map(j=>j.priority),["background","interactive"]);assert.equal(o.jobs.length,2);}finally{stop(o);}});

test("tools through the orchestrator: declared in the instructions, a <tool_call> answer becomes a tool_use block", async () => {
  const o = await fakeOrchestrator("tool");
  try {
    via(o.port);
    const streamed: string[] = [];
    const res = await qp.qwenProvider.runTurn({
      model: "qwen4-35b-a3b", system: "Tu es un bot.", effort: "low", onText: (d) => streamed.push(d),
      tools: [{ name: "web_search", description: "Search.", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } }],
      messages: [{ role: "user", content: [{ type: "text", text: "Cherche carton." }] }],
    });
    assert.equal(res.stopReason, "tool_use");
    assert.equal(res.content.length, 1);
    assert.equal((res.content[0] as { name: string }).name, "web_search");
    assert.deepEqual((res.content[0] as { input: unknown }).input, { query: "carton" });
    assert.equal(streamed.join(""), "", "the raw protocol never reaches the chat");
    assert.match(o.jobs[0].instructions, /# Tools/);
  } finally { stop(o); }
});
