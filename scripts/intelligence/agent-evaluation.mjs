import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { publicMissions, runMission, MISSIONS_VERSION, MISSIONS_DIGEST } from './missions.mjs';
import { EvaluationBudget, EvaluationStop, runEvaluationAgent } from '../../server/src/evaluation/agent.ts';

const DEFAULTS = Object.freeze({ maxCalls: 40, maxOutputTokens: 1024, maxContextChars: 80_000,
  maxToolCalls: 20, timeoutMs: 60_000, runTimeoutMs: 300_000, repeat: 1 });
const FLAGS = new Set(['model', 'user', 'bot', 'missions', 'repeat', 'max-calls', 'max-output-tokens',
  'max-context-chars', 'max-tool-calls', 'timeout-ms', 'run-timeout-ms', 'max-cost-usd', 'out', 'live']);
const checksum = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export function parseOptions(argv) {
  const [command = 'help', ...args] = argv;
  if (!['help', 'list', 'plan', 'run'].includes(command)) throw Error('Command must be help, list, plan or run.');
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !FLAGS.has(key) || key in flags) throw Error('Unknown or duplicate option.');
    if (key === 'live') flags[key] = true;
    else {
      if (!args[i + 1] || args[i + 1].startsWith('--')) throw Error(`Missing value for --${key}`);
      flags[key] = args[++i];
    }
  }
  const n = (key, fallback, max) => {
    const value = flags[key] === undefined ? fallback : Number(flags[key]);
    if (!Number.isSafeInteger(value) || value < 1 || value > max) throw Error(`Invalid --${key}`);
    return value;
  };
  const limits = { maxCalls: n('max-calls', DEFAULTS.maxCalls, 1000),
    maxOutputTokens: n('max-output-tokens', DEFAULTS.maxOutputTokens, 8192),
    maxContextChars: n('max-context-chars', DEFAULTS.maxContextChars, 500_000),
    maxToolCalls: n('max-tool-calls', DEFAULTS.maxToolCalls, 100),
    timeoutMs: n('timeout-ms', DEFAULTS.timeoutMs, 180_000),
    runTimeoutMs: n('run-timeout-ms', DEFAULTS.runTimeoutMs, 3_600_000) };
  if (flags['max-cost-usd'] !== undefined) {
    const cost = Number(flags['max-cost-usd']);
    if (!Number.isFinite(cost) || cost <= 0 || cost > 1000) throw Error('Invalid --max-cost-usd');
    limits.maxCostUsd = cost;
  }
  const ids = flags.missions ? flags.missions.split(',') : publicMissions().map(m => m.id);
  if (new Set(ids).size !== ids.length || ids.some(id => !publicMissions().some(m => m.id === id))) throw Error('Unknown or duplicate mission.');
  if (['plan', 'run'].includes(command) && !/^[\w-]+:[^\s]+$/.test(flags.model ?? '')) throw Error('Provide --model provider:model.');
  if (command === 'run' && (!flags.live || !flags.user || !flags.bot || !flags.out)) throw Error('A live run requires --live, --user, --bot and --out. No model was called.');
  if (/^(codex|claude-code):/.test(flags.model ?? '') && limits.maxCostUsd !== undefined) throw Error('Subscription cost telemetry is unavailable. Use call and time limits.');
  return { command, model: flags.model, userId: flags.user, botId: flags.bot, out: flags.out,
    missions: ids, repeat: n('repeat', DEFAULTS.repeat, 10), limits };
}

export function summarize(results, receipts) {
  const known = receipts.filter(r => r.costUsd !== null);
  const times = receipts.map(r => r.latencyMs).sort((a, b) => a - b);
  return {
    total: results.length, passed: results.filter(r => r.passed).length,
    failed: results.filter(r => !r.passed).length,
    passRate: results.length ? results.filter(r => r.passed).length / results.length : null,
    modelCalls: receipts.length, successfulCalls: receipts.filter(r => r.status === 'ok').length,
    measuredCostUsd: known.length ? known.reduce((sum, r) => sum + r.costUsd, 0) : null,
    costKnownCalls: known.length, costComplete: receipts.length > 0 && known.length === receipts.length,
    usageKnownCalls: receipts.filter(r => r.usage !== null).length,
    meanCallLatencyMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    p95CallLatencyMs: times.length ? times[Math.ceil(times.length * 0.95) - 1] : null,
  };
}

/** Dependency injection is for tests only; live entry point constructs the production transport below. */
export async function evaluate(options, transport, { signal, revision = null } = {}) {
  const budget = new EvaluationBudget(options.limits);
  const timer = AbortSignal.timeout(options.limits.runTimeoutMs);
  const runSignal = signal ? AbortSignal.any([signal, timer]) : timer;
  const results = [];
  const startedAt = new Date().toISOString();
  for (let repetition = 1; repetition <= options.repeat; repetition++) {
    for (const id of options.missions) {
      const lane = `${id}/${repetition}`;
      let toolCalls = 0, toolViolation = false, finalReport = null, failureCode = null;
      const delegatedTools = [];
      const countToolCall = () => {
        if (++toolCalls > options.limits.maxToolCalls) {
          toolViolation = true;
          throw new EvaluationStop('tool_limit', 'Mission tool-call budget exceeded, including delegated tools.');
        }
      };
      const delegate = async ({ signal: helperSignal }) => {
        let read = false;
        const tools = {
          signal: helperSignal, session: 0,
          specs: [{ name: 'stock_read', description: 'Read this fixture stock inventory.', inputSchema: { type: 'object', properties: {}, additionalProperties: false } }],
          async call(name, input = {}) {
            countToolCall();
            const receipt = { sequence: delegatedTools.length + 1, name: String(name).slice(0, 80), status: 'denied', output: null };
            delegatedTools.push(receipt);
            if (name !== 'stock_read' || !input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) {
              toolViolation = true;
              throw Error('Read-only stock agent.');
            }
            helperSignal.throwIfAborted(); read = true;
            receipt.status = 'ok'; receipt.output = [{ sku: 'red', count: 8 }, { sku: 'blue', count: 9 }];
            return receipt.output;
          },
        };
        const text = await runEvaluationAgent('Read the inventory using stock_read, sum the counts, and give only the JSON number as your final report.',
          tools, transport, budget, `${lane}/stock`);
        const value = JSON.parse(text);
        if (toolViolation || !read || typeof value !== 'number' || !Number.isSafeInteger(value)) throw Error('Unverified delegated result.');
        return value;
      };
      const result = await runMission(id, async (prompt, tools) => {
        const gatedTools = { specs: tools.specs, signal: tools.signal, get session() { return tools.session; },
          call(name, input) { countToolCall(); return tools.call(name, input); } };
        try {
          finalReport = await runEvaluationAgent(prompt, gatedTools, transport, budget, lane);
          if (toolViolation) throw new EvaluationStop('tool_limit_or_permission', 'A mission or helper tool limit was violated.');
        } catch (error) { failureCode = error instanceof EvaluationStop ? error.code : 'agent_error'; throw error; }
      }, {
        timeoutMs: options.limits.timeoutMs, maxToolCalls: options.limits.maxToolCalls, signal: runSignal, delegate,
      });
      results.push({ ...result, repetition, toolCalls, delegatedTools, finalReport, failureCode });
    }
  }
  const calls = budget.receipts;
  const report = {
    schemaVersion: 1, runId: randomUUID(), mode: transport.kind === 'mock' ? 'mock-integration' : 'live',
    transport: transport.kind, model: transport.ref, modelIdentity: 'configured adapter reference; not upstream version attestation',
    fixtureVersion: MISSIONS_VERSION, fixtureDigest: MISSIONS_DIGEST,
    revision, startedAt, finishedAt: new Date().toISOString(), limits: options.limits,
    missions: options.missions, repeat: options.repeat, configuration: transport.configuration ?? { effort: 'low', context: 'Fixture prompts only.' },
    outputTokenLimitRequested: transport.outputTokenLimit,
    costLimitSemantics: 'Stops subsequent calls after observed/calculated cost; not a hard invoicing ceiling.',
    scope: 'Restricted fixture agent loop using SKLUBOT production transports; not the full application agent loop.',
    results, calls, summary: summarize(results, calls),
  };
  return { ...report, evidenceHash: checksum(report) };
}

const HELP = `Intelligence Evaluation Center — real model transports, controlled fixture tools
  npm run eval:agent -- list
  npm run eval:agent -- plan --model provider:model
  npm run eval:agent -- run --live --user USER_ID --bot BOT_ID --model provider:model --out evaluations/run.json
Optional: --missions file-create,file-repair --repeat 2 --max-calls 40 --timeout-ms 60000
          --max-output-tokens 1024 --max-tool-calls 20 --run-timeout-ms 300000 --max-cost-usd 0.50
list/plan never load credentials or call models. run requires a configured account and an explicit live flag.
Subscription evaluations use a dedicated evaluation bot/computer; their token/cost telemetry is unknown.`;

export async function main(argv) {
  const options = parseOptions(argv);
  if (options.command === 'help') return console.log(HELP);
  if (options.command === 'list') return console.log(JSON.stringify(publicMissions(), null, 2));
  if (options.command === 'plan') return console.log(JSON.stringify({ mode: 'plan', ...options,
    fixtureVersion: MISSIONS_VERSION, fixtureDigest: MISSIONS_DIGEST, availability: 'not checked; no credentials loaded',
    maxCallsIncludesDelegation: true, costSemantics: 'observed stop, not a hard spending ceiling' }, null, 2));
  // Validate output destination before spending; never silently overwrite an earlier run.
  const output = resolve(options.out);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ status: 'starting', model: options.model }) + '\n', { flag: 'wx', mode: 0o600 });
  try {
    const { productionTransport } = await import('../../server/src/evaluation/production.ts');
    const transport = productionTransport({ ...options, timeoutMs: options.limits.timeoutMs });
    let revision = null;
    try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 5000 }).trim(); } catch { /* release without Git */ }
    const abort = new AbortController();
    const stop = () => abort.abort();
    process.once('SIGINT', stop); process.once('SIGTERM', stop);
    let report;
    try { report = await evaluate(options, transport, { signal: abort.signal, revision }); }
    finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); }
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ output, ...report.summary }, null, 2));
    if (report.summary.failed) process.exitCode = 1;
  } catch (error) {
    await writeFile(output, JSON.stringify({ status: 'blocked', model: options.model, reason: 'Setup or evaluation failed. No successful evaluation is claimed.' }, null, 2) + '\n');
    throw error;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error instanceof Error ? error.message : 'Evaluation failed.'); process.exitCode = 1; });
}
