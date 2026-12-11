/** Local, bounded report reader. Imported reports are assertions, not provider attestations. */
export const MAX_EVALUATION_BYTES = 2 * 1024 * 1024;
export const MAX_EVALUATION_REPORTS = 6;
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type ObjectValue = { [key: string]: Json };
export type ImportErrorCode = "size" | "json" | "shape" | "version" | "inconsistent";
export class EvaluationImportError extends Error {
  code: ImportErrorCode;
  constructor(code: ImportErrorCode) { super(code); this.code = code; }
}
export interface EvaluationResult {
  id: string; repetition: number; passed: boolean; status: "passed" | "failed" | "error";
  category: string | null; latencyMs: number | null; checks: Record<string, boolean>;
  error: string | null; failureCode: string | null; finalReport: string | null;
  actual: Json; receipts: Json[]; delegatedTools: Json[]; artifacts: Json[];
}
export interface EvaluationCall {
  sequence: number; lane: string; ref: string; model: string | null; status: "ok" | "error";
  latencyMs: number; errorCode: string | null; costUsd: number | null;
  costSource: "reported" | "calculated" | "unknown";
  usage: { inputTokens: number; outputTokens: number; cachedTokens: number } | null;
}
export interface EvaluationReport {
  schemaVersion: 1; runId: string; mode: "live" | "mock-integration"; model: string; transport: string;
  fixtureVersion: string; fixtureDigest: string; fixtureInstanceHash: string | null; revision: string | null;
  startedAt: string; finishedAt: string; missions: string[]; repeat: number;
  scope: string; runtime: Json; configuration: Json; limits: ObjectValue; outputTokenLimitRequested: boolean;
  evidenceHash: string | null; source: Json; nativeCalls: Json[]; browser: Json;
  agents: { role: string; model: string; transport: string; configuration: Json }[];
  artifacts: Json[]; results: EvaluationResult[]; calls: EvaluationCall[];
  summary: ReturnType<typeof reportSummary>;
}
const fail = (code: ImportErrorCode = "shape"): never => { throw new EvaluationImportError(code); };
function object(value: Json | undefined): ObjectValue {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : fail();
}
function list(value: Json | undefined, max: number): Json[] {
  return Array.isArray(value) && value.length <= max ? value : fail();
}
function string(value: Json | undefined, max = 200): string {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : fail();
}
function nullableText(value: Json | undefined, max = 64_000): string | null {
  if (value === undefined || value === null) return null;
  return typeof value === "string" && value.length <= max ? value : fail();
}
function number(value: Json | undefined, max = Number.MAX_SAFE_INTEGER): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : fail();
}
function integer(value: Json | undefined, min: number, max: number): number {
  const n = number(value, max); return Number.isSafeInteger(n) && n >= min ? n : fail();
}
function boolean(value: Json | undefined): boolean { return typeof value === "boolean" ? value : fail(); }
function date(value: Json | undefined): string {
  const s = string(value, 40); return Number.isFinite(Date.parse(s)) ? s : fail();
}
function optionalList(value: Json | undefined, max: number): Json[] { return value === undefined ? [] : list(value, max); }

/** Limit nesting and strings before rendering arbitrary evidence; no HTML/URL is interpreted. */
function validateJson(value: unknown): asserts value is Json {
  let nodes = 0;
  const walk = (item: unknown, depth: number) => {
    if (++nodes > 60_000 || depth > 16) fail("size");
    if (item === null || typeof item === "boolean") return;
    if (typeof item === "string") { if (item.length > 64_000) fail("size"); return; }
    if (typeof item === "number") { if (!Number.isFinite(item)) fail(); return; }
    if (Array.isArray(item)) { if (item.length > 1500) fail("size"); item.forEach(v => walk(v, depth + 1)); return; }
    if (typeof item !== "object") return fail();
    const entries = Object.entries(item);
    if (entries.length > 200) fail("size");
    for (const [key, val] of entries) {
      if (key.length > 200 || ["__proto__", "prototype", "constructor"].includes(key)) fail();
      walk(val, depth + 1);
    }
  };
  walk(value, 0);
}
function resultOf(value: Json): EvaluationResult {
  const r = object(value), checks = object(r.checks);
  if (Object.values(checks).some(v => typeof v !== "boolean") || Object.keys(checks).length === 0) fail();
  const passed = boolean(r.passed), status = string(r.status);
  if (!["passed", "failed", "error"].includes(status)) fail();
  if ((status === "passed") !== passed || (passed && Object.values(checks).some(v => !v))) fail("inconsistent");
  const error = nullableText(r.error), failureCode = nullableText(r.failureCode, 100), finalReport = nullableText(r.finalReport);
  if (passed && (error || failureCode || !finalReport?.trim())) fail("inconsistent");
  return { id: string(r.id), repetition: integer(r.repetition ?? 1, 1, 10), passed,
    status: status as EvaluationResult["status"], category: nullableText(r.category, 100),
    latencyMs: r.latencyMs == null ? null : number(r.latencyMs, 3_600_000), checks: checks as Record<string, boolean>,
    error, failureCode, finalReport,
    actual: r.actual ?? null, receipts: optionalList(r.receipts, 200), delegatedTools: optionalList(r.delegatedTools, 200), artifacts: optionalList(r.artifacts, 100) };
}
function callOf(value: Json): EvaluationCall {
  const c = object(value), status = string(c.status), source = string(c.costSource);
  if (!["ok", "error"].includes(status) || !["reported", "calculated", "unknown"].includes(source)) fail();
  const costUsd = c.costUsd === null ? null : number(c.costUsd, 1_000_000_000);
  if ((source === "unknown") !== (costUsd === null)) fail("inconsistent");
  let usage: EvaluationCall["usage"] = null;
  if (c.usage !== null) {
    const u = object(c.usage);
    usage = { inputTokens: integer(u.inputTokens, 0, Number.MAX_SAFE_INTEGER), outputTokens: integer(u.outputTokens, 0, Number.MAX_SAFE_INTEGER), cachedTokens: integer(u.cachedTokens, 0, Number.MAX_SAFE_INTEGER) };
    if (usage.cachedTokens > usage.inputTokens) fail("inconsistent");
  }
  return { sequence: integer(c.sequence, 1, 1000), lane: string(c.lane), ref: string(c.ref), model: nullableText(c.model, 200),
    status: status as EvaluationCall["status"], latencyMs: number(c.latencyMs, 3_600_000), errorCode: nullableText(c.errorCode, 100),
    costUsd, costSource: source as EvaluationCall["costSource"], usage };
}

function limitsOf(value: Json | undefined): ObjectValue {
  const limits = object(value);
  for (const key of ["maxCalls", "maxOutputTokens", "maxContextChars", "maxToolCalls", "timeoutMs", "runTimeoutMs"]) {
    integer(limits[key], 1, Number.MAX_SAFE_INTEGER);
  }
  if (limits.maxCostUsd !== undefined && number(limits.maxCostUsd, 1_000_000_000) === 0) fail();
  return limits;
}

/** Reject contradictory success claims; this is consistency checking, not provider attestation. */
function successfulEvidence(results: EvaluationResult[], calls: EvaluationCall[], raw: ObjectValue, nativeCalls: Json[]) {
  const passing = results.filter(result => result.passed);
  if (!passing.length && !calls.some(call => call.status === "ok")) return;
  const prefix = (result: EvaluationResult) => result.id === "quote-journey" ? "quote-journey" : `${result.id}/${result.repetition}`;
  const scoped = calls.some(call => results.some(result => call.lane === prefix(result) || call.lane.startsWith(`${prefix(result)}/`)));
  for (const result of passing) {
    if (!calls.some(call => call.status === "ok" && (!scoped || (result.id === "quote-journey"
      ? call.lane.startsWith("quote-journey/worker/") : call.lane === prefix(result))))) fail("inconsistent");
  }
  // Generic reports may omit native evidence. The local runtime must retain a compatible
  // completed subprocess for each received response, in invocation order.
  if (raw.runtime !== "local-qualification") return;
  if (raw.nativeCalls === undefined) fail("inconsistent");
  const native = nativeCalls.map(object);
  if (native.some((trace, i) => trace.sequence !== i + 1)) fail("inconsistent");
  let positions = new Set([0]);
  for (const call of calls) {
    const next = new Set<number>();
    const botId = /^quote-journey\/(?:worker|reviewer)\/(.+)$/.exec(call.lane)?.[1];
    for (const index of positions) {
      // Pre-spawn failures have no trace; completed CLI replies may still fail JSON validation.
      if (call.status === "error") next.add(index);
      const trace = native[index];
      if (trace && trace.requestedModel === call.ref && (!botId || trace.botId === botId)
        && (call.status === "error" || (trace.terminal === "completed" && trace.exitCode === 0 && trace.failure == null))) next.add(index + 1);
    }
    if (!next.size) fail("inconsistent");
    positions = next;
  }
  if (!positions.has(native.length)) fail("inconsistent");
}

/** Never trust a report's aggregate: derive it from its bounded per-mission/per-call records. */
export function reportSummary(results: EvaluationResult[], calls: EvaluationCall[]) {
  const known = calls.filter(c => c.costUsd !== null), times = calls.map(c => c.latencyMs).sort((a, b) => a - b);
  const passed = results.filter(r => r.passed).length;
  return { total: results.length, passed, failed: results.length - passed, passRate: results.length ? passed / results.length : null,
    modelCalls: calls.length, successfulCalls: calls.filter(c => c.status === "ok").length,
    measuredCostUsd: known.length ? known.reduce((sum, c) => sum + c.costUsd!, 0) : null,
    costKnownCalls: known.length, costComplete: calls.length > 0 && known.length === calls.length,
    usageKnownCalls: calls.filter(c => c.usage !== null).length,
    meanCallLatencyMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    p95CallLatencyMs: times.length ? times[Math.ceil(times.length * 0.95) - 1] : null };
}

export function parseEvaluationReport(text: string): EvaluationReport {
  if (text.length > MAX_EVALUATION_BYTES || new TextEncoder().encode(text).length > MAX_EVALUATION_BYTES) fail("size");
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { fail("json"); }
  validateJson(raw);
  const r = object(raw);
  if (r.schemaVersion !== 1) fail("version");
  const mode = string(r.mode), results = list(r.results, 600).map(resultOf), calls = list(r.calls, 1000).map(callOf);
  if (!["live", "mock-integration"].includes(mode) || !results.length) fail();
  const missions = list(r.missions, 60).map(v => string(v)), repeat = integer(r.repeat, 1, 10);
  if (!missions.length || new Set(missions).size !== missions.length || results.length !== missions.length * repeat) fail("inconsistent");
  const ids = new Set<string>();
  for (const result of results) {
    const id = `${result.id}/${result.repetition}`;
    if (!missions.includes(result.id) || result.repetition > repeat || ids.has(id)) fail("inconsistent");
    ids.add(id);
  }
  if (calls.some((c, i) => c.sequence !== i + 1)) fail("inconsistent");
  const nativeCalls = optionalList(r.nativeCalls, 1000);
  successfulEvidence(results, calls, r, nativeCalls);
  const startedAt = date(r.startedAt), finishedAt = date(r.finishedAt);
  if (Date.parse(finishedAt) < Date.parse(startedAt)) fail("inconsistent");
  const fixtureDigest = string(r.fixtureDigest, 64);
  if (!/^[a-f0-9]{64}$/.test(fixtureDigest)) fail();
  const fixtureInstanceHash = nullableText(r.fixtureInstanceHash, 64);
  if (fixtureInstanceHash !== null && !/^[a-f0-9]{64}$/.test(fixtureInstanceHash)) fail();
  const evidenceHash = nullableText(r.evidenceHash, 64);
  if (evidenceHash !== null && !/^[a-f0-9]{64}$/.test(evidenceHash)) fail();
  const agents = optionalList(r.agents, 20).map(value => {
    const agent = object(value); return { role: string(agent.role), model: string(agent.model), transport: string(agent.transport), configuration: agent.configuration ?? null };
  });
  return { schemaVersion: 1, runId: string(r.runId), mode: mode as EvaluationReport["mode"], model: string(r.model), transport: string(r.transport),
    fixtureVersion: string(r.fixtureVersion), fixtureDigest, fixtureInstanceHash, revision: nullableText(r.revision, 100), startedAt, finishedAt,
    missions, repeat, scope: string(r.scope, 2000), runtime: r.runtime ?? null, configuration: r.configuration ?? null,
    limits: limitsOf(r.limits), outputTokenLimitRequested: boolean(r.outputTokenLimitRequested), evidenceHash,
    source: r.source ?? null, nativeCalls, browser: r.browser ?? null, agents,
    artifacts: optionalList(r.artifacts, 100), results, calls, summary: reportSummary(results, calls) };
}

const canonical = (value: Json): string => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
export type ComparisonDifference = "fixture" | "missions" | "limits" | "configuration" | "protocol" | "mode";
// The primary model is the compared variable; a changed reviewer is an additional condition.
const agentConditions = (report: EvaluationReport) => report.agents.map(agent => ({ ...agent,
  model: agent.role === "worker" && agent.model === report.model ? "[evaluated model]" : agent.model }));
const sourceConditions = (report: EvaluationReport): Json => {
  const source = report.source;
  if (source === null || typeof source !== "object" || Array.isArray(source)) return source;
  return { revision: source.revision ?? null, dirty: source.dirty ?? null, hashes: source.hashes ?? null };
};
export function comparisonDifferences(a: EvaluationReport, b: EvaluationReport): ComparisonDifference[] {
  const different: ComparisonDifference[] = [];
  if (a.fixtureVersion !== b.fixtureVersion || a.fixtureDigest !== b.fixtureDigest || a.fixtureInstanceHash !== b.fixtureInstanceHash) different.push("fixture");
  if (a.repeat !== b.repeat || canonical(a.missions) !== canonical(b.missions)) different.push("missions");
  if (canonical(a.limits) !== canonical(b.limits)) different.push("limits");
  if (canonical(a.configuration) !== canonical(b.configuration)) different.push("configuration");
  if (a.transport !== b.transport || a.outputTokenLimitRequested !== b.outputTokenLimitRequested || a.scope !== b.scope || canonical(a.runtime) !== canonical(b.runtime)
    || a.revision !== b.revision || canonical(sourceConditions(a)) !== canonical(sourceConditions(b))
    || canonical(a.browser) !== canonical(b.browser) || canonical(agentConditions(a)) !== canonical(agentConditions(b))) different.push("protocol");
  if (a.mode !== b.mode) different.push("mode");
  return different;
}
