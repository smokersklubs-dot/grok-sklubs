import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-xai-billing-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "1";
process.env.XAI_API_MODE = "responses";
for (const name of ["X_BEARER_TOKEN", "XAI_API_KEY", "XAI_BASE_URL", "VIDEO_XAI_API_KEY", "VIDEO_BASE_URL", "IMAGE_API_KEY", "IMAGE_BASE_URL", "IMAGE_MODEL", "OPENAI_API_KEY", "GEMINI_API_KEY", "VIDEO_PROVIDER"]) delete process.env[name];

const { xSearch, setPersonalX } = await import("../src/xsearch.js");
const { users, bots } = await import("../src/store.js");
const { plans, subscriptions, operatorBlock } = await import("../src/hosted.js");
const { q } = await import("../src/db.js");
const { generateImage, imageService } = await import("../src/images.js");
const { generateVideo, videoService } = await import("../src/video.js");
const { mediaKeys, ownVideoServices } = await import("../src/mediakeys.js");

const owner = users.create("operator-xbill@example.test", "Operator", "hash");
const user = users.create("customer-xbill@example.test", "Customer", "hash");
const bot = bots.create(user.id, { name: "Search billing" });
const ownerBot = bots.create(owner.id, { name: "Operator search" });
const signal = () => AbortSignal.timeout(2000);
const count = (userId: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage WHERE user_id = ?", userId)!.n;
const output = [{ type: "message", content: [{ type: "output_text", text: "A result", annotations: [{ type: "url_citation", url: "https://x.com/example/status/123" }] }] }];

test("server X and xAI searches stop before transport when the account cannot spend operator credit", async () => {
  let calls = 0;
  const noTransport = async () => { calls++; throw new Error("transport must not run"); };
  subscriptions.ensure(user.id);
  process.env.XAI_API_KEY = "fixture-server-xai";
  assert.equal(operatorBlock(user.id), "budget");
  await assert.rejects(xSearch({ query: "news" }, signal(), user.id, bot.id, noTransport), /budget.*used up/);
  process.env.X_BEARER_TOKEN = "fixture-server-x";
  await assert.rejects(xSearch({ query: "news" }, signal(), user.id, bot.id, noTransport), /budget.*used up/);
  await assert.rejects(xSearch({ query: "news" }, signal(), undefined, undefined, noTransport), /requires an account/);
  const byok = plans.save({ id: "xai-own-only", kind: "byok", nameFr: "Clés personnelles", nameEn: "Own keys" }, owner.id);
  subscriptions.update(user.id, { planId: byok.id });
  await assert.rejects(xSearch({ query: "news" }, signal(), user.id, bot.id, noTransport), /own API keys only/);
  subscriptions.update(user.id, { planId: "free" });
  assert.equal(calls, 0);
  assert.equal(count(user.id), 0);
});

test("a personal X token still works at zero service budget and never falls back to a server credential", async () => {
  setPersonalX(user.id, "fixture-personal-x-token");
  let calls = 0;
  const personalTransport = async (_input: string | URL | Request, init: RequestInit = {}) => {
    calls++;
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-personal-x-token");
    return Response.json({ data: [{ id: "123", text: "The post", author_id: "a" }], includes: { users: [{ id: "a", username: "example" }] } });
  };
  const result = await xSearch({ query: "news" }, signal(), user.id, bot.id, personalTransport);
  assert.equal(result.provider, "x");
  assert.equal(result.posts[0].text, "The post");
  assert.equal(count(user.id), 0, "no fabricated operator bill for a personal X token");
  subscriptions.update(user.id, { status: "suspended" });
  await assert.rejects(xSearch({ query: "news" }, signal(), user.id, bot.id, personalTransport), /suspended/);
  assert.equal(calls, 1);
  subscriptions.update(user.id, { status: "active" });
  setPersonalX(user.id, null);
});

test("auxiliary xAI search records provider cost once, includes cache, and the next request sees the spent budget", async () => {
  delete process.env.X_BEARER_TOKEN;
  plans.save({ aiBudgetEur: 1 }, owner.id, "free");
  let calls = 0;
  const transport = async (input: string | URL | Request, init: RequestInit = {}) => {
    calls++;
    assert.equal(String(input), "https://api.x.ai/v1/responses");
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-server-xai");
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.tools, [{ type: "x_search", from_date: "2026-11-01", allowed_x_handles: ["example"] }]);
    assert.equal(body.store, false);
    assert.equal(body.max_output_tokens, 2048);
    return Response.json({ status: "completed", model: "grok-4.7", output,
      usage: { input_tokens: 120, output_tokens: 40, input_tokens_details: { cached_tokens: 80 }, cost_in_usd_ticks: "20000000000" } });
  };
  const result = await xSearch({ query: "news", fromDate: "2026-11-01", handles: ["example"] }, signal(), user.id, bot.id, transport);
  assert.deepEqual(result.citations, ["https://x.com/example/status/123"]);
  const line = q.get("SELECT bot_id, payer, input_tokens, output_tokens, cached_tokens, cost_usd, price_status FROM usage WHERE user_id = ?", user.id)!;
  assert.deepEqual({ ...line }, { bot_id: bot.id, payer: "operator", input_tokens: 120, output_tokens: 40, cached_tokens: 80, cost_usd: 2, price_status: "reported" });
  assert.equal(count(user.id), 1, "one provider request produces one usage record, including its tool costs");
  await assert.rejects(xSearch({ query: "more" }, signal(), user.id, bot.id, transport), /budget.*used up/);
  assert.equal(calls, 1);
});

test("auxiliary xAI search does not invent missing metrics and retains supplied usage on an incomplete reply", async () => {
  await xSearch({ query: "news" }, signal(), owner.id, ownerBot.id, async () => Response.json({ status: "completed", output }));
  assert.equal(count(owner.id), 0);
  await assert.rejects(xSearch({ query: "news" }, signal(), owner.id, ownerBot.id, async () => Response.json({
    status: "incomplete", output, usage: { input_tokens: 2, output_tokens: 3, cost_in_usd_ticks: 10_000_000 },
  })), /did not complete/);
  assert.equal(count(owner.id), 1);
  assert.equal(q.get<{ cost_usd: number }>("SELECT cost_usd FROM usage WHERE user_id = ?", owner.id)!.cost_usd, 0.001);
});

test("regional chat does not silently reroute media: US media fails before network and explicit media bases work", async (t) => {
  process.env.XAI_BASE_URL = "https://us.api.x.ai/v1";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    calls++;
    assert.equal(String(input), "https://api.x.ai/v1/images/generations");
    return Response.json({ data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1cAAAAASUVORK5CYII=" }] });
  });
  await assert.rejects(generateImage("Test"), /IMAGE_BASE_URL.*global media processing/);
  await assert.rejects(generateVideo({ prompt: "Test" }), /VIDEO_BASE_URL.*global media processing/);
  assert.equal(calls, 0);
  process.env.IMAGE_BASE_URL = "https://api.x.ai/v1";
  process.env.VIDEO_BASE_URL = "https://api.x.ai/v1";
  await generateImage("Test");
  assert.equal(calls, 1);
  assert.equal(videoService()?.baseUrl, "https://api.x.ai/v1");
  mediaKeys.set(user.id, "xai", { key: "fixture-own-video" });
  assert.equal(ownVideoServices(user.id)[0].baseUrl, "https://api.x.ai/v1");
  assert.equal(ownVideoServices(user.id)[0].ownKey, true);
  assert.equal(process.env.XAI_BASE_URL, "https://us.api.x.ai/v1", "chat residency remains configured");
});

test("explicit custom media gateways and inherited non-US gateways keep their configured address", () => {
  process.env.IMAGE_BASE_URL = "https://image-gateway.example/v1/";
  process.env.VIDEO_BASE_URL = "https://video-gateway.example/v1/";
  assert.equal(imageService()?.baseUrl, "https://image-gateway.example/v1");
  assert.equal(videoService()?.baseUrl, "https://video-gateway.example/v1");
  assert.equal(ownVideoServices(user.id)[0].baseUrl, "https://video-gateway.example/v1");
  delete process.env.IMAGE_BASE_URL;
  delete process.env.VIDEO_BASE_URL;
  process.env.XAI_BASE_URL = "https://legacy-gateway.example/xai/v1/";
  assert.equal(imageService()?.baseUrl, "https://legacy-gateway.example/xai/v1");
  assert.equal(videoService()?.baseUrl, "https://legacy-gateway.example/xai/v1");
});
