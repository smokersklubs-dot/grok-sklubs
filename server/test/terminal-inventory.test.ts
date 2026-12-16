import test from "node:test";
import assert from "node:assert/strict";
import { collectTerminalInventory, TERMINAL_INVENTORY_BYTES } from "../src/competitor/terminal-inventory.js";

test("inventory collects every chunk, not an executor's truncated tail", async () => {
  const full = Buffer.from("pty-" + "a".repeat(32) + "\npty-" + "b".repeat(32) + "\n");
  const r = await collectTerminalInventory(async sink => {
    await sink(full.subarray(0, 20));
    await sink(full.subarray(20));
    return {code:0, stdout:full.subarray(20), stderr:"", timedOut:false};
  });
  assert.deepEqual(r.stdout, full);
  assert.equal(r.code, 0);
});
test("inventory overflow stays a failure even if executor swallows the sink exception", async () => {
  await assert.rejects(collectTerminalInventory(async sink => {
    await sink(Buffer.alloc(TERMINAL_INVENTORY_BYTES));
    try { await sink(Buffer.from("x")); } catch { /* executor caught the sink error */ }
    return {code:0, stdout:Buffer.alloc(0), stderr:"", timedOut:false};
  }), /Incomplete terminal inventory/);
});
test("inventory preserves an explicit executor failure instead of claiming an empty result succeeded", async () => {
  const r = await collectTerminalInventory(async () => ({code:1, stdout:Buffer.alloc(0), stderr:"daemon offline", timedOut:false}));
  assert.equal(r.code, 1);
  assert.equal(r.stderr, "daemon offline");
});
