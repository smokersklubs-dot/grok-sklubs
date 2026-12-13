import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import type { EvaluationTransport } from "../src/evaluation/agent.js";
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

// Every account and usage row is local to this test. Any unexpected fetch fails before reaching a network.
const dataDir = mkdtempSync(path.join(tmpdir(), "sklubot-eval-production-"));
process.env.DATA_DIR = dataDir;
process.env.DB_PATH = path.join(dataDir, "test.db");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "0";
process.env.MAX_BOTS = "0";
process.env.DEFAULT_MODEL = "eval-offline:m1";
for (const name of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "OPENROUTER_API_KEY", "MONSERVICE_API_KEY"]) process.env[name] = "";
const originalFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = async () => { networkCalls++; throw new Error("This evaluation test must remain offline"); };

const { productionTransport } = await import("../src/evaluation/production.js");
const { EvaluationStop } = await import("../src/evaluation/agent.js");
const { registerProvider, setFreeRoute, setMonServiceSource, setUserProviderSource } = await import("../src/llm/index.js");
const { bots, users, settings } = await import("../src/store.js");
const { db, q } = await import("../src/db.js");
const { caps } = await import("../src/usagecaps.js");
const { hostedSettings, subscriptions } = await import("../src/hosted.js");
const { ownerPrices, record } = await import("../src/usage.js");
const { apiProviders } = await import("../src/apimodels.js");
const { inQueue } = await import("../src/agent/loop.js");
const { setEngineHost } = await import("../src/agent/engine.js");

type Request = Parameters<EvaluationTransport["complete"]>[0];
const request = (signal = new AbortController().signal): Request => ({ system: "Use only the fixture protocol.",
  messages: [{ role: "user", content: [{ type: "text", text: "Read sample.txt." }] }],
  tools: [{ name: "file_read", description: "Read a fixture file", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }],
  effort: "low", maxTokens: 321, signal });
const defaultResult = (model: string): TurnResult => ({ model, content: [{ type: "text", text: "Fixture checked." }], stopReason: "end",
  usage: { inputTokens: 12, outputTokens: 4, cachedTokens: 0, costUsd: 0.004 } });
const apiCalls: TurnRequest[] = [];
let reply = async (req: TurnRequest) => defaultResult(req.model);
const fakeProvider = (id = "eval-offline", models = ["m1"]): LlmProvider => ({ id, label: "Offline evaluation test", models,
  available: () => true, async runTurn(req) { apiCalls.push(req); return reply(req); } });
registerProvider(fakeProvider());

const engineCalls: { botId: string; args: string[]; cwd: string; input: string; signal: AbortSignal }[] = [];
const engineFiles: { botId: string; file: string; content: string }[] = [];
setEngineHost({
  ensure: async () => {}, ready: async () => {}, awake: () => true, kill: async () => {},
  writeFile: async (botId, file, content) => { engineFiles.push({ botId, file, content }); },
  async exec(bot, args, _env, cwd, input, signal, onLine) {
    engineCalls.push({ botId: bot.id, args, cwd, input, signal });
    const text = '{"final":"Fixture checked."}';
    if (args[0] === "codex") {
      onLine(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
      onLine(JSON.stringify({ type: "turn.completed" }));
    } else onLine(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: text }));
    return { code: 0, stderr: "" };
  },
});

// The first account is the instance operator; all actual test accounts are ordinary owners.
const operator = users.create("eval-operator@example.test", "Evaluation operator", "unused");
let accountSequence = 0;
function account(model = "eval-offline:m1") {
  const user = users.create(`eval-owner-${++accountSequence}@example.test`, "Evaluation owner", "unused");
  const bot = bots.create(user.id, { name: "Dedicated evaluation bot", model });
  return { user, bot, options: { userId: user.id, botId: bot.id, model, timeoutMs: 1000 } };
}
const accountLimit = (error: unknown) => error instanceof EvaluationStop && error.code === "account_limit";
beforeEach(() => {
  apiCalls.length = 0; engineCalls.length = 0; engineFiles.length = 0;
  reply = async (req) => defaultResult(req.model);
  process.env.HOSTED_MODE = "0";
  process.env.FREE_PLAN_COMPUTER = "personal";
  setUserProviderSource(() => []);
  setMonServiceSource(() => null);
  setFreeRoute(null);
  hostedSettings.save({ subscriptionEngines: true }, operator.id);
});
after(() => {
  assert.equal(networkCalls, 0, "no real provider or network was invoked");
  setEngineHost(null);
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test("production evaluation requires the bot's exact owner, a visible agent and an idle bot", async () => {
  const owner = account();
  const other = account();
  const hidden = bots.create(owner.user.id, { name: "Hidden helper", model: owner.bot.model, hidden: true });
  const room = bots.create(owner.user.id, { name: "Room", model: owner.bot.model, kind: "room" });
  for (const change of [{ userId: other.user.id }, { userId: "missing-user" }, { botId: "missing-bot" }, { botId: hidden.id }, { botId: room.id }]) {
    assert.throws(() => productionTransport({ ...owner.options, ...change }), /not found for this account/);
  }
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  const queued = inQueue(owner.bot.id, () => held);
  try { assert.throws(() => productionTransport(owner.options), /already working/); }
  finally { release(); await queued; }
  assert.equal(apiCalls.length, 0);
  assert.equal(engineCalls.length, 0);
});

test("production API evaluation forwards the selected model, output cap and restricted tools and records usage", async () => {
  const owner = account();
  const transport = productionTransport(owner.options);
  const req = request();
  const answer = await transport.complete(req);
  assert.equal(transport.ref, owner.options.model);
  assert.equal(transport.kind, "api");
  assert.equal(transport.outputTokenLimit, true);
  assert.equal(transport.configuration?.effort, "low");
  assert.equal(apiCalls.length, 1);
  assert.equal(apiCalls[0].model, "m1");
  assert.equal(apiCalls[0].maxTokens, 321);
  assert.equal(apiCalls[0].webSearch, false);
  assert.equal(apiCalls[0].freeRelay, false);
  assert.equal(apiCalls[0].singleAttempt, true);
  assert.deepEqual(apiCalls[0].tools, req.tools);
  assert.deepEqual(apiCalls[0].messages, req.messages);
  assert.equal(apiCalls[0].system, req.system);
  assert.deepEqual(answer.cost, { usd: 0.004, source: "reported" });
  const entries = q.all<{ user_id: string; bot_id: string; input_tokens: number; output_tokens: number; cost_usd: number }>(
    "SELECT user_id, bot_id, input_tokens, output_tokens, cost_usd FROM usage WHERE bot_id = ?", owner.bot.id);
  assert.deepEqual(entries.map((entry) => ({ ...entry })), [{ user_id: owner.user.id, bot_id: owner.bot.id, input_tokens: 12, output_tokens: 4, cost_usd: 0.004 }]);
});

test("production model selection never substitutes the default, an unlisted model or a free route", () => {
  const owner = account();
  for (const model of ["missing:m1", "eval-offline:not-listed", "m1", "demo:m1", "group:m1", "orfree:m1"]) {
    assert.throws(() => productionTransport({ ...owner.options, model }), /not configured|non-routing|never falls back/);
  }
  setFreeRoute({ id: "orfree", provider: () => fakeProvider("orfree", ["free-model"]), replaces: () => true });
  assert.throws(() => productionTransport(owner.options), /never falls back/);
  assert.equal(apiCalls.length, 0);
});

test("custom API providers and Mon service are resolved only within the selected owner's account", async () => {
  const owner = account();
  const other = account();
  const ownProvider = fakeProvider("up-evaluation-owner");
  setUserProviderSource((userId) => userId === owner.user.id ? [ownProvider] : []);
  const model = `${ownProvider.id}:m1`;
  await productionTransport({ ...owner.options, model }).complete(request());
  assert.throws(() => productionTransport({ ...other.options, model }), /not configured/);
  setMonServiceSource((userId) => userId === owner.user.id ? ownProvider : null);
  await productionTransport({ ...owner.options, model: "monservice:m1" }).complete(request());
  assert.throws(() => productionTransport({ ...other.options, model: "monservice:m1" }), /not configured/);
  assert.equal(apiCalls.length, 2);
});

test("a custom provider reusing a built-in model name cannot inherit the built-in provider's price", async () => {
  const owner = account();
  const ownProvider = fakeProvider("up-evaluation-price", ["gpt-5"]);
  setUserProviderSource((userId) => userId === owner.user.id ? [ownProvider] : []);
  reply = async (req) => ({ ...defaultResult(req.model), usage: { inputTokens: 12, outputTokens: 4, cachedTokens: 0 } });
  const model = `${ownProvider.id}:gpt-5`;
  const answer = await productionTransport({ ...owner.options, model }).complete(request());
  assert.equal(answer.cost, null);
  const row = q.get<{ model: string; price_status: string }>("SELECT model, price_status FROM usage WHERE bot_id = ?", owner.bot.id)!;
  assert.equal(row.model, model, "accounting must preserve custom-provider identity");
  assert.equal(row.price_status, "unknown");
});

test("a qualified owner tariff prices that exact custom provider only", async () => {
  const owner = account();
  const ownProvider = fakeProvider("up-evaluation-tariff", ["gpt-5"]);
  setUserProviderSource((userId) => userId === owner.user.id ? [ownProvider] : []);
  const model = `${ownProvider.id}:gpt-5`;
  ownerPrices.set(model, { input: 2, output: 4, cached: 1 }, operator.id);
  reply = async (req) => ({ ...defaultResult(req.model), usage: { inputTokens: 12, outputTokens: 4, cachedTokens: 0 } });
  const answer = await productionTransport({ ...owner.options, model }).complete(request());
  assert.deepEqual(answer.cost, { usd: 0.00004, source: "calculated" });
});

test("custom prices require both saved rates and actual token telemetry", async () => {
  const owner = account();
  const saved = apiProviders.create(owner.user.id, { name: "Offline custom provider", baseUrl: "https://evaluation.invalid/v1", key: null,
    models: [{ id: "gpt-5", contextWindow: null, input: 2, output: 4, cached: 1 }], preset: "", images: false });
  setUserProviderSource((userId) => userId === owner.user.id ? [fakeProvider(saved.id, ["gpt-5"])] : []);
  const options = { ...owner.options, model: `${saved.id}:gpt-5` };
  reply = async (req) => ({ ...defaultResult(req.model), usage: { inputTokens: 100, outputTokens: 20, cachedTokens: 40 } });
  assert.deepEqual((await productionTransport(options).complete(request())).cost, { usd: 0.00024, source: "calculated" });
  apiProviders.update(owner.user.id, saved.id, { models: [{ id: "gpt-5", contextWindow: null, input: 2, output: null, cached: 1 }] });
  assert.equal((await productionTransport(options).complete(request())).cost, null, "a missing output rate is unknown, not zero");
  apiProviders.update(owner.user.id, saved.id, { models: [{ id: "gpt-5", contextWindow: null, input: 2, output: 4, cached: 1 }] });
  reply = async (req) => ({ ...defaultResult(req.model), usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, unavailable: true } });
  assert.equal((await productionTransport(options).complete(request())).cost, null, "missing usage must not turn a known tariff into a free call");
});

test("account budgets are checked before construction and again before each model call", async () => {
  const owner = account();
  settings.setBudget(owner.user.id, 0);
  assert.throws(() => productionTransport(owner.options), accountLimit);
  settings.setBudget(owner.user.id, null);
  const transport = productionTransport(owner.options);
  settings.setBudget(owner.user.id, 0);
  await assert.rejects(transport.complete(request()), accountLimit);
  assert.equal(apiCalls.length, 0);
});

test("reached usage caps and later account suspension prevent provider calls", async () => {
  const capped = account();
  const transport = productionTransport(capped.options);
  record(capped.user.id, capped.bot.id, "m1", { inputTokens: 1000, outputTokens: 0, cachedTokens: 0, costUsd: 0 });
  caps.set(capped.user.id, { botId: capped.bot.id, period: "day", unit: "tokens", limit: 1000, mode: "everything", warnPercent: 80 }, "self", capped.user.id);
  assert.throws(() => productionTransport(capped.options), accountLimit);
  await assert.rejects(transport.complete(request()), accountLimit);
  const blocked = account();
  const beforeSuspension = productionTransport(blocked.options);
  process.env.HOSTED_MODE = "1";
  subscriptions.ensure(blocked.user.id);
  subscriptions.update(blocked.user.id, { status: "suspended" });
  assert.throws(() => productionTransport(blocked.options), accountLimit);
  await assert.rejects(beforeSuspension.complete(request()), accountLimit);
  assert.equal(apiCalls.length, 0);
});

test("aborted or failed API calls never start another provider or fallback", async () => {
  const owner = account();
  const transport = productionTransport(owner.options);
  const cancelled = new Error("cancel before evaluation");
  await assert.rejects(transport.complete(request(AbortSignal.abort(cancelled))), (error) => error === cancelled);
  assert.equal(apiCalls.length, 0);
  const unavailable = new Error("offline provider unavailable");
  reply = async () => { throw unavailable; };
  await assert.rejects(transport.complete(request()), (error) => error === unavailable);
  assert.equal(apiCalls.length, 1);
  assert.equal(engineCalls.length, 0);
});

test("subscription evaluation binds the exact configured bot/model and uses the isolated production engine", async () => {
  for (const model of ["codex:fixture-model", "claude-code:fixture-model"]) {
    const owner = account(model);
    const different = model.replace("fixture-model", "other-model");
    assert.throws(() => productionTransport({ ...owner.options, model: different }), /exact subscription model/);
    const transport = productionTransport(owner.options);
    const answer = await transport.complete(request());
    assert.deepEqual(answer, { content: [{ type: "text", text: "Fixture checked." }], stopReason: "end", model: "fixture-model", usage: null, cost: null });
    assert.equal(transport.outputTokenLimit, false);
    const execution = engineCalls.at(-1)!;
    assert.equal(execution.botId, owner.bot.id);
    assert.equal(execution.cwd, "/tmp");
    assert.equal(execution.args[execution.args.indexOf("--model") + 1], "fixture-model");
    assert.ok(!execution.args.includes("--resume"));
    if (model.startsWith("codex:")) {
      assert.ok(execution.args.includes("--ephemeral"));
      assert.ok(execution.args.includes("--ignore-user-config"));
      assert.equal(execution.args[execution.args.indexOf("--sandbox") + 1], "read-only");
      for (const restriction of ["features.shell_tool=false", "features.unified_exec=false", "features.apps=false", "features.plugins=false", 'web_search="disabled"']) assert.ok(execution.args.includes(restriction));
      assert.match(execution.input, /do not use any CLI, shell, browser or native tools/);
    } else {
      assert.equal(execution.args[execution.args.indexOf("--tools") + 1], "");
      assert.ok(execution.args.includes("--strict-mcp-config"));
      assert.equal(execution.args[execution.args.indexOf("--mcp-config") + 1], '{"mcpServers":{}}');
      assert.ok(execution.args.includes("--no-session-persistence"));
      assert.match(engineFiles.at(-1)!.content, /do not use any CLI, shell, browser or native tools/);
      assert.deepEqual(JSON.parse(execution.input), { tools: request().tools, messages: request().messages });
    }
    assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage WHERE bot_id = ?", owner.bot.id)!.n, 0, "no fabricated usage for a subscription without telemetry");
  }
  assert.equal(engineCalls.length, 2);
  assert.equal(apiCalls.length, 0);
});

test("subscription engine access is checked at creation and again before execution", async () => {
  const owner = account("codex:fixture-model");
  process.env.HOSTED_MODE = "1";
  hostedSettings.save({ subscriptionEngines: false }, operator.id);
  assert.throws(() => productionTransport(owner.options), /cannot use the subscription engine/);
  hostedSettings.save({ subscriptionEngines: true }, operator.id);
  const transport = productionTransport(owner.options);
  hostedSettings.save({ subscriptionEngines: false }, operator.id);
  await assert.rejects(transport.complete(request()), accountLimit);
  assert.equal(engineCalls.length, 0);
});
