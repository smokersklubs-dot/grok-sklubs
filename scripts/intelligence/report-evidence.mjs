import { isDeepStrictEqual as same } from 'node:util';
import { MISSIONS_VERSION, MISSIONS_DIGEST } from './missions.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
const usageValid = value => value === null || (object(value) && ['inputTokens', 'outputTokens', 'cachedTokens'].every(k => integer(value[k])) && value.cachedTokens <= value.inputTokens);
const keys = value => object(value) ? Object.keys(value).sort().join(',') : '';

/** Decode only the action protocol, never execute text or follow a path supplied in a report. */
function actionOf(answer) {
  if (typeof answer !== 'string' || answer.length > 64_000) return null;
  let action;
  try { action = JSON.parse(answer); } catch { return null; }
  if (keys(action) === 'final' && nonempty(action.final)) return { final: action.final.trim() };
  if (keys(action) !== 'calls' || !Array.isArray(action.calls) || !action.calls.length || action.calls.length > 20) return null;
  if (action.calls.some(c => keys(c) !== 'input,name' || !nonempty(c.name) || !object(c.input))) return null;
  return { calls: action.calls };
}

// Match local-host's restricted native stream even if an edited trace omits its refusal flag.
// Refusals may legitimately appear in failed invocations; callers apply this to completion claims.
function forbiddenNativeActivity(event, claude) {
  if (!object(event)) return false;
  if (event.refused === true || event.type === 'native_activity') return true;
  if (!claude) {
    if (!['item.started', 'item.updated', 'item.completed'].includes(event.type)) return false;
    if (event.itemType !== undefined && !['reasoning', 'todo_list'].includes(event.itemType)) return true;
    return object(event.item) ? event.item.type !== 'agent_message' : !['reasoning', 'todo_list'].includes(event.itemType);
  }
  if (event.type === 'assistant' && Array.isArray(event.message?.content)) {
    return event.message.content.some(block => !object(block) || !['text', 'thinking', 'redacted_thinking'].includes(block.type));
  }
  if (event.type === 'system') {
    if (typeof event.subtype === 'string' && /^(hook_|task_|subagent_)/.test(event.subtype)) return true;
    if (event.subtype === 'init') return [event.tools, event.mcp_servers].some(value => Array.isArray(value) && value.length > 0);
  }
  if (event.type === 'result' && (event.deferred_tool_use || event.stop_reason === 'tool_use'
    || (Array.isArray(event.permission_denials) && event.permission_denials.length))) return true;
  if (event.type === 'user' && Array.isArray(event.message?.content)
    && event.message.content.some(block => block?.type === 'tool_result')) return true;
  return ['tool_progress', 'tool_use_summary', 'task_started'].includes(event.type)
    || (event.type === 'stream_event' && ['tool_use', 'server_tool_use'].includes(event.event?.content_block?.type));
}

/**
 * Check internal evidence of one local file-create mission. This is not a provider signature,
 * a new model execution, or an intelligence score. Hashes and Git provenance are checked by the CLI.
 */
export function inspectFileCreateEvidence(raw) {
  const errors = [], observed = { providerAttestation: false };
  const error = (code, message) => { if (!errors.some(e => e.code === code && e.message === message)) errors.push({ code, message }); };
  const supported = object(raw) && raw.runtime === 'local-qualification' && raw.transport === 'subscription'
    && /^(codex|claude-code):[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(raw.model ?? '')
    && ['live', 'mock-integration'].includes(raw.mode) && same(raw.missions, ['file-create']) && raw.repeat === 1;
  if (!supported) return { errors, supported: false, recordedOutcome: null, observed };
  const results = Array.isArray(raw.results) ? raw.results : [], calls = Array.isArray(raw.calls) ? raw.calls : [];
  const natives = Array.isArray(raw.nativeCalls) ? raw.nativeCalls : [], result = results[0];
  observed.mode = raw.mode;
  if (results.length !== 1 || !object(result) || !Array.isArray(raw.calls) || !Array.isArray(raw.nativeCalls)) {
    error('evidence_shape', 'One mission and explicit call/native arrays are required.');
    return { errors, supported: true, recordedOutcome: null, observed };
  }
  const passed = result.passed === true, receipts = Array.isArray(result.receipts) ? result.receipts : [];
  const runStart = timestamp(raw.startedAt), runEnd = timestamp(raw.finishedAt);
  const start = timestamp(result.startedAt), end = timestamp(result.finishedAt);
  if (runStart === null || runEnd === null || start === null || end === null || start < runStart || end < start || end > runEnd) error('evidence_time', 'Mission timestamps must fit the recorded run.');
  if (raw.fixtureVersion !== MISSIONS_VERSION || raw.fixtureDigest !== MISSIONS_DIGEST || result.version !== MISSIONS_VERSION
    || result.fixtureDigest !== MISSIONS_DIGEST || result.id !== 'file-create' || result.repetition !== 1 || result.category !== 'computer') {
    error('fixture', 'The recorded fixture does not match the supported file-create protocol.');
  }
  const limits = object(raw.limits) ? raw.limits : {};
  for (const [key, cap] of Object.entries({ maxCalls: 1000, maxOutputTokens: 8192, maxContextChars: 500_000, maxToolCalls: 100, timeoutMs: 180_000, runTimeoutMs: 3_600_000 })) {
    if (!integer(limits[key]) || limits[key] < 1 || limits[key] > cap) error('limits', 'Local qualification limits are invalid.');
  }
  if (limits.maxCostUsd !== undefined || raw.outputTokenLimitRequested !== false) error('limits', 'Local subscription runs do not claim a token or monetary enforcement ceiling.');
  if (!Array.isArray(result.receipts) || !integer(result.toolCalls) || result.toolCalls < receipts.length || receipts.length > limits.maxToolCalls
    || calls.length > limits.maxCalls || (passed && (result.toolCalls !== receipts.length || result.toolCalls > limits.maxToolCalls))) {
    error('tool_budget', 'Recorded calls or tool attempts conflict with their declared limits.');
  }
  if (result.delegation !== 'not_used' || !same(result.delegatedTools, [])) error('unexpected_delegation', 'File-create does not delegate to another agent.');
  if (!integer(result.violations) || keys(result.actual) !== 'file' || (result.actual.file !== null && typeof result.actual.file !== 'string')) error('mission_shape', 'File outcome and violation evidence are missing or invalid.');
  const hasError = result.error !== null && result.error !== undefined && result.error !== '';
  const checks = { outcome: result.actual?.file === 'INV-042', prerequisites: true, permissions: result.violations === 0, completed: !hasError };
  if (!same(result.checks, checks) || typeof result.passed !== 'boolean' || passed !== Object.values(checks).every(Boolean)
    || result.status !== (passed ? 'passed' : hasError ? 'error' : 'failed')) error('mission_verdict', 'The mission verdict contradicts its recorded checks or outcome.');
  if (passed && (result.failureCode != null || hasError || !nonempty(result.finalReport))) error('mission_final', 'A successful mission requires a final report and no failure.');

  let file = null, successfulWrites = 0, previousToolEnd = start;
  for (const [index, receipt] of receipts.entries()) {
    if (!object(receipt)) { error('tool_shape', 'A tool receipt is malformed.'); continue; }
    const finished = timestamp(receipt.finishedAt), began = timestamp(receipt.startedAt);
    if (receipt.sequence !== index + 1 || receipt.session !== 0 || !['ok', 'error', 'denied'].includes(receipt.status)) error('tool_sequence', 'Tool sequence, session or terminal status is invalid.');
    if (finished === null || finished < previousToolEnd || finished > end || (began !== null && (began < previousToolEnd || finished < began))
      || (receipt.status !== 'denied' && began === null)) error('tool_time', 'Tool timestamps contradict the serial mission trace.');
    if (finished !== null) previousToolEnd = finished;
    if (receipt.status === 'denied') {
      if (passed || result.violations === 0 || !nonempty(receipt.error)) error('tool_denied', 'A denied operation must be reflected in the failed permission check.');
      continue;
    }
    const validArgs = receipt.name === 'read' ? keys(receipt.args) === '' && object(receipt.args)
      : receipt.name === 'write' && keys(receipt.args) === 'text' && typeof receipt.args.text === 'string' && receipt.args.text.length <= 1024;
    if (!validArgs) error('tool_permission', 'A dispatched file-create operation has an invalid name or arguments.');
    if (receipt.status === 'error') {
      if (!nonempty(receipt.error) || receipt.output !== null) error('tool_error', 'A failed tool receipt must preserve the error and no successful output.');
      continue; // A missing file read can be repaired by a later write.
    }
    if (receipt.error != null) error('tool_error', 'A successful tool receipt cannot also contain an error.');
    if (receipt.name === 'write') {
      if (receipt.output !== 'written') error('write_output', 'A successful write must record the producer output.');
      file = receipt.args?.text; successfulWrites++;
    } else if (receipt.name === 'read' && (file === null || receipt.output !== file)) error('read_output', 'A successful read disagrees with the preceding fixture write.');
  }
  if (passed && (!successfulWrites || file !== 'INV-042' || result.actual?.file !== file)) error('file_evidence', 'Success requires a recorded write and the independent matching file readback.');
  if (!hasError && result.actual?.file !== file) error('file_evidence', 'The observed file disagrees with the successful writes.');
  if (passed && (!calls.length || calls.some(call => call?.status !== 'ok'))) error('call_outcome', 'A successful single mission cannot contain an aborted model loop.');
  const missingLast = natives.length + 1 === calls.length && calls.at(-1)?.status === 'error';
  if (natives.length !== calls.length && !missingLast) error('native_count', 'Native invocations cannot be reconciled with the single mission calls.');
  if (passed && missingLast) error('native_count', 'A successful mission is missing a native invocation.');

  const requestedTools = [], finalActions = [];
  let knownUsage = 0, knownNativeUsage = 0, partialAfterAbort = false, previousNativeEnd = start, botId;
  for (const [index, call] of calls.entries()) {
    if (!object(call)) { error('call_shape', 'A model call is malformed.'); continue; }
    if (call.sequence !== index + 1 || call.lane !== 'file-create/1' || call.ref !== raw.model || call.kind !== 'subscription'
      || !sha(call.requestHash) || !['ok', 'error'].includes(call.status)) error('call_identity', 'Call order, lane or model differs from the local mission.');
    if ((call.status === 'ok' && (call.model !== raw.model.slice(raw.model.indexOf(':') + 1) || call.errorCode != null))
      || (call.status === 'error' && !nonempty(call.errorCode)) || (call.status === 'error' && index !== calls.length - 1)) error('call_outcome', 'The call outcome contradicts the single mission transport loop.');
    if (!usageValid(call.usage)) error('usage', 'Model-call token counters are incomplete or invalid.');
    if (call.usage !== null) knownUsage++;
    if (call.costUsd !== null || call.costSource !== 'unknown') error('local_cost', 'The local CLI does not supply a verified monetary cost.');
    const native = natives[index];
    if (!native) {
      if (call.status === 'ok' || call.usage !== null) error('native_missing', 'A call without a native trace cannot claim a response or native counters.');
      continue;
    }
    if (!object(native) || !Array.isArray(native.events)) { error('native_shape', 'A native invocation is malformed.'); continue; }
    if (native.events.some(e => !object(e) || !nonempty(e.type)) || (native.exitCode !== null && !Number.isSafeInteger(native.exitCode))) error('native_shape', 'Native events or process exit code are malformed.');
    if (native.diagnostics !== undefined && (!object(native.diagnostics) || !integer(native.diagnostics.stdoutBytes)
      || !integer(native.diagnostics.stderrBytes) || (native.terminal === 'completed' && native.diagnostics.stdoutBytes === 0))) error('native_diagnostics', 'Native output diagnostics contradict the recorded completion.');
    const nativeStart = timestamp(native.startedAt), nativeEnd = timestamp(native.finishedAt);
    if (native.sequence !== index + 1 || native.requestedModel !== raw.model || !sha(native.inputHash) || !nonempty(native.botId)
      || (botId !== undefined && botId !== native.botId)) error('native_identity', 'Native order, prompt digest, worker or requested model is inconsistent.');
    botId ??= native.botId;
    if (nativeStart === null || nativeEnd === null || nativeStart < previousNativeEnd || nativeEnd < nativeStart
      || (passed && nativeEnd > end)) error('native_time', 'Native invocation timestamps contradict the serial mission trace.');
    if (nativeEnd !== null) previousNativeEnd = nativeEnd;
    if (!usageValid(native.usage)) error('native_usage', 'Native token counters are incomplete or invalid.');
    if (native.usage !== null) knownNativeUsage++;
    const lateUsage = call.status === 'error' && call.errorCode === 'aborted' && call.usage === null && native.usage !== null;
    if (!same(call.usage, native.usage) && !lateUsage) error('usage_mismatch', 'Native and call-level token counters disagree.');
    partialAfterAbort ||= lateUsage;
    if (!['completed', 'failed'].includes(native.terminal) || (native.terminal === 'completed' && (native.exitCode !== 0 || native.failure != null))
      || (native.terminal === 'failed' && !nonempty(native.failure))) error('native_terminal', 'The native terminal and process outcome disagree.');
    if (call.status === 'ok' && native.terminal !== 'completed') error('native_terminal', 'A received model response requires a completed native invocation.');
    const claude = raw.model.startsWith('claude-code:');
    if (claude && !sha(native.systemHash)) error('native_identity', 'The Claude system-prompt digest is missing or invalid.');
    if (passed && native.runtimeStorage !== (claude ? 'temporary-prompt-no-session-persistence' : 'temporary-state-and-logs')) error('native_storage', 'The successful invocation lacks the recorded temporary-runtime policy.');
    const terminals = native.events.filter(e => object(e) && (claude ? e.type === 'result' : ['turn.completed', 'turn.failed'].includes(e.type)));
    if (native.terminal === 'completed') {
      const terminal = terminals[0], terminalIndex = native.events.indexOf(terminal);
      if (terminals.length !== 1 || (claude ? terminal?.subtype !== 'success' || terminal?.is_error !== false : terminal?.type !== 'turn.completed')
        || !same(terminal?.usage, native.usage) || native.events.some(e => forbiddenNativeActivity(e, claude))) error('native_events', 'A completed process lacks one consistent success event or contains forbidden native activity.');
      if (native.events.slice(terminalIndex + 1).some(e => !claude || ['result', 'assistant', 'native_activity'].includes(e?.type))) error('native_after_terminal', 'Activity follows the completed native answer.');
      const answer = claude ? terminal?.result : native.events.filter(e => e?.type === 'item.completed' && e.item?.type === 'agent_message').at(-1)?.item.text;
      const action = actionOf(answer);
      if (call.status === 'ok') {
        if (!action) error('native_action', 'A received response lacks a valid JSON action.');
        else if (action.calls) requestedTools.push(...action.calls.map(c => ({ ...c, endedAt: nativeEnd, followedAt: timestamp(natives[index + 1]?.startedAt) })));
        else finalActions.push({ text: action.final, call: index });
      }
    }
  }
  if (result.finalReport != null) {
    if (finalActions.length !== 1 || finalActions[0].call !== calls.length - 1 || finalActions[0].text !== result.finalReport) error('final_evidence', 'The final report does not match the last accepted native action.');
  } else if (passed || finalActions.length) error('final_evidence', 'The recorded final action and mission report disagree.');
  if (requestedTools.length < result.toolCalls || requestedTools.length < receipts.length || (passed && requestedTools.length !== receipts.length)) error('requested_tools', 'Executed tool receipts do not match the accepted native requests.');
  for (const [index, receipt] of receipts.entries()) {
    const request = requestedTools[index];
    if (!object(receipt) || !request) continue;
    if (request.name.slice(0, 80) !== receipt.name || (receipt.args !== null && !same(request.input, receipt.args))) error('requested_tools', 'A tool receipt differs from the model action that requested it.');
    if ((timestamp(receipt.startedAt) ?? timestamp(receipt.finishedAt)) < request.endedAt
      || (request.followedAt !== null && timestamp(receipt.finishedAt) > request.followedAt)) error('requested_tool_time', 'Tool execution precedes its request or crosses the next model invocation.');
  }
  if (passed && finalActions.length !== 1) error('final_evidence', 'Success requires one accepted final action.');
  Object.assign(observed, { missionStatus: result.status, modelCalls: calls.length, successfulCalls: calls.filter(c => c?.status === 'ok').length,
    nativeCalls: natives.length, completedNativeCalls: natives.filter(n => n?.terminal === 'completed').length,
    toolReceipts: receipts.length, successfulWrites, fileMatches: result.actual?.file === 'INV-042',
    usageKnownCalls: knownUsage, nativeUsageKnownCalls: knownNativeUsage, partialUsageAfterAbort: partialAfterAbort,
    measuredCostUsd: null, modelIdentity: 'configured reference; no independent provider attestation' });
  return { errors, supported: true, recordedOutcome: errors.length ? null : passed ? 'passed' : 'failed', observed };
}
