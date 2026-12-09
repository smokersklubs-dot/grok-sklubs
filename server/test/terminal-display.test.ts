import test from "node:test";
import assert from "node:assert/strict";
import { terminalDisplay } from "../src/competitor/terminal-display.js";

test("keeps safe numeric ANSI colours and a plain fallback", () => {
  const value = terminalDisplay("\x1b[31mred\x1b[0m\nplain");
  assert.equal(value.plain, "red\nplain");
  assert.equal(value.styled, "\x1b[31mred\x1b[0m\nplain");
});
test("OSC clipboard, hyperlinks, DCS and movement cannot reach the renderer", () => {
  const raw = "\x1b]52;c;secret\x07\x1b]8;;https://example.test\x1b\\link\x1bPabc\x1b\\\x1b[2J\x9b31m";
  const value = terminalDisplay(raw);
  assert.ok(!value.styled.includes("\x1b"));
  assert.ok(!value.styled.includes("\x07"));
  assert.ok(!value.styled.includes("\x9b"));
});
test("only bounded numeric SGR is retained", () => {
  const value = terminalDisplay("\x1b[" + "1".repeat(65) + "m\x1b[38:2:1:2:3mX");
  assert.equal(value.styled.match(/\x1b/g)?.length, 1);
  assert.ok(value.styled.includes("\x1b[38:2:1:2:3m"));
  assert.ok(terminalDisplay("x".repeat(60000)).styled.length <= 48000);
});
