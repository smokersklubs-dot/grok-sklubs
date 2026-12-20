/** Optional, offline ChatML adapter for quote-journey/2. Never registered as a product provider. */
import { fork } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { Socket } from 'node:net';
import { Socket as Datagram } from 'node:dgram';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const runtime = 'local-gguf-lab';
const limits = Object.freeze({ maxCalls: 14, maxToolCalls: 18, maxOutputTokens: 144,
  maxContextChars: 30_000, timeoutMs: 330_000, runTimeoutMs: 360_000 });
const settings = Object.freeze({ contextSize: 4096, threads: 2, batchSize: 256, temperature: 0, seed: 42 });
const sha = value => createHash('sha256').update(value).digest('hex');
const usage = 'node scripts/intelligence/quote-gguf.mjs plan|run [--live] --gguf FILE.gguf --sha256 DIGEST --llama-dir DIR/node-llama-cpp --out NEW_DIRECTORY';

export function parseOptions([command = 'help', ...args]) {
  if (command === 'help' && !args.length) return { command };
  if (!['plan', 'run'].includes(command)) throw Error(usage);
  const fields = new Map();
  while (args.length) {
    const key = args.shift();
    if (fields.has(key) || !['--gguf', '--sha256', '--llama-dir', '--out', '--live'].includes(key)) throw Error(usage);
    const value = key === '--live' ? true : args.shift();
    if (value !== true && (!value?.trim() || value.startsWith('-') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)|[\0\r\n]/i.test(value))) throw Error(usage);
    fields.set(key, value);
  }
  if (fields.has('--live') !== (command === 'run') || !fields.has('--llama-dir') || !fields.has('--out')
      || !/^[a-f0-9]{64}$/.test(fields.get('--sha256')) || !fields.get('--gguf')?.endsWith('.gguf')
      || /-\d{5}-of-\d{5}\.gguf$/.test(fields.get('--gguf'))) throw Error(usage);
  return { command, gguf: resolve(fields.get('--gguf')), digest: fields.get('--sha256'),
    llamaDir: resolve(fields.get('--llama-dir')), out: resolve(fields.get('--out')) };
}

// Only field formats are constrained. No fixture instance, persisted value or proposed answer
// enters the grammar. Each inference can decline, and the reviewer can return either verdict.
export function grammarFor(tools, reviewer) {
  const lit = JSON.stringify;
  function fieldType(name, key, spec) {
    if (spec.enum) return '(' + spec.enum.map(v => lit(lit(v))).join(' | ') + ')';
    if (name === 'memory_save' && key === 'text') return lit('"The quote ') + ' ref ' + lit(' has quantity ') + ' qty ' + lit('."');
    if (key === 'reference' && spec.pattern === '^Q-[A-F0-9]{10}$') return lit('"') + ' ref ' + lit('"');
    if (key === 'quantity' && spec.type === 'integer' && spec.minimum === 1 && spec.maximum === 9999) return 'qty';
    if (spec.type === 'string') return 'str';
    throw Error('Unsupported tool schema');
  }
  const choices = tools.map(({ name, inputSchema }) => {
    const fields = Object.entries(inputSchema.properties).map(([key, spec], i) =>
      lit((i ? ',' : '') + lit(key) + ':') + ' ' + fieldType(name, key, spec));
    return [lit('{"name":' + lit(name) + ',"arguments":'), lit('{'), ...fields, lit('}'), lit('}')].join(' ');
  });
  if (!tools.length) choices.push(reviewer
    ? lit('{"reference":"') + ' ref ' + lit('","quantity":') + ' qty ' + lit(',"agrees":') + ' ("true" | "false") ' + lit('}')
    : lit('{"report":') + ' str ' + lit('}'));
  choices.push(lit('{"stop":') + ' str ' + lit('}'));
  return 'root ::= ' + choices.join(' | ') + '\nref ::= ' + lit('Q-') + ' ' + '[0-9A-F] '.repeat(10).trim() +
    '\nqty ::= [1-9] [0-9]? [0-9]? [0-9]?\n' + String.raw`str ::= "\"" [^"\\\x00-\x1f]+ "\""` + '\n';
}

function format(block) {
  if (block.type === 'text') return block.text;
  if (block.type === 'tool_result') return 'Tool result: ' + block.content.map(format).join('\n');
  if (block.type === 'tool_use') return JSON.stringify({ name: block.name, arguments: block.input });
  throw Error('Unsupported content');
}

export function ggufTransport({ llama, weights, session, ref, reviewer, traces }) {
  return { ref, kind: runtime, outputTokenLimit: true,
    configuration: { effort: 'low', context: 'Local CPU, ChatML, GBNF restricted to offered schemas plus stop, one tool per turn. Synthetic quote fixture only.' },
    async complete(request) {
      const { tools, signal, maxTokens } = request;
      const rule = grammarFor(tools, reviewer);
      const trace = { sequence: traces.length + 1, role: reviewer ? 'reviewer' : 'worker',
        offered: tools.map(t => t.name), grammarHash: sha(rule), terminal: 'failed', outputTokens: 0 };
      traces.push(trace);
      const grammar = await llama.createGrammar({ grammar: rule, trimWhitespaceSuffix: true });
      const system = request.system + '\nYou can request one tool call per reply. Use JSON with name and arguments. Only the currently available tools are valid. Copy values exactly. Never fill in missing values. If a necessary fact cannot be obtained, return a stop reason.';
      const messages = request.messages.map(m => ({ role: m.role, text: m.content.map(format).join('\n') }));
      const history = messages.slice(0, -1).map(m => m.role === 'assistant' ? { type: 'model', response: [m.text] } : { type: m.role, text: m.text });
      // Replace history on every call, including after restart and when switching bot.
      session.setChatHistory([{ type: 'system', text: system }, ...history]);
      const prompt = messages.at(-1).text + (tools.length ? '\nAvailable tools for the next action:\n'
        + tools.map(t => t.name + '(' + Object.keys(t.inputSchema.properties).join(', ') + ') ' + t.description).join('\n')
        + '\nChoose the next required tool in order and call it in JSON.' : '\nNo more tools. Return the requested final JSON verdict or report.');
      if (weights.tokenize(system + '\n' + history.map(m => JSON.stringify(m)).join('\n') + prompt).length > 3650) throw Error('Context limit');
      signal.throwIfAborted();
      const { responseText, stopReason } = await session.promptWithMeta(prompt, {
        signal, grammar, temperature: settings.temperature, seed: settings.seed, maxTokens, onToken: tokens => { trace.outputTokens += tokens.length; },
      });
      signal.throwIfAborted();
      trace.answerHash = sha(responseText);
      const base = { model: ref.slice(ref.indexOf(':') + 1), usage: null, cost: null };
      if (!['eogToken', 'stopGenerationTrigger'].includes(stopReason) || trace.outputTokens >= maxTokens) {
        trace.terminal = 'incomplete';
        return { ...base, content: [], stopReason: 'max_tokens' };
      }
      const answer = responseText.trim(), value = JSON.parse(answer);
      if (Object.hasOwn(value, 'stop')) {
        trace.terminal = 'declined';
        return { ...base, content: [], stopReason: 'refusal' };
      }
      // Never repair or manufacture an action. The journey validates all arguments and facts.
      if (tools.length) {
        if (!trace.offered.includes(value.name) || Object.keys(value).length !== 2 || !Object.hasOwn(value, 'arguments')) throw Error('Invalid tool');
        trace.tool = value.name; trace.terminal = 'completed';
        return { ...base, stopReason: 'tool_use', content: [{ type: 'tool_use', id: 'request-' + trace.sequence, name: value.name, input: value.arguments }] };
      }
      if (!reviewer && (Object.keys(value).length !== 1 || !value.report?.trim())) throw Error('Invalid report');
      trace.terminal = 'completed';
      return { ...base, stopReason: 'end', content: [{ type: 'text', text: answer }] };
    },
  };
}

export function isolatedEnv(dir, chromium) {
  return { HOME: dir, TMPDIR: dir, PATH: dirname(process.execPath) + ':/usr/bin:/bin', TZ: 'UTC', LANG: 'C.UTF-8',
    DATA_DIR: dir, DB_PATH: join(dir, 'qualification.db'), NO_SCHEDULER: '1', COMPUTER: 'browser', HOSTED_MODE: '0',
    SHELL_ENABLED: '0', MAX_BOTS: '0', SKLUBOT_EVALUATION_ISOLATED: '1', SESSION_SECRET: randomBytes(32).toString('hex'),
    ...(chromium && { EVALUATION_CHROMIUM_PATH: resolve(chromium) }) };
}

async function checkWeights(file, digest) {
  const info = await lstat(file);
  if (!info.isFile() || info.size < 8) throw Error('Not a local GGUF');
  const fd = await open(file, 'r');
  try {
    const { buffer } = await fd.read(Buffer.alloc(4), 0, 4, 0);
    if (buffer.toString() !== 'GGUF') throw Error('Invalid GGUF');
  } finally { await fd.close(); }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== digest) throw Error('Digest mismatch');
  return info;
}

async function evaluate(options) {
  // Child has a private cwd, an allowlisted environment and no inherited credentials or CLI flags.
  process.umask(0o077);
  const offline = () => { throw Error('Networking disabled'); };
  globalThis.fetch = async () => offline();
  Socket.prototype.connect = Datagram.prototype.connect = Datagram.prototype.send = offline;
  const evidence = { runtime, mode: runtime, limits, settings, node: process.version, ggufCalls: [] };
  let stage = 'environment', llama, db;
  try {
    // config.ts reads the repository .env implicitly. Never import it in a checkout with that file.
    await lstat(new URL('../../.env', import.meta.url)).then(() => { throw Error('Use a clean checkout'); },
      error => { if (error.code !== 'ENOENT') throw error; });
    stage = 'source';
    const { sourceEvidence } = await import('./local-qualification.mjs');
    evidence.source = await sourceEvidence(['scripts/intelligence/quote-gguf.mjs', 'server/src/evaluation/quote-journey.ts',
      'server/src/evaluation/quote-browser.ts', 'server/src/agent/tools.ts', 'server/src/agent/memoryprefs.ts',
      'server/src/store.ts', 'server/src/db.ts', 'server/src/config.ts']);
    stage = 'weights';
    const before = await checkWeights(options.gguf, options.digest);
    const ref = 'local:gguf-' + options.digest;
    evidence.weights = { sha256: options.digest, bytes: before.size };
    process.env.DEFAULT_MODEL = ref;
    stage = 'binding';
    const pkg = JSON.parse(await readFile(join(options.llamaDir, 'package.json'), 'utf8'));
    if (pkg.name !== 'node-llama-cpp' || pkg.version !== '3.22.4' || pkg.main !== './dist/index.js') throw Error('Unsupported binding');
    const entry = join(options.llamaDir, 'dist/index.js');
    evidence.binding = { name: pkg.name, version: pkg.version, entryHash: sha(await readFile(entry)) };
    const { getLlama, LlamaChatSession, ChatMLChatWrapper } = await import(pathToFileURL(entry).href);
    llama = await getLlama({ gpu: false, build: 'never', skipDownload: true, logLevel: 'error' });
    stage = 'load';
    const weights = await llama.loadModel({ modelPath: options.gguf, gpuLayers: 0 });
    const ctx = await weights.createContext({ contextSize: settings.contextSize, threads: settings.threads, batchSize: settings.batchSize });
    const session = new LlamaChatSession({ contextSequence: ctx.getSequence(), chatWrapper: new ChatMLChatWrapper() });
    stage = 'isolation';
    const { config } = await import('../../server/src/config.ts');
    if (config.dataDir !== process.cwd() || config.dbPath !== join(process.cwd(), 'qualification.db')) throw Error('Isolation failed');
    const { users, bots } = await import('../../server/src/store.ts');
    ({ db } = await import('../../server/src/db.ts'));
    const { runQuoteJourney, QUOTE_JOURNEY_VERSION } = await import('../../server/src/evaluation/quote-journey.ts');
    const { EvaluationBudget } = await import('../../server/src/evaluation/agent.ts');
    if (QUOTE_JOURNEY_VERSION !== 'quote-journey/2') throw Error('Unsupported fixture');
    const user = users.create('qualification@example.invalid', 'Qualification', 'not-a-login-password', 'en');
    const worker = bots.create(user.id, { name: 'Worker', model: ref, effort: 'low' });
    const reviewer = bots.create(user.id, { name: 'Reviewer', model: ref, effort: 'low' });
    const transportForBot = bot => ggufTransport({ llama, weights, session, ref, reviewer: bot.id === reviewer.id, traces: evidence.ggufCalls });
    stage = 'journey';
    const { evidenceHash, ...base } = await runQuoteJourney({ user, worker, reviewer, transportForBot,
      signal: AbortSignal.timeout(limits.timeoutMs), outputDir: options.out, revision: evidence.source.revision,
      timeoutMs: limits.timeoutMs, maxToolCalls: limits.maxToolCalls, budget: new EvaluationBudget(limits) });
    stage = 'integrity';
    const after = await lstat(options.gguf);
    if (['ino', 'size', 'dev', 'ctimeMs', 'mtimeMs'].some(key => before[key] !== after[key])) throw Error('Weights changed');
    return { ...base, ...evidence, status: base.summary.failed ? 'failed' : 'passed',
      scope: 'Local GGUF lab only, same ChatML weights for both bots. ' + base.scope,
      costLimitSemantics: 'Offline CPU inference. No provider billing. Hardware cost and full token usage unavailable.' };
  } catch {
    return { ...evidence, status: 'blocked', stage };
  } finally {
    db?.close();
    await llama?.dispose();
  }
}

async function execute(options) {
  const dir = await mkdtemp(join(tmpdir(), 'sklubot-gguf-'));
  try {
    const child = fork(fileURLToPath(import.meta.url), ['--child'], {
      cwd: dir, env: isolatedEnv(dir, process.env.EVALUATION_CHROMIUM_PATH), execArgv: ['--import', import.meta.resolve('tsx')],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], timeout: limits.runTimeoutMs, killSignal: 'SIGKILL',
    });
    const cancel = () => child.kill('SIGKILL');
    process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
    try {
      return await new Promise((resolve, reject) => {
        let result;
        child.once('error', reject);
        child.once('message', data => { result = data; });
        child.once('close', code => code === 0 && result ? resolve(result) : reject(Error('Worker failed')));
        child.send(options);
      });
    } finally { process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); }
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function main(argv) {
  const options = parseOptions(argv);
  if (options.command === 'help') return console.log(usage);
  if (options.command === 'plan') return console.log(JSON.stringify({ runtime, limits, settings, digest: options.digest, availability: 'not checked' }));
  await mkdir(options.out, { mode: 0o700 }); // Atomic reservation, including against an existing directory or symlink.
  const result = await execute(options).catch(() => ({ runtime, mode: runtime, status: 'blocked', stage: 'worker' }));
  const report = { ...result, evidenceHash: sha(JSON.stringify(result)) };
  await writeFile(join(options.out, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ runtime, status: result.status, stage: result.stage, ...result.summary }));
  if (result.status !== 'passed') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--child' && process.send && process.env.SKLUBOT_EVALUATION_ISOLATED === '1') {
    process.once('message', async options => {
      const result = await evaluate(options);
      process.send(result, error => process.exit(error ? 1 : 0));
    });
  } else main(process.argv.slice(2)).catch(() => { console.error(usage + '\nRefused options or output.'); process.exitCode = 1; });
}
