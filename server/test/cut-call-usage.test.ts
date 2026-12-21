import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A model call that ends before its result (stopped by the person, cut midway) is on the usage page too: one line, with
// the tokens sent and received so far, for whoever's key it ran on (server/src/llm/timeouts.ts, server/src/agent/cutcalls.ts).
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-cut-calls-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  EMAIL_VERIFICATION: "0", ALLOW_PRIVATE_FETCH: "1", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", DEFAULT_MODEL: "talker:talk-1" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { registerProvider, resolveModel, QWEN_PRIVATE_ID } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q, db } = await import("../src/db.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { users, bots, settings, history, rowScope } = await import("../src/store.js");
const hosted = await import("../src/hosted.js");
const { AnthropicProvider } = await import("../src/llm/anthropic.js");
const { withTimeouts } = await import("../src/llm/timeouts.js");
const { FREE_ID } = await import("../src/freemodels.js");
const { recordCut } = await import("../src/agent/cutcalls.js");
const { sideAsk } = await import("../src/agent/sidemodel.js");
const { ask } = await import("../src/agent/memory.js");
const { compactHistory } = await import("../src/agent/context.js");
const { checkCondition } = await import("../src/agent/routinecondition.js");
const { secondOpinionTools } = await import("../src/agent/secondopinion.js");
const { chooseResponder } = await import("../src/agent/roomrouting.js");
const { withImageReading } = await import("../src/llm/imagetext.js");
const { ownerPrices, record } = await import("../src/usage.js");
const { apiProviders } = await import("../src/apimodels.js");
const { ProviderError } = await import("../src/llm/types.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

const WORDS = Array.from({ length: 60 }, (_, i) => `mot${i} `);
const RECEIVED = WORDS.join("").length;
let mode: "whole" | "hang" | "fail" | "early" | "exact" = "whole";
let calls = 0, spoken = () => {};
registerProvider({
  id: "talker", label: "Talker", models: ["talk-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    calls++;
    if (mode === "early") throw new ProviderError("Talker refused.", { status: 400, transient: false });
    if (mode === "exact") req.onUsage?.({ inputTokens: 5000, outputTokens: 1, cachedTokens: 4000 });
    for (const w of WORDS) req.onText?.(w);
    if (mode === "fail") throw new ProviderError("Talker broke.", { status: 400, transient: false });
    if (mode === "whole") return { content: [{ type: "text", text: WORDS.join("") }], stopReason: "end", model: "talk-1", usage: { inputTokens: 1000, outputTokens: 1000, cachedTokens: 0 } };
    spoken();
    return await new Promise<TurnResult>((_, reject) => req.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
  },
});
ownerPrices.set("talk-1", { input: 10, output: 100, cached: 1 }, "test");

// A customer's own OpenAI-compatible provider that writes a few words, then nothing more.
const KEY = "sk-own-key-0123456789abcdefghijklmnop";
const fake = http.createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "own-1" }] })); return; }
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const w of WORDS) res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: w } }] })}\n\n`);
    setTimeout(() => spoken(), 100);
  });
});
await new Promise<void>((r) => fake.listen(0, "127.0.0.1", () => r()));
const BASE = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
after(() => { fake.closeAllConnections(); fake.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });

users.create("owner@example.invalid", "Owner", "fixture-hash");
let n = 0;
function customer(plan: string) {
  const u = users.create(`customer${++n}@example.invalid`, `Customer ${n}`, "fixture-hash");
  hosted.subscriptions.start(u.id, plan);
  hosted.subscriptions.update(u.id, { status: "active", periodEnd: Date.now() + 86_400_000 });
  settings.saveReliability(u.id, { maxRetries: 0 });
  const made = bots.create(u.id, { name: "Milo", autonomy: "auto" });
  q.run("UPDATE bots SET is_primary = 1 WHERE id = ?", made.id);
  const cookie = `${SESSION_COOKIE}=${createSession(u.id).token}`;
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await api.request(url, { method, headers: { cookie, origin: process.env.PUBLIC_URL!, host: "bots.example.test", "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, json: await r.json().catch(() => null) as any };
  };
  return { id: u.id, call };
}
type Client = ReturnType<typeof customer>;
const lines = (uid: string) => q.all<{ model: string; input_tokens: number; output_tokens: number; cached_tokens: number; cost_usd: number; est_cost_usd: number; price_status: string; payer: string }>("SELECT * FROM usage WHERE user_id = ? ORDER BY id", uid);
async function until(probe: () => Promise<unknown> | unknown, label: string) {
  for (let i = 0; i < 400; i++) { if (await probe()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (c: Client, bot: string) => until(async () => !(await c.call("GET", "/bots")).json.live[bot]?.running, "idle");
async function botOf(c: Client): Promise<string> { return (await c.call("GET", "/bots")).json.bots.find((b: any) => b.primary).id; }
/** Sends a message, waits for the words, presses Stop, waits for the end of the turn. */
async function sayAndStop(c: Client, bot: string) {
  const words = new Promise<void>((r) => { spoken = r; });
  assert.equal((await c.call("POST", `/bots/${bot}/messages`, { text: "raconte" })).status, 200);
  await words;
  assert.equal((await c.call("POST", `/bots/${bot}/stop`, {})).status, 200);
  await idle(c, bot);
}

test("a reply stopped midway leaves one estimated line on the service's keys, and it counts against the budget", async () => {
  const c = customer("included"), bot = await botOf(c);
  mode = "hang";
  await sayAndStop(c, bot);
  const got = lines(c.id);
  assert.equal(got.length, 1, "one line for the one call");
  const l = got[0];
  assert.equal(l.model, "talk-1");
  assert.equal(l.payer, "operator");
  assert.equal(l.price_status, "estimated", "marked as an estimate");
  assert.equal(l.output_tokens, Math.ceil(RECEIVED / 4), "the words received");
  assert.ok(l.input_tokens > 200, `the context sent (${l.input_tokens})`);
  assert.ok(Math.abs(l.cost_usd - (l.input_tokens * 10 + l.output_tokens * 100) / 1e6) < 1e-9, "at the model's own price");
  assert.equal(l.est_cost_usd, 0);
  assert.ok(hosted.spentEur(c.id) > 0);
});

test("the provider's own count is used when it already gave one", async () => {
  const c = customer("included"), bot = await botOf(c);
  mode = "exact";
  await sayAndStop(c, bot);
  const got = lines(c.id);
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].input_tokens, got[0].cached_tokens, got[0].output_tokens], [5000, 4000, Math.ceil(RECEIVED / 4)]);
});

test("a reply that fails midway is counted; a call refused before its first word is not; a whole one is counted once", async () => {
  const c = customer("included"), bot = await botOf(c);
  mode = "early";
  let before = calls;
  await c.call("POST", `/bots/${bot}/messages`, { text: "un" });
  await until(() => calls > before, "a call"); await idle(c, bot);
  assert.equal(lines(c.id).length, 0, "nothing was received");
  mode = "fail"; before = calls;
  await c.call("POST", `/bots/${bot}/messages`, { text: "deux" });
  await until(() => calls > before, "a call"); await idle(c, bot);
  assert.equal(lines(c.id).length, calls - before);
  assert.ok(lines(c.id).every((l) => l.price_status === "estimated"));
  mode = "whole"; q.run("DELETE FROM usage WHERE user_id = ?", c.id); before = calls;
  await c.call("POST", `/bots/${bot}/messages`, { text: "trois" });
  await until(() => calls > before, "a call"); await idle(c, bot);
  assert.deepEqual(lines(c.id).map((l) => [l.input_tokens, l.output_tokens, l.price_status]), [[1000, 1000, "priced"]]);
});

test("on the customer's own key the line is theirs and leaves the budget alone", async () => {
  const c = customer("byok"), bot = await botOf(c);
  assert.equal((await c.call("POST", "/api-providers", { name: "Mine", baseUrl: BASE, key: KEY, models: [{ id: "own-1", input: 1, output: 1 }] })).status, 200);
  await sayAndStop(c, bot);
  const got = lines(c.id);
  assert.equal(got.length, 1, JSON.stringify(got));
  assert.equal(got[0].payer, "own");
  assert.equal(got[0].model, "own-1");
  assert.equal(got[0].output_tokens, Math.ceil(RECEIVED / 4));
  assert.equal(hosted.spentEur(c.id), 0);
  assert.ok(bots.byId(bot));
});

test("a free model stays at 0", async () => {
  const c = customer("included"), bot = await botOf(c);
  const usage = { inputTokens: 900, outputTokens: 40, cachedTokens: 0, partial: true as const };
  recordCut(c.id, bot, { providerId: FREE_ID, model: "openrouter/free", usage });
  recordCut(c.id, bot, { providerId: QWEN_PRIVATE_ID, model: "sklubot-lite", usage });
  assert.deepEqual(lines(c.id).map((l) => [l.cost_usd, l.est_cost_usd, l.price_status, l.payer]), [[0, 0, "estimated", "own"], [0, 0, "estimated", "own"]]);
});

test("Anthropic gives the prompt's tokens first: a call cut after that uses them", async () => {
  const stub = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], stop_reason: null, stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1, cache_creation_input_tokens: 20, cache_read_input_tokens: 3000 } } });
      send("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      send("content_block_delta", { index: 0, delta: { type: "text_delta", text: "12345678" } });
    });
  });
  await new Promise<void>((r) => stub.listen(0, "127.0.0.1", () => r()));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-0123456789abcdefghij";
  try {
    const stop = new AbortController(), cuts: unknown[] = [];
    await assert.rejects(withTimeouts(new AnthropicProvider()).runTurn({ model: "claude-haiku-5-5", system: "s", messages: [{ role: "user", content: [{ type: "text", text: "t" }] }], tools: [], effort: "low",
      signal: stop.signal, onText: () => stop.abort(), onCut: ({ usage: { durationMs: _ms, ...usage }, ...c }) => cuts.push({ ...c, usage }) }));
    assert.deepEqual(cuts, [{ providerId: "anthropic", model: "claude-haiku-5-5", usage: { inputTokens: 3120, cachedTokens: 3000, outputTokens: 2, reasoningTokens: 0, partial: true } }]);
  } finally {
    delete process.env.ANTHROPIC_BASE_URL; delete process.env.ANTHROPIC_API_KEY;
    stub.closeAllConnections(); stub.close();
  }
});

test("the bot's side requests are counted when cut too: side model, memory, condition, second opinion, group choice, picture, summary", async () => {
  const c = customer("included"), bot = bots.byId(await botOf(c))!, user = users.byId(c.id)!;
  const one = async (label: string, run: () => Promise<unknown>) => {
    q.run("DELETE FROM usage WHERE user_id = ?", c.id);
    await run();
    await until(() => lines(c.id).length > 0, `the line of: ${label}`);
    const got = lines(c.id);
    assert.deepEqual(got.map((l) => [l.model, l.output_tokens, l.price_status, l.payer]), [["talk-1", Math.ceil(RECEIVED / 4), "estimated", "operator"]], label);
    assert.ok(got[0].input_tokens > 0 && got[0].cost_usd > 0, label);
  };
  mode = "hang";
  await one("side model, stopped", () => assert.rejects(sideAsk(bot, "talker:talk-1", "s", "p", { timeoutMs: 50 })));
  const mate = bots.create(c.id, { name: "Zoe", autonomy: "auto" }), made = bots.create(c.id, { name: "Crew", autonomy: "auto" });
  const room = { ...made, memberIds: [bot.id, mate.id] };
  await one("group choice, too long", () => chooseResponder(room, "bonjour tout le monde ici", [bot, mate]));
  mode = "fail";
  await one("memory", () => assert.rejects(ask(bot, "s", "p")));
  await one("routine condition", () => checkCondition(c.id, bot.id, "il pleut", "il pleut"));
  const opinion = secondOpinionTools[0] as any, other = { ...bot, model: "own:other" };
  await one("second opinion", () => assert.rejects(opinion.run({ question: "q", my_answer: "a", model: "talker:talk-1" }, { user, bot: other, signal: new AbortController().signal })));
  for (let i = 0; i < 6; i++) history.append(bot.id, bot.generation, { role: i % 2 ? "assistant" : "user", content: [{ type: "text", text: `message ${i} `.repeat(20) }] });
  const blind = { id: "blind", label: "Blind", models: ["b"], available: () => true, readsImages: () => false, runTurn: async (): Promise<TurnResult> => ({ content: [], stopReason: "end", model: "b", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0 } }) };
  const picture = { type: "image" as const, mediaType: "image/png" as const, data: Buffer.from("fixture").toString("base64") };
  await one("picture read for a text-only model", () => rowScope.run({ botId: bot.id, thread: 0 }, () => withImageReading(blind, "b", c.id).runTurn({ model: "b", system: "", tools: [], effort: "low", messages: [{ role: "user", content: [picture] }] })));
  const { provider, model } = resolveModel("talker:talk-1", c.id);
  await one("summary", () => assert.rejects(compactHistory({ bot, generation: bot.generation, thread: 0, system: "s", tools: [], provider, model, signal: new AbortController().signal }, 100)));
});

test("a tool call being written counts as received", async () => {
  const c = customer("byok");
  const args = "x".repeat(4000);
  const stub = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      if (req.url!.includes("messages")) {
        const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
        send("message_start", { message: { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } });
        send("content_block_start", { index: 0, content_block: { type: "tool_use", id: "t1", name: "file", input: {} } });
        send("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: args } });
        return;
      }
      const send = (tc: object) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...tc }] } }] })}\n\n`);
      send({ id: "t1", function: { name: "file", arguments: "" } }); send({ function: { arguments: args } });
    });
  });
  await new Promise<void>((r) => stub.listen(0, "127.0.0.1", () => r()));
  const base = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
  const cutAfter = async (provider: { runTurn(req: TurnRequest): Promise<TurnResult> }, model: string) => {
    let output = 0;
    await assert.rejects(provider.runTurn({ model, system: "s", messages: [{ role: "user", content: [{ type: "text", text: "t" }] }], tools: [], effort: "low", signal: AbortSignal.timeout(700), onCut: (cut) => { output = cut.usage.outputTokens; } }));
    return output;
  };
  Object.assign(process.env, { ANTHROPIC_BASE_URL: base, ANTHROPIC_API_KEY: "sk-ant-test-0123456789abcdefghij" });
  try {
    assert.equal((await c.call("POST", "/api-providers", { name: "Tools", baseUrl: base, key: KEY, models: [{ id: "own-2", input: 1, output: 1 }] })).status, 200);
    const own = apiProviders.list(c.id).find((p) => p.name === "Tools")!, r = resolveModel(`${own.id}:own-2`, c.id);
    assert.equal(await cutAfter(r.provider, r.model), 1001);
    assert.equal(await cutAfter(withTimeouts(new AnthropicProvider()), "claude-haiku-5-5"), 1001);
  } finally {
    delete process.env.ANTHROPIC_BASE_URL; delete process.env.ANTHROPIC_API_KEY;
    stub.closeAllConnections(); stub.close();
  }
});

test("a cut call on a model that gives its price at the end is counted without a price warning in the chat", async () => {
  const c = customer("included"), bot = await botOf(c);
  const notices = () => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND body LIKE '%vendor/priced-at-the-end%'", bot)!.n;
  const usage = { inputTokens: 1000, outputTokens: 10, cachedTokens: 0 };
  recordCut(c.id, bot, { providerId: "talker", model: "vendor/priced-at-the-end", usage: { ...usage, partial: true } });
  assert.equal(lines(c.id).length, 1); assert.ok(lines(c.id)[0].est_cost_usd > 0); assert.equal(notices(), 0);
  // A whole call whose price stays unknown still says so.
  record(c.id, bot, "vendor/priced-at-the-end", usage);
  assert.equal(notices(), 1);
});
