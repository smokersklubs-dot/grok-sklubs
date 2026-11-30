import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// A provider's content filter refusing a request (HTTP 403 "content filter", Azure-style code "content_filter") is
// "refused by the provider's filter", never "the key was refused"; the provider's request id is kept for support.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-pfilter-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { ProviderError } = await import("../src/llm/types.js");
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const f = await import("../src/agent/failures.js");

test("a 403 from the content filter is content_filtered, a plain 403 stays a key problem", () => {
  const cls = (msg: string, status: number) => f.classifyFailure({ err: new ProviderError(msg, { status, transient: false }) }).cls;
  assert.equal(cls('xAI API error 403: {"error":"Content violates usage guidelines. Failed check: SAFETY_CHECK_TYPE_CSAM"}', 403), "content_filtered");
  assert.equal(cls('OpenAI API error 400: {"error":{"code":"content_filter","message":"The response was filtered due to the prompt triggering content management policy."}}', 400), "content_filtered");
  assert.equal(cls("OpenAI API error 403: blocked by the moderation system", 403), "content_filtered");
  assert.equal(cls('OpenAI API error 403: {"error":{"message":"Invalid API key provided"}}', 403), "auth_expired");
  assert.equal(cls("Anthropic rejected the credentials. Check ANTHROPIC_API_KEY.", 401), "auth_expired");
  assert.equal(f.classifyFailure({ err: new ProviderError("x", { status: 403, transient: false, code: "content_filter" }) }).cls, "content_filtered");
});

test("content_filtered offers a way out (another model, a new try), never « reconnect »", () => {
  const r = f.remediesFor("content_filtered");
  assert.ok(r.includes("switch_model"));
  assert.ok(!r.includes("reconnect") && !r.includes("connect_account"));
  const d = f.decideFailure({ cls: "content_filtered", retries: 0, uncertain: false, fallback: null, teammate: null, breakerOpen: false, engine: null });
  assert.equal(d.auto, null, "a filter refusal is never retried on its own");
  assert.equal(d.card, true);
  assert.equal(f.CLASS_TITLES.content_filtered, "Refused by the provider's filter");
});

test("the provider's request id is kept in the error (x-request-id header) and its status code", async () => {
  const fake = async () => new Response('{"error":"Content violates usage guidelines"}', { status: 403, headers: { "x-request-id": "req_fake_123" } });
  const p = new OpenAiCompatProvider({ id: "xai", label: "xAI", baseUrl: "https://api.x.ai/v1", apiKeyEnv: "NONE", apiKey: () => "sk-fake-for-tests", models: ["m"], fetch: fake });
  let err: unknown = null;
  try { await p.runTurn({ model: "m", system: "", messages: [{ role: "user", content: "hi" }], tools: [] } as any); } catch (e) { err = e; }
  assert.ok(err instanceof ProviderError, String(err));
  assert.equal((err as InstanceType<typeof ProviderError>).requestId, "req_fake_123");
  assert.equal((err as InstanceType<typeof ProviderError>).code, "content_filter");
  assert.match((err as Error).message, /request id: req_fake_123/);
  assert.equal(f.requestIdOf((err as Error).message), "req_fake_123");
  assert.equal(f.classifyFailure({ err }).cls, "content_filtered");
});
