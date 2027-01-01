import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOrchestratorConfig } from '../../server/src/contabo-orchestrator.ts';

const source = readFileSync(new URL('../../docker-compose.preprod.yml', import.meta.url), 'utf8');
const envBlock = source.split(/^    environment:\s*$/m)[1].split(/^    volumes:\s*$/m)[0];
const entries = Object.fromEntries([...envBlock.matchAll(/^      ((?:CONTABO_ORCHESTRATOR|QWEN_GATEWAY|QWEN_PRIVATE)_[A-Z_]+): "([^"]*)"$/gm)].map(([, key, value]) => [key, value]));
function resolveEnv(overrides = {}) {
  return Object.fromEntries(Object.entries(entries).map(([key, value]) => {
    const match = /^\$\{([A-Z_]+):-(.*)\}$/.exec(value);
    return [key, match ? (overrides[match[1]] || match[2]) : value];
  }));
}

test('Preproduction does not inherit production private engine credentials', () => {
  assert.equal(Object.keys(entries).length, 11);
  for (const [key, value] of Object.entries(entries)) {
    if (key !== 'QWEN_PRIVATE_FOR_CUSTOMERS') assert.ok(value.startsWith('${SKLUBOT_PREPROD_'), key);
  }
  const env = resolveEnv({ CONTABO_ORCHESTRATOR_TOKEN: 'x'.repeat(32), QWEN_GATEWAY_TOKEN: 'x'.repeat(32) });
  assert.equal(readOrchestratorConfig(env), null);
  assert.equal(env.CONTABO_ORCHESTRATOR_TOKEN, '');
  assert.equal(env.QWEN_GATEWAY_TOKEN, '');
  assert.equal(env.QWEN_PRIVATE_FOR_CUSTOMERS, '0');
});

test('Dedicated preproduction settings reach the actual orchestrator config parser', () => {
  const token = 'z'.repeat(32); // synthetic, never a deployment credential
  const env = resolveEnv({
    SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_HOST: 'qualification-private',
    SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_PORT: '8001',
    SKLUBOT_PREPROD_CONTABO_ORCHESTRATOR_TOKEN: token,
    SKLUBOT_PREPROD_QWEN_GATEWAY_HOST: 'qualification-gateway',
  });
  assert.deepEqual(readOrchestratorConfig(env), { host: 'qualification-private', port: 8001, token, timeoutMs: 21600000 });
  assert.equal(env.QWEN_GATEWAY_HOST, 'qualification-gateway');
  assert.throws(() => readOrchestratorConfig({ ...env, CONTABO_ORCHESTRATOR_TOKEN: '' }), /orchestrator_configuration_invalid/);
});
