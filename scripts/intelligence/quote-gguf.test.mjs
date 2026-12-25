import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { ggufTransport, grammarFor, isolatedEnv, parseOptions } from './quote-gguf.mjs';

const script = fileURLToPath(new URL('./quote-gguf.mjs', import.meta.url));
const args = ['--gguf', 'missing.gguf', '--sha256', 'a'.repeat(64), '--llama-dir', 'node-llama-cpp', '--out', 'unused'];
const invoke = argv => spawnSync(process.execPath, [script, ...argv], { encoding: 'utf8', timeout: 30_000,
  env: { ...process.env, DB_PATH: '/no-such-evaluation-path/forbidden.db', ANTHROPIC_API_KEY: 'never-copy-this' } });

test('plan needs no GGUF binding, weights, application, database or browser', () => {
  const planned = invoke(['plan', ...args]);
  assert.equal(planned.status, 0);
  const plan = JSON.parse(planned.stdout);
  assert.equal(plan.runtime, 'local-gguf-lab');
  assert.equal(plan.availability, 'not checked');
  assert.deepEqual(plan.limits, { maxCalls: 14, maxToolCalls: 18, maxOutputTokens: 144, maxContextChars: 30_000, timeoutMs: 330_000, runTimeoutMs: 360_000 });
  assert.equal(plan.settings.threads, 2);
});

test('one local file, explicit digest and intent only, with no arbitrary providers or production accounts', () => {
  assert.equal(parseOptions(['run', '--live', ...args]).command, 'run');
  for (const extra of [['--out', 'x'], ['--live'], ['--bot', 'live'], ['--user', 'test'], ['--model', 'codex:x'], ['--max-calls', '100']]) {
    assert.throws(() => parseOptions(['run', '--live', ...args, ...extra]));
  }
  for (const bad of ['https://x/model.gguf', '//server/model.gguf', 'hf:model.gguf', 'split-00001-of-00002.gguf', 'x.txt']) {
    assert.throws(() => parseOptions(['run', '--live', '--gguf', bad, ...args.slice(2)]));
  }
  assert.throws(() => parseOptions(['run', ...args]));
  assert.throws(() => parseOptions(['plan', '--live', ...args]));
  assert.throws(() => parseOptions(['plan', ...args.slice(0, 2), '--sha256', 'a', ...args.slice(4)]));
});

test('isolated worker has a fresh home, database and session secret, no inherited authentication or runtime options', () => {
  const env = isolatedEnv('/isolated');
  assert.equal(env.HOME, '/isolated');
  assert.equal(env.DB_PATH, join('/isolated', 'qualification.db'));
  assert.notEqual(env.SESSION_SECRET, isolatedEnv('/isolated').SESSION_SECRET);
  assert.equal(env.SHELL_ENABLED, '0');
  assert.equal(env.NO_SCHEDULER, '1');
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'XAI_API_KEY', 'GITHUB_TOKEN', 'HTTPS_PROXY']) {
    assert.equal(Object.hasOwn(env, key), false);
  }
});

test('wrong digest blocks before import, with a private report, no credential data and no overwrite', t => {
  const dir = mkdtempSync(join(tmpdir(), 'test-quote-gguf-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'fixture.gguf'), out = join(dir, 'proofs');
  writeFileSync(file, 'GGUF-test');
  const run = ['run', '--live', '--gguf', file, ...args.slice(2, -1), out];
  const failed = invoke(run);
  assert.equal(failed.status, 1);
  const report = join(out, 'report.json'), contents = readFileSync(report, 'utf8');
  assert.doesNotMatch(contents, /never-copy-this|forbidden\.db/);
  const { evidenceHash, ...result } = JSON.parse(contents);
  assert.equal(evidenceHash, createHash('sha256').update(JSON.stringify(result)).digest('hex'));
  assert.equal(result.status, 'blocked');
  assert.ok(['environment', 'weights'].includes(result.stage)); // A developer checkout with .env is refused even earlier.
  assert.deepEqual(result.ggufCalls, []);
  assert.equal(statSync(out).mode & 0o077, 0);
  assert.equal(statSync(report).mode & 0o077, 0);
  assert.equal(invoke(run).status, 1);
  assert.equal(readFileSync(report, 'utf8'), contents);
});

const search = { name: 'memory_search', description: 'Search', inputSchema: { properties: { query: { type: 'string' } } } };
const task = { tools: [search], signal: new AbortController().signal, maxTokens: 144, system: 'New chat',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Recall' }] }] };
function adapter(replies, reviewer = false) {
  const traces = [], histories = [];
  const session = {
    setChatHistory: rows => histories.push(rows),
    async promptWithMeta(_prompt, options) {
      options.onToken([1, 2]);
      return { stopReason: 'eogToken', ...replies.shift() };
    },
  };
  return { traces, histories, transport: ggufTransport({ reviewer, session, traces, ref: 'local:test',
    llama: { createGrammar: async spec => spec }, weights: { tokenize: () => [] } }) };
}

test('grammar allows only offered actions or a stop and never supplies a reference or a verdict', () => {
  const action = grammarFor([search], false);
  assert.match(action, /memory_search/);
  assert.match(action, /stop/);
  assert.doesNotMatch(action, /submit|memory_save|agrees|Q-[A-F0-9]{10}/);
  const review = grammarFor([], true);
  assert.match(review, /"true" \| "false"/);
  assert.match(review, /stop/);
  assert.doesNotMatch(review, /submit|Q-[A-F0-9]{10}/);
  assert.doesNotMatch(grammarFor([], false), /agrees/);
});

test('transport passes model-chosen input unchanged and drops previous history on restart', async () => {
  const raw = JSON.stringify({ name: search.name, arguments: { query: 'recherche libre' } });
  const { transport, traces, histories } = adapter([{ responseText: raw }, { responseText: raw }]);
  const first = await transport.complete({ ...task, messages: [
    { role: 'user', content: [{ type: 'text', text: 'PREVIOUS VALUE' }] }, ...task.messages,
  ] });
  assert.equal(first.content[0].input.query, 'recherche libre');
  assert.equal(first.model, 'test');
  assert.equal(first.cost, null);
  const second = await transport.complete(task);
  assert.notEqual(first.content[0].id, second.content[0].id);
  assert.match(JSON.stringify(histories[0]), /PREVIOUS VALUE/);
  assert.doesNotMatch(JSON.stringify(histories[1]), /PREVIOUS VALUE/);
  assert.doesNotMatch(JSON.stringify(traces), /recherche libre|PREVIOUS VALUE/);
  assert.equal(traces[1].outputTokens, 2);
  assert.equal(traces[1].answerHash, createHash('sha256').update(raw).digest('hex'));
});

test('a negative reviewer verdict reaches the journey unchanged and a stop cannot count as success', async () => {
  const verdict = '{"reference":"Q-ABCDEF0123","quantity":33,"agrees":false}';
  const { transport } = adapter([{ responseText: verdict }, { responseText: '{"stop":"uncertain"}' }], true);
  const answer = await transport.complete({ ...task, tools: [] });
  assert.equal(answer.content[0].text, verdict);
  const stopped = await transport.complete({ ...task, tools: [] });
  assert.equal(stopped.stopReason, 'refusal');
  assert.deepEqual(stopped.content, []);
});

test('truncated, invalid, ambiguous and unavailable tools never dispatch, even if JSON parses', async () => {
  const raw = '{"name":"memory_search","arguments":{"query":"test"}}';
  const { transport, traces } = adapter([{ responseText: raw, stopReason: 'maxTokens' },
    { responseText: raw.slice(0, -1) }, { responseText: raw.replace('memory_search', 'submit') },
    { responseText: raw.replace('"arguments"', '"extra":1,"arguments"') }]);
  assert.deepEqual((await transport.complete(task)).content, []);
  for (let i = 0; i < 3; i++) await assert.rejects(transport.complete(task));
  assert.deepEqual(traces.map(t => t.terminal), ['incomplete', 'failed', 'failed', 'failed']);
});
