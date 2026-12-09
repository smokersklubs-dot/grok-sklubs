// V1-058 « Ressources par tâche terminée » (lib/pertask.ts, components/UsagePerTask.tsx): the 14-day curve breaks on a
// day with nothing measured (never drawn as 0), a lone day is a dot, and the trend reads stable within ±5 %.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { sparkPath, trendOf } from "../src/lib/pertask.ts";

test("sparkPath: scaled to the top, broken on missing days, a lone point is a dot", () => {
  assert.equal(sparkPath([], 100, 20), "");
  assert.equal(sparkPath([null, null], 100, 20), "");
  assert.equal(sparkPath([0, 10], 100, 20), "M2.0 18.0 L98.0 2.0");
  const broken = sparkPath([5, 10, null, 10], 32, 20);
  assert.equal(broken.match(/M/g).length, 2, "two pieces");
  assert.ok(broken.includes("h0.1"), "the last day, alone, is a dot");
  assert.equal(sparkPath([0, 0], 100, 20), "M2.0 18.0 L98.0 18.0", "all zero: flat at the bottom");
});

test("trendOf: up, down, stable within 5 %, unknown when one side has too few tasks", () => {
  assert.deepEqual(trendOf(0.25), { dir: "up", percent: 25 });
  assert.deepEqual(trendOf(-0.4), { dir: "down", percent: 40 });
  assert.deepEqual(trendOf(0.03), { dir: "flat", percent: 3 });
  assert.equal(trendOf(null), null);
});
