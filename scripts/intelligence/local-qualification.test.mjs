import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLocalOptions, withNativeUsage } from './local-qualification.mjs';
import { EvaluationBudget, EvaluationStop } from '../../server/src/evaluation/agent.ts';
import { subscriptionTransport } from '../../server/src/evaluation/transports.ts';
import { summarize } from './agent-evaluation.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = promisify(execFile);
const request = () => ({ system: 'Use only fixture tools.', messages: [], tools: [], effort: 'low', maxTokens: 512, signal: new AbortController().signal });
const budget = () => new EvaluationBudget({ maxCalls: 4, maxOutputTokens: 512, maxContextChars: 10000 });
const nativeCall = (sequence, botId = 'worker', usage = { inputTokens: 120, outputTokens: 9, cachedTokens: 40 }) => ({ sequence, botId, terminal: 'completed', usage });

test('completed Codex turns retain known token usage when strict action JSON is rejected', async () => {
  const native = [], recorded = [];
  const transport = withNativeUsage(subscriptionTransport('codex:fixture', async () => {
    native.push(nativeCall(1)); return 'The work is done. This is not a JSON action.';
  }), { botId: 'worker', traces: () => structuredClone(native), record: usage => recorded.push(usage) });
  const ledger = budget();
  await assert.rejects(ledger.request(transport, 'file-create/1', request()), error => error instanceof EvaluationStop && error.code === 'invalid_action');
  const [receipt] = ledger.receipts;
  assert.equal(receipt.status, 'error');
  assert.equal(receipt.errorCode, 'invalid_action');
  assert.deepEqual(receipt.usage, native[0].usage);
  assert.equal(receipt.costUsd, null);
  assert.equal(receipt.costSource, 'unknown');
  assert.deepEqual(recorded, [native[0].usage]);
  assert.equal(summarize([], ledger.receipts).usageKnownCalls, 1);
});

test('a failed Claude result retains its known counters without becoming a success or a known cost', async () => {
  const native = [], recorded = [];
  const transport = withNativeUsage(subscriptionTransport('claude-code:fixture', async () => {
    native.push({ ...nativeCall(1), terminal: 'failed' });
    throw new Error('PRIVATE_CLAUDE_DETAIL');
  }), { botId: 'worker', traces: () => structuredClone(native), record: usage => recorded.push(usage) });
  const ledger = budget();
  await assert.rejects(ledger.request(transport, 'file-create/1', request()), error => {
    assert.doesNotMatch(error.message, /PRIVATE_CLAUDE_DETAIL/);
    return error.code === 'transport_error';
  });
  assert.equal(ledger.receipts[0].status, 'error');
  assert.deepEqual(ledger.receipts[0].usage, native[0].usage);
  assert.equal(ledger.receipts[0].costUsd, null);
  assert.deepEqual(recorded, [native[0].usage]);
});

test('an early failure cannot reuse a previous call or another bot token counters', async () => {
  const native = [nativeCall(1)], recorded = [];
  const transport = withNativeUsage(subscriptionTransport('codex:fixture', async () => {
    native.push(nativeCall(2, 'reviewer'));
    throw new EvaluationStop('account_limit', 'PRIVATE_PROVIDER_DETAIL');
  }), { botId: 'worker', traces: () => structuredClone(native), record: usage => recorded.push(usage) });
  const ledger = budget();
  await assert.rejects(ledger.request(transport, 'file-create/1', request()), error => {
    assert.doesNotMatch(error.message, /PRIVATE_PROVIDER_DETAIL/);
    return error.code === 'account_limit';
  });
  assert.equal(ledger.receipts[0].usage, null);
  assert.deepEqual(recorded, []);
});

test('successful local calls use new native counters and all receipt counters must be valid', async () => {
  const native = [nativeCall(1, 'worker', { inputTokens: 1, outputTokens: 1, cachedTokens: 0 })], recorded = [];
  const transport = withNativeUsage(subscriptionTransport('codex:fixture', async () => {
    native.push(nativeCall(2)); return '{"final":"done"}';
  }), { botId: 'worker', traces: () => structuredClone(native), record: usage => recorded.push(usage) });
  const ledger = budget();
  await ledger.request(transport, 'file-create/1', request());
  assert.equal(ledger.receipts[0].status, 'ok');
  assert.deepEqual(ledger.receipts[0].usage, native[1].usage);
  assert.deepEqual(recorded, [native[1].usage]);
  for (const usage of [null, {}, { inputTokens: 10, outputTokens: 1 },
    { inputTokens: 10, outputTokens: -1, cachedTokens: 0 }, { inputTokens: 10, outputTokens: 1.5, cachedTokens: 0 },
    { inputTokens: 10, outputTokens: 1, cachedTokens: 11 }, { inputTokens: 10, outputTokens: 1, cachedTokens: 0, unavailable: true }]) {
    const invalid = budget();
    await assert.rejects(invalid.request({ ref: 'codex:fixture', kind: 'subscription', outputTokenLimit: false,
      async complete() { throw new EvaluationStop('invalid_action', 'Rejected action', usage); } }, 'file-create/1', request()));
    assert.equal(invalid.receipts[0].usage, null);
    const successful = budget();
    await successful.request({ ref: 'codex:fixture', kind: 'subscription', outputTokenLimit: false,
      async complete() { return { content: [{ type: 'text', text: 'done' }], stopReason: 'end', model: 'fixture', usage, cost: null }; } }, 'file-create/1', request());
    assert.equal(successful.receipts[0].status, 'ok');
    assert.equal(successful.receipts[0].usage, null);
  }
});

test('local qualification requires explicit live scope and creates no account selector loophole', () => {
  assert.throws(() => parseLocalOptions(['run', '--model', 'codex:fixture', '--out', 'r.json']), /requires --live/);
  assert.throws(() => parseLocalOptions(['run', '--live', '--model', 'openai:m1', '--out', 'r.json']), /requires --model codex/);
  assert.throws(() => parseLocalOptions(['plan', '--model', 'codex:m1', '--user', 'someone']), /own isolated account/);
  assert.throws(() => parseLocalOptions(['run', '--live', '--model', 'codex:m1', '--out', 'r.json', '--max-cost-usd', '1']), /telemetry is unavailable/);
  const opts = parseLocalOptions(['run', '--live', '--model', 'codex:fixture', '--missions', 'file-create', '--out', 'r.json']);
  assert.equal(opts.userId, 'local-qualification');
  assert.deepEqual(opts.missions, ['file-create']);
  const claude = parseLocalOptions(['run', '--live', '--model', 'claude-code:sonnet', '--missions', 'file-create', '--out', 'c.json']);
  assert.equal(claude.model, 'claude-code:sonnet');
  assert.equal(claude.userId, 'local-qualification');
  for (const model of ['claude-code:--settings', 'codex:--config', 'claude-code:', 'claude-code:sonnet;command']) {
    assert.throws(() => parseLocalOptions(['plan', '--model', model]));
  }
});

test('Claude local plan does not load database, account settings or model credentials', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eval-local-plan-'));
  try {
    const { stdout } = await run(process.execPath, ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/loader.mjs')).href,
      join(root, 'scripts/intelligence/local-qualification.mjs'), 'plan', '--model', 'claude-code:sonnet', '--missions', 'file-create'],
    { cwd: dir, env: { ...process.env, DATA_DIR: join(dir, 'unexpected'), DB_PATH: join(dir, 'unexpected.db') } });
    assert.equal(JSON.parse(stdout).runtime, 'local-qualification');
    assert.deepEqual(await readdir(dir), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

for (const model of ['codex:fixture', 'claude-code:sonnet']) test(`setup creates isolated ${model} worker/reviewer records and removes only its own data`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'eval-local-parent-'));
  try {
    const script = `
      import assert from 'node:assert/strict';
      import { existsSync } from 'node:fs';
      import { setupLocalQualification } from ${JSON.stringify(new URL('./local-qualification.mjs', import.meta.url).href)};
      const before = process.env.DATA_DIR;
      const runtime = await setupLocalQualification({model:${JSON.stringify(model)},timeoutMs:1000});
      assert.notEqual(runtime.dataDir,before);
      assert.notEqual(runtime.worker.id,runtime.reviewer.id);
      assert.equal(runtime.worker.userId,runtime.user.id);
      assert.equal(runtime.reviewer.userId,runtime.user.id);
      assert.equal(process.env.SKLUBOT_EVALUATION_ISOLATED,'1');
      assert.equal(runtime.transport.kind,'subscription');
      assert.deepEqual(runtime.traces(),[]);
      assert.ok(existsSync(runtime.dataDir));
      await runtime.close();
      assert.equal(existsSync(runtime.dataDir),false);
      assert.equal(process.env.DATA_DIR,before);
      console.log('LOCAL_QUALIFICATION_SETUP_OK');
    `;
    const { stdout } = await run(process.execPath, ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/loader.mjs')).href, '--input-type=module', '-e', script],
      { cwd: dir, env: { ...process.env, DATA_DIR: join(dir, 'must-remain-absent'), DB_PATH: join(dir, 'must-remain-absent.db') } });
    assert.match(stdout, /LOCAL_QUALIFICATION_SETUP_OK/);
    assert.deepEqual(await readdir(dir), []);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('main records the source state before writing the report placeholder (a report kept in the repository stays verifiable)', async () => {
  const { readFile } = await import('node:fs/promises');
  const code = await readFile(new URL('./local-qualification.mjs', import.meta.url), 'utf8');
  const main = code.slice(code.indexOf('export async function main('));
  assert.ok(main.indexOf('await sourceEvidence()') > 0, 'main reads the source state');
  assert.ok(main.indexOf('await sourceEvidence()') < main.indexOf("status: 'starting'"), 'before the placeholder is written');
});
