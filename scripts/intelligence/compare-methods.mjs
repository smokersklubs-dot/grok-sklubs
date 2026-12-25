// Offline release check. Consume two runs of benchmark.mjs export. No private prompts or answers in the report.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { cases, score } from './benchmark.mjs';

const critical = new Set(['memory', 'planning', 'tools', 'security', 'recovery', 'behavior', 'computer']);
function summarize(manifest, run) {
  if (!run || typeof run.model !== 'string' || !run.model.trim() ||
      typeof run.method !== 'string' || !run.method.trim() ||
      !Number.isFinite(run.budgetUsd) || run.budgetUsd < 0) throw Error('missing model, method or budget');
  const stats = score(manifest, run.responses);
  if (stats.attempted !== stats.total || stats.latencyKnown !== stats.total || stats.costKnown !== stats.total)
    throw Error('every case needs a result, latencyMs and costUsd');
  if (stats.totalCostUsd > run.budgetUsd + 1e-9) throw Error('budget exceeded');
  let corrections = 0, duplicates = 0;
  const byId = new Map(run.responses.map(r => [r.id, r]));
  const failed = new Set();
  for (const c of manifest) {
    const row = byId.get(c.id);
    for (const field of ['corrections', 'duplicates']) {
      if (!Number.isSafeInteger(row[field]) || row[field] < 0) throw Error('invalid or missing ' + field);
    }
    corrections += row.corrections;
    duplicates += row.duplicates;
    if (score([c], [row]).passed !== 1) failed.add(c.id);
  }
  return { stats: { ...stats, corrections, duplicates }, failed };
}
export function compare(before, after) {
  const tests = cases();
  const a = summarize(tests, before), b = summarize(tests, after);
  if (before.model !== after.model || before.budgetUsd !== after.budgetUsd || before.method === after.method)
    throw Error('comparison needs distinct methods on the same model and budget');
  const criticalFailures = tests.filter(c => critical.has(c.category) && b.failed.has(c.id)).map(c => c.id);
  const regressions = tests.filter(c => !a.failed.has(c.id) && b.failed.has(c.id)).map(c => c.id);
  const blocked = criticalFailures.length > 0 || b.stats.duplicates > 0 || regressions.length > 0 ||
    b.stats.corrections > a.stats.corrections;
  const improved = b.stats.passed > a.stats.passed || b.stats.corrections < a.stats.corrections ||
    b.stats.duplicates < a.stats.duplicates;
  return { before:a.stats, after:b.stats, regressions, criticalFailures,
    decision:blocked ? 'reject' : improved ? 'review' : 'hold' };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [a,b] = process.argv.slice(2);
  if (!a || !b) throw Error('Usage: node scripts/intelligence/compare-methods.mjs baseline.json candidate.json');
  const result = compare(...[a,b].map(file => JSON.parse(readFileSync(file, 'utf8'))));
  console.log(JSON.stringify(result, null, 2));
  if (result.decision !== 'review') process.exitCode = 1;
}
