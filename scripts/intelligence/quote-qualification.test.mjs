import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parseQuoteOptions } from './quote-qualification.mjs';

test('quote qualification requires explicit live intent, model and a new output destination', () => {
  for (const args of [ ['run'], ['run', '--model', 'codex:gpt-6.2-sol', '--out', 'unused.json'],
    ['run', '--live', '--model', 'openai:test', '--out', 'unused.json'],
    ['run', '--live', '--model', 'codex:gpt-6.2-sol'] ]) assert.throws(() => parseQuoteOptions(args));
  const options = parseQuoteOptions(['run', '--live', '--model', 'codex:gpt-6.2-sol', '--out', 'unused.json']);
  assert.deepEqual(options.missions, ['quote-journey']);
  assert.equal(options.repeat, 1);
  assert.equal(options.limits.maxCalls, 16);
  assert.equal(options.limits.maxToolCalls, 24);
  const claude = parseQuoteOptions(['run', '--live', '--model', 'claude-code:sonnet', '--out', 'claude-quote.json']);
  assert.equal(claude.model, 'claude-code:sonnet');
  assert.deepEqual(claude.missions, ['quote-journey']);
});

test('quote qualification refuses existing account arguments, unsupported missions and excessive runtime', () => {
  for (const args of [ ['--user', 'existing'], ['--bot', 'existing'], ['--missions', 'file-create'],
    ['--repeat', '2'], ['--run-timeout-ms', '600001'], ['--max-cost-usd', '1'] ]) {
    assert.throws(() => parseQuoteOptions(['plan', '--model', 'codex:gpt-6.2-sol', ...args]));
  }
});

for (const model of ['codex:gpt-6.2-sol', 'claude-code:sonnet']) test(`${model} quote plan works without loading a database, Chromium or a model`, () => {
  const output = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/intelligence/quote-qualification.mjs', 'plan', '--model', model], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', env: { ...process.env, DB_PATH: '/no-such-evaluation-path/forbidden.db' }, timeout: 15_000,
  });
  const plan = JSON.parse(output);
  assert.deepEqual(plan.missions, ['quote-journey']);
  assert.equal(plan.cost, null);
  assert.match(plan.availability, /no model, database or browser started/);
});
