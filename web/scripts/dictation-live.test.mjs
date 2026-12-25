// Mode dictée (3 bis): where a recording is cut into pieces, when a silence ends it, how an imported file is split.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DICTATION_MIN_SEGMENT_MS, DICTATION_PAUSE_MS, DictationSilence, IMPORT_MAX_SECONDS, importPieces } from "../src/lib/dictationPlan.ts";

const feed = (s, level, ms) => { const steps = []; for (let t = 0; t < ms; t += 100) steps.push(s.push(level, 100)); return steps; };

test("a slow start is never cut or stopped before the user speaks", () => {
  const s = new DictationSilence(2000);
  assert.ok(feed(s, 0, 10_000).every((x) => x === "none"));
});

test("a short pause after enough speech cuts a piece; a short phrase is not cut", () => {
  const s = new DictationSilence(2000);
  feed(s, 0.1, 1000);
  assert.ok(!feed(s, 0, DICTATION_PAUSE_MS).includes("cut"), "1 s of speech + pause: too short to cut");
  feed(s, 0.1, DICTATION_MIN_SEGMENT_MS);
  const steps = feed(s, 0, DICTATION_PAUSE_MS);
  assert.equal(steps.at(-1), "cut");
  s.cut();
  assert.ok(!feed(s, 0, 1000).includes("cut"), "no new piece without new speech");
});

test("a long silence after speech ends the dictation at the chosen time; 0 means only the button", () => {
  const s = new DictationSilence(2000);
  feed(s, 0.1, 500);
  const steps = feed(s, 0, 2000);
  assert.equal(steps.at(-1), "stop");
  assert.ok(!steps.slice(0, -1).includes("stop"));
  const never = new DictationSilence(0);
  feed(never, 0.1, 500);
  assert.ok(!feed(never, 0, 60_000).includes("stop"));
});

test("an imported file is split in pieces under the server's one-minute limit", () => {
  const rate = 16000;
  const pieces = importPieces(rate * 130, rate);
  assert.deepEqual(pieces.map(([a, b]) => (b - a) / rate), [55, 55, 20]);
  assert.equal(pieces.at(-1)[1], rate * 130);
  assert.ok(IMPORT_MAX_SECONDS <= 10 * 60);
});
