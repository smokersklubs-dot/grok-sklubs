import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MAX_VOICE_EVALUATION_BYTES, parseVoiceEvaluationReport, voiceComparisonDifferences,
  VoiceEvaluationImportError, voiceNearestRank } from "../src/lib/voiceEvaluationReport.ts";
import { getVoiceEvaluationCopy } from "../src/lib/voiceEvaluationCopy.ts";

const benchmark = JSON.parse(await readFile(new URL("../../docs/voice/fr-benchmark.json", import.meta.url), "utf8"));
// Every measurement in this fixture is synthetic parser input, never a hardware/provider qualification.
function fixture() {
  const run = structuredClone(benchmark.runTemplate);
  Object.assign(run, { runId: "synthetic-parser-only", status: "PASS_LOCAL", startedAtUtc: "2026-12-14T10:00:00Z",
    candidateGitCommit: "a".repeat(40), environment: "parser-fixture", cohort: null });
  Object.assign(run.hardware, { cpu: "test CPU", ramGb: 8, gpu: "none", vramGb: 0, osVersion: "test OS", concurrentWorkloads: "none" });
  Object.assign(run.client, { build: "test", surface: "web", deviceModel: "test", physicalDevice: false,
    osVersion: "test", browserVersion: "test", microphone: "test", outputRoute: "test", networkCondition: "loopback" });
  for (const model of Object.values(run.models)) Object.assign(model, { id: "test model", revision: "test revision", runtimeVersion: "test runtime" });
  Object.assign(run.models.tts, { voiceId: "test voice", settings: {}, nativeSampleRateHz: 24000,
    transportSampleRateHz: 24000, transportCodec: "pcm", fallbackOccurred: false });
  Object.assign(run.measurement, { basis: "acoustic-recording", calibratedCommonClock: true,
    acousticCaptureMethod: "synthetic test capture", clockOrigin: "synthetic test clock", recordingSampleRateHz: 48000, uncertaintyMs: 1 });
  const turns = Array.from({ length: 10 }, (_, i) => ({ ...structuredClone(benchmark.turnResultTemplate),
    trialId: `synthetic-${i + 1}`, caseId: `FR-${String(i + 1).padStart(2, "0")}`, cohort: "nominal", result: "PASS_LOCAL",
    humanSpeechEndMs: 10_000, assistantAnyAudioStartMs: 10_050 + i * 50, assistantContentStartMs: 10_100 + i * 100,
    firstSoundMs: 0, usefulResponseMs: 0,
  }));
  return { schemaVersion: 1, kind: "sklubot.voice-evaluation", benchmark: { id: benchmark.id, version: benchmark.version, language: benchmark.language },
    evaluationMode: "conversation", provenance: { fixture: "Synthetic parser data only; no physical evidence." }, run, turns };
}
const parse = value => parseVoiceEvaluationReport(JSON.stringify(value));
const rejects = (value, code) => assert.throws(() => parse(value), e => e instanceof VoiceEvaluationImportError && e.code === code);

test("uses the committed protocol contract and recomputes nearest-rank percentiles from timestamps", () => {
  const raw = fixture(); Object.assign(raw.run.summary, { usefulResponseP50Ms: 0, usefulResponseP95Ms: 0, nValid: 999 });
  const report = parse(raw), cohort = report.cohorts[0];
  assert.equal(report.benchmark.id, benchmark.id);
  assert.deepEqual(cohort.metrics.usefulResponseMs, { nValid: 10, nMissing: 0, p50Ms: 500, p95Ms: 1000 });
  assert.equal(cohort.metrics.firstSoundMs.p95Ms, 500);
  assert.equal(cohort.nValid, 10);
  assert.equal(voiceNearestRank([10, 20, 30], .5), 20);
  assert.equal(voiceNearestRank([], .95), null);
  assert.throws(() => voiceNearestRank([1], 0), RangeError);
});

test("failures and missing useful responses never become zero latency or a successful trial", () => {
  const raw = fixture();
  raw.turns[0].result = "FAIL";
  raw.turns[0].assistantAnyAudioStartMs = raw.turns[0].humanSpeechEndMs;
  raw.turns[0].assistantContentStartMs = raw.turns[0].humanSpeechEndMs;
  raw.turns[1].assistantContentStartMs = null;
  raw.turns[2].oldAudioResumed = true;
  const group = parse(raw).cohorts[0];
  assert.equal(group.nFailed, 3);
  assert.equal(group.nMissing, 1);
  assert.equal(group.nValid, 7);
  assert.equal(group.metrics.usefulResponseMs.nValid, 7);
  assert.equal(group.metrics.usefulResponseMs.p50Ms, 700);
  const missing = fixture(); missing.turns.forEach(t => { t.assistantContentStartMs = null; });
  assert.equal(parse(missing).cohorts[0].metrics.usefulResponseMs.p95Ms, null);
  assert.equal(parse(missing).cohorts[0].nFailed, 10);
});

test("blocked, skipped and not-executed records remain visible without numerical imputation", () => {
  const raw = fixture(); raw.run.status = "BLOCKED";
  raw.turns = raw.turns.slice(0, 3);
  ["BLOCKED", "SKIP", "NOT_EXECUTED"].forEach((result, i) => {
    Object.assign(raw.turns[i], { result, humanSpeechEndMs: null, assistantContentStartMs: null, assistantAnyAudioStartMs: null });
  });
  const group = parse(raw).cohorts[0];
  assert.equal(group.nRecorded, 3); assert.equal(group.nAttempted, 1);
  assert.equal(group.nBlocked, 1); assert.equal(group.nSkipped, 1); assert.equal(group.nNotExecuted, 1);
  assert.equal(group.nMissing, 3); assert.equal(group.metrics.usefulResponseMs.p50Ms, null);
});

test("nominal, interruption, recovery and cold cohorts never share percentiles", () => {
  const raw = fixture();
  raw.turns.push({ ...raw.turns[0], trialId: "interrupt", caseId: "FR-25", cohort: "barge-in",
    humanInterruptionStartMs: 20_000, interruptedAssistantAudioEndMs: 20_240 });
  raw.turns.push({ ...raw.turns[0], trialId: "cold", cohort: "cold-start", assistantContentStartMs: 15_000 });
  raw.turns.push({ ...raw.turns[0], trialId: "recovery", cohort: "recovery:bluetooth", assistantContentStartMs: 13_000 });
  const groups = Object.fromEntries(parse(raw).cohorts.map(g => [g.cohort, g]));
  assert.equal(groups.nominal.metrics.usefulResponseMs.p95Ms, 1000);
  assert.equal(groups["barge-in"].metrics.bargeInStopMs.p95Ms, 240);
  assert.equal(groups["barge-in"].metrics.usefulResponseMs, null);
  assert.equal(groups["cold-start"].metrics.usefulResponseMs.p95Ms, 5000);
  assert.equal(groups["recovery:bluetooth"].metrics.usefulResponseMs.p95Ms, 3000);
  raw.turns.at(-3).caseId = "FR-01"; rejects(raw, "inconsistent");
});

test("overlap and reversed acoustic timestamps are excluded, not advertised as fast responses", () => {
  const raw = fixture(); raw.turns = raw.turns.slice(0, 2);
  raw.turns[0].assistantAnyAudioStartMs = 9000;
  raw.turns[1].assistantContentStartMs = 10_001;
  const report = parse(raw);
  assert(report.turns.every(t => t.timing.invalid));
  assert.equal(report.cohorts[0].metrics.usefulResponseMs.p50Ms, null);
  assert.equal(report.cohorts[0].nFailed, 2);
});

test("AudioContext and software clocks cannot be labelled acoustic, even with a physical pass claim", () => {
  for (const clock of ["AudioContext.currentTime", "performance.now()", "chunk-scheduled", "Audio Context clock"]) {
    const raw = fixture(); raw.run.status = "PASS_PHYSICAL"; raw.run.client.physicalDevice = true;
    raw.run.measurement.clockOrigin = clock;
    const report = parse(raw);
    assert.equal(report.measurementBasis, "software");
    assert(report.measurementWarnings.includes("physicalClaim"));
  }
  const raw = fixture(); raw.run.measurement.calibratedCommonClock = null;
  assert.equal(parse(raw).measurementBasis, "unknown");
  const noDevice = fixture(); noDevice.run.status = "PASS_PHYSICAL";
  assert(parse(noDevice).measurementWarnings.includes("physicalClaim"));
});

test("software diagnostics remain separate and missing acoustic timestamps are not reconstructed", () => {
  const raw = fixture(); raw.turns[0].assistantContentStartMs = null;
  raw.diagnostics = { enabled: true, dropped: 4, events: [{ event: "chunk-scheduled", atMs: 100, startsInMs: 0 }] };
  const report = parse(raw);
  assert.equal(report.turns[0].timing.usefulResponseMs, null);
  assert.equal(report.diagnostics.dropped, 4);
  assert.equal(report.measurementBasis, "acoustic-declared", "a separate software trace does not contaminate a separately declared capture");
});

test("ASR and controlled TTS do not acquire conversation timings from unrelated fields", () => {
  for (const mode of ["asr", "tts"]) {
    const raw = fixture(); raw.evaluationMode = mode;
    assert.deepEqual(parse(raw).cohorts[0].metrics, { firstSoundMs: null, usefulResponseMs: null, bargeInStopMs: null });
  }
});

test("unknown, explicitly zero and partial known costs remain declarations", () => {
  const raw = fixture(); assert.equal(parse(raw).knownCost, null);
  raw.run.summary.knownCost = 0; raw.run.summary.costCurrency = "EUR";
  assert.equal(parse(raw).knownCost, 0);
  raw.run.summary.knownCost = .025; assert.equal(parse(raw).knownCost, .025);
  raw.run.summary.knownCost = -1; rejects(raw, "shape");
});

test("invalid protocol, shape and duplicate trials cannot replace an imported report", () => {
  rejects(benchmark, "version");
  const raw = fixture(); raw.turns.push(structuredClone(raw.turns[0])); rejects(raw, "inconsistent");
  raw.turns = []; rejects(raw, "inconsistent");
  raw.run.status = "NOT_EXECUTED"; assert.deepEqual(parse(raw).cohorts, []);
  raw.turns = fixture().turns; rejects(raw, "inconsistent");
  raw.run.status = "PASS_LOCAL"; raw.run.cohort = "cold-start"; rejects(raw, "inconsistent");
  raw.run.cohort = null; raw.turns[0].result = "SUCCESS"; rejects(raw, "shape");
});

test("bounds bytes, Unicode bytes, depth, collections, strings and prototype-like keys", () => {
  assert.throws(() => parseVoiceEvaluationReport(" ".repeat(MAX_VOICE_EVALUATION_BYTES + 1)), e => e.code === "size");
  assert.throws(() => parseVoiceEvaluationReport('"' + "é".repeat(MAX_VOICE_EVALUATION_BYTES / 2) + '"'), e => e.code === "size");
  assert.throws(() => parseVoiceEvaluationReport("{"), e => e.code === "json");
  const raw = fixture(); let nested = {}; raw.provenance = nested;
  for (let i = 0; i < 17; i++) { nested.child = {}; nested = nested.child; }
  rejects(raw, "size");
  const tooMany = fixture(); tooMany.turns = Array(1501).fill(tooMany.turns[0]); rejects(tooMany, "size");
  const tooLong = fixture(); tooLong.provenance = "a".repeat(64_001); rejects(tooLong, "size");
  const hostile = JSON.stringify(fixture()).replace('"fixture":', '"__proto__":');
  assert.throws(() => parseVoiceEvaluationReport(hostile), e => e.code === "shape");
  const infinity = JSON.stringify(fixture()).replace('"humanSpeechEndMs":10000', '"humanSpeechEndMs":1e999');
  assert.throws(() => parseVoiceEvaluationReport(infinity), e => e.code === "shape");
  assert.equal({}.polluted, undefined);
});

test("links, HTML and hashes remain bounded inert provenance, not fetched evidence", () => {
  const raw = fixture();
  raw.turns[0].authorizedEvidenceLocation = "https://voice-import-malicious.invalid/private";
  raw.turns[0].failureOrExclusionReason = '<img src="https://voice-import-malicious.invalid/collect" onerror="fetch(\'/secret\')">';
  raw.turns[0].evidenceSha256 = "a".repeat(64);
  assert.equal(parse(raw).turns[0].raw.authorizedEvidenceLocation, raw.turns[0].authorizedEvidenceLocation);
  raw.turns[0].evidenceSha256 = "not-a-hash"; rejects(raw, "shape");
});

test("comparisons permit the TTS candidate to differ but require complete matching test conditions", () => {
  const first = fixture(), second = structuredClone(first); second.run.runId = "other";
  second.run.models.tts.id = "another TTS"; second.run.models.tts.revision = "another revision";
  second.run.hardware.peakRssMb = 100;
  assert.deepEqual(voiceComparisonDifferences(parse(first), parse(second)), []);
  second.run.client.outputRoute = null;
  assert.deepEqual(voiceComparisonDifferences(parse(first), parse(second)), ["incomplete", "client"]);
});

test("comparison guards each condition and keeps failures in a comparable cohort", () => {
  const baseline = parse(fixture());
  const changes = [
    ["benchmark", r => { r.benchmark.version = "different"; }],
    ["mode", r => { r.evaluationMode = "tts"; }],
    ["source", r => { r.run.workingTreePatchSha256 = "b".repeat(64); }],
    ["hardware", r => { r.run.hardware.concurrentWorkloads = "other work"; }],
    ["client", r => { r.run.client.networkCondition = "mobile"; }],
    ["measurement", r => { r.run.measurement.uncertaintyMs = 50; }],
    ["models", r => { r.run.models.asr.id = "other ASR"; }],
    ["voice", r => { r.run.models.tts.referenceAudioSha256 = "b".repeat(64); }],
    ["cohorts", r => { r.turns[0].cohort = "cold-start"; }],
  ];
  for (const [reason, change] of changes) {
    const raw = fixture(); change(raw);
    assert.deepEqual(voiceComparisonDifferences(baseline, parse(raw)), [reason]);
  }
  const failure = fixture(); failure.turns[0].result = "FAIL";
  assert.deepEqual(voiceComparisonDifferences(baseline, parse(failure)), []);
});

test("FR and EN copy exist and unsupported languages disclose the fallback", () => {
  assert.equal(getVoiceEvaluationCopy("fr-FR").copy.unknown, "Inconnu");
  assert.equal(getVoiceEvaluationCopy("en").copy.unknown, "Unknown");
  assert.equal(getVoiceEvaluationCopy("en").fallbackNotice, null);
  assert.match(getVoiceEvaluationCopy("ja").fallbackNotice, /English/);
});
