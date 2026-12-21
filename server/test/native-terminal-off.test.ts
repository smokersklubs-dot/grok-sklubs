import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Audit 16/12: the terminal panel said « Indisponible » with no reason. The server now says why it is off, in the
// order of its conditions, and the panel shows that reason with what to do.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-terminal-off-"));
process.env.SESSION_SECRET = "terminal-off-test-secret-terminal-off";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
delete process.env.HOSTED_MODE;
delete process.env.SKLUBOT_NATIVE_TERMINAL;

const { nativeTerminal, nativeTerminalOff, nativeTerminalEnabled } = await import("../src/native-terminal.js");
const bot = { id: "b1", userId: "u1", kind: "agent" } as any;

test("the reason the terminal is off, condition by condition", async () => {
  assert.equal(nativeTerminalOff(bot), "setting");
  assert.deepEqual(await nativeTerminal(bot, "list"), { enabled: false, online: false, sessions: [], off: "setting" });
  process.env.HOSTED_MODE = "1";
  assert.equal(nativeTerminalOff(bot), "hosted", "a customer of the hosted service has no server setting to change");
  process.env.SKLUBOT_NATIVE_TERMINAL = "1";
  assert.equal(nativeTerminalOff(bot), "hosted");
  delete process.env.HOSTED_MODE;
  assert.equal(nativeTerminalOff(bot), "computer", "a browser-only server has no Linux computer for the bot");
  assert.equal(nativeTerminalEnabled(bot), false);
});
