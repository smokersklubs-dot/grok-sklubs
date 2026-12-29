import assert from "node:assert/strict";
import { test } from "node:test";
import { OpenAiCompatProvider, type OpenAiCompatOptions } from "../src/llm/openai-compat.js";
import type { TurnRequest } from "../src/llm/types.js";

const request = (extra: Partial<TurnRequest> = {}): TurnRequest => ({
  model: "test-model", system: "Test only", tools: [], effort: "low",
  messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }], ...extra,
});

function capturing(options: Partial<OpenAiCompatOptions> = {}) {
  const sent: Record<string, unknown>[] = [];
  const provider = new OpenAiCompatProvider({
    id: "compatible", label: "Compatible", models: ["test-model"],
    baseUrl: "https://compatible.example/v1", apiKeyEnv: "", apiKey: () => "test-only-key", ...options,
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      sent.push(body);
      if (body.stream === false) return Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
      return new Response('data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  return { provider, sent };
}

test("generic, xAI and local transports send the requested max_tokens cap", async () => {
  for (const [id, baseUrl] of [
    ["compatible", "https://compatible.example/v1"],
    ["xai", "https://api.x.ai/v1"],
    ["local", "http://localhost:11434/v1"],
    ["kaggle", "https://sample.trycloudflare.com/v1"],
    ["openai", "https://custom-openai-compatible.example/v1"],
  ]) {
    const { provider, sent } = capturing({ id, baseUrl });
    await provider.runTurn(request({ maxTokens: 128 }));
    assert.equal(sent[0].max_tokens, 128, baseUrl);
    assert.equal("max_completion_tokens" in sent[0], false, baseUrl);
  }
});

test("native OpenAI sends max_completion_tokens regardless of provider label", async () => {
  const { provider, sent } = capturing({ id: "user-provider", baseUrl: "https://api.openai.com/v1" });
  await provider.runTurn(request({ maxTokens: 256 }));
  assert.equal(sent[0].max_completion_tokens, 256);
  assert.equal("max_tokens" in sent[0], false);
});

test("token field selection tolerates an empty base URL without changing transport validation", async () => {
  const { provider, sent } = capturing({ baseUrl: "" });
  await provider.runTurn(request({ maxTokens: 32 }));
  assert.equal(sent[0].max_tokens, 32);
});

test("an explicit token field supports compatible endpoints using the newer parameter", async () => {
  const { provider, sent } = capturing({ maxTokensField: "max_completion_tokens" });
  await provider.runTurn(request({ maxTokens: 512 }));
  assert.equal(sent[0].max_completion_tokens, 512);
  assert.equal("max_tokens" in sent[0], false);
});

test("request cap wins over extraBody and removes the conflicting alias", async () => {
  for (const maxTokensField of ["max_tokens", "max_completion_tokens"] as const) {
    const { provider, sent } = capturing({ maxTokensField, extraBody: () => ({ max_tokens: 9000, max_completion_tokens: 10000, temperature: 0.1 }) });
    await provider.runTurn(request({ maxTokens: 64 }));
    assert.equal(sent[0][maxTokensField], 64);
    assert.equal(Object.keys(sent[0]).filter((k) => k === "max_tokens" || k === "max_completion_tokens").length, 1);
    assert.equal(sent[0].temperature, 0.1);
  }
});

test("invalid output limits fail before any request is sent", async () => {
  const { provider, sent } = capturing();
  for (const maxTokens of [0, -1, 0.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, null, "100"]) {
    await assert.rejects(provider.runTurn(request({ maxTokens: maxTokens as number })), /maxTokens must be a positive safe integer/);
  }
  assert.equal(sent.length, 0);
});

test("requests without maxTokens take the thinking level's limit, and extras cannot lift it", async () => {
  // llm/outputlimits.ts: « Léger » (effort low, the request() default) is 8 192 on every provider.
  const bare = capturing();
  await bare.provider.runTurn(request());
  assert.equal(bare.sent[0].max_tokens, 8192);
  assert.equal("max_completion_tokens" in bare.sent[0], false);
  const custom = capturing({ extraBody: () => ({ max_tokens: 999_999 }) });
  await custom.provider.runTurn(request());
  assert.equal(custom.sent[0].max_tokens, 8192);
  const medium = capturing();
  await medium.provider.runTurn(request({ effort: "medium" }));
  assert.equal(medium.sent[0].max_tokens, 16384);
});

test("truncated or filtered tool calls retain the provider stop reason", async () => {
  for (const [finish, expected] of [["length", "max_tokens"], ["content_filter", "refusal"]] as const) {
    for (const baseUrl of ["https://compatible.example/v1", "https://sample.trycloudflare.com/v1"]) {
      const call = { index: 0, id: "call_1", type: "function", function: { name: "write", arguments: '{"text":"unfinished' } };
      const provider = new OpenAiCompatProvider({
        id: "test", label: "Test", models: ["test-model"], baseUrl, apiKeyEnv: "", apiKey: () => "test-only-key",
        fetch: async (_url, init) => JSON.parse(String(init.body)).stream === false
          ? Response.json({ choices: [{ message: { content: "", tool_calls: [call] }, finish_reason: finish }] })
          : new Response(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call] }, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`),
      });
      const result = await provider.runTurn(request({ maxTokens: 32 }));
      assert.equal(result.stopReason, expected, `${baseUrl}: ${finish}`);
      if (expected === "refusal") assert.match(result.detail!, /declined/);
    }
  }
});
