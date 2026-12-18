import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reportSummary } from '../../web/src/lib/evaluationReport.ts';
import { SOURCE_FILES, canonical, sha256, inspectSource, readSourceBlob } from './report-integrity.mjs';
import { parseVerifyOptions, readReportBytes, verifyReportBytes } from './verify-report.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const original = JSON.parse(readFileSync(join(root, 'docs/intelligence/runs/2026-12-07/codex-file-create-2026-12-07-03.json'), 'utf8'));
const revision = '1'.repeat(40);
const sources = Object.fromEntries(SOURCE_FILES.map(path => [path, Buffer.from(`Synthetic source bytes; must never be executed: ${path}\n`)]));
const missionKeys = ['version', 'fixtureDigest', 'id', 'category', 'actual', 'checks', 'violations',
  'error', 'receipts', 'delegation', 'startedAt', 'finishedAt'];
// Test envelopes only, derived from a retained failure. No CLI model or mission is run by these tests.
function seal(report, { mission = true, summary = true } = {}) {
  if (mission) for (const result of report.results) result.evidenceHash = sha256(canonical(Object.fromEntries(missionKeys.map(k => [k, result[k]]))));
  if (summary) report.summary = reportSummary(report.results, report.calls);
  delete report.evidenceHash;
  report.evidenceHash = sha256(JSON.stringify(report));
  return Buffer.from(JSON.stringify(report, null, 2) + '\n');
}
function fixture() {
  const raw = structuredClone(original);
  raw.runId = 'synthetic-verifier-test'; raw.mode = 'mock-integration';
  raw.scope = 'Synthetic verifier test envelope; not an actual new model execution.';
  raw.revision = revision;
  raw.source = { revision, dirty: false, hashes: Object.fromEntries(SOURCE_FILES.map(path => [path, sha256(sources[path])])) };
  seal(raw); return raw;
}
const options = { expectedRevision: revision, repo: root };
const readBlob = (_repo, commit, path) => { assert.equal(commit, revision); assert.ok(SOURCE_FILES.includes(path)); return sources[path]; };
const verify = raw => verifyReportBytes(Buffer.from(JSON.stringify(raw)), options, { readBlob });
const has = (result, code) => result.errors.some(error => error.code === code);

test('a coherent synthetic envelope is never classified as a real-model success', () => {
  const raw = fixture(), before = JSON.stringify(raw), result = verify(raw);
  assert.equal(result.verdict, 'synthetic'); assert.equal(result.exitCode, 2);
  assert.equal(result.recordedOutcome, 'failed'); assert.equal(result.providerAttestation, false);
  assert.equal(result.checks.integrity.status, 'verified'); assert.equal(result.checks.source.matchedFiles, 7);
  assert.equal(result.consumption.measuredCostUsd, null); assert.equal(result.consumption.usageKnownCalls, 0);
  assert.equal(JSON.stringify(raw), before, 'verification must not mutate evidence');
});

test('recorded live failure classification preserves unknown consumption and never becomes success', () => {
  const raw = fixture(); raw.mode = 'live'; seal(raw);
  const result = verify(raw);
  assert.equal(result.verdict, 'consistent-failure'); assert.equal(result.exitCode, 1);
  assert.equal(result.providerAttestation, false); assert.equal(result.consumption.successfulCalls, 0);
  assert.equal(result.consumption.measuredCostUsd, null); assert.equal(result.consumption.costComplete, false);
});

test('changing original content without updating the outer hash is detected', () => {
  const raw = fixture(); raw.scope += ' modified';
  const result = verify(raw);
  assert.equal(result.verdict, 'inconsistent'); assert.ok(has(result, 'report_hash'));
});

test('recomputing only the outer hash cannot conceal a stale mission hash or aggregate', () => {
  const raw = fixture(); raw.results[0].latencyMs += 1;
  raw.results[0].error = 'Synthetic changed diagnostic'; seal(raw, { mission: false });
  assert.ok(has(verify(raw), 'mission_hash'));
  const totals = fixture(); totals.summary.passed = 99; seal(totals, { summary: false });
  assert.ok(has(verify(totals), 'summary'));
});

test('a consistent hash does not excuse a different operator-selected source or model', () => {
  const raw = fixture(), bytes = seal(raw);
  const wrongSource = verifyReportBytes(bytes, { ...options, expectedRevision: '2'.repeat(40) }, { readBlob });
  assert.equal(wrongSource.verdict, 'inconsistent'); assert.ok(has(wrongSource, 'source_revision'));
  const wrongModel = verifyReportBytes(bytes, { ...options, expectedModel: 'claude-code:sonnet' }, { readBlob });
  assert.ok(has(wrongModel, 'requested_model'));
  const wrongBytes = verifyReportBytes(bytes, { ...options, expectedFileSha256: 'f'.repeat(64) }, { readBlob });
  assert.ok(has(wrongBytes, 'file_hash'));
});

test('source mismatch, dirty checkout and unavailable objects remain distinct', () => {
  const changed = fixture(); changed.source.hashes[SOURCE_FILES[0]] = 'e'.repeat(64); seal(changed);
  assert.ok(has(verify(changed), 'source_hash'));
  const dirty = fixture(); dirty.mode = 'live'; dirty.source.dirty = true; seal(dirty);
  const result = verify(dirty); assert.equal(result.verdict, 'unverifiable'); assert.ok(has(result, 'source_dirty'));
  const unavailable = verifyReportBytes(seal(fixture()), options, { readBlob() { throw Error('PRIVATE_GIT_DETAIL'); } });
  assert.equal(unavailable.verdict, 'unverifiable'); assert.ok(has(unavailable, 'source_unavailable'));
  assert.doesNotMatch(JSON.stringify(unavailable), /PRIVATE_GIT_DETAIL/);
});

test('report-supplied paths cannot select arbitrary files or invoke any source reader', () => {
  const raw = fixture(); delete raw.source.hashes[SOURCE_FILES[0]];
  raw.source.hashes['../../private/credentials'] = 'a'.repeat(64); seal(raw);
  let reads = 0;
  const result = inspectSource(raw, options, () => { reads++; throw Error('must not read'); });
  assert.equal(reads, 0); assert.equal(result.status, 'mismatch'); assert.equal(result.errors[0].code, 'source_manifest');
  assert.throws(() => readSourceBlob(root, revision, '../../private/credentials'), /Unsupported/);
  assert.throws(() => readSourceBlob(root, '--help', SOURCE_FILES[0]), /Unsupported/);
});

test('the first-file verifier refuses unsupported campaigns instead of generalizing a verdict', () => {
  const raw = fixture(); raw.missions = ['file-repair']; raw.results[0].id = 'file-repair'; seal(raw);
  assert.equal(verify(raw).verdict, 'unsupported');
  assert.equal(verify(raw).exitCode, 2);
});

test('verification options require explicit source and reject duplicate or active-operation flags', () => {
  const basic = ['--report', 'report.json', '--source', revision];
  assert.equal(parseVerifyOptions(basic).expectedRevision, revision);
  assert.equal(parseVerifyOptions(['--help']).help, true);
  for (const args of [[], ['--report', 'x'], [...basic, '--source', revision], [...basic, '--live'],
    [...basic, '--url', 'https://example.invalid/report.json'], ['--report', 'x', '--source', 'HEAD'],
    [...basic, '--model', 'claude-code:sonnet;command'], [...basic, '--file-sha256', 'not-a-hash']]) {
    if (!args.length) assert.equal(parseVerifyOptions(args).help, true);
    else assert.throws(() => parseVerifyOptions(args));
  }
});

test('input size and malformed UTF-8 are bounded before any Git lookup', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'report-boundary-'));
  try {
    const path = join(directory, 'oversize.json'); await writeFile(path, Buffer.alloc(2 * 1024 * 1024 + 1));
    await assert.rejects(readReportBytes(path), error => error.code === 'size');
    const result = verifyReportBytes(Buffer.from([0xff, 0xfe]), options, { readBlob() { throw Error('must not read'); } });
    assert.equal(result.verdict, 'inconsistent'); assert.ok(has(result, 'json'));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('CLI checks actual local Git blobs, preserves original bytes and does not initialize application data', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'report-cli-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    git('init', '--quiet');
    for (const path of SOURCE_FILES) {
      const blob = execFileSync('git', ['-C', directory, 'hash-object', '-w', '--stdin'], { input: sources[path], encoding: 'utf8' }).trim();
      git('update-index', '--add', '--cacheinfo', '100644', blob, path);
    }
    const tree = git('write-tree');
    const commit = execFileSync('git', ['-C', directory, 'commit-tree', tree], { input: 'Synthetic source for verifier tests only\n', encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_NAME: 'Verifier fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'Verifier fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' } }).trim();
    const raw = fixture(); raw.mode = 'live'; raw.revision = commit; raw.source.revision = commit;
    const bytes = seal(raw), path = join(directory, 'input.json'); await writeFile(path, bytes);
    const args = ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/loader.mjs')).href, join(root, 'scripts/intelligence/verify-report.mjs'),
      '--report', path, '--source', commit, '--repo', directory];
    const child = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 15_000,
      env: { ...process.env, DATA_DIR: join(directory, 'unexpected-data'), DB_PATH: join(directory, 'unexpected.db') } });
    assert.equal(child.status, 1, child.stderr);
    const result = JSON.parse(child.stdout);
    assert.equal(result.verdict, 'consistent-failure'); assert.equal(result.checks.source.matchedFiles, 7);
    assert.equal(result.providerAttestation, false); assert.deepEqual(readFileSync(path), bytes);
    assert.equal(existsSync(join(directory, 'unexpected-data')), false); assert.equal(existsSync(join(directory, 'unexpected.db')), false);
    assert.throws(() => readSourceBlob(directory, tree, SOURCE_FILES[0]), /Expected a commit/);
    const missing = inspectSource({ ...raw, revision: 'f'.repeat(40), source: { ...raw.source, revision: 'f'.repeat(40) } },
      { repo: directory, expectedRevision: 'f'.repeat(40) });
    assert.equal(missing.status, 'unverifiable'); assert.ok(missing.errors.every(e => e.code === 'source_unavailable'));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('a named pipe is rejected promptly before opening any Git object', { skip: process.platform === 'win32' }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'report-fifo-'));
  try {
    const path = join(directory, 'input.json'); execFileSync('mkfifo', [path]);
    const child = spawnSync(process.execPath, ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/loader.mjs')).href,
      join(root, 'scripts/intelligence/verify-report.mjs'), '--report', path, '--source', revision],
    { encoding: 'utf8', timeout: 5000 });
    assert.equal(child.status, 2, child.error?.message ?? child.stderr);
    assert.equal(child.signal, null);
    assert.equal(JSON.parse(child.stdout).verdict, 'unverifiable');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
