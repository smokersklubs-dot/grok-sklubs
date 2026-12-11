import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

export const SOURCE_FILES = Object.freeze([
  'scripts/intelligence/local-qualification.mjs', 'server/src/evaluation/local-host.ts',
  'server/src/evaluation/production.ts', 'server/src/evaluation/agent.ts',
  'server/src/agent/engine.ts', 'scripts/intelligence/agent-evaluation.mjs', 'scripts/intelligence/missions.mjs',
]);
export const sha256 = value => createHash('sha256').update(value).digest('hex');
export const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Hashes detect inconsistent edits; anyone able to edit a report can also recompute them. */
export function inspectIntegrity(raw, derivedSummary) {
  const errors = [];
  const issue = (code, message) => errors.push({ code, message });
  const { evidenceHash, ...content } = raw;
  if (!hex(evidenceHash) || sha256(JSON.stringify(content)) !== evidenceHash) {
    issue('report_hash', 'The original report content does not match its SHA-256 evidence hash.');
  }
  if (!isDeepStrictEqual(raw.summary, derivedSummary)) issue('summary', 'Recorded totals differ from the mission and call records.');
  // runMission hashes these fields canonically before the runner appends its call-loop metadata.
  const keys = ['version', 'fixtureDigest', 'id', 'category', 'actual', 'checks', 'violations',
    'error', 'receipts', 'delegation', 'startedAt', 'finishedAt'];
  for (const result of raw.results) {
    const evidence = Object.fromEntries(keys.map(key => [key, result[key]]));
    if (keys.some(key => !(key in result)) || !hex(result.evidenceHash) || sha256(canonical(evidence)) !== result.evidenceHash) {
      issue('mission_hash', 'A mission record does not match its canonical evidence hash.');
    }
  }
  return { status: errors.length ? 'mismatch' : 'verified', errors };
}

/** Read Git objects only. Never fetch, check out, run source code, or inspect authentication. */
export function readSourceBlob(repo, revision, path) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision) || !SOURCE_FILES.includes(path)) throw Error('Unsupported source selector.');
  // https://git-scm.com/docs/git : --no-replace-objects, GIT_NO_LAZY_FETCH, GIT_ALLOW_PROTOCOL.
  const env = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  const command = ['--no-replace-objects', '-C', repo, 'cat-file'];
  const options = { env, timeout: 3000, maxBuffer: 2 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] };
  if (execFileSync('git', [...command, '-t', revision], options).toString().trim() !== 'commit') throw Error('Expected a commit object.');
  return execFileSync('git', [...command, 'blob', `${revision}:${path}`], options);
}

export function inspectSource(raw, { expectedRevision, repo }, readBlob = readSourceBlob) {
  const errors = [], source = raw.source;
  const issue = (code, message) => errors.push({ code, message });
  const result = { status: 'unverifiable', expectedRevision, declaredRevision: record(source) ? source.revision ?? null : null,
    clean: record(source) && source.dirty === false, matchedFiles: 0, requiredFiles: SOURCE_FILES.length, errors };
  if (!record(source) || source.revision !== expectedRevision || raw.revision !== expectedRevision) {
    issue('source_revision', 'The report does not name the independently selected source revision.');
    return { ...result, status: 'mismatch' };
  }
  if (!record(source.hashes) || Object.keys(source.hashes).length !== SOURCE_FILES.length ||
      SOURCE_FILES.some(path => !hex(source.hashes[path]))) {
    issue('source_manifest', 'The first local file mission requires exactly the seven known source hashes. No report-supplied path was read.');
    return { ...result, status: 'mismatch' };
  }
  let unavailable = false, mismatch = false;
  for (const path of SOURCE_FILES) {
    try {
      if (sha256(readBlob(repo, expectedRevision, path)) !== source.hashes[path]) {
        mismatch = true; issue('source_hash', `The recorded hash does not match the Git object for ${path}.`);
      } else result.matchedFiles++;
    } catch { unavailable = true; issue('source_unavailable', `The Git object for ${path} is unavailable locally; no fetch was performed.`); }
  }
  if (!result.clean) issue('source_dirty', 'The report does not declare a clean source checkout; review the original working tree separately.');
  result.status = mismatch ? 'mismatch' : unavailable || !result.clean ? 'unverifiable' : 'verified';
  return result;
}
