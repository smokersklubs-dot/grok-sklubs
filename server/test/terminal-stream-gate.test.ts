import assert from "node:assert/strict";
import { test } from "node:test";
import { terminalStreamGate } from "../src/competitor/terminal-stream-gate.js";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}
test("a typed key waits for a current snapshot; polling cannot starve the input", async () => {
  const gate = terminalStreamGate(), pause = deferred(), trace: string[] = [];
  const first = gate.read(async () => { trace.push("read"); await pause.promise; trace.push("read-end"); });
  const input = gate.write(async () => { trace.push("input"); });
  assert.ok(first); assert.ok(input);
  assert.equal(gate.read(async () => { throw Error("unexpected poll"); }), null);
  assert.equal(gate.write(async () => { throw Error("duplicate input"); }), null);
  pause.resolve();
  await Promise.all([first,input]);
  assert.deepEqual(trace,["read","read-end","input"]);
  await gate.read(async () => { trace.push("fresh read"); });
  assert.equal(trace.at(-1),"fresh read");
});
test("a failed observation cannot wedge the gate; caller rechecks disconnection before input", async () => {
  const gate = terminalStreamGate(), pause = deferred();
  let connected = true, count = 0;
  const read = gate.read(async () => { await pause.promise; throw Error("capture failed"); });
  const write = gate.write(async () => { if (connected) count++; });
  connected = false;
  pause.resolve();
  await assert.rejects(read!, /capture failed/);
  await write;
  assert.equal(count,0);
  await assert.rejects(gate.write(async () => { throw Error("input failed"); })!, /input failed/);
  await gate.write(async () => { count++; });
  assert.equal(count,1);
});
