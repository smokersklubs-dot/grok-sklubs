// The trend and curve helpers of the indicator history (src/lib/kpiHistory.ts): never invented from missing days.
import { test } from "node:test";
import assert from "node:assert/strict";
const { kpiTrend, sparkPoints, localDay } = await import("../src/lib/kpiTrend.ts");

test("the trend compares today with the last earlier recorded day, or is absent", () => {
  assert.equal(kpiTrend([1, null, 3]), 2);
  assert.equal(kpiTrend([4, 2, 2]), 0);
  assert.equal(kpiTrend([null, null, 3]), null);
  assert.equal(kpiTrend([1, 2, null]), null);
  assert.equal(kpiTrend(undefined), null);
});

test("a curve needs two recorded days and keeps gaps out", () => {
  assert.equal(sparkPoints([null, 5, null]), null);
  const pts = sparkPoints([1, null, 3], 64, 22).split(" ");
  assert.equal(pts.length, 2);
  assert.equal(pts[0], "0.0,20.0");
  assert.equal(pts[1], "64.0,2.0");
  assert.equal(sparkPoints([2, 2]), "0.0,20.0 64.0,20.0");
});

test("the local day is YYYY-MM-DD", () => {
  assert.equal(localDay(new Date(2026, 0, 5, 23, 30)), "2026-01-05");
});
