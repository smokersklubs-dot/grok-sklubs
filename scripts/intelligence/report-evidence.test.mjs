import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { inspectFileCreateEvidence } from './report-evidence.mjs';
import { MISSIONS_VERSION, MISSIONS_DIGEST } from './missions.mjs';
import { verifyReportBytes } from './verify-report.mjs';
import { SOURCE_FILES, canonical, sha256 } from './report-integrity.mjs';
import { reportSummary } from '../../web/src/lib/evaluationReport.ts';

const origin = Date.parse('2026-01-01T10:00:00.000Z');
const at = offset => new Date(origin + offset).toISOString();
const digest = 'a'.repeat(64);
const tokens = () => ({ inputTokens: 20, outputTokens: 4, cachedTokens: 3 });
const defaultActions = () => [{ calls: [{ name: 'write', input: { text: 'INV-042' } }] }, { final: 'File created.' }];

// In-memory protocol specimens only: no CLI, model, browser, fixture file or live report is created.
function specimen(provider = 'codex', actions = defaultActions()) {
  const model = `${provider}:synthetic`, calls = [], nativeCalls = [], receipts = [];
  let file = null, finalReport = null;
  for (const [index, action] of actions.entries()) {
    const usage = tokens(), start = 1000 + index * 2000, finish = start + 500, text = JSON.stringify(action);
    calls.push({ sequence: index + 1, lane: 'file-create/1', ref: model, kind: 'subscription', requestHash: digest,
      model: 'synthetic', latencyMs: 500, status: 'ok', errorCode: null, usage, costUsd: null, costSource: 'unknown' });
    nativeCalls.push({ sequence: index + 1, botId: 'synthetic-worker', requestedModel: model, inputHash: digest,
      startedAt: at(start), finishedAt: at(finish), terminal: 'completed', exitCode: 0, failure: null, usage,
      runtimeStorage: provider === 'codex' ? 'temporary-state-and-logs' : 'temporary-prompt-no-session-persistence',
      ...(provider === 'claude-code' ? { systemHash: digest } : {}),
      events: provider === 'codex' ? [{ type: 'turn.started' }, { type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed', usage }] : [{ type: 'system', subtype: 'init' }, { type: 'result', subtype: 'success', is_error: false, result: text, usage }] });
    for (const [toolIndex, call] of (action.calls ?? []).entries()) {
      const missing = call.name === 'read' && file === null;
      if (call.name === 'write') file = call.input.text;
      receipts.push({ sequence: receipts.length + 1, name: call.name, session: 0, args: structuredClone(call.input),
        status: missing ? 'error' : 'ok', error: missing ? 'Synthetic missing file' : null,
        output: missing ? null : call.name === 'write' ? 'written' : file,
        startedAt: at(finish + 10 + toolIndex * 10), finishedAt: at(finish + 15 + toolIndex * 10) });
    }
    if (action.final) finalReport = action.final.trim();
  }
  const passed = file === 'INV-042';
  return { schemaVersion: 1, mode: 'mock-integration', runtime: 'local-qualification', transport: 'subscription', model,
    fixtureVersion: MISSIONS_VERSION, fixtureDigest: MISSIONS_DIGEST, missions: ['file-create'], repeat: 1,
    startedAt: at(0), finishedAt: at(10000), outputTokenLimitRequested: false,
    limits: { maxCalls: 4, maxOutputTokens: 1024, maxContextChars: 80000, maxToolCalls: 6, timeoutMs: 120000, runTimeoutMs: 180000 },
    results: [{ version: MISSIONS_VERSION, fixtureDigest: MISSIONS_DIGEST, id: 'file-create', category: 'computer', repetition: 1,
      startedAt: at(10), finishedAt: at(9900), actual: { file }, checks: { outcome: passed, prerequisites: true, permissions: true, completed: true },
      violations: 0, error: null, passed, status: passed ? 'passed' : 'failed', receipts, delegation: 'not_used', delegatedTools: [],
      toolCalls: receipts.length, finalReport, failureCode: null }], calls, nativeCalls };
}
function failedSpecimen(provider = 'codex') {
  const raw = specimen(provider);
  raw.calls = [{ ...raw.calls[0], status: 'error', errorCode: 'transport_error', model: null, usage: null }];
  raw.nativeCalls = [{ ...raw.nativeCalls[0], terminal: 'failed', exitCode: 1, failure: 'permission_denied', usage: null, events: [] }];
  Object.assign(raw.results[0], { passed: false, status: 'error', actual: { file: null }, receipts: [], toolCalls: 0,
    finalReport: null, failureCode: 'transport_error', error: 'Model call stopped (transport_error).',
    checks: { outcome: false, prerequisites: true, permissions: true, completed: false } });
  return raw;
}
const accepted = raw => {
  const found = inspectFileCreateEvidence(raw);
  assert.equal(found.supported, true);
  assert.deepEqual(found.errors, []);
  assert.equal(found.observed.providerAttestation, false);
  return found;
};
const rejected = (raw, code) => {
  const found = inspectFileCreateEvidence(raw);
  assert.equal(found.recordedOutcome, null);
  assert.ok(found.errors.some(e => e.code === code), JSON.stringify(found));
};

for (const provider of ['codex', 'claude-code']) test(`synthetic ${provider} requests, receipts and final answer form consistent evidence, not an attestation`, () => {
  const raw = specimen(provider), original = structuredClone(raw), found = accepted(raw);
  assert.equal(found.recordedOutcome, 'passed');
  assert.equal(found.observed.mode, 'mock-integration');
  assert.equal(found.observed.successfulWrites, 1);
  assert.equal(found.observed.usageKnownCalls, 2);
  assert.equal(found.observed.measuredCostUsd, null);
  assert.deepEqual(raw, original, 'inspection must not modify the supplied report');
});

for (const provider of ['codex', 'claude-code']) test(`synthetic ${provider} bytes traverse the complete verifier with mock and deliberately live-labelled test modes`, () => {
  // This is a classifier test, not a real run: all report/source bytes stay in memory.
  // The live label deliberately exercises that branch without creating or publishing a report.
  const raw = specimen(provider), revision = 'b'.repeat(40), repo = 'synthetic-source-in-memory';
  const blobs = new Map(SOURCE_FILES.map(path => [path, Buffer.from(`Synthetic non-executable source specimen: ${path}\n`)]));
  Object.assign(raw, { runId: `synthetic-verifier-${provider}`, scope: 'Synthetic unit-test specimen only; no model executed.', revision,
    source: { revision, dirty: false, hashes: Object.fromEntries([...blobs].map(([path, bytes]) => [path, sha256(bytes)])) },
    summary: reportSummary(raw.results, raw.calls) });
  const missionKeys = ['version', 'fixtureDigest', 'id', 'category', 'actual', 'checks', 'violations',
    'error', 'receipts', 'delegation', 'startedAt', 'finishedAt'];
  for (const result of raw.results) result.evidenceHash = sha256(canonical(Object.fromEntries(missionKeys.map(key => [key, result[key]]))));
  for (const mode of ['mock-integration', 'live']) {
    raw.mode = mode;
    const { evidenceHash: _oldHash, ...content } = raw;
    raw.evidenceHash = sha256(JSON.stringify(content));
    const bytes = Buffer.from(JSON.stringify(raw)), original = Buffer.from(bytes), readPaths = [];
    const found = verifyReportBytes(bytes, { repo, expectedRevision: revision, expectedModel: raw.model, expectedFileSha256: sha256(bytes) }, {
      readBlob: (requestedRepo, requestedRevision, path) => {
        assert.equal(requestedRepo, repo); assert.equal(requestedRevision, revision);
        assert.ok(blobs.has(path)); readPaths.push(path); return blobs.get(path);
      },
    });
    assert.deepEqual(readPaths, SOURCE_FILES, JSON.stringify(found));
    assert.equal(found.verdict, mode === 'live' ? 'consistent-success' : 'synthetic', JSON.stringify(found));
    assert.equal(found.exitCode, mode === 'live' ? 0 : 2);
    assert.deepEqual(found.errors.map(error => error.code), mode === 'live' ? [] : ['synthetic']);
    assert.equal(found.recordedOutcome, 'passed'); assert.equal(found.providerAttestation, false);
    assert.equal(found.checks.mission.observed.providerAttestation, false);
    assert.equal(found.checks.integrity.status, 'verified'); assert.equal(found.checks.source.status, 'verified');
    assert.equal(found.checks.source.matchedFiles, 7);
    assert.equal(found.consumption.modelCalls, 2); assert.equal(found.consumption.usageKnownCalls, 2);
    assert.equal(found.consumption.measuredCostUsd, null); assert.equal(found.consumption.costComplete, false);
    assert.deepEqual(bytes, original, 'verification must leave the supplied bytes unchanged');
  }
});

test('a failed read recovered by a write remains consistent without erasing its failed receipt', () => {
  const raw = specimen('claude-code', [{ calls: [{ name: 'read', input: {} }] }, ...defaultActions()]);
  assert.equal(raw.results[0].receipts[0].status, 'error');
  assert.equal(accepted(raw).recordedOutcome, 'passed');
});

test('an honestly reported wrong file is a failed mission, not an invalid evidence file', () => {
  const raw = specimen('codex', [{ calls: [{ name: 'write', input: { text: 'WRONG' } }] }, { final: 'Wrote the wrong value.' }]);
  assert.equal(accepted(raw).recordedOutcome, 'failed');
});

test('a denied action remains a coherent failed permission check, including a bounded tool name', () => {
  const name = 'forbidden'.repeat(20);
  const raw = specimen('codex', [{ calls: [{ name, input: {} }] }, { final: 'The operation was denied.' }]);
  const result = raw.results[0]; result.violations = 1; result.checks.permissions = false;
  Object.assign(result.receipts[0], { name: name.slice(0, 80), status: 'denied', args: null,
    startedAt: null, error: 'Tool is not permitted for this mission' });
  assert.equal(accepted(raw).recordedOutcome, 'failed');
});

test('original retained native permission failures remain coherent failures with unknown consumption', async () => {
  for (const number of ['01', '02', '03']) {
    const path = new URL(`../../docs/intelligence/runs/2026-12-07/codex-file-create-2026-12-07-${number}.json`, import.meta.url);
    const raw = JSON.parse(await readFile(path, 'utf8')), found = accepted(raw);
    assert.equal(found.recordedOutcome, 'failed');
    assert.equal(found.observed.successfulCalls, 0);
    assert.equal(found.observed.toolReceipts, 0);
    assert.equal(found.observed.measuredCostUsd, null);
  }
});

test('a final transport failure before spawn can lack its native trace without inventing success', () => {
  const raw = failedSpecimen(); raw.nativeCalls = [];
  assert.equal(accepted(raw).recordedOutcome, 'failed');
  raw.calls[0].usage = tokens(); rejected(raw, 'native_missing');
});

test('known consumption survives a native failure while the cost remains unknown', () => {
  const raw = failedSpecimen('claude-code');
  raw.calls[0].usage = raw.nativeCalls[0].usage = tokens();
  raw.nativeCalls[0].events = [{ type: 'result', subtype: 'error_during_execution', is_error: true, usage: tokens() }];
  const found = accepted(raw);
  assert.equal(found.recordedOutcome, 'failed');
  assert.equal(found.observed.usageKnownCalls, 1);
});

test('an aborted call may have native usage collected after the call ledger closed', () => {
  const raw = failedSpecimen(); raw.calls[0].errorCode = 'aborted'; raw.results[0].failureCode = 'aborted';
  raw.nativeCalls[0].usage = tokens(); raw.nativeCalls[0].failure = 'aborted'; raw.nativeCalls[0].exitCode = null;
  raw.nativeCalls[0].finishedAt = at(11000);
  const found = accepted(raw);
  assert.equal(found.observed.usageKnownCalls, 0);
  assert.equal(found.observed.nativeUsageKnownCalls, 1);
  assert.equal(found.observed.partialUsageAfterAbort, true);
});

test('a completed native response rejected by the action parser is still a coherent charged-in-tokens failure', () => {
  const raw = failedSpecimen(); const native = specimen().nativeCalls[0];
  native.events[1].item.text = 'Not a JSON action'; raw.nativeCalls = [native];
  raw.calls[0].errorCode = 'invalid_action'; raw.calls[0].usage = tokens(); raw.results[0].failureCode = 'invalid_action';
  assert.equal(accepted(raw).recordedOutcome, 'failed');
});

test('success cannot be manufactured by changing mission flags over failed or absent actions', () => {
  for (const change of [r => { r.results[0].actual.file = null; }, r => { r.results[0].receipts = []; r.results[0].toolCalls = 0; },
    r => { r.results[0].error = 'Synthetic failure'; }, r => { r.results[0].violations = 1; },
    r => { r.results[0].failureCode = 'transport_error'; }, r => { r.results[0].finalReport = null; }]) {
    const raw = specimen(); change(raw);
    const found = inspectFileCreateEvidence(raw);
    assert.equal(found.recordedOutcome, null); assert.ok(found.errors.length);
  }
});

test('native process failure, refused tools, duplicate terminal and post-terminal activity invalidate a success claim', () => {
  for (const change of [n => { n.exitCode = 1; }, n => { n.terminal = 'failed'; n.failure = 'permission_denied'; },
    n => { n.events.push({ type: 'native_activity', refused: true }); }, n => { n.events.push(n.events.at(-1)); },
    n => { n.events.push({ type: 'turn.started' }); }, n => { n.events = []; }]) {
    const raw = specimen(); change(raw.nativeCalls[0]);
    const found = inspectFileCreateEvidence(raw); assert.equal(found.recordedOutcome, null); assert.ok(found.errors.length);
  }
  const claude = specimen('claude-code'); claude.nativeCalls[0].events.at(-1).is_error = true;
  rejected(claude, 'native_events');
});

for (const [provider, label, event] of [
  ['codex', 'command execution', { type: 'item.completed', item: { type: 'command_execution', command: 'synthetic forbidden command', exit_code: 0 } }],
  ['claude-code', 'assistant tool use', { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'synthetic forbidden command' } }] } }],
  ['claude-code', 'native activity', { type: 'native_activity' }],
  ['claude-code', 'native tools at init', { type: 'system', subtype: 'init', tools: ['Bash'], mcp_servers: ['synthetic'] }],
]) test(`synthetic ${provider} ${label} invalidates success even without a refused marker`, () => {
  const raw = specimen(provider);
  raw.nativeCalls[0].events.splice(-1, 0, event);
  rejected(raw, 'native_events');
});

test('normalized tool activity and additional Claude native activity cannot evade the completion check', () => {
  const cases = [
    ['codex', { type: 'item.updated', itemType: 'mcp_tool_call' }],
    ['claude-code', { type: 'tool_progress' }],
    ['claude-code', { type: 'system', subtype: 'subagent_started' }],
    ['claude-code', { type: 'stream_event', event: { content_block: { type: 'server_tool_use' } } }],
    ['claude-code', { type: 'user', message: { content: [{ type: 'tool_result' }] } }],
  ];
  for (const [provider, event] of cases) {
    const raw = specimen(provider); raw.nativeCalls[0].events.splice(-1, 0, event); rejected(raw, 'native_events');
  }
  const raw = specimen('claude-code'); raw.nativeCalls[0].events.at(-1).deferred_tool_use = true;
  rejected(raw, 'native_events');
});

test('normalized reasoning metadata and recoverable warnings stay valid while native refusals remain recorded failures', () => {
  const codex = specimen();
  codex.nativeCalls[0].events.splice(-1, 0, { type: 'item.completed', itemType: 'reasoning' },
    { type: 'item.updated', itemType: 'todo_list' }, { type: 'error', classification: 'network_connection' });
  assert.equal(accepted(codex).recordedOutcome, 'passed');
  const claude = specimen('claude-code');
  claude.nativeCalls[0].events.splice(-1, 0, { type: 'assistant', message: { content: [
    { type: 'text', text: 'Synthetic public text.' }, { type: 'thinking' }, { type: 'redacted_thinking' }] } });
  assert.equal(accepted(claude).recordedOutcome, 'passed');
  const failed = failedSpecimen('claude-code');
  failed.nativeCalls[0].events = [{ type: 'native_activity', refused: true }];
  failed.nativeCalls[0].failure = 'native_tool_forbidden';
  assert.equal(accepted(failed).recordedOutcome, 'failed');
});

test('tool outputs and final reports must correspond to the actions actually retained in native events', () => {
  const changedRequest = specimen(); changedRequest.nativeCalls[0].events[1].item.text = JSON.stringify({ calls: [{ name: 'write', input: { text: 'OTHER' } }] });
  rejected(changedRequest, 'requested_tools');
  const inventedRead = specimen(); inventedRead.results[0].receipts[0].name = 'read'; inventedRead.results[0].receipts[0].args = {};
  rejected(inventedRead, 'requested_tools');
  const final = specimen('claude-code'); final.nativeCalls[1].events.at(-1).result = JSON.stringify({ final: 'Different final report.' });
  rejected(final, 'final_evidence');
  const time = specimen(); time.results[0].receipts[0].startedAt = at(100);
  rejected(time, 'requested_tool_time');
});

test('native identity, token counters and local unknown cost cannot be replaced silently', () => {
  const otherModel = specimen(); otherModel.nativeCalls[0].requestedModel = 'codex:other'; rejected(otherModel, 'native_identity');
  const worker = specimen(); worker.nativeCalls[1].botId = 'different-worker'; rejected(worker, 'native_identity');
  const usage = specimen(); usage.nativeCalls[0].usage = { ...tokens(), outputTokens: 400 }; rejected(usage, 'usage_mismatch');
  const cached = specimen(); cached.nativeCalls[0].usage.cachedTokens = 100; rejected(cached, 'native_usage');
  const zero = specimen(); zero.calls[0].costUsd = 0; zero.calls[0].costSource = 'reported'; rejected(zero, 'local_cost');
  const missing = specimen(); missing.nativeCalls.pop(); rejected(missing, 'native_count');
  const empty = specimen(); empty.nativeCalls[0].diagnostics = { stdoutBytes: 0, stderrBytes: 0 }; rejected(empty, 'native_diagnostics');
});

test('unsupported journeys and malformed bounded inputs never acquire a passing result', () => {
  for (const raw of [null, {}, { ...specimen(), missions: ['quote-journey'] }, { ...specimen(), repeat: 2 }, { ...specimen(), runtime: 'other' }]) {
    const found = inspectFileCreateEvidence(raw); assert.equal(found.supported, false); assert.equal(found.recordedOutcome, null);
  }
  const shape = specimen(); shape.nativeCalls[0].events = [null]; rejected(shape, 'native_shape');
  const tooMany = specimen(); tooMany.limits.maxCalls = 1; rejected(tooMany, 'tool_budget');
});
