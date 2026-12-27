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
  const temporary = off.pending(s,A,T)[0].provisionalRevision;
  assert.ok(temporary >= off.PROVISIONAL_REVISION_MIN);
  assert.deepEqual(l.records.map((r) => [r.id, r.revision, r.value.total]), [["q9", temporary, 9], ["q1", 2, 10]]);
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

const change = (recordId, revision, scope = "personal", collection = "quotes") =>
  op({ method: "PUT", path: `/pages/${T}/records/${scope}/${collection}/${recordId}?version=3`,
    body: { value: `edit ${revision}`, revision }, scope, collection, recordId });

test("a stale edit must not let its optimistic successor overwrite the remote revision, even after reopening", async () => {
  const s = memory();
  const first = change("q1", 1), independent = change("q2", 1), second = change("q1", 2);
  const shared = change("q1", 2, "shared"), other = change("q1", 2, "personal", "notes");
  for (const edit of [first, independent, second, shared, other]) assert.ok(off.enqueue(s, A, T, edit));
  assert.ok(off.enqueue(s, B, T, second));
  const remote = { value: "someone else's edit", revision: 2 };
  const failed = await off.flush(s, A, T, async (edit) => {
    if (edit.id === independent.id) throw { status: 0 };
    if (edit.body.revision !== remote.revision) throw { status: 409 };
    remote.value = edit.body.value;
  });
  assert.equal(failed.offline, true);
  const reopened = memory();
  for (const [k,v] of s.m) reopened.setItem(k,v);
  const resumed = await off.flush(reopened, A, T, async (edit) => {
    if (edit.id === second.id) remote.value = edit.body.value;
  });
  assert.equal(remote.value, "someone else's edit");
  assert.deepEqual(failed.conflicts, [first, second]);
  assert.deepEqual(resumed.sent, [independent, shared, other]);
  assert.deepEqual(off.pending(reopened, B, T), [second]);
});

test("refusal cancels only dependent saves of that value, including a queued clear", async () => {
  const s = memory();
  const save = (scope, revision, value) => op({ method: "PUT", path: `/pages/${T}/data/${scope}?version=3`, scope, body: { revision, value } });
  const a = save("shared", 1, "first"), b = save("shared", 2, null), c = save("personal", 2, 1);
  for (const edit of [a, b, c]) assert.ok(off.enqueue(s, A, T, edit));
  const result = await off.flush(s, A, T, async (edit) => { if (edit.id === a.id) throw { status: 413 }; });
  assert.deepEqual(result.refused, [a,b]);
  assert.deepEqual(result.sent, [c]);
  assert.deepEqual(off.pending(s, A, T), []);
});

test("temporary API errors keep every pending change and its order for the next sync", async () => {
  for (const status of [408, 425, 429, 500, 502, 503, 504]) {
    const s = memory(), edits = [change("q1", 1), change("q2", 1)];
    for (const edit of edits) assert.ok(off.enqueue(s, A, T, edit));
    const seen = [];
    const result = await off.flush(s, A, T, async (edit) => { seen.push(edit.id); throw { status }; });
    assert.deepEqual(seen, [edits[0].id]);
    assert.deepEqual(result.refused, []);
    assert.deepEqual(off.pending(s, A, T), edits);
    const resumed = await off.flush(s, A, T, async () => {});
    assert.deepEqual(resumed.sent, edits);
  }
});

test("failure to persist an acknowledgement stops draining instead of sending the same operation in a loop", async () => {
  for (const count of [1, 2]) {
    const s = memory();
    for (let i = 0; i < count; i++) assert.ok(off.enqueue(s, A, T, change("q" + i, 1)));
    s.setItem = s.removeItem = () => { throw new Error("storage blocked"); };
    let calls = 0;
    await off.flush(s, A, T, async () => { if (++calls > 1) throw {status: 0}; });
    assert.equal(calls, 1);
    assert.equal(off.pending(s, A, T).length, count);
  }
});

test("a create whose reply was lost reuses the same id for the offline retry", async () => {
  const s = memory(), payload = off.createBody(undefined, { total: 14 });
  const existing = new Map([[payload.id, payload.value]]);
  assert.match(payload.id, /^[A-Za-z0-9_-]{20}$/);
  assert.deepEqual(off.createBody("q9", 0), {id: "q9", value: 0});
  const create = op({method: "POST", path: list, scope: "personal", collection: "quotes", body: payload, recordId: payload.id});
  assert.ok(off.enqueue(s, A, T, create));
  assert.ok(off.enqueue(s, A, T, change(payload.id, 1)));
  const result = await off.flush(s, A, T, async (edit) => {
    if (edit.method === "POST" && existing.has(edit.body.id)) throw {status: 409};
    existing.set(edit.recordId, edit.body.value);
  });
  assert.deepEqual([...existing], [[payload.id, payload.value]]);
  assert.equal(result.conflicts.length, 2);
});

test("a confirmed offline creation maps only its own provisional edit chain to the generation returned by the server", async () => {
  const s=memory(), creation=op({method:"POST",path:list,body:{id:"q1",value:235},scope:"personal",collection:"quotes",recordId:"q1"});
  assert.ok(off.enqueue(s,A,T,creation));
  const provisional=off.queuedAnswer(creation).revision;
  assert.ok(provisional>=off.PROVISIONAL_REVISION_MIN);
  const first=change("q1",provisional),second=change("q1",provisional+1);
  assert.equal(off.enqueue(s,B,T,first),false);
  assert.equal(off.enqueue(s,A,T,change("other",provisional)),false);
  assert.ok(off.hasProvisionalTarget(s,A,T,first));
  assert.ok(off.enqueue(s,A,T,first));assert.ok(off.enqueue(s,A,T,second));
  assert.equal(off.enqueue(s,A,T,change("q1",provisional)),false);
  const r=await off.flush(s,A,T,async x=>{
    if(x.method==="POST")return{id:"q1",revision:8};
    assert.equal(x.body.revision,8);throw{status:503};
  });
  assert.equal(r.offline,true);
  assert.deepEqual(off.pending(s,A,T).map(x=>x.body.revision),[8,9]);
  const reopened=memory();for(const [k,v] of s.m)reopened.setItem(k,v);
  const seen=[];const resumed=await off.flush(reopened,A,T,async x=>{seen.push(x.body.revision)});
  assert.deepEqual(seen,[8,9]);assert.deepEqual(resumed.conflicts,[]);
  assert.equal(off.pending(reopened,A,T).length,0);
});

test("wrong create receipt, old revision, and provisional deletion never cause a silent rebase", async () => {
  const s=memory(), make=id=>op({method:"POST",path:list,body:{id,value:1},scope:"personal",collection:"quotes",recordId:id});
  const bad=make("bad");assert.ok(off.enqueue(s,A,T,bad));assert.ok(off.enqueue(s,A,T,change("bad",off.queuedAnswer(bad).revision)));
  let calls=0;let r=await off.flush(s,A,T,async()=>{calls++;return{id:"another",revision:4}});
  assert.equal(calls,1);assert.equal(r.conflicts.length,1);
  const stale=make("stale");assert.ok(off.enqueue(s,A,T,stale));assert.ok(off.enqueue(s,A,T,change("stale",1)));
  r=await off.flush(s,A,T,async x=>{if(x.method==="POST")return{id:"stale",revision:6};assert.equal(x.body.revision,1);throw{status:409}});
  assert.equal(r.conflicts.length,1);
  const del=make("del");assert.ok(off.enqueue(s,A,T,del));
  assert.ok(off.enqueue(s,A,T,op({method:"DELETE",scope:"personal",collection:"quotes",recordId:"del",path:`/pages/${T}/records/personal/quotes/del?version=3&revision=${off.queuedAnswer(del).revision}`})));
  r=await off.flush(s,A,T,async x=>{if(x.method==="POST")return{id:"del",revision:12};assert.match(x.path,/revision=12$/)});
  assert.equal(r.sent.length,2);
});
