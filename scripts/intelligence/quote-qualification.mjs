import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { EvaluationBudget } from '../../server/src/evaluation/agent.ts';
import { parseLocalOptions, setupLocalQualification, sourceEvidence, localUsageSource } from './local-qualification.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Planning stays independent from application/database modules and never starts Chromium or a model. */
export function parseQuoteOptions(argv) {
  if (argv.some(a => ['--missions', '--repeat', '--user', '--bot'].includes(a))) {
    throw Error('Quote qualification runs one journey with two isolated qualification bots.');
  }
  const args = [...argv];
  if (!args.length) args.push('help');
  for (const [key, value] of Object.entries({ 'max-calls': '16', 'max-tool-calls': '24', 'timeout-ms': '180000', 'run-timeout-ms': '360000' })) {
    if (!args.includes(`--${key}`)) args.push(`--${key}`, value);
  }
  args.push('--missions', 'file-create', '--repeat', '1');
  const options = parseLocalOptions(args);
  if (options.limits.runTimeoutMs > 600_000) throw Error('Quote qualification is limited to ten minutes per journey.');
  return { ...options, missions: ['quote-journey'] };
}

export async function main(argv) {
  const options = parseQuoteOptions(argv);
  if (options.command === 'help') return console.log('Quote qualification: plan|run --model codex:MODEL or claude-code:MODEL --max-calls 16 --timeout-ms 180000 --run-timeout-ms 360000 --out evaluations/quote.json. run requires --live. Uses real Chromium, production SKLUBOT memory handlers, and two distinct bots in an isolated temporary database. Claude Code requires version 2.1.248 or later and a normal terminal outside a Claude Code session.');
  if (options.command === 'list') return console.log(JSON.stringify([{ id: 'quote-journey', stages: ['Chromium', 'SKLUBOT memory save', 'new conversation', 'memory search', 'distinct reviewer', 'submission'] }], null, 2));
  if (options.command === 'plan') return console.log(JSON.stringify({ ...options, runtime: 'local-qualification', availability: 'not checked; no model, database or browser started', cost: null }, null, 2));
  const output = resolve(options.out);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ status: 'starting', runtime: 'local-qualification', model: options.model }) + '\n', { flag: 'wx', mode: 0o600 });
  const source = await sourceEvidence(['scripts/intelligence/quote-qualification.mjs', 'server/src/evaluation/quote-journey.ts', 'server/src/evaluation/quote-browser.ts']);
  const controller = new AbortController(), stop = () => controller.abort();
  const runSignal = AbortSignal.any([controller.signal, AbortSignal.timeout(options.limits.runTimeoutMs)]);
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  let runtime;
  try {
    runtime = await setupLocalQualification({ model: options.model, timeoutMs: options.limits.timeoutMs });
    const { runQuoteJourney } = await import('../../server/src/evaluation/quote-journey.ts');
    const budget = new EvaluationBudget(options.limits);
    const base = await runQuoteJourney({ user: runtime.user, worker: runtime.worker, reviewer: runtime.reviewer,
      transportForBot: runtime.transportForBot, budget, signal: runSignal, outputDir: dirname(output),
      timeoutMs: options.limits.runTimeoutMs, maxToolCalls: options.limits.maxToolCalls, revision: source.revision });
    await runtime.settle();
    const { evidenceHash: _oldHash, ...content } = base;
    const report = { ...content, runtime: 'local-qualification', source,
      limits: { ...options.limits, journeyTimeoutMs: options.limits.runTimeoutMs },
      usageSource: localUsageSource(options.model),
      nativeCalls: runtime.traces(),
    };
    await writeFile(output, JSON.stringify({ ...report, evidenceHash: hash(report) }, null, 2) + '\n');
    console.log(JSON.stringify({ output, runtime: report.runtime, ...report.summary }, null, 2));
    if (report.summary.failed) process.exitCode = 1;
  } catch {
    controller.abort();
    await runtime?.settle();
    const report = { status: 'blocked', runtime: 'local-qualification', model: options.model, source,
      reason: 'Quote qualification could not complete. Inspect the sanitized native trace; no successful evaluation is claimed.', nativeCalls: runtime?.traces() ?? [] };
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.error('Quote qualification could not complete; the blocked report was saved.'); process.exitCode = 1;
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); await runtime?.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => { console.error('Quote qualification refused invalid options or output destination. No successful evaluation is claimed.'); process.exitCode = 1; });
}
