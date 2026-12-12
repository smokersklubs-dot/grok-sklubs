import test from "node:test";
import assert from "node:assert/strict";
import { readScope, emptyRead, visibleRead } from "../src/lib/scopedRead.ts";

test("source, filter and account changes immediately hide stale snapshots", () => {
  const a = readScope("account-a", "/knowledge/sources/memory-a?q=one");
  const b = readScope("account-b", "/knowledge/sources/memory-a?q=one");
  const snapshot = { ...emptyRead(a), data: ["private source"], loading: false };
  assert.deepEqual(visibleRead(snapshot, a).data, ["private source"]);
  for (const scope of [b, readScope("account-a", "/knowledge/sources/memory-b?q=one"), readScope("account-a", "/knowledge/sources/memory-a?q=two"), null]) {
    const next = visibleRead(snapshot, scope);
    assert.equal(next.data, null);
    assert.equal(next.error, null);
    assert.equal(next.loading, scope !== null);
  }
  assert.equal(readScope(null, "/knowledge"), null);
  assert.equal(readScope("account-a", null), null);
});
