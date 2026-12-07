import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { OpenAiCompatOptions } from "../src/llm/openai-compat.js";
import type { TurnRequest, TurnUsage } from "../src/llm/types.js";

const data = mkdtempSync(join(tmpdir(), "sklubot-eval-usage-"));
process.env.DATA_DIR = data;
process.env.DB_PATH = join(data, "test.db");
process.env.NO_SCHEDULER = "1";
process.env.SESSION_SECRET = "evaluation-usage-test-secret-only";
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { costEstimate, ownerPrices, record, UNKNOWN_ESTIMATE } = await import("../src/usage.js");
const { users, bots, rows } = await import("../src/store.js");
const { db, q } = await import("../src/db.js");
const owner = users.create("evaluation-usage@example.invalid", "Evaluation", "unused", "en");
const bot = bots.create(owner.id, { name: "Evaluation", primary: true });
const model = "evaluation-usage-fixture";
ownerPrices.set(model, { input: 2, output: 4, cached: 1 }, owner.id);
after(() => { db.close(); rmSync(data, { recursive: true, force: true }); });

const request: TurnRequest = {
  model, system: "Test only", tools: [], effort: "low",
  messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }],
};
const answer = { choices: [{ delta: { content: "ok" }, finish_reason: "stop" }] };
const zero = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
function streamed(usageEvents: unknown[], options: Partial<OpenAiCompatOptions> = {}) {
  return new OpenAiCompatProvider({
    id: "evaluation", label: "Evaluation", models: [model],
    baseUrl: "https://evaluation.example.invalid/v1", apiKeyEnv: "", apiKey: () => "test-only-key", ...options,
    fetch: async () => new Response([answer, ...usageEvents.map((usage) => ({ usage, choices: [] }))]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    }),
  });
}

test("an answer without token telemetry remains usable but its usage and price are unknown", async () => {
  for (const events of [[], [null], [{}]]) {
    const result = await streamed(events).runTurn(request);
    assert.deepEqual(result.content, [{ type: "text", text: "ok" }]);
    assert.deepEqual(result.usage, { ...zero, unavailable: true });
    assert.deepEqual(costEstimate(model, result.usage), { cost: 0, status: "unknown", estimate: 0 });
  }
});

test("partial or invalid token reports never become a known zero charge", async () => {
  for (const usage of [
    { prompt_tokens: 12 }, { completion_tokens: 3 }, { total_tokens: 15 },
    { prompt_tokens: 12, completion_tokens: null }, { prompt_tokens: "12", completion_tokens: 3 },
    { prompt_tokens: 12, completion_tokens: -1 }, { prompt_tokens: 1.5, completion_tokens: 3 },
    { prompt_tokens: Number.MAX_SAFE_INTEGER + 1, completion_tokens: 3 },
    { prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: "4" } },
    { prompt_tokens: 12, completion_tokens: 3, prompt_cache_hit_tokens: -1 },
    { prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 13 } },
  ]) {
    const result = await streamed([usage]).runTurn(request);
    assert.equal(result.usage.unavailable, true, JSON.stringify(usage));
    assert.equal(costEstimate(model, result.usage).status, "unknown");
    for (const value of [result.usage.inputTokens, result.usage.outputTokens, result.usage.cachedTokens]) {
      assert.equal(Number.isSafeInteger(value) && value >= 0, true);
    }
  }
  const partial = (await streamed([{ prompt_tokens: 12 }]).runTurn(request)).usage;
  assert.deepEqual(costEstimate(model, partial), { cost: 0, status: "unknown", estimate: 12 * UNKNOWN_ESTIMATE[0] / 1_000_000 });
});

test("complete token telemetry, including reported zeros and both cache formats, keeps the old object shape", async () => {
  for (const [wire, expected] of [
    [{ prompt_tokens: 0, completion_tokens: 0 }, zero],
    [{ prompt_tokens: 12, completion_tokens: 3 }, { inputTokens: 12, outputTokens: 3, cachedTokens: 0 }],
    [{ prompt_tokens: 12, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 4 } }, { inputTokens: 12, outputTokens: 3, cachedTokens: 4 }],
    [{ prompt_tokens: 12, completion_tokens: 3, prompt_cache_hit_tokens: 4 }, { inputTokens: 12, outputTokens: 3, cachedTokens: 4 }],
  ]) {
    const usage = (await streamed([wire]).runTurn(request)).usage;
    assert.deepEqual(usage, expected);
    assert.equal("unavailable" in usage, false);
    assert.equal(costEstimate(model, usage).status, "priced");
  }
  assert.deepEqual(costEstimate(model, { inputTokens: 12, outputTokens: 3, cachedTokens: 4 }), { cost: 32 / 1_000_000, status: "priced", estimate: 0 });
});

test("a complete report resolves earlier partial usage and later cost-only events preserve it", async () => {
  const usage = (await streamed([
    { prompt_tokens: 2 }, { prompt_tokens: 12, completion_tokens: 3 }, { cost: 0.0123 },
  ], { reportsCost: true }).runTurn(request)).usage;
  assert.deepEqual(usage, { inputTokens: 12, outputTokens: 3, cachedTokens: 0, costUsd: 0.0123 });
  const separate = (await streamed([{ prompt_tokens: 12 }, { completion_tokens: 3 }]).runTurn(request)).usage;
  assert.equal(separate.unavailable, true, "two incomplete events are not a complete token report");
});

test("Quick Tunnel JSON responses share the same missing-usage handling", async () => {
  for (const usage of [undefined, { prompt_tokens: 12 }, { prompt_tokens: 12, completion_tokens: 3 }]) {
    const provider = new OpenAiCompatProvider({
      id: "evaluation", label: "Evaluation", models: [model], baseUrl: "https://evaluation.trycloudflare.com/v1",
      apiKeyEnv: "", apiKey: () => "test-only-key",
      fetch: async () => Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage }),
    });
    const result = await provider.runTurn(request);
    assert.equal(result.usage.unavailable, usage?.completion_tokens === 3 ? undefined : true);
  }
});

test("unknown telemetry prevents zero-price shortcuts from claiming a known amount", () => {
  const usage: TurnUsage = { ...zero, unavailable: true, freeTrial: true };
  for (const name of [model, "unknown-model", "demo", "codex:chosen", "claude-code:chosen"]) {
    assert.deepEqual(costEstimate(name, usage), { cost: 0, status: "unknown", estimate: 0 });
  }
});

test("usage recording marks missing telemetry unknown while explicit provider costs still win", async () => {
  const last = () => q.get<{ cost_usd: number; price_status: string }>("SELECT cost_usd, price_status FROM usage WHERE bot_id = ? ORDER BY id DESC LIMIT 1", bot.id)!;
  const unavailable = (await streamed([]).runTurn(request)).usage;
  record(owner.id, bot.id, model, unavailable);
  assert.deepEqual({ ...last() }, { cost_usd: 0, price_status: "unknown" });
  assert.ok(rows.list(bot.id, bot.generation).some((row) => row.body.kind === "notice" && /did not report complete token usage/.test(row.body.text)));
  const reported = (await streamed([{ cost: 0.0123 }], { reportsCost: true }).runTurn(request)).usage;
  assert.equal(reported.unavailable, true);
  record(owner.id, bot.id, model, reported);
  assert.deepEqual({ ...last() }, { cost_usd: 0.0123, price_status: "reported" });
  record(owner.id, bot.id, model, reported, 0);
  assert.deepEqual({ ...last() }, { cost_usd: 0, price_status: "reported" });
});
