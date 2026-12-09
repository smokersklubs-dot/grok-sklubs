import test from "node:test";
import assert from "node:assert/strict";
import { confirmTerminalMutation } from "../src/competitor/terminal-confirmation.js";

const id = "pty-" + "a".repeat(32);
const other = "pty-" + "b".repeat(32);

test("launch confirmation uses actual executor inventory", async () => {
  assert.deepEqual(await confirmTerminalMutation(id, true, async () => [id, other]), [id, other]);
  await assert.rejects(confirmTerminalMutation(id, true, async () => [other]), /could not be confirmed/);
});
test("close confirmation requires observed absence and retains other sessions", async () => {
  assert.deepEqual(await confirmTerminalMutation(id, false, async () => [other]), [other]);
  await assert.rejects(confirmTerminalMutation(id, false, async () => [id, other]), /could not be confirmed/);
});
test("unavailable executor is not treated as an empty inventory and no retry occurs", async () => {
  let calls = 0;
  await assert.rejects(confirmTerminalMutation(id, false, async () => {
    calls++;
    throw Error("executor offline");
  }), /executor offline/);
  assert.equal(calls, 1);
});
