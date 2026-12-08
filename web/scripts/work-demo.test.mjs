// « Sklubot au travail »: the script of the landing page's scroll demo (web/src/lib/workDemo.ts), pure.
import { test } from "node:test";
import assert from "node:assert/strict";
import { B, BEATS, FINAL_BEAT, beatAt, computerLinkedAt, doneAt, motionAt, panelOnResearcher, panelTabAt, progressOf, stepAt, timerAt, typedAt } from "../src/lib/workDemo.ts";

test("the beats come in order and progress picks the right one, forwards and backwards", () => {
  for (let i = 1; i < BEATS.length; i++) assert.ok(BEATS[i][1] > BEATS[i - 1][1], `${BEATS[i][0]} after ${BEATS[i - 1][0]}`);
  let last = 0;
  for (let p = 0; p <= 1.0001; p += 0.005) { const b = beatAt(p); assert.ok(b >= last); last = b; }
  for (let p = 1; p >= 0; p -= 0.005) { const b = beatAt(p); assert.ok(b <= last); last = b; }
  assert.equal(beatAt(0), 0);
  assert.equal(beatAt(1), BEATS.length - 1);
  assert.ok(FINAL_BEAT >= B.approve && FINAL_BEAT < B.fold, "the still picture shows the approval, unfolded");
});

test("the counter, the live steps and the timers follow the beats", () => {
  assert.deepEqual([B.start, B.task, B.task1, B.back1, B.back2, B.approve, B.decided].map(doneAt), [0, 0, 1, 2, 3, 3, 4]);
  assert.deepEqual([B.start, B.task, B.hand1, B.back1, B.approve, B.decided].map(panelTabAt), ["activity", "tasks", "activity", "library", "tasks", "activity"]);
  assert.deepEqual([B.start, B.hand1, B.approve, B.decided, B.fold].map(computerLinkedAt), [false, false, false, true, true], "« Mon ordinateur » is linked at the end");
  assert.deepEqual([B.hand2, B.wait, B.step3, B.back1].map(panelOnResearcher), [false, true, true, false]);
  assert.deepEqual([B.wait, B.step2, B.step3, B.back1].map((b) => stepAt(b)), [0, 1, 2, 3]);
  assert.equal(stepAt(B.back1, true), 2, "the second bot finishes a little later");
  assert.equal(timerAt(0, 0.4, 0.6, 90), "0:00");
  assert.equal(timerAt(0.5, 0.4, 0.6, 90), "0:45");
  assert.equal(timerAt(1, 0.4, 0.6, 94), "1:34");
});

test("the message is typed, then sent; the window rises, then folds, then fades", () => {
  assert.equal(typedAt(BEATS[B.typing][1] - 0.01, 50), 0);
  assert.equal(typedAt(BEATS[B.sent][1] - 0.005, 50), 50);
  assert.equal(typedAt(BEATS[B.sent][1], 50), 0);
  const a = motionAt(0), b = motionAt(0.5), c = motionAt(1);
  assert.deepEqual([a.rise, a.fold, a.fade, a.intro], [0, 0, 0, 1]);
  assert.deepEqual([b.rise, b.fold, b.fade, b.intro], [1, 0, 0, 0]);
  assert.deepEqual([c.rise, c.fold, c.fade], [1, 1, 1]);
  assert.equal(progressOf(0, 5000, 1000), 0);
  assert.equal(progressOf(-2000, 5000, 1000), 0.5);
  assert.equal(progressOf(-9000, 5000, 1000), 1);
  assert.equal(progressOf(-10, 800, 1000), 0, "a section shorter than the screen never moves");
});
