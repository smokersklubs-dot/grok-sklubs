import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EvaluationImportError, MAX_EVALUATION_BYTES, parseEvaluationReport } from '../../web/src/lib/evaluationReport.ts';
import { inspectFileCreateEvidence } from './report-evidence.mjs';
import { inspectIntegrity, inspectSource, sha256 } from './report-integrity.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const REVISION = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const MODEL = /^(codex|claude-code):[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const HASH = /^[a-f0-9]{64}$/;
export const HELP = `Verify an existing first local file-create report, without calling a model:
  npm run eval:verify -- --report evaluations/claude-file-first.json --source FULL_GIT_COMMIT
Optional: --model claude-code:sonnet --repo LOCAL_REPOSITORY --file-sha256 EXPECTED_FILE_SHA256
The expected source commit is chosen by the operator, not trusted from the report.
Output is a separate verification result on stdout; the original report is never written.
Exit 0: internally consistent recorded live success; 1: internally consistent recorded live failure;
2: invalid, inconsistent, unsupported, synthetic or unverifiable report.
A matching hash is not a provider signature or independent proof that a model ran.
Only one file-create mission in local-qualification is supported; quote and other missions require separate review.`;

export function parseVerifyOptions(argv) {
  if (!argv.length || (argv.length === 1 && ['help', '--help', '-h'].includes(argv[0]))) return { help: true };
  const flags = {}, allowed = new Set(['report', 'source', 'model', 'repo', 'file-sha256']);
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].slice(2), value = argv[i + 1];
    if (!argv[i].startsWith('--') || !allowed.has(key) || key in flags || !value || value.startsWith('--')) throw Error('Invalid verification options.');
    flags[key] = value;
  }
  if (!flags.report || !REVISION.test(flags.source ?? '') || (flags.model && !MODEL.test(flags.model)) ||
      (flags['file-sha256'] && !HASH.test(flags['file-sha256']))) throw Error('Provide a report and a full expected source commit; optional model and SHA-256 must be valid.');
  return { report: resolve(flags.report), expectedRevision: flags.source, expectedModel: flags.model ?? null,
    repo: resolve(flags.repo ?? ROOT), expectedFileSha256: flags['file-sha256'] ?? null };
}

export async function readReportBytes(path) {
  // A named pipe must not block open() before the regular-file check can reject it.
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_EVALUATION_BYTES) throw new EvaluationImportError('size');
    const buffer = Buffer.alloc(MAX_EVALUATION_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > MAX_EVALUATION_BYTES) throw new EvaluationImportError('size');
    return buffer.subarray(0, length);
  } finally { await handle.close(); }
}

/** Pure report checks plus bounded read-only Git object access; no application runtime import. */
export function verifyReportBytes(bytes, options, { readBlob } = {}) {
  const output = { verificationVersion: 1, kind: 'sklubot-report-verification',
    verifiedAt: new Date().toISOString(), reportSha256: sha256(bytes), expectedRevision: options.expectedRevision,
    verdict: 'unverifiable', recordedOutcome: null, providerAttestation: false, exitCode: 2,
    checks: {}, errors: [],
    limits: ['Checks internal consistency and source bytes, not the authenticity of a self-authored trace.',
      'Does not rerun a model, tool, browser, database, or mission; does not measure intelligence.'] };
  const issue = (code, message) => output.errors.push({ code, message });
  if (!REVISION.test(options.expectedRevision ?? '')) { issue('expected_revision', 'A full independently selected source revision is required.'); return output; }
  if (bytes.length > MAX_EVALUATION_BYTES) { issue('size', 'Report exceeds the bounded import size.'); return output; }
  let raw, parsed;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = parseEvaluationReport(text); raw = JSON.parse(text);
  } catch (error) {
    issue(error instanceof EvaluationImportError ? error.code : 'json', 'The report cannot be imported as a bounded, coherent evaluation document.');
    output.verdict = 'inconsistent'; return output;
  }
  output.runId = parsed.runId; output.model = parsed.model;
  output.checks.format = 'verified';
  if (options.expectedFileSha256 && options.expectedFileSha256 !== output.reportSha256) issue('file_hash', 'The original bytes differ from the independently supplied file SHA-256.');
  if (options.expectedModel && options.expectedModel !== parsed.model) issue('requested_model', 'The recorded configured model differs from the expected model.');
  const evidence = inspectFileCreateEvidence(raw);
  output.checks.mission = evidence; output.recordedOutcome = evidence.recordedOutcome;
  if (!evidence.supported) { output.verdict = 'unsupported'; issue('protocol', 'Only the first local file-create mission is supported by this verifier.'); return output; }
  const integrity = inspectIntegrity(raw, parsed.summary);
  const source = inspectSource(raw, options, readBlob);
  output.checks.integrity = integrity; output.checks.source = source;
  output.errors.push(...integrity.errors, ...evidence.errors);
  if (source.status === 'mismatch') output.errors.push(...source.errors);
  const { modelCalls, successfulCalls, usageKnownCalls, costKnownCalls, measuredCostUsd, costComplete } = parsed.summary;
  output.consumption = { modelCalls, successfulCalls, usageKnownCalls, costKnownCalls, measuredCostUsd, costComplete,
    nativeTelemetryConsistent: evidence.errors.length === 0 };
  if (output.errors.length) output.verdict = 'inconsistent';
  else if (source.status !== 'verified') { output.verdict = 'unverifiable'; output.errors.push(...source.errors); }
  else if (parsed.mode !== 'live') { output.verdict = 'synthetic'; issue('synthetic', 'A synthetic integration report cannot establish a real-model mission.'); }
  else {
    output.verdict = evidence.recordedOutcome === 'passed' ? 'consistent-success' : 'consistent-failure';
    output.exitCode = evidence.recordedOutcome === 'passed' ? 0 : 1;
  }
  return output;
}

export async function main(argv) {
  let options;
  try { options = parseVerifyOptions(argv); }
  catch { console.error('Invalid verification options. Use npm run eval:verify -- --help.'); process.exitCode = 2; return; }
  if (options.help) { console.log(HELP); return; }
  let result;
  try { result = verifyReportBytes(await readReportBytes(options.report), options); }
  catch (error) { result = { verificationVersion: 1, kind: 'sklubot-report-verification', verdict: 'unverifiable', exitCode: 2,
    providerAttestation: false, errors: [{ code: error instanceof EvaluationImportError ? error.code : 'read',
      message: 'The report must be a readable regular file within the size limit; no mission was executed and no file was overwritten.' }] }; }
  console.log(JSON.stringify(result, null, 2)); process.exitCode = result.exitCode;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => { console.error('Report verification could not complete. No mission was executed.'); process.exitCode = 2; });
}
