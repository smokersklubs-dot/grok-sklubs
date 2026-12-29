import test from "node:test";
import assert from "node:assert/strict";
import { workflowEntryGate, workflowSelection, selectedWorkflow } from "../src/lib/workflowEntry.ts";

const item = (ownerId, id) => ({ draft: { ownerId, id }, revision: 1 });
test("Applications handoff opens exactly the copied workflow, even when it is not first", () => {
  const b = item("a", "wf_second");
  const selection = workflowSelection("a", b);
  assert.deepEqual(selection, { accountId: "a", draftId: "wf_second" });
  assert.equal(selectedWorkflow(selection, "a", [item("a", "wf_first"), b]), b);
  assert.equal(selectedWorkflow(selection, "a", [item("a", "wf_first")]), null);
});
test("foreign, missing and malformed draft receipts are not handoffs", () => {
  for (const receipt of [null, {}, item("b", "wf_x"), item("a", ""), item("a", "../wf")]) {
    assert.equal(workflowSelection("a", receipt), null);
  }
  assert.equal(selectedWorkflow({ accountId: "a", draftId: "wf_x" }, "b", [item("b", "wf_x")]), null);
  assert.equal(selectedWorkflow({ accountId: "a", draftId: "wf_x" }, "a", [item("b", "wf_x")]), null);
});
test("blank/model/import share one synchronous lock, including file reads", async () => {
  const gate = workflowEntryGate();
  let resolve;
  const delayed = new Promise(r => { resolve = r; });
  const first = gate.begin();
  const result = delayed.then(() => gate.current(first));
  assert.equal(gate.begin(), null);
  assert.equal(gate.begin(), null);
  resolve();
  assert.equal(await result, true);
  assert.equal(gate.finish(first), true);
  assert.equal(typeof gate.begin(), "symbol");
});
test("navigation and account replacement invalidate outstanding responses, even A to B to A", () => {
  const gate = workflowEntryGate();
  const old = gate.begin();
  gate.unmount();
  assert.equal(gate.current(old), false);
  assert.equal(gate.begin(), null);
  gate.mount();
  const next = gate.begin();
  assert.equal(gate.current(old), false);
  assert.equal(gate.finish(old), false);
  assert.equal(gate.current(next), true);
  assert.equal(gate.finish(next), true);
});
