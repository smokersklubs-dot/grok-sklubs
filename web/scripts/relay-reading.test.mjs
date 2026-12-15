import { test } from "node:test";
import assert from "node:assert/strict";
import { matchedWords, readingCaption, readingClient } from "../src/lib/relayReading.ts";
const word = { text: "Réglages", x: 10, y: 10, w: 100, h: 30 };
test("accent-insensitive typed and spoken matching only affects the display", () => {
  assert.deepEqual(matchedWords([word], "", "Où sont les reglages ?"), [word]);
  assert.deepEqual(matchedWords([word], "REGL", ""), [word]);
  assert.deepEqual(matchedWords([word], "other", "reglages"), []);
});
test("no auto-start or stale highlights after Stop, view reset or changed pixels", () => {
  let last;
  const wire = [];
  const client = readingClient("b", m => wire.push(m), state => last = state);
  client.displayed(1, "first", 0);
  client.receive({ state: "available", id: "ticket", bot: "b" });
  assert.deepEqual(wire.map(m => m.op), ["probe"]);
  client.toggle(); client.receive({ state: "active", id: "ticket" });
  client.receive({ state: "words", id: "ticket", seq: 1, words: [word] });
  assert.deepEqual(last.boxes, [word]);
  client.displayed(2, "second", 100); assert.equal(last.boxes, undefined);
  client.receive({ state: "words", id: "ticket", seq: 1, words: [word] });
  assert.equal(last.boxes, undefined);
  client.receive({ state: "words", id: "ticket", seq: 3, words: [word] });
  client.displayed(3, "third", 300); assert.deepEqual(last.boxes, [word]);
  client.toggle(); client.reset();
  client.receive({ state: "words", id: "ticket", seq: 3, words: [word] });
  assert.equal(last, null); assert.deepEqual(wire.map(m => m.op), ["probe", "start", "stop"]);
});

test("a delayed caption after speech ends can highlight a word but the assistant cannot supply it", () => {
  const spoken = { id: 8, role: "user", text: "Réglages", final: true };
  const bot = { id: 9, role: "assistant", text: "Confirmer", final: true };
  const call = { pipeline: "server", status: "live", hearing: false, botId: "a", muted: false, lines: [spoken, bot] };
  assert.equal(readingCaption(call, "a"), spoken);
  assert.equal(readingCaption({ ...call, lines: [bot] }, "a"), null);
  assert.equal(readingCaption({ ...call, muted: true }, "a"), null);
  assert.equal(readingCaption({ ...call, status: "error" }, "a"), null);
  assert.equal(readingCaption({ ...call, pipeline: "browser" }, "a"), null);
  assert.equal(readingCaption(call, "b"), null);
});
