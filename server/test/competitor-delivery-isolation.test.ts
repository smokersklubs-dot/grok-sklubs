import { test } from "node:test";
import assert from "node:assert/strict";
import { CloneDeliveryQueue, deliveryBaseRef, isDeliveryBranch } from "../src/competitor/delivery-isolation.js";

test("task-scoped Git refs are stable, isolated and safe with untrusted identifiers", () => {
  const ref = deliveryBaseRef("../bad ref:~");
  assert.match(ref, /^refs\/sklubot\/delivery\/[0-9a-f]{64}\/base$/);
  assert.equal(ref, deliveryBaseRef("../bad ref:~"));
  assert.notEqual(ref, deliveryBaseRef("another task"));
});
test("delivery cannot publish to base or repository default branch", () => {
  assert.equal(isDeliveryBranch("main", "develop", "main"), false);
  assert.equal(isDeliveryBranch("develop", "develop", "main"), false);
  assert.equal(isDeliveryBranch("", "develop", "main"), false);
  assert.equal(isDeliveryBranch("feature/a", "develop", "main"), true);
});
test("clone queue serializes same clone, while a different clone progresses", async () => {
  const queue = new CloneDeliveryQueue();
  const events: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(r => { release = r; });
  const a = queue.run("/clone/a", async () => { events.push("a-start"); await gate; events.push("a-end"); });
  const b = queue.run("/clone/a", async () => { events.push("b"); });
  await queue.run("/clone/b", async () => { events.push("other"); });
  assert.deepEqual(events, ["a-start", "other"]);
  release(); await Promise.all([a,b]);
  assert.deepEqual(events, ["a-start", "other", "a-end", "b"]);
});
test("a failed delivery does not poison the next task's clone queue", async () => {
  const queue = new CloneDeliveryQueue();
  const a = queue.run("clone", async () => { throw Error("failed"); });
  const b = queue.run("clone", async () => 42);
  await assert.rejects(a, /failed/);
  assert.equal(await b, 42);
  assert.equal(await queue.run("clone", async () => 43), 43);
});
