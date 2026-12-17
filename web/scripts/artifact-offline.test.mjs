// ART-13 offline: an open creation keeps working when the connection drops, and nothing is overwritten on the way back.
//
//   node --experimental-strip-types --no-warnings --test scripts/artifact-offline.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
const off = await import("../src/lib/artifactOffline.ts");

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, m };
}
const T = "AbCdEfGhIjKlMnOp12345678", A = "user_alice", B = "user_bob";
const list = `/pages/${T}/records/personal/quotes?version=3`;
const op = (o) => ({ id: off.localId(), at: 1000, ...o });

test("a read keeps its copy per account, whatever the code version", () => {
  const s = memory();
  off.remember(s, A, list, { records: [{ id: "q1", revision: 1, value: { total: 318.5 } }], total: 1, hasMore: false });
  assert.deepEqual(off.recall(s, A, `/pages/${T}/records/personal/quotes?version=4`).records.map((r) => r.id), ["q1"]);
  assert.equal(off.recall(s, B, list), undefined, "another account on this device never sees it");
  off.remember(s, A, `/pages/${T}/records/personal/big?version=3`, { blob: "x".repeat(off.CACHE_MAX_BYTES) });
  assert.equal(off.recall(s, A, `/pages/${T}/records/personal/big?version=3`), undefined, "too large: not kept");
});

test("queued changes show in the offline list, the entry and the single value", () => {
  const s = memory();
  off.remember(s, A, list, { records: [{ id: "q1", revision: 1, value: { total: 1 } }, { id: "q2", revision: 1, value: { total: 2 } }], total: 2, hasMore: false });
  off.remember(s, A, `/pages/${T}/records/personal/quotes/q1?version=3`, { id: "q1", revision: 1, value: { total: 1 } });
  assert.ok(off.enqueue(s, A, T, op({ method: "POST", path: list, body: { id: "q9", value: { total: 9 } }, scope: "personal", collection: "quotes", recordId: "q9" })));
  assert.ok(off.enqueue(s, A, T, op({ method: "PUT", path: `/pages/${T}/records/personal/quotes/q1?version=3`, body: { value: { total: 10 }, revision: 1 }, scope: "personal", collection: "quotes", recordId: "q1" })));
  assert.ok(off.enqueue(s, A, T, op({ method: "DELETE", path: `/pages/${T}/records/personal/quotes/q2?version=3&revision=1`, scope: "personal", collection: "quotes", recordId: "q2" })));
  assert.ok(off.enqueue(s, A, T, op({ method: "PUT", path: `/pages/${T}/data/personal?version=3`, body: { value: { tva: 20 }, revision: 4 }, scope: "personal" })));
  const l = off.recall(s, A, list);
  assert.deepEqual(l.records.map((r) => [r.id, r.revision, r.value.total]), [["q9", 1, 9], ["q1", 2, 10]]);
  assert.equal(l.total, 2);
  assert.deepEqual(off.recall(s, A, `/pages/${T}/records/personal/quotes/q1?version=3`).value, { total: 10 });
  assert.deepEqual(off.recall(s, A, `/pages/${T}/data/personal?version=3`), { revision: 5, value: { tva: 20 } });
  assert.equal(off.recall(s, A, `/pages/${T}/records/shared/quotes?version=3`), undefined, "the other scope is untouched");
  // A search or a filter cannot be recomputed here: the copy is shown as loaded.
  off.remember(s, A, `${list}&q=alpha`, { records: [], total: 0, hasMore: false });
  assert.equal(off.recall(s, A, `${list}&q=alpha`).total, 0);
});

test("the app gets the answer the server would give if nothing else changes", () => {
  assert.deepEqual(off.queuedAnswer(op({ method: "POST", path: list, body: { id: "q9", value: 1 }, scope: "personal", collection: "quotes", recordId: "q9" })), { id: "q9", revision: 1, value: 1, queued: true });
  assert.deepEqual(off.queuedAnswer(op({ method: "PUT", path: list, body: { value: 2, revision: 4 }, scope: "personal", collection: "quotes", recordId: "q1" })), { id: "q1", revision: 5, value: 2, queued: true });
  assert.deepEqual(off.queuedAnswer(op({ method: "DELETE", path: list, scope: "personal", collection: "quotes", recordId: "q1" })), { ok: true, queued: true });
  assert.deepEqual(off.queuedAnswer(op({ method: "PUT", path: `/pages/${T}/data/personal`, body: { value: 3, revision: 0 }, scope: "personal" })), { revision: 1, value: 3, queued: true });
  assert.match(off.localId(), /^[A-Za-z0-9_-]{20}$/);
});

test("back online: sent in order, a change made meanwhile is a conflict, never overwritten; unreachable stops", async () => {
  const s = memory();
  for (const id of ["a", "b", "c", "d"]) off.enqueue(s, A, T, op({ method: "PUT", path: `/p/${id}`, body: { value: id, revision: 1 }, scope: "personal", collection: "quotes", recordId: id }));
  const seen = [];
  let r = await off.flush(s, A, T, async (o) => {
    seen.push(o.recordId);
    if (o.recordId === "b") throw Object.assign(new Error("stale"), { status: 409 });
    if (o.recordId === "c") throw Object.assign(new Error("gone"), { status: 404 });
    if (o.recordId === "d") throw Object.assign(new Error("unreachable"), { status: 0 });
  });
  assert.deepEqual(seen, ["a", "b", "c", "d"]);
  assert.deepEqual([r.sent.map((o) => o.recordId), r.conflicts.map((o) => o.recordId), r.refused.map((o) => o.recordId), r.offline], [["a"], ["b"], ["c"], true]);
  assert.deepEqual(off.pending(s, A, T).map((o) => o.recordId), ["d"], "still offline: kept for later");
  r = await off.flush(s, A, T, async () => undefined);
  assert.deepEqual([r.sent.length, off.pending(s, A, T).length], [1, 0]);
});

test("a full outbox refuses instead of dropping silently; logging out forgets everything", () => {
  const s = memory();
  for (let i = 0; i < off.OUTBOX_MAX_OPS; i++) assert.ok(off.enqueue(s, A, T, op({ method: "DELETE", path: `/p/${i}`, scope: "personal", collection: "quotes", recordId: "x" + i })));
  assert.equal(off.enqueue(s, A, T, op({ method: "DELETE", path: "/p/x", scope: "personal", collection: "quotes", recordId: "y" })), false);
  off.remember(s, B, list, { records: [], total: 0, hasMore: false });
  s.setItem("sklubot.theme", "dark");
  off.forgetAll(s);
  assert.deepEqual([...s.m.keys()], ["sklubot.theme"], "only this module's keys are removed");
});

test("blocked storage: offline simply does not apply, nothing throws", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() {}, key: () => null, length: 0 };
  assert.doesNotThrow(() => off.remember(broken, A, list, { records: [] }));
  assert.equal(off.recall(broken, A, list), undefined);
  assert.equal(off.enqueue(broken, A, T, op({ method: "DELETE", path: "/p", scope: "personal" })), false);
  assert.deepEqual(off.pending(broken, A, T), []);
});
