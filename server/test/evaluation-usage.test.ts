import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { OpenAiCompatOptions } from "../src/llm/openai-compat.js";
import { ProviderError, type TurnRequest, type TurnUsage } from "../src/llm/types.js";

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

test("JSON and HTML replies to a streaming request are refused without reading private response data", async () => {
  for (const contentType of ["application/json", "Application/JSON; charset=utf-8", "application/problem+json", "text/html; charset=utf-8", "application/xhtml+xml"]) {
    let cancelled = false, reads = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        reads++;
        controller.enqueue(new TextEncoder().encode(JSON.stringify({ choices: [{ message: { content: "PRIVATE_RESPONSE_BODY" }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3 } })));
        controller.close();
      },
      cancel() { cancelled = true; },
    }, { highWaterMark: 0 });
    const provider = new OpenAiCompatProvider({
      id: "evaluation", label: "Evaluation", models: [model], baseUrl: "https://evaluation.trycloudflare.com/v1",
      apiKeyEnv: "", apiKey: () => "test-only-key",
      fetch: async (_url, init) => {
        assert.equal(JSON.parse(String(init.body)).stream, true);
        return new Response(body, { headers: { "content-type": contentType } });
      },
    });
    await assert.rejects(provider.runTurn(request), (error: unknown) => {
      assert.ok(error instanceof ProviderError);
      assert.equal(error.transient, false);
      assert.match(error.message, /expected a streaming response/);
      assert.doesNotMatch(error.message, /PRIVATE_RESPONSE_BODY/);
      return true;
    });
    assert.equal(cancelled, true, contentType);
    assert.equal(reads, 0, "an incompatible response body is cancelled, not consumed");
  }
});

test("an empty or unrecognized SSE response cannot become a completed answer", async () => {
  for (const body of [
    "", '<html>PRIVATE_RESPONSE_BODY</html>',
    JSON.stringify({ choices: [{ message: { content: "PRIVATE_RESPONSE_BODY" }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 3 } }),
    "data: [DONE]\n\n", 'data: {"choices":[]}\n\n', 'data: {"choices":[{}]}\n\n', 'data: {"choices":["invalid"]}\n\n',
    'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":3}}\n\ndata: [DONE]\n\n',
  ]) {
    const provider = new OpenAiCompatProvider({
      id: "evaluation", label: "Evaluation", models: [model], baseUrl: "https://evaluation.example.invalid/v1",
      apiKeyEnv: "", apiKey: () => "test-only-key",
      fetch: async () => new Response(new TextEncoder().encode(body)),
    });
    await assert.rejects(provider.runTurn(request), (error: unknown) => {
      assert.ok(error instanceof ProviderError);
      assert.match(error.message, /no valid streaming response/);
      assert.doesNotMatch(error.message, /PRIVATE_RESPONSE_BODY/);
      return true;
    });
  }
});

test("valid SSE keeps its answer and telemetry with or without a content type, including a Quick Tunnel hostname", async () => {
  for (const baseUrl of ["https://evaluation.example.invalid/v1", "https://evaluation.trycloudflare.com/v1"]) {
    for (const contentType of [undefined, "text/event-stream; charset=utf-8"]) {
      const body = `data: ${JSON.stringify({ ...answer, usage: { prompt_tokens: 12, completion_tokens: 3 } })}\n\ndata: [DONE]\n\n`;
      const provider = new OpenAiCompatProvider({
        id: "evaluation", label: "Evaluation", models: [model], baseUrl,
        apiKeyEnv: "", apiKey: () => "test-only-key",
        fetch: async (_url, init) => {
          assert.equal(JSON.parse(String(init.body)).stream, true);
          const response = new Response(new TextEncoder().encode(body), { headers: contentType ? { "content-type": contentType } : undefined });
          assert.equal(response.headers.get("content-type"), contentType ?? null);
          return response;
        },
      });
      const result = await provider.runTurn(request);
      assert.deepEqual(result.content, [{ type: "text", text: "ok" }]);
      assert.equal(result.stopReason, "end");
      assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 3, cachedTokens: 0 });
    }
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
