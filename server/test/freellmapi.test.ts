import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { UserRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-freellmapi-test-"));
process.env.SESSION_SECRET = "freellmapi-test-secret-freellmapi-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.FREELLMAPI_HOME = join(process.env.DATA_DIR, "runtime");
mkdirSync(join(process.env.FREELLMAPI_HOME, "server", "dist"), { recursive: true });
writeFileSync(join(process.env.FREELLMAPI_HOME, "node"), "not used");
writeFileSync(join(process.env.FREELLMAPI_HOME, "server", "dist", "index.js"), "not used");

const { registerFreeLlmRoutes, freeLlmRef } = await import("../src/freellmapi.js");
const { q } = await import("../src/db.js");
const { unseal } = await import("../src/auth.js");
const { users } = await import("../src/store.js");
const { operatorPaid } = await import("../src/hosted.js");
const { modelAvailable } = await import("../src/llm/index.js");
await import("../src/apimodels.js");

test("FreeLLMAPI is selectable without a key and personal credentials stay with the authenticated account", async () => {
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
  assert.ok(modelAvailable(free, first.id));
  assert.ok(modelAvailable(free, second.id));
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
