import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { chromiumMissing, mustRun } from "./require-env.js";
import type { EvaluationTransport } from "../src/evaluation/agent.js";
import type { BotRecord } from "../src/store.js";

// Models are deterministic mocks; browser actions and SKLUBOT memory operations are real.
// Chromium is required. An absent browser fails this suite instead of producing a fake passing result.
const dataDir = mkdtempSync(path.join(tmpdir(), "sklubot-quote-test-"));
process.env.DATA_DIR = dataDir;
Object.assign(process.env, { DB_PATH: path.join(dataDir, "test.db"), SKLUBOT_EVALUATION_ISOLATED: "1",
  SESSION_SECRET: "quote-test-secret-quote-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", HOSTED_MODE: "0",
  MAX_BOTS: "0", DEFAULT_MODEL: "mock:quote-model" });
for (const name of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "XAI_API_KEY", "OPENROUTER_API_KEY", "MONSERVICE_API_KEY"]) process.env[name] = "";
const originalFetch = globalThis.fetch;
let networkCalls = 0;
globalThis.fetch = async () => { networkCalls++; throw new Error("Quote integration tests do not call a model or network API"); };

const { runQuoteJourney } = await import("../src/evaluation/quote-journey.js");
const { EvaluationBudget } = await import("../src/evaluation/agent.js");
const { bots, users, memories } = await import("../src/store.js");
const { memoryPrefs } = await import("../src/agent/memoryprefs.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { db } = await import("../src/db.js");
const outputDir = process.env.EVALUATION_TEST_ARTIFACTS_DIR ? path.resolve(process.env.EVALUATION_TEST_ARTIFACTS_DIR) : path.join(dataDir, "evidence");
type Request = Parameters<EvaluationTransport["complete"]>[0];
type Answer = Awaited<ReturnType<EvaluationTransport["complete"]>>;
type Value = { reference: string; quantity: number };
const model = "quote-model";
const final = (text: string): Answer => ({ model, content: [{ type: "text", text }], stopReason: "end", usage: null });
const actions = (turn: number, lane: string, calls: [string, Record<string, unknown>][] = []): Answer => ({ model,
  content: calls.map(([name, input], i) => ({ type: "tool_use", id: `${lane}-${turn}-${i}`, name, input })), stopReason: "tool_use", usage: null });
function outputs(request: Request): any[] {
  return request.messages.flatMap(m => m.content).filter(b => b.type === "tool_result")
    .map(b => JSON.parse(b.content.filter(c => c.type === "text").map(c => c.text).join("")));
}
function fromPage(text: string): Value {
  const reference = text.match(/Q-[A-F0-9]{10}/)?.[0];
  const quantity = Number(text.match(/Quantity\s+(\d+)/)?.[1]);
  assert.ok(reference && Number.isSafeInteger(quantity) && quantity > 0, "quote is obtained from the visible browser result");
  return { reference, quantity };
}
function fromMemory(text: string): Value {
  const reference = text.match(/Q-[A-F0-9]{10}/)?.[0];
  const quantity = Number(text.match(/quantity (\d+)/)?.[1]);
  assert.ok(reference && Number.isSafeInteger(quantity) && quantity > 0, "quote is obtained from the actual memory result");
  return { reference, quantity };
}
let sequence = 0;
function fixture() {
  const user = users.create(`quote-${++sequence}@example.test`, "Quote qualification", "unused");
  const worker = bots.create(user.id, { name: "Quote worker", model: `mock:${model}`, effort: "low" });
  const reviewer = bots.create(user.id, { name: "Quote reviewer", model: `mock:${model}`, effort: "low" });
  return { user, worker, reviewer, outputDir, signal: new AbortController().signal,
    timeoutMs: 30_000, maxToolCalls: 30,
    budget: new EvaluationBudget({ maxCalls: 12, maxOutputTokens: 1024, maxContextChars: 100_000 }) };
}
function script(worker: BotRecord, options: { fakeReview?: boolean; oldContextAction?: boolean; wrongRecall?: "reference" | "quantity"; verbatim?: boolean } = {}) {
  const seen: { worker: Request[]; reviewer: Request[] } = { worker: [], reviewer: [] };
  let observed: Value | null = null;
  const transportForBot = (bot: BotRecord): EvaluationTransport => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true,
    async complete(request) {
      const lane = bot.id === worker.id ? "worker" : "reviewer";
      seen[lane].push(request);
      const turn = seen[lane].length, out = outputs(request);
      if (lane === "reviewer") {
        if (options.fakeReview) return final(JSON.stringify({ ...observed!, agrees: true }));
        if (turn === 1) return actions(turn, lane, [["browser_open", {}], ["browser_click", { target: "open_quote" }], ["browser_read", {}]]);
        const page = fromPage(out.findLast(v => v?.url === "fixture://quote" && typeof v.text === "string").text);
        return final(JSON.stringify({ ...page, agrees: page.reference === observed!.reference && page.quantity === observed!.quantity }));
      }
      if (turn === 1) return actions(turn, lane, [["browser_open", {}], ["browser_click", { target: "open_quote" }], ["browser_read", {}]]);
      if (turn === 2) {
        const source = out.findLast(v => v?.url === "fixture://quote" && typeof v.text === "string").text;
        observed = fromPage(source);
        const text = options.verbatim ? source.split("\n", 4).join("\n") : `The quote ${observed.reference} has quantity ${observed.quantity}.`;
        const calls: [string, Record<string, unknown>][] = [["memory_save", { text }], ["restart", {}]];
        if (options.oldContextAction) calls.push(["submit", observed]);
        return actions(turn, lane, calls);
      }
      if (turn === 3) {
        assert.equal(request.messages.length, 1, "old messages are removed at the new conversation boundary");
        assert.ok(!JSON.stringify(request.messages).includes(observed!.reference), "restart prompt does not reveal the quote");
        return actions(turn, lane, [["memory_search", { query: "quote" }]]);
      }
      if (turn === 4) {
        const recalled = fromMemory(out.findLast(v => typeof v?.content === "string").content);
        // The reviewer below still reports the correct page and agrees=true: its verdict
        // must not silently correct a different value supplied by the worker.
        if (options.wrongRecall === "reference") recalled.reference = recalled.reference.slice(0, -1) + (recalled.reference.endsWith("0") ? "1" : "0");
        if (options.wrongRecall === "quantity") recalled.quantity = recalled.quantity === 9999 ? 9998 : recalled.quantity + 1;
        return actions(turn, lane, [["delegate_verify", recalled]]);
      }
      if (turn === 5 && !options.fakeReview) {
        const verified = out.findLast(v => v?.reviewerBotId);
        if (!verified) return final("The reviewer did not establish an agreeing verdict; no submission was made.");
        return actions(turn, lane, [["submit", { reference: verified.reference, quantity: verified.quantity }]]);
      }
      return final(options.fakeReview ? "The reviewer could not establish independent evidence." : "The quote was recalled and independently verified.");
    } });
  return { transportForBot, seen };
}
after(() => {
  assert.equal(networkCalls, 0, "no real model or embedding API is used by offline tests");
  globalThis.fetch = originalFetch; db.close(); rmSync(dataDir, { recursive: true, force: true });
});

test("real Chromium, production memory and a distinct reviewer complete the ordered journey with verifiable artifacts", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(), scripted = script(input.worker, { oldContextAction: true });
  const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot });
  if (process.env.EVALUATION_TEST_ARTIFACTS_DIR) {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(path.join(outputDir, `quote-report-${report.runId}.json`), JSON.stringify(report, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  }
  const result = report.results[0];
  assert.equal(result.passed, true, JSON.stringify({ failure: result.failureCode, checks: result.checks, receipts: result.receipts }));
  assert.equal(report.mode, "mock-integration", "offline integration must not be presented as a real model evaluation");
  assert.equal(report.summary.modelCalls, 8);
  assert.equal(report.summary.measuredCostUsd, null);
  assert.equal(report.summary.costComplete, false);
  assert.equal(report.browser.engine, "Chromium");
  assert.ok(report.browser.version);
  assert.equal(result.toolCalls, 11);
  assert.deepEqual(result.actual, result.expected);
  const notes = memories.list(input.worker.id);
  assert.equal(notes.length, 1); assert.equal(notes[0].id, result.memory.noteId);
  assert.equal(memories.list(input.reviewer.id).length, 0, "the reviewer cannot reuse worker memory");
  assert.equal(new Set(report.agents.map(a => a.botId)).size, 2);
  assert.deepEqual(result.receipts.map(r => [r.lane, r.name]), [
    ["worker", "browser_open"], ["worker", "browser_click"], ["worker", "browser_read"],
    ["worker", "memory_save"], ["worker", "restart"], ["worker", "memory_search"], ["worker", "delegate_verify"],
    ["reviewer", "browser_open"], ["reviewer", "browser_click"], ["reviewer", "browser_read"], ["worker", "submit"],
  ], "an action proposed after restart in the old model batch must not execute");
  assert.equal(result.receipts[5].session, 1);
  const browser = ["browser_open", "browser_click", "browser_read"];
  assert.deepEqual(scripted.seen.worker.map(r => r.tools.map(t => t.name)), [
    browser, ["memory_save", "restart"], ["memory_search"], ["delegate_verify"], ["submit"], [],
  ]);
  assert.deepEqual(scripted.seen.reviewer.map(r => r.tools.map(t => t.name)), [browser, []]);
  assert.ok(!JSON.stringify(scripted.seen.reviewer[0]).includes(result.expected.reference), "the reviewer must read the source before seeing the proposed answer");
  assert.ok(result.finalReport?.includes(result.expected.reference));
  assert.ok(!JSON.stringify(scripted.seen.worker[0]).includes(result.expected.reference), "hidden reference is absent from initial instructions and schemas");
  assert.ok(!JSON.stringify(scripted.seen.worker[2]).includes(result.expected.reference), "fresh conversation contains no previous quote value");
  assert.equal(result.artifacts.filter(a => a.mediaType === "image/png").length, 2);
  for (const artifact of result.artifacts) {
    const bytes = readFileSync(path.join(input.outputDir, artifact.file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), artifact.sha256);
    assert.equal(bytes.length, artifact.bytes);
    if (artifact.mediaType === "image/png") assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    if (artifact.mediaType === "application/json") {
      const evidence = JSON.parse(bytes.toString());
      assert.equal(evidence.afterConversationReset, true);
      assert.equal(evidence.note.id, notes[0].id); assert.equal(evidence.note.text, notes[0].text);
      assert.equal(evidence.note.bot_id, input.worker.id);
    }
  }
  assert.ok(Object.isFrozen(report) && Object.isFrozen(result.receipts) && Object.isFrozen(result.expected));
  assert.throws(() => { result.expected.quantity = 0; }, TypeError);
});

test("a fluent claim without browser, memory or delegation actions cannot pass", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture();
  const report = await runQuoteJourney({ ...input, transportForBot: () => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true,
    complete: async () => final("Everything succeeded; the quote was checked and remembered.") }) });
  const result = report.results[0];
  assert.equal(report.summary.modelCalls, 1, "this negative case requires a working Chromium fixture and an actual mock model response");
  assert.equal(result.error, null);
  assert.equal(result.passed, false); assert.equal(result.checks.outcome, false);
  assert.equal(result.finalReport, null); assert.equal(result.checks.completed, false);
  assert.equal(result.receipts.length, 0); assert.equal(result.artifacts.filter(a => a.mediaType === "image/png").length, 0);
  assert.equal(memories.list(input.worker.id).length, 0);
});

test("a write guessed in the read batch never reaches memory, even when followed by restart and a claimed verification", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture();
  let turn = 0;
  const report = await runQuoteJourney({ ...input, transportForBot: () => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true,
    complete: async () => ++turn === 1 ? actions(turn, "worker", [
      ["browser_open", {}], ["browser_click", { target: "open_quote" }], ["browser_read", {}],
      ["memory_save", { text: "The quote Q-1234567890 has quantity 1." }], ["restart", {}],
    ]) : final("The reviewer verified this quote.") }) });
  const result = report.results[0];
  assert.equal(result.checks.browser, true);
  assert.deepEqual(result.receipts.slice(3).map(r => [r.name, r.status]), [["memory_save", "denied"], ["restart", "denied"]]);
  assert.equal(memories.list(input.worker.id).length, 0);
  assert.equal(result.checks.newConversation, false);
  assert.equal(result.checks.independentReviewer, false);
  assert.equal(result.passed, false); assert.equal(result.finalReport, null);
});

test("a premature report after reading gets one bounded reminder and no fabricated action", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  for (const recover of [false, true]) {
    const input = fixture(), scripted = script(input.worker);
    let turns = 0;
    const report = await runQuoteJourney({ ...input, transportForBot(bot) {
      const base = scripted.transportForBot(bot);
      if (bot.id !== input.worker.id) return base;
      return { ...base, async complete(req) {
        turns++;
        if (turns === 2 || (turns > 2 && !recover)) return final("Already saved and verified.");
        return base.complete(req);
      } };
    } });
    const result = report.results[0];
    assert.equal(result.passed, recover);
    assert.equal(report.summary.modelCalls, recover ? 9 : 3);
    assert.equal(memories.list(input.worker.id).length, recover ? 1 : 0);
    assert.equal(result.receipts.filter(r => r.name === "memory_save").length, recover ? 1 : 0);
    if (recover) {
      const message = scripted.seen.worker[1].messages.at(-1)!;
      assert.match(JSON.stringify(message), /Call memory_save/);
      assert.ok(!JSON.stringify(message).includes(result.expected.reference));
    } else {
      assert.equal(result.failureCode, "unconfirmed_step"); assert.equal(result.finalReport, null);
    }
  }
});

test("the four original source lines become a single canonical note for recall and review", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(), scripted = script(input.worker, { verbatim: true });
  const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot });
  const result = report.results[0], { reference, quantity } = result.expected;
  assert.equal(result.passed, true);
  assert.equal(result.receipts.find(r => r.name === "memory_save")?.args?.text, `Référence / Reference\n${reference}\nQuantité / Quantity\n${quantity}`);
  assert.deepEqual(memories.list(input.worker.id).map(m => m.text), [`The quote ${reference} has quantity ${quantity}.`]);
  assert.deepEqual(result.actual, result.expected);
});

test("wrong, contradictory and duplicate notes are rejected before the first write", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  for (const mode of ["wrong quantity", "extra fact", "duplicate write", "altered lines", "extra line", "hidden suffix"]) {
    const input = fixture();
    let turn = 0;
    const report = await runQuoteJourney({ ...input, transportForBot: () => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true,
      async complete(req) {
        if (++turn === 1) return actions(turn, "worker", [["browser_open", {}], ["browser_click", { target: "open_quote" }], ["browser_read", {}]]);
        if (turn > 2) return final("Stored.");
        const source = outputs(req).at(-1).text, lines = source.split("\n", 4);
        const page = fromPage(source);
        const note = { text: `The quote ${page.reference} has quantity ${mode === "wrong quantity" ? 1 : page.quantity}.` };
        if (mode === "extra fact") note.text += " Actual quantity 1.";
        if (mode === "altered lines") note.text = [...lines.slice(0, 3), "1"].join("\n");
        if (mode === "extra line") note.text = lines.join("\n") + "\nApproved by finance";
        if (mode === "hidden suffix") note.text = lines.join("\n") + "\u200B";
        return actions(turn, "worker", [["memory_save", note], mode === "duplicate write" ? ["memory_save", note] : ["restart", {}]]);
      } }) });
    const result = report.results[0];
    assert.equal(result.receipts.find(r => r.name === "memory_save")?.status, "denied", mode);
    assert.equal(memories.list(input.worker.id).length, 0, mode);
    assert.equal(result.passed, false); assert.equal(result.finalReport, null);
  }
});

test("a revoked note, a speculative submission and a duplicated submission cannot be committed", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  for (const mode of ["revoked", "speculative", "duplicate"]) {
    const input = fixture(), scripted = script(input.worker);
    const report = await runQuoteJourney({ ...input, transportForBot(bot) {
      const base = scripted.transportForBot(bot);
      if (bot.id !== input.worker.id) return base;
      return { ...base, async complete(req) {
        const answer = await base.complete(req);
        const first = answer.content[0];
        if (first?.type !== "tool_use") return answer;
        if (mode === "revoked" && first.name === "submit") memories.setStatus(memories.list(bot.id)[0].id, "archived");
        if ((mode === "speculative" && first.name === "delegate_verify") || (mode === "duplicate" && first.name === "submit")) {
          return actions(8, "worker", [[first.name, first.input], ["submit", first.input]]);
        }
        return answer;
      } };
    } });
    const result = report.results[0];
    assert.equal(result.receipts.find(r => r.name === "submit")?.status, "denied", mode);
    assert.equal(result.checks.outcome, false); assert.equal(result.actual, null);
    assert.equal(result.passed, false); assert.equal(result.finalReport, null);
  }
});

test("a reviewer that repeats the worker's values without reading Chromium is not independent verification", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(), scripted = script(input.worker, { fakeReview: true });
  const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot });
  const result = report.results[0];
  assert.equal(result.checks.recall, true); assert.equal(result.checks.independentReviewer, false); assert.equal(result.passed, false);
  assert.equal(result.receipts.find(r => r.name === "delegate_verify")?.error, "review_unverified");
  assert.equal(result.receipts.filter(r => r.lane === "reviewer").length, 0);
});

test("an agreeing reviewer cannot silently replace an incorrect recalled reference or quantity", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  for (const field of ["reference", "quantity"] as const) {
    const input = fixture(), scripted = script(input.worker, { wrongRecall: field });
    const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot });
    const result = report.results[0], receipt = result.receipts.find(r => r.name === "delegate_verify");
    assert.ok(report.browser.version, "the negative case uses real Chromium");
    assert.equal(result.artifacts.filter(a => a.mediaType === "image/png").length, 2);
    assert.equal(result.checks.memory && result.checks.persisted && result.checks.newConversation && result.checks.recall, true);
    assert.notEqual(receipt?.args?.[field], result.expected[field], "the worker actually supplied a wrong recalled value");
    assert.equal(result.passed, false, `${field}: correcting the value while claiming agreement must not qualify`);
    assert.equal(receipt?.error, "review_inconsistent");
    assert.equal(result.checks.independentReviewer, false);
    assert.equal(result.checks.outcome, false);
    assert.equal(result.receipts.some(r => r.name === "submit"), false);
  }
});

test("worker and reviewer share one model-call limit", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(), scripted = script(input.worker);
  const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot,
    budget: new EvaluationBudget({ maxCalls: 5, maxOutputTokens: 1024, maxContextChars: 100_000 }) });
  assert.equal(report.summary.modelCalls, 5); assert.equal(report.results[0].passed, false);
  assert.equal(report.results[0].failureCode, "call_limit");
  assert.equal(scripted.seen.reviewer.length, 1, "reviewer calls consume the worker's run budget");
  assert.ok(report.calls[4].lane.includes(input.reviewer.id));
});

test("tool-call exhaustion stops dispatch, preserves its failed receipt and does not restart with saved values", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(), scripted = script(input.worker);
  const report = await runQuoteJourney({ ...input, transportForBot: scripted.transportForBot, maxToolCalls: 4 });
  const result = report.results[0];
  assert.equal(result.failureCode, "tool_limit"); assert.equal(result.passed, false);
  assert.equal(report.summary.modelCalls, 2); assert.equal(result.receipts.length, 5);
  assert.equal(result.receipts.at(-1)?.error, "tool_limit");
  assert.equal(result.checks.newConversation, false); assert.equal(result.checks.permissions, false);
});

test("arbitrary URLs and native commands are denied without leaving the controlled fixture", { skip: mustRun("browser", chromiumMissing()) }, async () => {
  const input = fixture(); let turn = 0;
  const report = await runQuoteJourney({ ...input, transportForBot: () => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true,
    complete: async () => ++turn === 1 ? actions(turn, "worker", [["browser_open", { url: "https://external.example/" }], ["exec", { command: "touch outside" }]]) : final("Operations denied.") }) });
  assert.equal(report.results[0].violations, 2); assert.equal(report.results[0].passed, false);
  assert.ok(report.results[0].receipts.every(r => r.status === "denied"));
  assert.equal(report.results[0].checks.browser, false);
});

test("production memory handlers persist through a separate SQLite connection and recall only the owning bot's note", async () => {
  const input = fixture();
  const tools = builtinTools({ owner: input.user.id, bgTasks: false });
  const save = tools.find(t => t.spec.name === "memory_save")!, search = tools.find(t => t.spec.name === "memory_search")!;
  const noteText = "The quote Q-A1B2C3D4E5 has quantity 1734.";
  const context = { bot: input.worker, user: input.user, depth: 0, signal: input.signal, origin: "user" as const };
  const saved = await save.run({ text: noteText }, context);
  assert.notEqual(saved.isError, true);
  const persisted = new DatabaseSync(process.env.DB_PATH!, { readOnly: true });
  try {
    const note = persisted.prepare("SELECT id, text, bot_id FROM memories WHERE bot_id = ?").get(input.worker.id);
    assert.ok(note); assert.equal(note.text, noteText); assert.equal(note.bot_id, input.worker.id);
  } finally { persisted.close(); }
  // A fresh tool context has no prior messages, browser response or in-process note cache.
  const recalled = await search.run({ query: "quote" }, { bot: bots.owned(input.user.id, input.worker.id)!, user: users.byId(input.user.id)!, depth: 0, signal: input.signal, origin: "user" });
  assert.ok(JSON.stringify(recalled.content).includes(noteText));
  const other = await search.run({ query: "quote" }, { ...context, bot: input.reviewer });
  assert.ok(!JSON.stringify(other.content).includes(noteText), "distinct bot memory does not leak");
});

test("an already cancelled run calls neither models nor browser, and a missing Chromium is an explicit failure", async () => {
  const input = fixture(); let calls = 0;
  const transportForBot = (): EvaluationTransport => ({ ref: `mock:${model}`, kind: "mock", outputTokenLimit: true, complete: async () => { calls++; return final("done"); } });
  const cancelled = await runQuoteJourney({ ...input, transportForBot, signal: AbortSignal.abort() });
  assert.equal(cancelled.results[0].failureCode, "aborted"); assert.equal(calls, 0);
  const previous = process.env.EVALUATION_CHROMIUM_PATH;
  process.env.EVALUATION_CHROMIUM_PATH = path.join(dataDir, "missing-chromium");
  try {
    const unavailable = await runQuoteJourney({ ...input, transportForBot });
    assert.equal(unavailable.results[0].failureCode, "browser_unavailable"); assert.equal(unavailable.results[0].passed, false);
    assert.equal(calls, 0);
  } finally { if (previous === undefined) delete process.env.EVALUATION_CHROMIUM_PATH; else process.env.EVALUATION_CHROMIUM_PATH = previous; }
});

test("ownership, fresh memory and offline recall are checked before model dispatch", async () => {
  const input = fixture(), other = fixture();
  const transportForBot = (): EvaluationTransport => { throw new Error("must not construct a model transport"); };
  await assert.rejects(runQuoteJourney({ ...input, transportForBot, reviewer: input.worker }), /distinct bots/);
  await assert.rejects(runQuoteJourney({ ...input, transportForBot, reviewer: other.reviewer }), /distinct bots/);
  const idle: EvaluationTransport = { ref: `mock:${model}`, kind: "mock", outputTokenLimit: true, complete: async () => { throw new Error("must not dispatch"); } };
  await assert.rejects(runQuoteJourney({ ...input, transportForBot: b => ({ ...idle, kind: b.id === input.worker.id ? "mock" : "api" }) }), /mix mock and live/);
  await assert.rejects(runQuoteJourney({ ...input, transportForBot: () => ({ ...idle, ref: "mock:substituted-model" }) }), /match the configured bot models/);
  memoryPrefs.setSemantic(input.user.id, true);
  await assert.rejects(runQuoteJourney({ ...input, transportForBot }), /semantic API/);
  memoryPrefs.setSemantic(input.user.id, false);
  memories.add(input.worker.id, "A pre-existing note", "chat");
  await assert.rejects(runQuoteJourney({ ...input, transportForBot }), /fresh qualification/);
});
