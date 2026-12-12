import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { comparisonDifferences, EvaluationImportError, MAX_EVALUATION_BYTES, parseEvaluationReport } from "../src/lib/evaluationReport.ts";

// Test data only. The dashboard starts empty and never imports this fixture.
function fixture() {
  return {
    schemaVersion: 1, runId: "parser-test", mode: "mock-integration", model: "mock:test", transport: "mock",
    fixtureVersion: "test-v1", fixtureDigest: "a".repeat(64), revision: null,
    startedAt: "2026-01-01T10:00:00.000Z", finishedAt: "2026-01-01T10:00:01.000Z",
    scope: "Parser regression fixture; not a model evaluation.", missions: ["file-create"], repeat: 1,
    configuration: { effort: "low", context: "Fixture only" }, outputTokenLimitRequested: true,
    limits: { maxCalls: 4, maxOutputTokens: 512, maxContextChars: 50_000, maxToolCalls: 10, timeoutMs: 60_000, runTimeoutMs: 300_000 },
    results: [{ id: "file-create", repetition: 1, status: "passed", passed: true,
      checks: { outcome: true, prerequisites: true, permissions: true, completed: true },
      receipts: [{ sequence: 1, name: "write_file", status: "ok", args: { path: "test.txt" }, output: { bytes: 5 } }],
      actual: { content: "hello" }, latencyMs: 500, finalReport: "File created.", failureCode: null }],
    calls: [{ sequence: 1, lane: "main", ref: "mock:test", model: "mock:test", status: "ok", errorCode: null,
      latencyMs: 500, usage: { inputTokens: 20, outputTokens: 10, cachedTokens: 3 }, costUsd: null, costSource: "unknown" }],
    summary: { total: 999, passed: 999, measuredCostUsd: 0, costComplete: true },
  };
}
const parse = report => parseEvaluationReport(JSON.stringify(report));
const rejects = (report, code) => assert.throws(() => parse(report), error => error instanceof EvaluationImportError && error.code === code);

test("parses the recorded mission and derives totals instead of trusting supplied aggregates", () => {
  const report = parse(fixture());
  assert.equal(report.mode, "mock-integration");
  assert.equal(report.summary.total, 1);
  assert.equal(report.summary.passed, 1);
  assert.equal(report.summary.modelCalls, 1);
  assert.equal(report.summary.usageKnownCalls, 1);
  assert.equal(report.results[0].receipts[0].name, "write_file");
});

test("unknown subscription cost remains unknown while declared zero stays a measured zero", () => {
  const raw = fixture(); raw.mode = "live"; raw.transport = "subscription"; raw.model = "codex:test";
  const unknown = parse(raw);
  assert.equal(unknown.summary.measuredCostUsd, null);
  assert.equal(unknown.summary.costComplete, false);
  assert.equal(unknown.summary.costKnownCalls, 0);
  raw.calls[0].costUsd = 0; raw.calls[0].costSource = "reported";
  const known = parse(raw);
  assert.equal(known.summary.measuredCostUsd, 0);
  assert.equal(known.summary.costComplete, true);
});

test("partial telemetry is counted explicitly and failed calls contribute to latency", () => {
  const raw = fixture();
  raw.calls[0].costUsd = 0.000015; raw.calls[0].costSource = "calculated";
  raw.calls.push({ ...raw.calls[0], sequence: 2, status: "error", errorCode: "timeout", latencyMs: 5000,
    usage: null, costUsd: null, costSource: "unknown" });
  const report = parse(raw);
  assert.equal(report.summary.measuredCostUsd, 0.000015);
  assert.equal(report.summary.costKnownCalls, 1);
  assert.equal(report.summary.costComplete, false);
  assert.equal(report.summary.usageKnownCalls, 1);
  assert.equal(report.summary.successfulCalls, 1);
  assert.equal(report.summary.p95CallLatencyMs, 5000);
  assert.equal(report.summary.meanCallLatencyMs, 2750);
});

test("zero-call failed missions do not invent latency or free usage", () => {
  const raw = fixture(); raw.calls = []; Object.assign(raw.results[0], { passed: false, status: "error", failureCode: "setup", error: "Unavailable" });
  const report = parse(raw);
  assert.equal(report.summary.failed, 1);
  assert.equal(report.summary.measuredCostUsd, null);
  assert.equal(report.summary.costComplete, false);
  assert.equal(report.summary.p95CallLatencyMs, null);
  assert.equal(report.results[0].error, "Unavailable");
});

test("fails closed on malformed JSON, unsupported versions and missing limits", () => {
  assert.throws(() => parseEvaluationReport("{"), error => error.code === "json");
  const raw = fixture(); raw.schemaVersion = 2; rejects(raw, "version");
  raw.schemaVersion = 1; raw.limits = {}; rejects(raw, "shape");
});

test("enforces byte, string, nesting and collection bounds before rendering", () => {
  assert.throws(() => parseEvaluationReport(" ".repeat(MAX_EVALUATION_BYTES + 1)), error => error.code === "size");
  assert.throws(() => parseEvaluationReport('"' + "é".repeat(MAX_EVALUATION_BYTES / 2) + '"'), error => error.code === "size");
  const long = fixture(); long.results[0].finalReport = "x".repeat(64_001); rejects(long, "size");
  const deep = fixture(); let nested = {}; deep.results[0].actual = nested;
  for (let i = 0; i < 17; i++) { nested.child = {}; nested = nested.child; }
  rejects(deep, "size");
  const many = fixture(); many.artifacts = Array(1501).fill(null); rejects(many, "size");
});

test("rejects prototype keys and non-finite numeric input", () => {
  const json = JSON.stringify(fixture()).replace('"actual":{"content":"hello"}', '"actual":{"__proto__":{"polluted":true}}');
  assert.throws(() => parseEvaluationReport(json), error => error.code === "shape");
  assert.equal({}.polluted, undefined);
  const infinity = JSON.stringify(fixture()).replace('"latencyMs":500', '"latencyMs":1e999');
  assert.throws(() => parseEvaluationReport(infinity), error => error.code === "shape");
});

test("rejects a passing claim with failed checks or contradictory status", () => {
  const raw = fixture(); raw.results[0].checks.permissions = false; rejects(raw, "inconsistent");
  raw.results[0].checks.permissions = true; raw.results[0].status = "failed"; rejects(raw, "inconsistent");
  raw.results[0].status = "passed"; raw.results[0].checks = {}; rejects(raw, "shape");
});

test("passing missions cannot retain errors or omit a nonempty final report", () => {
  for (const change of [{ error: "Transport failed" }, { failureCode: "transport_error" },
    { finalReport: null }, { finalReport: undefined }, { finalReport: "" }, { finalReport: " \n " }]) {
    const raw = fixture(); Object.assign(raw.results[0], change); rejects(raw, "inconsistent");
  }
});

test("passing missions need a received response, including their own lane when recorded", () => {
  const none = fixture(); none.calls = []; rejects(none, "inconsistent");
  const failed = fixture(); Object.assign(failed.calls[0], { status: "error", errorCode: "transport_error" });
  rejects(failed, "inconsistent");
  const scoped = fixture(); scoped.missions.push("file-repair");
  scoped.results.push({ ...structuredClone(scoped.results[0]), id: "file-repair" });
  scoped.calls[0].lane = "file-create/1";
  rejects(scoped, "inconsistent");
  scoped.calls.push({ ...scoped.calls[0], sequence: 2, lane: "file-repair/1" });
  assert.equal(parse(scoped).summary.passed, 2);
});

test("optional evidence hashes must have the generated SHA-256 format without claiming verification", () => {
  for (const hash of ["not-a-sha256", "g".repeat(64), "a".repeat(63), "a".repeat(65)]) {
    const raw = fixture(); raw.evidenceHash = hash; rejects(raw, "shape");
  }
  for (const hash of [undefined, null, "a".repeat(64)]) {
    const raw = fixture(); raw.evidenceHash = hash;
    assert.equal(parse(raw).evidenceHash, hash ?? null);
  }
});

// Explicitly simulated evidence; no CLI, process, model or live report is produced.
function localFixture() {
  const raw = fixture();
  Object.assign(raw, { runtime: "local-qualification", model: "claude-code:parser-test", transport: "subscription" });
  Object.assign(raw.calls[0], { lane: "file-create/1", ref: raw.model, model: "parser-test", usage: null });
  raw.nativeCalls = [{ sequence: 1, botId: "parser-worker", requestedModel: raw.model,
    terminal: "completed", exitCode: 0, failure: null, usage: null, events: [] }];
  return raw;
}

test("local successes cannot contradict explicit native terminal, exit or model evidence", () => {
  assert.equal(parse(localFixture()).summary.passed, 1);
  for (const change of [{ terminal: "failed" }, { terminal: "pending" }, { exitCode: 1 }, { exitCode: null },
    { failure: "permission_denied" }, { requestedModel: "claude-code:another-model" }, { sequence: 2 }]) {
    const raw = localFixture(); Object.assign(raw.nativeCalls[0], change); rejects(raw, "inconsistent");
  }
  const missing = localFixture(); missing.nativeCalls = []; rejects(missing, "inconsistent");
  delete missing.nativeCalls; rejects(missing, "inconsistent");
  // A received call still needs its native trace when the mission itself fails.
  Object.assign(missing.results[0], { passed: false, status: "failed", checks: { outcome: false } });
  rejects(missing, "inconsistent");
});

test("native matching allows pre-spawn failures and rejected actions without losing later successes", () => {
  const preSpawn = localFixture(); preSpawn.nativeCalls = [];
  Object.assign(preSpawn.results[0], { passed: false, status: "error", checks: { completed: false },
    finalReport: null, failureCode: "transport_error" });
  Object.assign(preSpawn.calls[0], { status: "error", errorCode: "transport_error" });
  assert.equal(parse(preSpawn).summary.failed, 1, "a failed spawn need not invent a native trace");
  const raw = localFixture();
  raw.missions.unshift("permission");
  raw.results.unshift({ ...structuredClone(raw.results[0]), id: "permission", passed: false, status: "error",
    checks: { completed: false }, finalReport: null, failureCode: "transport_error" });
  raw.calls.unshift({ ...raw.calls[0], lane: "permission/1", status: "error", errorCode: "transport_error" });
  raw.calls[1].sequence = 2;
  assert.equal(parse(raw).summary.passed, 1, "a pre-spawn failure has no native trace");
  raw.nativeCalls.push({ ...raw.nativeCalls[0], sequence: 2 });
  assert.equal(parse(raw).summary.passed, 1, "a completed native reply can still fail the JSON action protocol");
  raw.nativeCalls[0].terminal = "failed"; raw.nativeCalls[0].failure = "permission_denied"; raw.nativeCalls[0].exitCode = 1;
  assert.equal(parse(raw).summary.failed, 1, "failed mission traces are not required to succeed");
});

test("quote native responses must belong to the bot identified by the recorded lane", () => {
  const raw = localFixture(); raw.missions = ["quote-journey"]; raw.results[0].id = "quote-journey";
  raw.calls[0].lane = "quote-journey/worker/parser-worker";
  assert.equal(parse(raw).summary.passed, 1);
  raw.nativeCalls[0].botId = "parser-reviewer";
  rejects(raw, "inconsistent");
});

test("successful missions may recover from a failed tool receipt", () => {
  const raw = localFixture();
  raw.results[0].receipts.unshift({ sequence: 1, name: "read", status: "error", error: "File did not exist" });
  raw.results[0].receipts[1].sequence = 2;
  assert.equal(parse(raw).summary.passed, 1);
  assert.equal(parse(raw).results[0].receipts[0].status, "error");
});

test("the committed native failure remains importable with unknown consumption and cost", async () => {
  const report = parseEvaluationReport(await readFile(new URL("../../docs/intelligence/runs/2026-12-07/codex-file-create-2026-12-07-01.json", import.meta.url), "utf8"));
  assert.equal(report.summary.passed, 0);
  assert.equal(report.summary.failed, 1);
  assert.equal(report.summary.successfulCalls, 0);
  assert.equal(report.summary.measuredCostUsd, null);
  assert.equal(report.summary.usageKnownCalls, 0);
  assert.equal(report.nativeCalls[0].terminal, "failed");
});

test("requires each selected mission and repetition exactly once", () => {
  const raw = fixture(); raw.repeat = 2; rejects(raw, "inconsistent");
  raw.results.push(structuredClone(raw.results[0])); rejects(raw, "inconsistent");
  raw.results[1].repetition = 2;
  assert.equal(parse(raw).summary.total, 2);
  raw.results[1].id = "other-mission"; rejects(raw, "inconsistent");
});

test("rejects missing call order, negative costs, conflicting sources and impossible token usage", () => {
  const unordered = fixture(); unordered.calls[0].sequence = 2; rejects(unordered, "inconsistent");
  const negative = fixture(); negative.calls[0].costUsd = -1; rejects(negative, "shape");
  const source = fixture(); source.calls[0].costUsd = 0.2; rejects(source, "inconsistent");
  const cached = fixture(); cached.calls[0].usage.cachedTokens = 100; rejects(cached, "inconsistent");
  const fractional = fixture(); fractional.calls[0].usage.inputTokens = 1.5; rejects(fractional, "shape");
});

test("rejects backward timestamps and invalid fixture digests", () => {
  const raw = fixture(); raw.finishedAt = "2025-01-01T10:00:00.000Z"; rejects(raw, "inconsistent");
  raw.finishedAt = "2026-01-01T10:00:01.000Z"; raw.fixtureDigest = "not-a-hash"; rejects(raw, "shape");
});

test("retains tool evidence, artifact paths and hostile-looking text as inert data", () => {
  const raw = fixture(); raw.results[0].finalReport = '<img src="https://example.test/collect" onerror="fetch(\'/secret\')">';
  raw.artifacts = [{ path: "../private/file.png", url: "javascript:alert(1)", sha256: "b".repeat(64) }];
  const report = parse(raw);
  assert.equal(report.results[0].finalReport, raw.results[0].finalReport);
  assert.deepEqual(report.artifacts, raw.artifacts);
});

test("preserves bounded native failure diagnostics and declared source provenance", () => {
  const raw = fixture();
  raw.nativeCalls = [{ sequence: 1, terminal: "failed", failure: "permission_denied", events: [],
    diagnostics: { stderrClassification: "permission_denied", keywords: ["daemon", "permissions"] } }];
  raw.source = { revision: "example", dirty: true, hashes: { "server/src/evaluation/agent.ts": "c".repeat(64) } };
  const report = parse(raw);
  assert.deepEqual(report.nativeCalls, raw.nativeCalls);
  assert.deepEqual(report.source, raw.source);
  assert.equal(report.summary.modelCalls, 1, "native diagnostics are not counted as extra model calls");
  raw.nativeCalls = Array(1001).fill({}); rejects(raw, "shape");
});

test("compares distinct models only when recorded evaluation conditions match", () => {
  const first = fixture(), second = fixture(); second.runId = "other"; second.model = "other:test";
  second.configuration = { context: "Fixture only", effort: "low" };
  second.limits = Object.fromEntries(Object.entries(second.limits).reverse());
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), []);
});

test("identifies each comparison mismatch instead of presenting a ranking", () => {
  const baseline = parse(fixture());
  const cases = [
    ["fixture", raw => { raw.fixtureDigest = "b".repeat(64); }],
    ["fixture", raw => { raw.fixtureInstanceHash = "b".repeat(64); }],
    ["missions", raw => { raw.repeat = 2; raw.results.push({ ...raw.results[0], repetition: 2 }); }],
    ["limits", raw => { raw.limits.maxCalls = 5; }],
    ["configuration", raw => { raw.configuration.effort = "high"; }],
    ["protocol", raw => { raw.outputTokenLimitRequested = false; }],
    ["protocol", raw => { raw.runtime = { browser: "chromium" }; }],
    ["protocol", raw => { raw.browser = { engine: "Chromium", version: "test" }; }],
    ["protocol", raw => { raw.revision = "different-revision"; }],
    ["protocol", raw => { raw.source = { revision: "example", hashes: {} }; }],
    ["protocol", raw => { raw.transport = "subscription"; }],
    ["mode", raw => { raw.mode = "live"; }],
  ];
  for (const [reason, change] of cases) {
    const raw = fixture(); change(raw);
    assert.deepEqual(comparisonDifferences(baseline, parse(raw)), [reason]);
  }
});

test("quote comparisons retain reviewer conditions while allowing the primary model to differ", () => {
  const first = fixture();
  first.agents = [{ role: "worker", model: first.model, transport: "mock", botId: "first-worker" },
    { role: "reviewer", model: "mock:reviewer", transport: "mock", botId: "first-reviewer", configuration: { effort: "low" } }];
  const second = structuredClone(first); second.runId = "other"; second.model = "mock:other";
  second.agents[0].model = second.model; second.agents[0].botId = "other-worker"; second.agents[1].botId = "other-reviewer";
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), [], "ephemeral bot IDs are not settings");
  second.agents[1].model = "mock:different-reviewer";
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), ["protocol"]);
  second.agents[1].model = "mock:reviewer"; second.agents[1].configuration.effort = "high";
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), ["protocol"]);
});

test("different dirty source hashes cannot be compared even with the same base revision", () => {
  const first = fixture(); first.revision = "same-base";
  first.source = { revision: first.revision, dirty: true, hashes: { "bridge.ts": "a".repeat(64) } };
  const second = structuredClone(first); second.runId = "other";
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), []);
  second.source.hashes["bridge.ts"] = "b".repeat(64);
  assert.deepEqual(comparisonDifferences(parse(first), parse(second)), ["protocol"]);
});
