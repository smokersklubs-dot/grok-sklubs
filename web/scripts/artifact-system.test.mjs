import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPickedText } from '../src/lib/artifactSystem.ts';
import { FILE_MAX_BYTES } from '../src/lib/artifactBridge.ts';

test('ART-09: actual File bytes preserve French, Chinese and ordinary CSV whitespace', async () => {
  const text = 'client\tprix\r\nÉté 包装;42';
  assert.deepEqual(await readPickedText(new File([text], 'devis.csv')), { name:'devis.csv', text });
  assert.equal((await readPickedText(new File(['ok'], 'name\u202e.txt'))).name, 'name .txt');
});

test('ART-09: a file picker filter cannot admit invalid UTF-8, control bytes or oversized data', async () => {
  for (const data of [new Uint8Array([0xC3,0x28]), 'a\u0000b', 'a\u001bb', 'a\u202eb', 'a'.repeat(FILE_MAX_BYTES+1)]) {
    assert.equal(await readPickedText(new File([data], 'looks-safe.txt', {type:'text/plain'})), 'too_large');
  }
});
