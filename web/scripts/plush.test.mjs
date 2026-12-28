import test from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  analyse,
  valid,
  poses,
} from "../../server/src/clientshared/plush.ts";
test("clock seek pause silence", () => {
  const track = analyse(
    "local",
    new Float32Array(16000).map((_, i) => (i < 8000 ? Math.sin(i * 0.1) : 0)),
    16000,
  );
  assert.ok(valid(track));
  assert.notEqual(sample(track, 0.3, true), "rest");
  assert.equal(sample(track, 0.3, false), "rest");
  assert.equal(sample(track, 0.9, true), "rest");
  assert.equal(sample(track, 1, true), "rest");
  assert.equal(poses.length, 7);
  assert.ok(!valid({ ...track, cues: [[2, "fake"]] }));
});
