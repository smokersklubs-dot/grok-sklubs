import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// A model call that ends before its result (stopped by the person, cut midway) is on the usage page too: one line, with
// the tokens sent and received so far, for whoever's key it ran on (server/src/llm/timeouts.ts, server/src/agent/cutcalls.ts).
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-cut-calls-"));
Object.assign(process.env, { DATA_DIR: dir, SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  EMAIL_VERIFICATION: "0", ALLOW_PRIVATE_FETCH: "1", HOSTED_MODE: "1", PUBLIC_URL: "https://bots.example.test", DEFAULT_MODEL: "talker:talk-1" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "OPENAI_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENROUTER_API_KEY"]) delete process.env[k];

const { registerProvider, QWEN_PRIVATE_ID } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q, db } = await import("../src/db.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { users, bots, settings } = await import("../src/store.js");
const hosted = await import("../src/hosted.js");
const { AnthropicProvider } = await import("../src/llm/anthropic.js");
const { withTimeouts } = await import("../src/llm/timeouts.js");
const { FREE_ID } = await import("../src/freemodels.js");
const { recordCut } = await import("../src/agent/cutcalls.js");
const { ownerPrices } = await import("../src/usage.js");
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
