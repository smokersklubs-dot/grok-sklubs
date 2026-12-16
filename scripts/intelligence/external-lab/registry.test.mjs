import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRegistry, validateRegistry } from './registry.mjs';
test('all fifteen references are pinned and not approved for execution', () => {
  const entries = readRegistry();
  assert.equal(entries.length, 15);
  assert.equal(new Set(entries.map(e=>e.repo)).size, 15);
  assert.ok(entries.every(e=>e.status === 'reference-only' && !e.dataLicenseReviewed));
});
test('refuses moving refs, duplicate repos and unreviewed approval', () => {
  const [e] = readRegistry();
  for (const entries of [[{...e, revision:'main'}], [e,e], [{...e,status:'ready'}]]) {
    assert.throws(()=>validateRegistry({schemaVersion:1, entries}));
  }
});
