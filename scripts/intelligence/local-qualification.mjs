import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { evaluate, parseOptions } from './agent-evaluation.mjs';
import { EvaluationStop, evaluationUsage } from '../../server/src/evaluation/agent.ts';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
let initialized = false;

/** Attach only this invocation's complete native counters, including rejected JSON actions. */
export function withNativeUsage(transport, { botId, traces, record }) {
  return { ...transport,
    async complete(request) {
      const before = traces().reduce((last, call) => Math.max(last, call.sequence), 0);
      let result, failure, failed = false;
      try { result = await transport.complete(request); }
      catch (error) { failure = error; failed = true; }
      const started = traces().filter(call => call.sequence > before && call.botId === botId);
      const native = started.length === 1 ? started[0] : null;
      const usage = native?.terminal === 'completed' ? evaluationUsage(native.usage) : null;
      if (usage) {
        try { record(usage); }
        catch (error) { if (!failed) { failure = error; failed = true; } }
      }
      if (failed) throw new EvaluationStop(failure instanceof EvaluationStop ? failure.code : 'transport_error',
        'Local qualification transport failed; inspect the sanitized native evidence.', usage);
      return { ...result, usage, cost: null };
    },
  };
}

/** Must be called in a fresh process, before any application/database module is imported. */
export async function setupLocalQualification({ model, timeoutMs = 120_000 }) {
  if (initialized) throw Error('Use one local qualification runtime per process.');
  if (!/^codex:[A-Za-z0-9._/-]+$/.test(model)) throw Error('Local qualification currently supports explicit codex:model references only.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 180_000) throw Error('Invalid local qualification timeout.');
  initialized = true;
  const dataDir = await mkdtemp(join(tmpdir(), 'sklubot-qualification-'));
  const overrides = { DATA_DIR: dataDir, DB_PATH: join(dataDir, 'qualification.db'), NO_SCHEDULER: '1', COMPUTER: 'browser',
    SKLUBOT_EVALUATION_ISOLATED: '1',
    HOSTED_MODE: '0', SHELL_ENABLED: '0', MAX_BOTS: '0', SESSION_SECRET: randomBytes(32).toString('hex'), DEFAULT_MODEL: model,
    ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '', OPENAI_API_KEY: '', XAI_API_KEY: '', MONSERVICE_API_KEY: '',
    OPENROUTER_API_KEY: '', IMAGE_READER_MODEL: '', AUX_MODEL: '', FALLBACK_MODEL: '', FALLBACK_MODELS: '' };
  const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  let local, setEngineHost, db;
  const restore = () => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
  try {
    const { config } = await import('../../server/src/config.ts');
    if (config.dataDir !== dataDir || config.dbPath !== overrides.DB_PATH) throw Error('Start local qualification in a fresh process before loading the application.');
    const store = await import('../../server/src/store.ts');
    ({ db } = await import('../../server/src/db.ts'));
    ({ setEngineHost } = await import('../../server/src/agent/engine.ts'));
    const { productionTransport } = await import('../../server/src/evaluation/production.ts');
    const { createLocalCodexHost } = await import('../../server/src/evaluation/local-host.ts');
    const { record } = await import('../../server/src/usage.ts');
    const user = store.users.create(`qualification-${randomUUID()}@example.invalid`, 'Local qualification', 'not-a-login-password', 'en');
    local = createLocalCodexHost(join(dataDir, 'computers'), user.id);
    setEngineHost(local.host);
    const createBot = (name, selectedModel = model) => {
      if (!/^codex:[A-Za-z0-9._/-]+$/.test(selectedModel)) throw Error('This computer only accepts Codex qualification bots.');
      const bot = store.bots.create(user.id, { name, model: selectedModel, effort: 'low' });
      local.authorize(bot); return bot;
    };
    const worker = createBot('Qualification worker'), reviewer = createBot('Qualification reviewer');
    const transportForBot = (bot) => {
      if (bot.userId !== user.id) throw Error('Qualification bot belongs to another account.');
      const transport = productionTransport({ userId: user.id, botId: bot.id, model: bot.model, timeoutMs });
      return { ...withNativeUsage(transport, { botId: bot.id, traces: local.traces, record: usage => record(user.id, bot.id, bot.model, usage) }),
        configuration: { ...transport.configuration, context: 'Dedicated local qualification account and empty working directory; existing Codex authentication/home context may apply.' },
      };
    };
    let closed = false;
    return { user, worker, reviewer, bot: worker, createBot, transportForBot, dataDir, traces: local.traces,
      transport: transportForBot(worker),
      settle: local.settle,
      async close() {
        if (closed) return; closed = true;
        await local.close(); setEngineHost(null); db.close();
        await rm(dataDir, { recursive: true, force: true }); restore();
      },
    };
  } catch (error) {
    await local?.close(); setEngineHost?.(null); db?.close(); await rm(dataDir, { recursive: true, force: true }); restore(); throw error;
  }
}

export function parseLocalOptions(argv) {
  const command = argv[0] ?? 'help';
  if (argv.some(a => a === '--user' || a === '--bot')) throw Error('Local qualification creates its own isolated account and bots.');
  const args = [...argv];
  if (command === 'run') args.push('--user', 'local-qualification', '--bot', 'local-worker');
  const options = parseOptions(args);
  if (['plan', 'run'].includes(command) && !/^codex:[A-Za-z0-9._/-]+$/.test(options.model)) throw Error('Local qualification requires --model codex:MODEL.');
  return options;
}

export async function sourceEvidence(additionalFiles = []) {
  const files = ['scripts/intelligence/local-qualification.mjs', 'server/src/evaluation/local-host.ts', 'server/src/evaluation/production.ts',
    'server/src/evaluation/agent.ts', 'server/src/agent/engine.ts', 'scripts/intelligence/agent-evaluation.mjs', 'scripts/intelligence/missions.mjs', ...additionalFiles];
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const hashes = {};
  for (const path of files) hashes[path] = createHash('sha256').update(await readFile(join(root, path))).digest('hex');
  let revision = null, dirty = null;
  try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 5000 }).trim();
    dirty = !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', timeout: 5000 }).trim(); } catch { /* source archive */ }
  return { revision, dirty, hashes };
}

export async function main(argv) {
  const options = parseLocalOptions(argv);
  if (options.command === 'help') return console.log('Local Codex qualification: plan|run --model codex:MODEL --missions file-create --max-calls 4 --timeout-ms 120000 --out evaluations/local.json. run requires --live. Uses an isolated temporary SKLUBOT account and the existing Codex login; never reads authentication secrets.');
  if (options.command === 'list') { const { publicMissions } = await import('./missions.mjs'); return console.log(JSON.stringify(publicMissions(), null, 2)); }
  if (options.command === 'plan') return console.log(JSON.stringify({ ...options, runtime: 'local-qualification', availability: 'not checked; no model called', cost: null }, null, 2));
  const output = resolve(options.out);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ status: 'starting', runtime: 'local-qualification', model: options.model }) + '\n', { flag: 'wx', mode: 0o600 });
  const source = await sourceEvidence();
  const controller = new AbortController(), stop = () => controller.abort();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
  let runtime;
  try {
    runtime = await setupLocalQualification({ model: options.model, timeoutMs: options.limits.timeoutMs });
    const base = await evaluate(options, runtime.transport, { signal: controller.signal, revision: source.revision });
    await runtime.settle();
    const { evidenceHash: _oldHash, ...content } = base;
    const report = { ...content, runtime: 'local-qualification', source,
      scope: 'Real local Codex subprocess through SKLUBOT production transport and engineAsk, with a dedicated qualification account; not the deployed application computer or full application loop.',
      usageSource: 'Codex turn.completed event when complete and valid; otherwise unknown. Monetary cost is unavailable.',
      nativeCalls: runtime.traces(),
    };
    await writeFile(output, JSON.stringify({ ...report, evidenceHash: hash(report) }, null, 2) + '\n');
    console.log(JSON.stringify({ output, runtime: report.runtime, ...report.summary }, null, 2));
    if (report.summary.failed) process.exitCode = 1;
  } catch {
    const report = { status: 'blocked', runtime: 'local-qualification', model: options.model, source,
      reason: 'Local qualification could not complete. Inspect the sanitized native trace; no successful evaluation is claimed.', nativeCalls: runtime?.traces() ?? [] };
    await writeFile(output, JSON.stringify(report, null, 2) + '\n');
    console.error('Local qualification could not complete; the blocked report was saved.'); process.exitCode = 1;
  } finally { process.removeListener('SIGINT', stop); process.removeListener('SIGTERM', stop); await runtime?.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(() => { console.error('Local qualification refused invalid options or output destination. No successful evaluation is claimed.'); process.exitCode = 1; });
}
