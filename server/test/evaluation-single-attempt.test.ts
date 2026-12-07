import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

const data = mkdtempSync(join(tmpdir(), "sklubot-eval-attempt-"));
process.env.DATA_DIR = data;
process.env.DB_PATH = join(data, "test.db");
process.env.NO_SCHEDULER = "1";
process.env.SESSION_SECRET = "evaluation-single-attempt-test-secret-only";
mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected network call in an offline test"); });
const { AnthropicProvider, buildParams } = await import("../src/llm/anthropic.js");
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { ProviderError } = await import("../src/llm/types.js");
const { withKeyRing, currentKey, providerKeys, _resetKeyRests } = await import("../src/providerkeys.js");
const { users, bots, rowScope } = await import("../src/store.js");
const { seal } = await import("../src/auth.js");
const { db, q } = await import("../src/db.js");
const owner = users.create("evaluation-attempt@example.invalid", "Evaluation", "unused", "en");
const bot = bots.create(owner.id, { name: "Evaluation" });
after(() => { _resetKeyRests(); mock.restoreAll(); db.close(); rmSync(data, { recursive: true, force: true }); });

const usage = { inputTokens: 2, outputTokens: 1, cachedTokens: 0 };
const request = (extra: Partial<TurnRequest> = {}): TurnRequest => ({
  model: "claude-fable-5-2", system: "Test only", tools: [], effort: "low", maxTokens: 40,
  messages: [{ role: "user", content: [{ type: "text", text: "hello" }] }], ...extra,
});
const success = (req: TurnRequest): TurnResult => ({ model: req.model, content: [{ type: "text", text: "ok" }], stopReason: "end", usage });
let ringId = 0;
function ring(script: (key: string | null, req: TurnRequest) => TurnResult) {
  const id = `up-evaluation-attempt-${++ringId}`, mainKeyEnc = seal("test-main-key");
  q.run("INSERT INTO user_providers (id, user_id, name, base_url, key_enc, models, preset, images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id, owner.id, "Evaluation", "https://evaluation.example.invalid/v1", mainKeyEnc, "[]", "", 0, Date.now(), Date.now());
  const backup = providerKeys.add(owner.id, id, "Backup", "test-backup-key");
  const seen: Array<{ key: string | null; singleAttempt: boolean | undefined }> = [];
  const provider: LlmProvider = {
    id, label: "Evaluation", models: ["fixture"], available: () => true,
    async runTurn(req) { const key = currentKey(); seen.push({ key, singleAttempt: req.singleAttempt }); return script(key, req); },
  };
  withKeyRing(provider, { id, userId: owner.id, mainKeyEnc });
  return { id, backup, provider, seen };
}

test("singleAttempt makes only one key attempt for authentication, quota and rate-limit failures", async () => {
  for (const status of [401, 402, 403, 429]) {
    const failure = new ProviderError("Fixture key refused", { status, transient: status === 429 });
    const r = ring((key, req) => { if (key === "test-main-key") throw failure; return success(req); });
    await assert.rejects(r.provider.runTurn(request({ singleAttempt: true })), (error) => error === failure);
    assert.deepEqual(r.seen, [{ key: "test-main-key", singleAttempt: true }]);
  }
});

test("ordinary calls retain key rotation and a single attempt respects the resulting eligible-key order", async () => {
  for (const singleAttempt of [undefined, false]) {
    const r = ring((key, req) => {
      if (key === "test-main-key") throw new ProviderError("Fixture limit", { status: 429, transient: true });
      return success(req);
    });
    const result = await r.provider.runTurn(request({ singleAttempt }));
    assert.deepEqual(r.seen.map((call) => call.key), ["test-main-key", "test-backup-key"]);
    assert.equal(result.usage.key, "Backup");
    r.seen.length = 0;
    await r.provider.runTurn(request({ singleAttempt: true }));
    assert.deepEqual(r.seen, [{ key: "test-backup-key", singleAttempt: true }]);
  }
});

test("singleAttempt preserves the bot's chosen key and its usage attribution", async () => {
  const r = ring((_key, req) => success(req));
  providerKeys.choose(owner.id, bot.id, r.id, r.backup.id);
  const result = await rowScope.run({ botId: bot.id, thread: 0 }, () => r.provider.runTurn(request({ singleAttempt: true })));
  assert.deepEqual(r.seen, [{ key: "test-backup-key", singleAttempt: true }]);
  assert.equal(result.usage.key, "Backup");
});

test("singleAttempt omits Anthropic server-side model fallback without changing model or output limit", () => {
  for (const model of ["claude-fable-5-2", "claude-mythos-5", "claude-opus-5-5", "claude-sonnet-5-5"]) {
    const exact = buildParams(request({ model, singleAttempt: true }));
    assert.equal(exact.model, model); assert.equal(exact.max_tokens, 40);
    assert.equal("fallbacks" in exact, false); assert.equal("betas" in exact, false);
    for (const singleAttempt of [undefined, false]) {
      const ordinary = buildParams(request({ model, singleAttempt }));
      assert.equal(ordinary.fallbacks, "default");
      assert.deepEqual(ordinary.betas, ["server-side-fallback-2026-07-01"]);
    }
  }
});

type Params = ReturnType<typeof buildParams>;
function anthropicFixture(failFirst: boolean) {
  const provider = new AnthropicProvider(), seen: Params[] = [];
  const failure = new Anthropic.BadRequestError(400, { type: "invalid_request_error", message: "Thinking signature mismatch" }, "Thinking signature mismatch", new Headers());
  const client = { beta: { messages: { stream(params: Params) {
    seen.push(params);
    const fail = failFirst && seen.length === 1;
    return {
      async *[Symbol.asyncIterator]() {
        if (fail) throw failure;
        yield { type: "content_block_delta", delta: { type: "text_delta", text: "ok" } };
      },
      async finalMessage() { return { model: params.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 2, output_tokens: 1 } }; },
    };
  } } } };
  // Inject the SDK-shaped fixture before sdk() can construct a real client or read credentials.
  (provider as unknown as { client: unknown }).client = client;
  return { provider, seen };
}
const thinkingRequest = (singleAttempt?: boolean) => request({ singleAttempt, messages: [
  { role: "user", content: [{ type: "text", text: "hello" }] },
  { role: "assistant", content: [
    { type: "opaque", provider: "anthropic", raw: { type: "thinking", thinking: "Fixture thought", signature: "fixture-signature" } },
    { type: "tool_use", id: "fixture", name: "read", input: {} },
  ] },
  { role: "user", content: [{ type: "tool_result", toolUseId: "fixture", content: [{ type: "text", text: "fixture output" }] }] },
] });
const hasThinking = (params: Params) => params.messages.some((message) => Array.isArray(message.content) && message.content.some((block) => block.type === "thinking"));

test("singleAttempt returns a thinking-signature error after exactly one Anthropic stream", async () => {
  const f = anthropicFixture(true);
  await assert.rejects(f.provider.runTurn(thinkingRequest(true)), (error) => error instanceof ProviderError && error.status === 400 && !error.transient);
  assert.equal(f.seen.length, 1); assert.equal(hasThinking(f.seen[0]), true);
});

test("ordinary Anthropic requests retain the one-time thinking-signature repair", async () => {
  for (const singleAttempt of [undefined, false]) {
    const f = anthropicFixture(true);
    const result = await f.provider.runTurn(thinkingRequest(singleAttempt));
    assert.equal(f.seen.length, 2);
    assert.equal(hasThinking(f.seen[0]), true); assert.equal(hasThinking(f.seen[1]), false);
    assert.deepEqual(result.content, [{ type: "text", text: "ok" }]);
  }
});

test("a successful single-attempt Anthropic stream retains model, text and usage", async () => {
  const f = anthropicFixture(false), text: string[] = [];
  const result = await f.provider.runTurn(request({ singleAttempt: true, onText: (delta) => { text.push(delta); } }));
  assert.equal(f.seen.length, 1); assert.equal(result.model, request().model);
  assert.deepEqual(text, ["ok"]); assert.deepEqual(result.usage, usage);
});

function streamed(finish: string | null, tool: boolean) {
  const delta = tool ? { tool_calls: [{ index: 0, id: "fixture", function: { name: "write", arguments: '{"text":"fixture"}' } }] } : { content: "ok" };
  const event = { choices: [{ delta, finish_reason: finish }], usage: { prompt_tokens: 2, completion_tokens: 1 } };
  return new OpenAiCompatProvider({
    id: "evaluation", label: "Evaluation", models: ["fixture"], baseUrl: "https://evaluation.example.invalid/v1",
    apiKeyEnv: "", apiKey: () => "test-only-key",
    fetch: async () => new Response(`data: ${JSON.stringify(event)}\n\ndata: [DONE]\n\n`),
  });
}

test("singleAttempt marks unfinished or unknown-terminal SSE as pause while preserving metering", async () => {
  for (const finish of [null, "error", "unexpected"]) for (const tool of [false, true]) {
    const result = await streamed(finish, tool).runTurn(request({ singleAttempt: true }));
    assert.equal(result.stopReason, "pause", `${finish}: ${tool}`);
    assert.deepEqual(result.usage, usage);
  }
});

test("recognized SSE terminal reasons remain available and ordinary unfinished-stream behavior is preserved", async () => {
  for (const [finish, tool, expected] of [
    ["stop", false, "end"], ["tool_calls", true, "tool_use"], ["function_call", true, "tool_use"],
    ["length", true, "max_tokens"], ["content_filter", true, "refusal"],
  ] as const) assert.equal((await streamed(finish, tool).runTurn(request({ singleAttempt: true }))).stopReason, expected);
  for (const tool of [false, true]) assert.equal((await streamed(null, tool).runTurn(request())).stopReason, tool ? "tool_use" : "end");
});
