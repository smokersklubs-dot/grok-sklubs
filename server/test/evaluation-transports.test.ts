import assert from "node:assert/strict";
import { test } from "node:test";
import { EvaluationStop, type EvaluationTransport } from "../src/evaluation/agent.js";
import { apiTransport, exactSelection, subscriptionTransport } from "../src/evaluation/transports.js";
import type { LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

type Request = Parameters<EvaluationTransport["complete"]>[0];
const request = (signal = new AbortController().signal): Request => ({
  system: "Complete this fixture with the supplied tools.",
  messages: [{ role: "user", content: [{ type: "text", text: "Read sample.txt." }] }],
  tools: [{ name: "file_read", description: "Read a fixture file", inputSchema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } }],
  effort: "low", maxTokens: 321, signal,
});
const result = (): TurnResult => ({ content: [{ type: "text", text: "Fixture checked." }], stopReason: "end", model: "m1",
  usage: { inputTokens: 12, outputTokens: 4, cachedTokens: 0 } });
const provider = (overrides: Partial<LlmProvider> = {}): LlmProvider => ({ id: "fixture", label: "Offline fixture", models: ["m1"],
  available: () => true, runTurn: async () => result(), ...overrides });
const stopped = (code: string) => (error: unknown) => error instanceof EvaluationStop && error.code === code;

test("exact selection rejects routing references, unavailable models and resolver fallbacks", () => {
  const resolved = { provider: provider(), model: "m1" };
  assert.equal(exactSelection("fixture:m1", resolved), resolved);
  for (const ref of ["", "m1", ":m1", "fixture:", "demo:m1", "group:m1", "orfree:m1"]) {
    assert.throws(() => exactSelection(ref, resolved), /explicit, non-routing/);
  }
  for (const wrong of [
    { provider: provider({ id: "fallback" }), model: "m1" },
    { provider: provider(), model: "other" },
    { provider: provider({ available: () => false }), model: "m1" },
    { provider: provider({ models: ["other"] }), model: "m1" },
  ]) assert.throws(() => exactSelection("fixture:m1", wrong), /never falls back/);
});

test("the account's Mon service alias accepts only its exact resolved model", () => {
  const own = { provider: provider({ id: "up-account-provider" }), model: "m1" };
  assert.equal(exactSelection("monservice:m1", own), own);
  assert.throws(() => exactSelection("monservice:other", own), /never falls back/);
  assert.throws(() => exactSelection("monservice:m1", { provider: provider(), model: "m1" }), /never falls back/);
});

test("API transport forwards the output cap and fixture protocol and disables native web search and free relay", async () => {
  const received: TurnRequest[] = [];
  const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async (req) => { received.push(req); return result(); } }), model: "m1" });
  const req = request();
  const answer = await transport.complete({ ...req, model: "substitute", webSearch: true, freeRelay: true, singleAttempt: false } as Request);
  assert.equal(transport.outputTokenLimit, true);
  assert.equal(transport.kind, "api");
  assert.equal(received.length, 1);
  assert.deepEqual(received[0], { ...req, model: "m1", webSearch: false, freeRelay: false, singleAttempt: true });
  assert.equal(answer.cost, null, "unreported cost stays unknown");
  assert.deepEqual(answer.usage, result().usage);
});

test("API transport meters reported and calculated costs, including responses with an upstream model alias", async () => {
  const reported = provider({ runTurn: async () => ({ ...result(), usage: { ...result().usage, costUsd: 0 } }) });
  assert.deepEqual((await apiTransport("fixture:m1", { provider: reported, model: "m1" }).complete(request())).cost, { usd: 0, source: "reported" });
  const alias = { ...result(), model: "different-upstream-model" };
  const metered: TurnResult[] = [];
  const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => alias }), model: "m1" }, (turn) => {
    metered.push(turn); return { usd: 0.002, source: "calculated" };
  });
  const answer = await transport.complete(request());
  assert.equal(metered.length, 1, "even a model substitution must be accounted for before the evaluator rejects it");
  assert.equal(metered[0], alias);
  assert.equal(answer.model, "different-upstream-model");
  assert.deepEqual(answer.cost, { usd: 0.002, source: "calculated" });
});

test("API transport preserves absent token telemetry and keeps unreported costs unknown", async () => {
  const missing = { inputTokens: 0, outputTokens: 0, cachedTokens: 0, unavailable: true as const };
  const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => ({ ...result(), usage: missing }) }), model: "m1" });
  const answer = await transport.complete(request());
  assert.equal(answer.usage, null);
  assert.equal(answer.cost, null);
  let accounted: TurnResult | undefined;
  const reported = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => ({ ...result(), usage: { ...missing, costUsd: 0.02 } }) }), model: "m1" }, (turn) => {
    accounted = turn; return { usd: turn.usage.costUsd!, source: "reported" };
  });
  const priced = await reported.complete(request());
  assert.equal(accounted?.usage.unavailable, true, "accounting sees the missing telemetry marker before normalization");
  assert.equal(priced.usage, null);
  assert.deepEqual(priced.cost, { usd: 0.02, source: "reported" }, "a reported price is independent from missing token telemetry");
});

test("API cost normalization rejects invalid prices and honors an authoritative unknown cost", async () => {
  for (const costUsd of [-1, NaN, Infinity, -Infinity]) {
    const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => ({ ...result(), usage: { ...result().usage, costUsd } }) }), model: "m1" });
    assert.equal((await transport.complete(request())).cost, null);
  }
  const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => ({ ...result(), usage: { ...result().usage, costUsd: 0.3 } }) }), model: "m1" }, () => null);
  assert.equal((await transport.complete(request())).cost, null, "an accounting callback's null must not be replaced with raw provider data");
});

test("an already aborted API request never invokes the provider", async () => {
  let calls = 0;
  const transport = apiTransport("fixture:m1", { provider: provider({ runTurn: async () => { calls++; return result(); } }), model: "m1" });
  const cancelled = new Error("fixture cancelled");
  await assert.rejects(transport.complete(request(AbortSignal.abort(cancelled))), (error) => error === cancelled);
  assert.equal(calls, 0);
});

test("subscription final reports preserve the selected model and unknown usage/cost", async () => {
  for (const ref of ["codex:fixture-model", "claude-code:fixture-model"]) {
    const req = request();
    const calls: { system: string; prompt: string; signal: AbortSignal }[] = [];
    const transport = subscriptionTransport(ref, async (system, prompt, signal) => {
      calls.push({ system, prompt, signal }); return '{"final":"Fixture checked."}';
    });
    const answer = await transport.complete(req);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].system.startsWith(req.system));
    assert.match(calls[0].system, /do not use any CLI, shell, browser or native tools/);
    assert.deepEqual(JSON.parse(calls[0].prompt), { tools: req.tools, messages: req.messages });
    assert.equal(calls[0].signal, req.signal);
    assert.deepEqual(answer, { content: [{ type: "text", text: "Fixture checked." }], stopReason: "end", model: "fixture-model", usage: null, cost: null });
    assert.equal(transport.outputTokenLimit, false);
    assert.equal(transport.kind, "subscription");
  }
});

test("subscription tool actions become data blocks with unique ids, without executing native code", async () => {
  let asks = 0;
  const transport = subscriptionTransport("codex:fixture-model", async () => {
    asks++; return JSON.stringify({ calls: [{ name: "file_read", input: { path: "sample.txt" } }, { name: "file_read", input: { path: "other.txt" } }] });
  });
  const answer = await transport.complete(request());
  assert.equal(asks, 1);
  assert.equal(answer.stopReason, "tool_use");
  assert.equal(answer.usage, null);
  assert.equal(answer.cost, null);
  const calls = answer.content.filter((block) => block.type === "tool_use");
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].id, calls[1].id);
  assert.deepEqual(calls.map(({ name, input }) => ({ name, input })), [
    { name: "file_read", input: { path: "sample.txt" } }, { name: "file_read", input: { path: "other.txt" } },
  ]);
});

test("subscription JSON protocol rejects text, code fences, mixed actions, extra fields and malformed calls", async () => {
  const invalid = ["not JSON", '```json\n{"final":"done"}\n```', "null", "[]", '"text"', "{}",
    { final: "" }, { final: "  " }, { final: 2 }, { final: "done", note: "extra" }, { final: "done", calls: [] },
    { calls: [] }, { calls: "file_read" }, { calls: [null] }, { calls: [[]] },
    { calls: [{ name: "file_read", input: {} }], note: "extra" },
    { calls: [{ name: "file_read" }] }, { calls: [{ input: {} }] },
    { calls: [{ name: "", input: {} }] }, { calls: [{ name: 7, input: {} }] },
    { calls: [{ name: "file_read", input: null }] }, { calls: [{ name: "file_read", input: [] }] },
    { calls: [{ name: "file_read", input: "sample.txt" }] }, { calls: [{ name: "file_read", input: {}, command: "sh" }] },
    { calls: Array.from({ length: 21 }, () => ({ name: "file_read", input: {} })) },
  ];
  for (const value of invalid) {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    const transport = subscriptionTransport("codex:fixture-model", async () => text);
    await assert.rejects(transport.complete(request()), stopped("invalid_action"), text);
  }
  const maxBatch = subscriptionTransport("codex:fixture-model", async () => JSON.stringify({ calls: Array.from({ length: 20 }, () => ({ name: "file_read", input: {} })) }));
  assert.equal((await maxBatch.complete(request())).content.length, 20);
});

test("subscription response limits and cancellation stop before parsing or returning actions", async () => {
  await assert.rejects(subscriptionTransport("codex:fixture-model", async () => "x".repeat(64_001)).complete(request()), stopped("response_limit"));
  let calls = 0;
  const before = new Error("cancel before subscription");
  await assert.rejects(subscriptionTransport("codex:fixture-model", async () => { calls++; return '{"final":"done"}'; }).complete(request(AbortSignal.abort(before))), (error) => error === before);
  assert.equal(calls, 0);
  const ctrl = new AbortController();
  const after = new Error("cancel during subscription");
  const transport = subscriptionTransport("codex:fixture-model", async () => { ctrl.abort(after); return '{"final":"done"}'; });
  await assert.rejects(transport.complete(request(ctrl.signal)), (error) => error === after);
});

test("subscription transport accepts only explicit Codex or Claude Code model references", () => {
  for (const ref of ["", "codex", "codex:", "codex: model", "codex:model extra", "claude-code:\nmodel", "claude-code::model", "openai:model", "group:codex"]) {
    assert.throws(() => subscriptionTransport(ref, async () => '{"final":"done"}'), /Invalid subscription model/);
  }
});
