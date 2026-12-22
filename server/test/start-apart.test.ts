import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock, test } from "node:test";

// One part of the server that cannot start leaves the others to start, and the operator is told (startapart.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-start-"));
const { startApart } = await import("../src/startapart.js");
const { countSignals } = await import("../src/sentinel/signals.js");

test("a part that fails, at once or later, is told and stops nothing else", async () => {
  const log = mock.method(console, "error", () => undefined), done: string[] = [];
  startApart(function queues() { throw new Error("unreadable line"); });
  startApart(async function channels() { throw new Error("no network"); });
  startApart(() => { done.push("the next one"); });
  await new Promise((r) => setTimeout(r, 10));
  log.mock.restore();
  assert.deepEqual(done, ["the next one"]);
  assert.deepEqual(log.mock.calls.map((c) => String(c.arguments[0])), ["[start] queues did not start:", "[start] channels did not start:"]);
  assert.equal(countSignals("uncaught", 0).reduce((n, s) => n + s.count, 0), 2);
});
