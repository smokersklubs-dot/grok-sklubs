import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import type { LlmProvider, TurnRequest } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-model-relay-"));
process.env.SESSION_SECRET = "free-relay-test-secret-free-relay-test-secret";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.NO_SCHEDULER = "1";
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { apiProviders } = await import("../src/apimodels.js");
const { modelChain } = await import("../src/agent/reliability.js");
const { isBusy } = await import("../src/agent/loop.js");
const { registerProvider, setFreeRoute, setUserProviderSource, ProviderError } = await import("../src/llm/index.js");
const { isCoarenaQuotaError } = await import("../src/llm/coarena-ergo.js");
const { cloudflareFreeQuotaError } = await import("../src/llm/cloudflare-workers-ai.js");
const { CLOUDFLARE_FREE_MODEL, CLOUDFLARE_FREE_PRESET } = await import("../src/cloudflare-config.js");
const { FreeQuotaError } = await import("../src/freemodels.js");
const { freeRouteCooldown, freeRouteCooling, freeUnavailableDelay } = await import("../src/free-model-relay.js");
const { NVIDIA_BUILD_URL, NVIDIA_FREE_MODELS, NVIDIA_FREE_PRESET } = await import("../src/nvidia-build-config.js");
const { costEstimate } = await import("../src/usage.js");
const { bots, history, rows: chatRows } = await import("../src/store.js");
const { estimateTokens, turnContextTokens } = await import("../src/agent/context.js");

test("only service failures put a free model temporarily aside", () => {
  assert.equal(freeUnavailableDelay(new ProviderError("overload", { status: 503, transient: true, retryAfterMs: 2000 })), 2000);
  assert.equal(freeUnavailableDelay(new ProviderError("timeout", { status: 408, transient: true })), 30_000);
  assert.equal(freeUnavailableDelay(new ProviderError("long prompt", { status: 400, transient: false, code: "context_length" })), null);
});

test("the NVIDIA trial has no token charge and the public rate does not price other connections", () => {
  const model = "minimaxai/minimax-m3.1-flash";
  const usage = { inputTokens: 10, outputTokens: 10, cachedTokens: 0 };
  assert.deepEqual(costEstimate(model, { ...usage, freeTrial: true }), { cost: 0, status: "priced", estimate: 0 });
  assert.equal(costEstimate(model, usage).status, "unknown");
});

test("Coarena distinguishes a spent Ergo quota from a short traffic limit", () => {
  const base = "https://coarena.ai/api/v1";
  assert.ok(isCoarenaQuotaError(base, "ergo-1-0", 429, '{"error":{"code":"insufficient_quota"}}'));
  assert.ok(isCoarenaQuotaError(base, "amazon/ergo-1-0", 429, "Today's free usage is used up"));
  assert.equal(isCoarenaQuotaError(base, "ergo-1-0", 429, "too many requests"), false);
  assert.equal(isCoarenaQuotaError("https://example.com/v1", "ergo-1-0", 429, "insufficient_quota"), false);
});

test("Cloudflare's daily limit waits for midnight UTC, while temporary capacity errors keep their short retry", () => {
  const now = Date.parse("2026-12-05T23:59:30Z");
  assert.equal(cloudflareFreeQuotaError(429, '{"errors":[{"code":3036}]}', now)?.code, "out_of_credit");
  assert.equal(cloudflareFreeQuotaError(429, '{"error":{"code":"3036"}}', now)?.retryAfterMs, 30_000);
  assert.equal(cloudflareFreeQuotaError(429, '{"errors":[{"code":3040}]}', now), null);
});

test("a connected Ergo, FreeLLMAPI, OpenRouter and Workers Free relay in order and execute tools, and Ergo is never a backup", async () => {
  let cookie = "";
  async function call(method: string, url: string, body?: unknown) {
    const res = await api.request(url, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set?.startsWith("sklubot_session=")) cookie = set.split(";")[0];
    const value = await res.json() as any;
    assert.ok(res.ok, JSON.stringify(value));
    return value;
  }
  const { user } = await call("POST", "/auth/signup", { email: "relay@example.com", password: "relay-password-1", locale: "fr" });
  assert.equal((await call("GET", "/reliability")).freeRelay, true);
  const { publicRates } = await call("GET", "/model-prices");
  assert.deepEqual(publicRates.models.filter((rate: { model: string }) => rate.model === "minimaxai/minimax-m3.1-flash")
    .map(({ provider, input, output, cached }: { provider: string; input: number; output: number; cached: number }) => [provider, input, output, cached]),
    [["NVIDIA Build", 0, 0, 0], ["MiniMax", 0.15, 0.6, 0.015]]);
  const connection = apiProviders.create(user.id, { name: "Coarena", baseUrl: "https://coarena.ai/api/v1", key: "fake", preset: "coarena", images: false,
    models: [{ id: "ergo-1-0", contextWindow: null, input: null, output: null, cached: null }] });
  const ergoRef = `${connection.id}:ergo-1-0`, kiloRef = "up-freellmapi:kilo-auto/free", routerRef = "orfree:openrouter/free";
  const cloudflare = apiProviders.create(user.id, {
    name: "Cloudflare Workers AI", baseUrl: `https://api.cloudflare.com/client/v4/accounts/${"a".repeat(32)}/ai/v1`,
    key: "fake", preset: "", images: false,
    models: [CLOUDFLARE_FREE_MODEL, "@cf/zai-org/glm-5.2"].map((id) => ({ id, contextWindow: null, input: null, output: null, cached: null })),
  });
  const cloudflareRef = `${cloudflare.id}:${CLOUDFLARE_FREE_MODEL}`;
  let failKilo = false, failRouter = false, ergoOverloaded = false;
  const calls: string[] = [];
  const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
  const scripted = (id: string, name: string, model: string, limit: () => Error | null): LlmProvider => ({
    id, label: name, models: [model], available: () => true,
    async runTurn(req: TurnRequest) {
      assert.equal(req.model, model);
      calls.push(name);
      const error = limit();
      if (error) throw error;
      if (req.messages.at(-1)?.content.some((part) => part.type === "tool_result" && part.toolUseId === "tested-tool" && !part.isError)) {
        return { model, usage, stopReason: "end", content: [{ type: "text", text: `OUTIL_OK ${name}` }] };
      }
      assert.ok(req.tools.some((tool) => tool.name === "routine_list"));
      return { model, usage, stopReason: "tool_use", content: [{ type: "tool_use", id: "tested-tool", name: "routine_list", input: {} }] };
    },
  });
  const ergo = scripted(connection.id, "Ergo", "ergo-1-0", () => ergoOverloaded
    ? new ProviderError("Provider at capacity", { status: 503, transient: true, retryAfterMs: 2_000 })
    : new ProviderError("Quota exhausted", { status: 429, transient: false, code: "out_of_credit" }));
  const kilo = scripted("up-freellmapi", "FreeLLMAPI", "kilo-auto/free", () => failKilo ? new ProviderError("Limit", { status: 429, transient: true }) : null);
  const router = scripted("orfree", "OpenRouter", "openrouter/free", () => failRouter ? new FreeQuotaError(user.id, false) : null);
  const workers = scripted(cloudflare.id, "Cloudflare", CLOUDFLARE_FREE_MODEL, () => null);
  const paid = "separately-paid:paid";
  registerProvider(scripted("separately-paid", "Paid", "paid", () => new Error("A paid model must never run as a free backup")));
  setUserProviderSource((id) => id === user.id ? [ergo, kilo, workers] : []);
  setFreeRoute({ id: "orfree", provider: (id) => id === user.id ? router : null, replaces: () => false });

  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef, kiloRef, routerRef]);
  assert.deepEqual(modelChain({ model: routerRef, fallbackModels: [paid], userId: user.id }), [routerRef, kiloRef]);
  assert.deepEqual(modelChain({ model: kiloRef, fallbackModels: [paid], userId: user.id }), [kiloRef, routerRef]);
  const { provider } = await call("PATCH", `/api-providers/${cloudflare.id}`, { cloudflareFree: true });
  assert.equal(provider.preset, CLOUDFLARE_FREE_PRESET);
  assert.equal(provider.hasKey, true);
  assert.equal(provider.key, undefined);
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef, kiloRef, routerRef, cloudflareRef]);
  assert.deepEqual(modelChain({ model: cloudflareRef, fallbackModels: [paid], userId: user.id }), [cloudflareRef, kiloRef, routerRef]);
  const { models } = await call("GET", "/models");
  assert.equal(models.find((m: { ref: string }) => m.ref === cloudflareRef).free, true);
  assert.equal(models.find((m: { ref: string }) => m.ref === `${cloudflare.id}:@cf/zai-org/glm-5.2`).free, false);
  assert.equal((await call("PUT", "/reliability", { freeRelay: false })).freeRelay, false);
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef]);
  await call("PUT", "/reliability", { freeRelay: true });

  let recipe = 0;
  async function check(ref: string, expected: string[], notice = "Le quota") {
    calls.length = 0;
    const { bot } = await call("POST", "/bots", { name: `Recette ${++recipe}`, model: ref });
    await call("POST", `/bots/${bot.id}/messages`, { text: "Appelle l’outil de test." });
    for (let i = 0; i < 250 && isBusy(bot.id); i++) await delay(20);
    const { rows } = await call("GET", `/bots/${bot.id}/rows`);
    const result = expected.at(-1)!;
    assert.ok(rows.some((row: Row) => row.body.kind === "message" && row.body.role === "assistant" && row.body.text === `OUTIL_OK ${result}`), JSON.stringify(rows));
    assert.ok(rows.some((row: Row) => row.body.kind === "step" && row.body.tool === "routine_list" && row.body.status === "done"));
    assert.ok(rows.some((row: Row) => row.body.kind === "notice" && row.body.text.includes(notice)));
    if (ergoOverloaded) assert.ok(rows.some((row: Row) => row.body.kind === "notice" && row.body.text.includes("ne répond pas")));
    assert.deepEqual(calls, expected);
    const listed = (await call("GET", "/bots")).bots.find((b: { id: string }) => b.id === bot.id);
    assert.equal(listed.model, ref);
  }
  await check(ergoRef, ["Ergo", "FreeLLMAPI", "FreeLLMAPI"]);
  await check(ergoRef, ["FreeLLMAPI", "FreeLLMAPI"]);
  assert.equal(freeRouteCooling(ergoRef, user.id, Date.now() + 61_000), false);
  failKilo = true;
  await check(ergoRef, ["Ergo", "FreeLLMAPI", "OpenRouter", "OpenRouter"]);
  assert.equal(freeRouteCooling(kiloRef, user.id, Date.now() + 61_000), false);
  failKilo = false; failRouter = true;
  await check(routerRef, ["OpenRouter", "FreeLLMAPI", "FreeLLMAPI"]);
  failKilo = true;
  assert.equal(freeRouteCooling(ergoRef, user.id, Date.now() + 61_000), false);
  assert.equal(freeRouteCooling(routerRef, user.id, Date.now() + 61_000), false);
  await check(ergoRef, ["Ergo", "FreeLLMAPI", "OpenRouter", "Cloudflare", "Cloudflare"]);
  await call("PATCH", `/api-providers/${cloudflare.id}`, { cloudflareFree: false });
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef, kiloRef, routerRef]);

  const [nemotronModel, boltModel, minimaxModel, glmModel, kimiModel] = NVIDIA_FREE_MODELS;
  const nvidiaModels = [...NVIDIA_FREE_MODELS, "nvidia/nemotron-3.5-embed-8b", "nvidia/nemotron-3.5-rerank-1b", "different/paid-model"].map((id) => ({
    id, contextWindow: null, input: null, output: null, cached: null,
  }));
  const nvidia = apiProviders.create(user.id, { name: "NVIDIA Build", baseUrl: NVIDIA_BUILD_URL, key: "fake",
    preset: "", images: false, models: nvidiaModels });
  const nvidiaRef = (model: string) => `${nvidia.id}:${model}`;
  const badNvidia = await api.request(`/api-providers/${nvidia.id}`, {
    method: "PATCH", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ nvidiaFree: true, baseUrl: "https://integrate.api.nvidia.com.example.org/v1" }),
  });
  assert.equal(badNvidia.status, 400);
  const noKeyNvidia = await api.request(`/api-providers/${nvidia.id}`, {
    method: "PATCH", headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({ nvidiaFree: true, key: null }),
  });
  assert.equal(noKeyNvidia.status, 400);

  let limitNemotron = true, limitBolt = false, nemotronOutage = false;
  const runners = new Map([
    [nemotronModel, scripted(nvidia.id, "Nemotron", nemotronModel, () => limitNemotron ? new ProviderError("Rate limit", { status: 429, transient: true })
      : nemotronOutage ? new ProviderError("Server error", { status: 503, transient: true }) : null)],
    [boltModel, scripted(nvidia.id, "Bolt", boltModel, () => limitBolt ? new ProviderError("Rate limit", { status: 429, transient: true }) : null)],
    [minimaxModel, scripted(nvidia.id, "MiniMax", minimaxModel, () => new ProviderError("Rate limit", { status: 429, transient: true }))],
    [glmModel, scripted(nvidia.id, "GLM", glmModel, () => null)],
    [kimiModel, scripted(nvidia.id, "Kimi", kimiModel, () => null)],
  ]);
  const nvidiaRunner: LlmProvider = {
    id: nvidia.id, label: "NVIDIA Build", models: nvidiaModels.map(({ id }) => id), available: () => true,
    async runTurn(req) {
      const runner = runners.get(req.model);
      assert.ok(runner, "Only the allowlisted NVIDIA endpoints can be tried");
      return runner.runTurn(req);
    },
  };
  setUserProviderSource((id) => id === user.id ? [ergo, kilo, workers, nvidiaRunner] : []);
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef, kiloRef, routerRef]);
  const enabled = await call("PATCH", `/api-providers/${nvidia.id}`, { nvidiaFree: true });
  assert.equal(enabled.provider.preset, NVIDIA_FREE_PRESET);
  assert.equal(enabled.provider.hasKey, true);
  assert.equal(enabled.provider.key, undefined);
  const listedNvidia = (await call("GET", "/models")).models.filter(({ ref }: { ref: string }) => ref.startsWith(`${nvidia.id}:`));
  assert.deepEqual(listedNvidia.filter(({ free }: { free: boolean }) => free).map(({ ref }: { ref: string }) => ref).sort(),
    NVIDIA_FREE_MODELS.map(nvidiaRef).sort());
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }),
    [ergoRef, nvidiaRef(nemotronModel), nvidiaRef(boltModel), nvidiaRef(minimaxModel), nvidiaRef(glmModel), nvidiaRef(kimiModel), kiloRef, routerRef]);
  assert.deepEqual(modelChain({ model: nvidiaRef(glmModel), fallbackModels: [paid], userId: user.id }),
    [nvidiaRef(glmModel), nvidiaRef(nemotronModel), nvidiaRef(boltModel), nvidiaRef(minimaxModel), nvidiaRef(kimiModel), kiloRef, routerRef]);

  assert.equal(freeRouteCooling(ergoRef, user.id, Date.now() + 61_000), false);
  ergoOverloaded = true;
  await check(ergoRef, ["Ergo", "Nemotron", "Bolt", "Bolt"]);
  ergoOverloaded = false;
  assert.equal(freeRouteCooldown(ergoRef, user.id), "unavailable");
  await check(ergoRef, ["Bolt", "Bolt"], "est temporairement indisponible");
  assert.equal(freeRouteCooling(ergoRef, user.id, Date.now() + 2100), false);
  limitNemotron = false;
  limitBolt = true;
  await check(ergoRef, ["Ergo", "Bolt", "MiniMax", "GLM", "GLM"]);
  assert.equal(freeRouteCooling(nvidiaRef(nemotronModel), user.id), true);
  assert.equal(freeRouteCooling(nvidiaRef(glmModel), user.id), false);
  assert.equal(freeRouteCooling(nvidiaRef(nemotronModel), user.id, Date.now() + 61_000), false);
  limitNemotron = false;
  await check(ergoRef, ["Nemotron", "Nemotron"]);

  // Keep the full thread when a small model would cross its window, and execute the real tool with the chosen backup.
  calls.length = 0;
  assert.equal(freeRouteCooling(nvidiaRef(boltModel), user.id, Date.now() + 61_000), false);
  const { bot: longBot } = await call("POST", "/bots", { name: "Long context", model: nvidiaRef(boltModel) });
  const record = bots.byId(longBot.id)!;
  const parent = chatRows.append(record, { kind: "message", role: "user", text: "Root of the long thread" });
  const deferredTools = Array.from({ length: 40 }, (_, i) => ({
    name: `deferred_example_${i}`, description: "Deferred example. " + "Full schema documentation. ".repeat(600),
    inputSchema: { type: "object" as const, properties: {} },
  }));
  const allTools = [{ name: "tool_search", description: "Find a tool.", inputSchema: { type: "object" as const, properties: {} } }, ...deferredTools];
  assert.ok(estimateTokens("", allTools, []) > 65_000);
  assert.ok(turnContextTokens({ bot: record, generation: record.generation, thread: parent.seq, system: "", tools: allTools }) < 2_000);
  history.append(record.id, record.generation, { role: "user", content: [{ type: "text", text: "Contexte antérieur du projet. ".repeat(10000) }] }, parent.seq);
  history.append(record.id, record.generation, { role: "assistant", content: [{ type: "text", text: "Je garde les décisions." }] }, parent.seq);
  await call("POST", `/bots/${longBot.id}/messages`, { text: "Appelle l’outil de test.", thread: parent.seq });
  for (let i = 0; i < 250 && isBusy(longBot.id); i++) await delay(20);
  const lane = chatRows.list(record.id, record.generation, 30, undefined, parent.seq).map((row) => row.body);
  assert.ok(lane.some((row) => row.kind === "notice" && row.text.includes("peu de place") && row.text.includes(nemotronModel)), JSON.stringify(lane));
  assert.ok(lane.some((row) => row.kind === "step" && row.tool === "routine_list" && row.status === "done"));
  assert.deepEqual(calls, ["Nemotron", "Nemotron"]);

  limitBolt = false;
  nemotronOutage = true;
  await check(nvidiaRef(nemotronModel), ["Nemotron", "Bolt", "Bolt"], "ne répond pas");
  assert.equal(freeRouteCooldown(nvidiaRef(nemotronModel), user.id), "unavailable");
  await check(nvidiaRef(nemotronModel), ["Bolt", "Bolt"], "est temporairement indisponible");

  await call("PATCH", `/api-providers/${nvidia.id}`, { nvidiaFree: false });
  assert.deepEqual(modelChain({ model: ergoRef, fallbackModels: [paid], userId: user.id }), [ergoRef, kiloRef, routerRef]);
  await call("PATCH", `/api-providers/${nvidia.id}`, { nvidiaFree: true });
  const removedKey = await call("PATCH", `/api-providers/${nvidia.id}`, { key: null });
  assert.equal(removedKey.provider.preset, null);
  assert.equal(removedKey.provider.hasKey, false);
});
