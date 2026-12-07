import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Effort } from "../src/llm/types.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-xai-effort-"));
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { xaiEffort, isXaiBaseUrl } = await import("../src/llm/xai.js");

const ok = () => new Response('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');

async function send(baseUrl: string, model: string, effort: Effort, conversationKey?: string) {
  let body: Record<string, unknown> = {}; let headers: Record<string, string> = {};
  const p = new OpenAiCompatProvider({ id: "t", label: "t", baseUrl, apiKeyEnv: "", apiKey: () => "sk-fake-for-tests", models: [model],
    fetch: async (_u, init) => { body = JSON.parse(String(init.body)); headers = init.headers as Record<string, string>; return ok(); } });
  await p.runTurn({ model, system: "S", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }], tools: [], effort, conversationKey });
  return { body, headers };
}

test("xAI effort per model: the levels xAI documents, nothing for Sklubot's default medium", () => {
  assert.equal(xaiEffort("grok-4.7", "medium"), undefined);
  assert.equal(xaiEffort("grok-4.7", "low"), "low");
  assert.equal(xaiEffort("grok-4.7", "high"), "high");
  assert.equal(xaiEffort("grok-4.7", "xhigh"), "xhigh");
  assert.equal(xaiEffort("grok-4.7", "max"), "xhigh");
  assert.equal(xaiEffort("x-ai/grok-4.6", "xhigh"), "xhigh");
  assert.equal(xaiEffort("grok-4.5", "xhigh"), "high");
  assert.equal(xaiEffort("grok-4.3", "high"), "medium");
  assert.equal(xaiEffort("grok-4.3", "low"), undefined);
  assert.equal(xaiEffort("grok-4.20-multi-agent", "xhigh"), undefined, "there it sets the number of agents");
  assert.equal(xaiEffort("grok-2-image", "high"), undefined);
  assert.equal(isXaiBaseUrl("https://api.x.ai/v1"), true);
  assert.equal(isXaiBaseUrl("https://us.api.x.ai/v1/"), true);
  assert.equal(isXaiBaseUrl("https://api.x.ai.example/v1"), false);
});

test("a call to xAI carries reasoning_effort and the x-grok-conv-id header", async () => {
  const { body, headers } = await send("https://api.x.ai/v1", "grok-4.7", "xhigh", "bot_abc-0");
  assert.equal(body.reasoning_effort, "xhigh");
  assert.equal(headers["x-grok-conv-id"], "bot_abc-0");
  const plain = await send("https://api.x.ai/v1", "grok-4.7", "medium", "bot_abc-3");
  assert.equal("reasoning_effort" in plain.body, false, "default effort: xAI's own default, as before");
  assert.equal(plain.headers["x-grok-conv-id"], "bot_abc-3");
});

test("another OpenAI-compatible service gets neither", async () => {
  const { body, headers } = await send("https://openrouter.example/api/v1", "grok-4.7", "xhigh", "bot_abc-0");
  assert.equal("reasoning_effort" in body, false);
  assert.equal(headers["x-grok-conv-id"], undefined);
});
