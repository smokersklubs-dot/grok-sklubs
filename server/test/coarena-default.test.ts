import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { UserRecord } from "../src/store.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-coarena-default-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
for (const key of ["HOSTED_MODE", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS"]) delete process.env[key];

const { api } = await import("../src/routes.js");
const { apiProviders } = await import("../src/apimodels.js");
const { registerCoarenaRoutes } = await import("../src/coarena.js");
const { bots, users } = await import("../src/store.js");
const { botTools } = await import("../src/agent/tools-team.js");

const existingSlot = (id: string, baseUrl: string, model: string) => apiProviders.create(id, {
  name: "Mon service", preset: "monservice", baseUrl, key: "existing-key", images: false,
  models: [{ id: model, contextWindow: null, input: null, output: null, cached: null }],
});

function client() {
  let cookie = "";
  return async (method: string, url: string, body?: unknown) => {
    const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    return { status: res.status, data: await res.json() as any };
  };
}

test("new bots choose their owner's Ergo connection without changing existing or explicitly chosen models", async () => {
  const me = client();
  const other = client();
  const signup = (email: string) => ({ email, password: "password-123", locale: "fr" });
  const owner = await me("POST", "/auth/signup", signup("owner@example.com"));
  const member = await other("POST", "/auth/signup", signup("member@example.com"));
  assert.equal(owner.status, 200);
  assert.equal(member.status, 200);
  const id = owner.data.user.id;
  const main = bots.primary(id)!;
  bots.patch(main.id, { model: "claude-code:sonnet" });
  assert.equal((await me("POST", "/bots", { name: "Before" })).data.bot.model, "claude-code:sonnet");

  // The account already using « Mon service » can keep using its existing reference.
  existingSlot(id, "https://coarena.ai/api/v1", "ergo-1-0");
  assert.equal((await me("GET", "/models")).data.newBotDefaultRef, "monservice:ergo-1-0");
  assert.equal((await me("POST", "/bots", { name: "Automatic" })).data.bot.model, "monservice:ergo-1-0");
  const creator = bots.byId(main.id)!;
  const create = botTools.find((tool) => tool.spec.name === "bot_create")!;
  const form = { name: "From Jiren", role: "Assistant", instructions: "Help with fictional tasks." };
  assert.equal(create.gate!(form, { botId: creator.id, tainted: false })!.vars.model, "monservice:ergo-1-0");
  const toolResult = await create.run(form, { bot: creator, user: users.byId(id)!, depth: 0, signal: new AbortController().signal });
  assert.ok(!toolResult.isError, String(toolResult.content));
  assert.equal(bots.byName(id, form.name)!.model, "monservice:ergo-1-0");
  assert.equal((await me("POST", "/bots", { name: "Explicit", model: "" })).data.bot.model, "");
  assert.equal(bots.byId(main.id)!.model, "claude-code:sonnet");
  assert.equal((await other("GET", "/models")).data.newBotDefaultRef, null);
  assert.notEqual((await other("POST", "/bots", { name: "Isolated" })).data.bot.model, "monservice:ergo-1-0");

  // Connect a separate own key without overwriting an unrelated existing « Mon service ».
  const memberId = member.data.user.id;
  existingSlot(memberId, "https://example.com/v1", "other-model");
  const fixture = new Hono<{ Variables: { user: UserRecord } }>();
  fixture.use("*", async (c, next) => { c.set("user", users.byId(memberId)!); await next(); });
  let status = 401;
  let upstreamKey: string | null = null;
  const reset = Date.UTC(2026, 11, 7);
  let plan = "free";
  registerCoarenaRoutes(fixture, async (url, init) => {
    assert.equal(url, "https://coarena.ai/api/v1/limits");
    upstreamKey = new Headers(init?.headers).get("authorization");
    assert.match(upstreamKey!, /^Bearer coa_fake_/);
    return Response.json({ data: { plan, usd_per_day: 1, today: { left_usd: 0.603093, resets_at: reset }, requests_per_minute_key: 10, private: "excluded" } }, { status });
  });
  const connect = (key: string) => fixture.request("/coarena", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
  assert.equal((await connect("coa_fake_rejected123")).status, 400);
  assert.equal(apiProviders.list(memberId).length, 1);
  assert.deepEqual(await (await fixture.request("/coarena/quota")).json(), { quota: null });
  assert.equal(upstreamKey, "Bearer coa_fake_rejected123");
  status = 200;
  const saved = await connect("coa_fake_accept12345");
  const connected = await saved.json() as { ref: string };
  assert.equal(saved.status, 200);
  assert.match(connected.ref, /^up-[a-z0-9]+:ergo-1-0$/);
  assert.doesNotMatch(JSON.stringify(connected), /coa_fake_/);
  assert.equal(apiProviders.list(memberId).find((p) => p.preset === "monservice")?.baseUrl, "https://example.com/v1");
  assert.equal((await other("POST", "/bots", { name: "Personal Ergo" })).data.bot.model, connected.ref);
  assert.equal((await other("POST", "/bots", { name: "Other model", model: "monservice:other-model" })).data.bot.model, "monservice:other-model");
  assert.equal((await connect("coa_fake_replace1234")).status, 200);
  assert.equal(apiProviders.list(memberId).length, 2);
  assert.equal((await me("GET", "/models")).data.newBotDefaultRef, "monservice:ergo-1-0");
  const quota = await fixture.request("/coarena/quota");
  assert.equal(quota.headers.get("cache-control"), "no-store");
  assert.deepEqual(await quota.json(), { quota: { requestsPerMinute: 10, free: { dailyUsd: 1, leftUsd: 0.603093, resetsAt: reset } } });
  assert.equal(upstreamKey, "Bearer coa_fake_replace1234");
  plan = "credits";
  assert.deepEqual(await (await fixture.request("/coarena/quota")).json(), { quota: { requestsPerMinute: 10, free: null } });
  status = 503;
  assert.deepEqual(await (await fixture.request("/coarena/quota")).json(), { quota: null });
});
