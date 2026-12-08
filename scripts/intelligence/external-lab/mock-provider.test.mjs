import { test } from 'node:test';
import assert from 'node:assert/strict';
import SyntheticProvider from './mock-provider.mjs';
test('known fixture and unknown input', async () => {
  const p = new SyntheticProvider();
  assert.equal(p.id(), 'sklubot-synthetic-fixture');
  assert.deepEqual(await p.callApi('Calculate 24 times 37. Return only the integer.'), { output: '888' });
  assert.deepEqual(await p.callApi('unexpected'), { error: 'Unknown synthetic fixture' });
});
