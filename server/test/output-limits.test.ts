import assert from "node:assert/strict";
import { test } from "node:test";
import { buildParams } from "../src/llm/anthropic.js";
import { OpenAiCompatProvider, type OpenAiCompatOptions } from "../src/llm/openai-compat.js";
import { isOutputLimitTooLarge, outputTokensFor, replyTokensFor } from "../src/llm/outputlimits.js";
import type { Effort, TurnRequest } from "../src/llm/types.js";

const request = (extra: Partial<TurnRequest> = {}): TurnRequest => ({
  model: "test-model", system: "Test only", tools: [], effort: "medium",
  messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }], ...extra,
});

test("the length of one answer follows the thinking level, the same table for every provider", () => {
  const table: Record<Effort, number> = { low: 8192, medium: 16384, high: 32768, xhigh: 49152, max: 64000 };
  for (const [effort, tokens] of Object.entries(table)) {
    assert.equal(replyTokensFor(effort as Effort, {}), tokens, effort);
    assert.equal(outputTokensFor({ effort: effort as Effort }, undefined, {}), tokens, effort);
  }
  // An explicit request (a side call) is kept; a provider ceiling holds it down, never up.
  assert.equal(outputTokensFor({ effort: "low", maxTokens: 400 }, undefined, {}), 400);
  assert.equal(outputTokensFor({ effort: "xhigh" }, 8192, {}), 8192);
  assert.equal(outputTokensFor({ effort: "low", maxTokens: 400 }, 8192, {}), 400);
});

test("MODEL_MAX_REPLY_TOKENS is a ceiling for every level, never a raise, and junk is ignored", () => {
  assert.equal(replyTokensFor("xhigh", { MODEL_MAX_REPLY_TOKENS: "8192" }), 8192);
  assert.equal(replyTokensFor("low", { MODEL_MAX_REPLY_TOKENS: "8192" }), 8192);
  assert.equal(replyTokensFor("low", { MODEL_MAX_REPLY_TOKENS: "999999" }), 8192);
  for (const junk of ["", "abc", "0", "-5", "12.5"]) assert.equal(replyTokensFor("medium", { MODEL_MAX_REPLY_TOKENS: junk }), 16384, junk);
});

test("Anthropic takes the same limit instead of the old flat 64 000", () => {
  assert.equal(buildParams(request({ effort: "low" })).max_tokens, 8192);
  assert.equal(buildParams(request({ effort: "medium" })).max_tokens, 16384);
  assert.equal(buildParams(request({ effort: "xhigh" })).max_tokens, 49152);
  assert.equal(buildParams(request({ maxTokens: 400 })).max_tokens, 400, "a side call keeps its own small limit");
});

function capturing(options: Partial<OpenAiCompatOptions> = {}, failFirst = 0) {
  const sent: Record<string, unknown>[] = [];
  let failures = failFirst;
  const provider = new OpenAiCompatProvider({
    id: "compatible", label: "Compatible", models: ["test-model"],
    baseUrl: "https://compatible.example/v1", apiKeyEnv: "", apiKey: () => "test-only-key", ...options,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      if (failures-- > 0) return new Response(JSON.stringify({ error: { message: "max_tokens is too large: this model supports at most 8192" } }), { status: 400 });
      return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  return { provider, sent };
}

test("a provider ceiling holds every request down (the free relay's 8 192)", async () => {
  const { provider, sent } = capturing({ maxOutputTokens: 8192 });
  await provider.runTurn(request({ effort: "xhigh" }));
  assert.equal(sent[0].max_tokens, 8192);
  const explicit = capturing({ maxOutputTokens: 8192 });
  await explicit.provider.runTurn(request({ maxTokens: 32768 }));
  assert.equal(explicit.sent[0].max_tokens, 8192, "asking for more does not lift the ceiling");
});

test("a model whose own maximum is smaller gets the same call again with half the limit", async () => {
  const { provider, sent } = capturing({}, 1);
  const res = await provider.runTurn(request({ effort: "high" }));
  assert.equal(res.stopReason, "end");
  assert.deepEqual(sent.map((b) => b.max_tokens), [32768, 16384]);
});

test("the halving stops at the floor and never hides another 400", async () => {
  const always = capturing({}, 99);
  await assert.rejects(always.provider.runTurn(request({ effort: "low" })), /too large/);
  assert.deepEqual(always.sent.map((b) => b.max_tokens), [8192, 4096, 2048, 1024]);
  const other = new OpenAiCompatProvider({
    id: "compatible", label: "Compatible", models: ["test-model"], baseUrl: "https://compatible.example/v1",
    apiKeyEnv: "", apiKey: () => "test-only-key",
    fetch: async () => new Response(JSON.stringify({ error: { message: "unknown model" } }), { status: 400 }),
  });
  await assert.rejects(other.runTurn(request()), /unknown model/);
  assert.equal(isOutputLimitTooLarge(400, "max_completion_tokens exceeds the maximum"), true);
  assert.equal(isOutputLimitTooLarge(429, "max_tokens is too large"), false);
  assert.equal(isOutputLimitTooLarge(400, "prompt is too long"), false);
});

test("a single-attempt call sees the refusal as it is, with no second try", async () => {
  const { provider, sent } = capturing({}, 1);
  await assert.rejects(provider.runTurn(request({ singleAttempt: true })), /too large/);
  assert.equal(sent.length, 1);
});

test("OpenAI reasoning models receive the thinking level; plain and unknown endpoints do not", async () => {
  const gpt = capturing({ baseUrl: "https://api.openai.com/v1" });
  await gpt.provider.runTurn(request({ model: "gpt-5", effort: "low" }));
  assert.equal(gpt.sent[0].reasoning_effort, "low");
  assert.equal(gpt.sent[0].max_completion_tokens, 8192);
  const deep = capturing({ baseUrl: "https://api.openai.com/v1" });
  await deep.provider.runTurn(request({ model: "gpt-5", effort: "xhigh" }));
  assert.equal(deep.sent[0].reasoning_effort, "high", "xhigh rides at OpenAI's deepest documented level");
  const plain = capturing({ baseUrl: "https://api.openai.com/v1" });
  await plain.provider.runTurn(request({ model: "gpt-4o", effort: "low" }));
  assert.equal("reasoning_effort" in plain.sent[0], false);
  const unknown = capturing();
  await unknown.provider.runTurn(request({ model: "gpt-5", effort: "low" }));
  assert.equal("reasoning_effort" in unknown.sent[0], false, "an unknown compatible endpoint may refuse the field");
});
