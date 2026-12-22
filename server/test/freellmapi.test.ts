import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { UserRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-freellmapi-test-"));
process.env.SESSION_SECRET = "freellmapi-test-secret-freellmapi-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.FREELLMAPI_ENABLED = "1";

const { registerFreeLlmRoutes, freeLlmRef, freeLlmProviderFor, _setFreeLlmFetch } = await import("../src/freellmapi.js");
const { q } = await import("../src/db.js");
const { unseal } = await import("../src/auth.js");
const { users } = await import("../src/store.js");
const { setFreeService } = await import("../src/freeservice.js");
const { operatorPaid } = await import("../src/hosted.js");
const { modelAvailable } = await import("../src/llm/index.js");
await import("../src/apimodels.js");

test("FreeLLMAPI is selectable without a key once agreed to, and personal credentials stay with the authenticated account", async () => {
  const first = users.create("first@example.com", "Premier", "unused", "fr");
  const second = users.create("second@example.com", "Deuxième", "unused", "fr");
  const app = new Hono<{ Variables: { user: UserRecord } }>();
  app.use("*", async (c, next) => {
    c.set("user", c.req.header("x-test-account") === "first" ? first : second);
    await next();
  });
  let upstreamStatus = 401;
  registerFreeLlmRoutes(app, async (url, init) => {
    assert.equal(url, "https://openrouter.ai/api/v1/key");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fake-api-key");
    return new Response(null, { status: upstreamStatus });
  });
  async function request(account: string, method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { "x-test-account": account, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  const free = freeLlmRef("kilo-auto/free"), own = freeLlmRef("openrouter/free");
  // The service without a key may keep and reuse messages: each account agrees to it first (free-service-consent.test.ts).
  assert.equal(modelAvailable(free, first.id), false);
  setFreeService(first.id, { Kilo: true });
  assert.ok(modelAvailable(free, first.id));
  assert.equal(modelAvailable(free, second.id), false);
  assert.equal(modelAvailable(own, second.id), false);
  assert.equal(operatorPaid(first.id, "up-freellmapi"), false);
  assert.equal((await request("first", "PUT", "/freellmapi/elsewhere", { key: "fake-api-key" })).status, 400);
  assert.equal((await request("first", "PUT", "/freellmapi/openrouter", { key: "fake-api-key" })).status, 400);
  assert.equal(q.get("SELECT * FROM freellmapi_keys"), undefined);

  upstreamStatus = 200;
  const saved = await request("first", "PUT", "/freellmapi/openrouter", { key: "fake-api-key" });
  assert.equal(saved.status, 200);
  const data = await saved.text();
  assert.match(data, /"connected":true/);
  assert.doesNotMatch(data, /fake-api-key/);
  const row = q.get<{ key_enc: string }>("SELECT key_enc FROM freellmapi_keys WHERE user_id = ?", first.id)!;
  assert.doesNotMatch(row.key_enc, /fake-api-key/);
  assert.equal(unseal(row.key_enc), "fake-api-key");
  assert.ok(modelAvailable(own, first.id));
  assert.equal(modelAvailable(own, second.id), false);

  await request("second", "DELETE", "/freellmapi/openrouter");
  assert.ok(modelAvailable(own, first.id));
  await request("first", "DELETE", "/freellmapi/openrouter");
  assert.equal(modelAvailable(own, first.id), false);
  assert.ok(modelAvailable(free, first.id));
});

test("free models call each service's own API directly: Kilo without a key, OpenRouter with the account's key", async () => {
  const owner = users.create("direct@example.com", "Direct", "unused", "fr");
  const calls: Array<{ url: string; auth: string | null; model: unknown; redirect: unknown }> = [];
  _setFreeLlmFetch(async (url, init) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.stream, true, "the direct provider requests a streaming completion");
    calls.push({ url, auth: new Headers(init.headers).get("authorization"), model: body.model, redirect: init.redirect });
    const answer = { choices: [{ index: 0, delta: { role: "assistant", content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 1 } };
    return new Response(`data: ${JSON.stringify(answer)}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  });
  try {
    const app = new Hono<{ Variables: { user: UserRecord } }>();
    app.use("*", async (c, next) => { c.set("user", owner); await next(); });
    registerFreeLlmRoutes(app, async () => new Response(null, { status: 200 }));
    await app.request("/freellmapi/openrouter", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "sk-or-own-key" }) });
    setFreeService(owner.id, { Kilo: true });
    const p = freeLlmProviderFor(owner.id)!;
    const ask = (model: string) => p.runTurn({ model, system: "s", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }], tools: [], effort: "medium" } as any);
    const free = await ask("kilo-auto/free");
    const own = await ask("openrouter/free");
    for (const result of [free, own]) {
      assert.deepEqual(result.content, [{ type: "text", text: "ok" }], "the provider must actually parse the streamed answer");
      assert.equal(result.usage.inputTokens, 3);
      assert.equal(result.usage.outputTokens, 1);
    }
    assert.equal(free.usage.costUsd, 0);
    assert.equal(own.usage.costUsd, 0);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://ai-gateway.kilo.ai/api/v1/chat/completions");
    assert.equal(calls[0].auth, null);
    assert.equal(calls[0].model, "kilo-auto/free");
    assert.equal(calls[1].url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(calls[1].auth, "Bearer sk-or-own-key");
    assert.equal(calls[1].model, "openrouter/free");
    assert.ok(calls.every((c) => c.redirect === "error"));
  } finally { _setFreeLlmFetch(null); }
});
