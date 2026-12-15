import type { Json } from "./evaluationReport";

/** Local consistency checks only. An imported file never attests to physical sound or a provider run. */
export const MAX_VOICE_EVALUATION_BYTES = 2 * 1024 * 1024;
export const MAX_VOICE_EVALUATION_REPORTS = 6;
export const VOICE_BENCHMARK_ID = "sklubot-fr-voice-qualification";
export const VOICE_REPORT_KIND = "sklubot.voice-evaluation";
type Obj = { [key: string]: Json };
export type VoiceImportErrorCode = "size" | "json" | "version" | "shape" | "inconsistent";
export class VoiceEvaluationImportError extends Error {
  code: VoiceImportErrorCode;
  constructor(code: VoiceImportErrorCode) { super(code); this.code = code; }
}
export type VoiceResult = "NOT_EXECUTED" | "PASS_LOCAL" | "PASS_PHYSICAL" | "FAIL" | "BLOCKED" | "SKIP";
export type VoiceMetric = "firstSoundMs" | "usefulResponseMs" | "bargeInStopMs";
export type VoiceMeasurementBasis = "acoustic-declared" | "software" | "unknown";
export interface VoiceTiming {
  firstSoundMs: number | null; usefulResponseMs: number | null; bargeInStopMs: number | null;
  invalid: boolean;
}
export interface VoiceTurn {
  caseId: string; trialId: string; cohort: string; result: VoiceResult;
  evidenceSha256: string | null; failureOrExclusionReason: string | null;
  timing: VoiceTiming; raw: Obj;
}
export interface VoiceMetricSummary { nValid: number; nMissing: number; p50Ms: number | null; p95Ms: number | null }
export interface VoiceCohortSummary {
  cohort: string; nRecorded: number; nAttempted: number; nValid: number;
  nFailed: number; nMissing: number; nBlocked: number; nSkipped: number; nNotExecuted: number;
  metrics: Record<VoiceMetric, VoiceMetricSummary | null>;
}
export interface VoiceEvaluationReport {
  schemaVersion: 1; kind: typeof VOICE_REPORT_KIND;
  benchmark: { id: string; version: string; language: "fr-FR" };
  evaluationMode: "conversation" | "tts" | "asr";
  runId: string; startedAtUtc: string | null; declaredStatus: VoiceResult;
  run: Obj; provenance: Json; turns: VoiceTurn[];
  diagnostics: { events: Obj[]; dropped: number } | null;
  measurementBasis: VoiceMeasurementBasis; measurementWarnings: string[];
  knownCost: number | null; costCurrency: string | null;
  cohorts: VoiceCohortSummary[];
}
const results: VoiceResult[] = ["NOT_EXECUTED", "PASS_LOCAL", "PASS_PHYSICAL", "FAIL", "BLOCKED", "SKIP"];
const isPass = (result: VoiceResult) => result === "PASS_LOCAL" || result === "PASS_PHYSICAL";
const fail = (code: VoiceImportErrorCode = "shape"): never => { throw new VoiceEvaluationImportError(code); };
const object = (value: Json | undefined): Obj => value !== null && typeof value === "object" && !Array.isArray(value) ? value : fail();
const text = (value: Json | undefined, max = 200): string => typeof value === "string" && value.trim().length > 0 && value.length <= max ? value : fail();
const maybeText = (value: Json | undefined, max = 64_000): string | null => value == null ? null : text(value, max);
const number = (value: Json | undefined, max = Number.MAX_SAFE_INTEGER): number => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? value : fail();
const maybeNumber = (value: Json | undefined): number | null => value == null ? null : number(value);
const list = (value: Json | undefined, max: number): Json[] => !Array.isArray(value) ? fail() : value.length > max ? fail("size") : value;
const hash = (value: Json | undefined): string | null => value == null ? null : /^[a-f0-9]{64}$/i.test(text(value, 64)) ? value as string : fail();
function status(value: Json | undefined): VoiceResult { const result = text(value); return results.includes(result as VoiceResult) ? result as VoiceResult : fail(); }
function cohort(value: Json | undefined): string {
  const name = text(value, 100);
  return /^(nominal|barge-in|cold-start|recovery:[a-z0-9][a-z0-9_-]{0,80})$/.test(name) ? name : fail();
}
function validateJson(value: unknown): asserts value is Json {
  let nodes = 0;
  const walk = (item: unknown, depth: number) => {
    if (++nodes > 100_000 || depth > 16) fail("size");
    if (item === null || typeof item === "boolean") return;
    if (typeof item === "string") { if (item.length > 64_000) fail("size"); return; }
    if (typeof item === "number") { if (!Number.isFinite(item)) fail(); return; }
    if (Array.isArray(item)) { if (item.length > 4096) fail("size"); item.forEach(v => walk(v, depth + 1)); return; }
    if (typeof item !== "object") return fail();
    const entries = Object.entries(item);
    if (entries.length > 200) fail("size");
    for (const [key, child] of entries) {
      if (key.length > 200 || ["__proto__", "constructor", "prototype"].includes(key)) fail();
      walk(child, depth + 1);
    }
  };
  walk(value, 0);
}

/** Nearest rank over valid observations; missing observations are never replaced with zero. */
export function voiceNearestRank(values: readonly number[], percentile: number): number | null {
  if (!(percentile > 0 && percentile <= 1)) throw new RangeError("Invalid percentile");
  const sorted = values.filter(v => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.ceil(percentile * sorted.length) - 1] : null;
}
function deriveTiming(raw: Obj): VoiceTiming {
  const end = maybeNumber(raw.humanSpeechEndMs), any = maybeNumber(raw.assistantAnyAudioStartMs);
  const content = maybeNumber(raw.assistantContentStartMs), interruption = maybeNumber(raw.humanInterruptionStartMs);
  const stopped = maybeNumber(raw.interruptedAssistantAudioEndMs);
  let invalid = false;
  const difference = (after: number | null, before: number | null) => {
    if (after === null || before === null) return null;
    if (after < before) { invalid = true; return null; }
    return after - before;
  };
  const firstSoundMs = difference(any, end), bargeInStopMs = difference(stopped, interruption);
  let usefulResponseMs = difference(content, end);
  if (content !== null && any !== null && content < any) { invalid = true; usefulResponseMs = null; }
  // Do not infer the first audible sound from a content timestamp or from a supplied aggregate.
  return { firstSoundMs, usefulResponseMs, bargeInStopMs, invalid };
}
function turnOf(value: Json): VoiceTurn {
  const raw = object(value), caseId = text(raw.caseId, 20);
  if (!/^FR-(0[1-9]|[12][0-9]|30)$/.test(caseId)) fail();
  const result = status(raw.result), group = cohort(raw.cohort);
  if (group === "barge-in" && !["FR-25", "FR-26"].includes(caseId)) fail("inconsistent");
  if (raw.oldAudioResumed != null && typeof raw.oldAudioResumed !== "boolean") fail();
  for (const key of ["humanReferenceTranscript", "recognizedTranscript", "spokenTtsTranscript", "authorizedEvidenceLocation"]) maybeText(raw[key]);
  return { caseId, trialId: text(raw.trialId), cohort: group, result,
    evidenceSha256: hash(raw.evidenceSha256), failureOrExclusionReason: maybeText(raw.failureOrExclusionReason),
    timing: deriveTiming(raw), raw };
}
function classifyMeasurement(measurement: Obj): { basis: VoiceMeasurementBasis; warnings: string[] } {
  const declared = measurement.basis ?? "unknown";
  if (!["acoustic-recording", "software-diagnostic", "unknown"].includes(String(declared))) fail();
  if (measurement.calibratedCommonClock != null && typeof measurement.calibratedCommonClock !== "boolean") fail();
  const method = maybeText(measurement.acousticCaptureMethod, 2000), origin = maybeText(measurement.clockOrigin, 2000);
  const sampleRate = maybeNumber(measurement.recordingSampleRateHz), uncertainty = maybeNumber(measurement.uncertaintyMs);
  const softwareClock = /audio\s*context|audiocontext|currenttime|performance\s*\.\s*now|chunk[- ]scheduled|playback[- ]stopped/i.test(`${method ?? ""} ${origin ?? ""}`);
  if (declared === "software-diagnostic" || softwareClock) return { basis: "software", warnings: ["software"] };
  if (declared === "acoustic-recording" && method && origin && sampleRate !== null && sampleRate > 0 && uncertainty !== null && measurement.calibratedCommonClock === true) {
    return { basis: "acoustic-declared", warnings: ["unattested"] };
  }
  return { basis: "unknown", warnings: ["incompleteMeasurement"] };
}
function summarizeCohort(turns: VoiceTurn[], mode: VoiceEvaluationReport["evaluationMode"]): VoiceCohortSummary {
  const group = turns[0].cohort, interruption = group === "barge-in";
  const relevant: VoiceMetric[] = mode !== "conversation" ? [] : interruption ? ["bargeInStopMs"] : ["firstSoundMs", "usefulResponseMs"];
  const primary: VoiceMetric | null = mode !== "conversation" ? null : interruption ? "bargeInStopMs" : "usefulResponseMs";
  const metric = (key: VoiceMetric): VoiceMetricSummary | null => {
    if (!relevant.includes(key)) return null;
    const valid = turns.filter(t => isPass(t.result) && !t.timing.invalid && t.raw.oldAudioResumed !== true
      && (primary === null || t.timing[primary] !== null) && t.timing[key] !== null).map(t => t.timing[key]!);
    return { nValid: valid.length, nMissing: turns.filter(t => t.timing[key] === null || t.timing.invalid).length,
      p50Ms: voiceNearestRank(valid, .5), p95Ms: voiceNearestRank(valid, .95) };
  };
  const incomplete = (t: VoiceTurn) => primary !== null && (t.timing[primary] === null || t.timing.invalid);
  return { cohort: group, nRecorded: turns.length,
    nAttempted: turns.filter(t => !["NOT_EXECUTED", "SKIP"].includes(t.result)).length,
    nValid: turns.filter(t => isPass(t.result) && !incomplete(t) && t.raw.oldAudioResumed !== true).length,
    nFailed: turns.filter(t => t.result === "FAIL" || (isPass(t.result) && (incomplete(t) || t.raw.oldAudioResumed === true))).length,
    nMissing: turns.filter(incomplete).length,
    nBlocked: turns.filter(t => t.result === "BLOCKED").length,
    nSkipped: turns.filter(t => t.result === "SKIP").length,
    nNotExecuted: turns.filter(t => t.result === "NOT_EXECUTED").length,
    metrics: { firstSoundMs: metric("firstSoundMs"), usefulResponseMs: metric("usefulResponseMs"), bargeInStopMs: metric("bargeInStopMs") } };
}

export function parseVoiceEvaluationReport(source: string): VoiceEvaluationReport {
  if (source.length > MAX_VOICE_EVALUATION_BYTES || new TextEncoder().encode(source).length > MAX_VOICE_EVALUATION_BYTES) fail("size");
  let value: unknown;
  try { value = JSON.parse(source); } catch { fail("json"); }
  validateJson(value);
  const raw = object(value);
  if (raw.schemaVersion !== 1 || raw.kind !== VOICE_REPORT_KIND) fail("version");
  const benchmark = object(raw.benchmark), run = object(raw.run), models = object(run.models);
  if (benchmark.id !== VOICE_BENCHMARK_ID || benchmark.language !== "fr-FR") fail("version");
  const mode = text(raw.evaluationMode);
  if (!["conversation", "tts", "asr"].includes(mode)) fail();
  const evaluationMode = mode as VoiceEvaluationReport["evaluationMode"];
  for (const name of ["hardware", "client", "measurement", "summary"]) object(run[name]);
  for (const name of ["asr", "llm", "tts"]) object(models[name]);
  const startedAtUtc = maybeText(run.startedAtUtc, 40);
  if (startedAtUtc !== null && (!/^\d{4}-\d{2}-\d{2}T.*Z$/.test(startedAtUtc) || !Number.isFinite(Date.parse(startedAtUtc)))) fail();
  if (run.candidateGitCommit != null && !/^[a-f0-9]{7,64}$/i.test(text(run.candidateGitCommit, 64))) fail();
  hash(run.workingTreePatchSha256);
  const client = object(run.client);
  if (client.physicalDevice != null && typeof client.physicalDevice !== "boolean") fail();
  const turns = list(raw.turns, 1500).map(turnOf);
  if (new Set(turns.map(t => t.trialId)).size !== turns.length) fail("inconsistent");
  const groups = [...new Set(turns.map(t => t.cohort))].sort();
  if (groups.length > 24) fail("size");
  if (run.cohort != null && turns.some(t => t.cohort !== cohort(run.cohort))) fail("inconsistent");
  const declaredStatus = status(run.status);
  if (isPass(declaredStatus) && !turns.length) fail("inconsistent");
  if (declaredStatus === "NOT_EXECUTED" && turns.some(t => t.result !== "NOT_EXECUTED" && t.result !== "SKIP")) fail("inconsistent");
  let diagnostics: VoiceEvaluationReport["diagnostics"] = null;
  if (raw.diagnostics != null) {
    const d = object(raw.diagnostics), dropped = number(d.dropped);
    if (!Number.isSafeInteger(dropped)) fail();
    diagnostics = { dropped, events: list(d.events, 4096).map(item => {
      const e = object(item); text(e.event, 100); number(e.atMs);
      return e;
    }) };
  }
  const measurement = classifyMeasurement(object(run.measurement)), summary = object(run.summary);
  if ((declaredStatus === "PASS_PHYSICAL" || turns.some(t => t.result === "PASS_PHYSICAL")) &&
    (measurement.basis !== "acoustic-declared" || client.physicalDevice !== true)) measurement.warnings.push("physicalClaim");
  const knownCost = maybeNumber(summary.knownCost), costCurrency = maybeText(summary.costCurrency, 3);
  if (costCurrency !== null && !/^[A-Z]{3}$/.test(costCurrency)) fail();
  return { schemaVersion: 1, kind: VOICE_REPORT_KIND,
    benchmark: { id: VOICE_BENCHMARK_ID, version: text(benchmark.version), language: "fr-FR" },
    evaluationMode, runId: text(run.runId), startedAtUtc, declaredStatus, run, provenance: raw.provenance ?? null,
    turns, diagnostics, measurementBasis: measurement.basis, measurementWarnings: measurement.warnings,
    knownCost, costCurrency, cohorts: groups.map(group => summarizeCohort(turns.filter(t => t.cohort === group), evaluationMode)) };
}

export type VoiceComparisonDifference = "incomplete" | "benchmark" | "mode" | "source" | "hardware" | "client" | "measurement" | "models" | "voice" | "cohorts";
function stable(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(",")}}`;
  return JSON.stringify(value);
}
const pick = (o: Obj, keys: string[]): Obj => Object.fromEntries(keys.map(key => [key, o[key] ?? null]));
export function voiceComparisonDifferences(a: VoiceEvaluationReport, b: VoiceEvaluationReport): VoiceComparisonDifference[] {
  const differences: VoiceComparisonDifference[] = [];
  const hardwareKeys = ["cpu", "ramGb", "gpu", "vramGb", "osVersion", "concurrentWorkloads"];
  const clientKeys = ["build", "surface", "deviceModel", "physicalDevice", "osVersion", "browserVersion", "microphone", "outputRoute", "networkCondition"];
  const measurementKeys = ["basis", "acousticCaptureMethod", "recordingSampleRateHz", "uncertaintyMs", "calibratedCommonClock", "normalizerVersion"];
  const voiceKeys = ["voiceId", "referenceAudioSha256", "settings", "nativeSampleRateHz", "transportSampleRateHz", "transportCodec", "fallbackOccurred"];
  const incomplete = (r: VoiceEvaluationReport) => {
    const hardware = object(r.run.hardware), client = object(r.run.client), tts = object(object(r.run.models).tts);
    const models = object(r.run.models);
    return r.measurementBasis === "unknown" || !r.turns.length || r.run.candidateGitCommit == null
      || r.run.environment == null || hardwareKeys.some(k => hardware[k] == null) || clientKeys.some(k => client[k] == null)
      || (r.evaluationMode === "conversation" && ["asr", "llm"].some(name => ["id", "revision", "runtimeVersion"].some(key => object(models[name])[key] == null)))
      || ["id", "revision", "runtimeVersion", "voiceId", "settings", "transportCodec", "nativeSampleRateHz", "transportSampleRateHz", "fallbackOccurred"].some(k => tts[k] == null);
  };
  if (incomplete(a) || incomplete(b)) differences.push("incomplete");
  const compare = (key: VoiceComparisonDifference, left: Json, right: Json) => { if (stable(left) !== stable(right)) differences.push(key); };
  compare("benchmark", a.benchmark, b.benchmark);
  compare("mode", a.evaluationMode, b.evaluationMode);
  compare("source", pick(a.run, ["candidateGitCommit", "workingTreePatchSha256", "environment"]), pick(b.run, ["candidateGitCommit", "workingTreePatchSha256", "environment"]));
  compare("hardware", pick(object(a.run.hardware), hardwareKeys), pick(object(b.run.hardware), hardwareKeys));
  compare("client", pick(object(a.run.client), clientKeys), pick(object(b.run.client), clientKeys));
  compare("measurement", { ...pick(object(a.run.measurement), measurementKeys), classified: a.measurementBasis }, { ...pick(object(b.run.measurement), measurementKeys), classified: b.measurementBasis });
  const am = object(a.run.models), bm = object(b.run.models);
  compare("models", { asr: am.asr, llm: am.llm }, { asr: bm.asr, llm: bm.llm });
  // The TTS candidate may differ. Voice, reference, settings, transport and all other conditions may not.
  compare("voice", pick(object(am.tts), voiceKeys), pick(object(bm.tts), voiceKeys));
  const trials = (r: VoiceEvaluationReport) => r.turns.map(t => `${t.cohort}/${t.caseId}`).sort();
  compare("cohorts", trials(a), trials(b));
  return differences;
}
