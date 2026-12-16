import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { benchmark, compare } from "./relay-observation.mjs";

const normal = { mode: "normal", actionMs: 200, frameMs: 800, verifiedMs: 835, reads: 1, jpegBytes: 120 };
const fast = { mode: "fast", actionMs: 110, frameMs: 230, verifiedMs: 300, reads: 1, jpegBytes: 100 };

test("paired profiles report nearest-rank percentiles, independent verification and read volume", () => {
  const rows = Array.from({ length: 20 }, (_, i) => [normal, {
    ...fast, frameMs: fast.frameMs + (19 - i), verifiedMs: fast.verifiedMs + (19 - i),
  }]).flat();
  const report = compare(rows);
  assert.deepEqual(report.fast.frameMs, { n: 20, p50: 129, p95: 138 });
  assert.deepEqual(report.fast.verifiedMs, { n: 20, p50: 199, p95: 208 });
  assert.deepEqual(report.normalMinusFastP50Ms, { frame: 471, verified: 436 });
  assert.equal(report.fast.jpegBytes, 2000);
  assert.equal(report.normal.reads, 20);
});

test("missing and unconfirmed results stay visible and withhold misleading deltas", () => {
  const failed = { ...fast, reads: 0, jpegBytes: 0, frameMs: null, verifiedMs: null };
  const report = compare([normal, failed, normal, { ...fast, verifiedMs: null }]);
  assert.equal(report.fast.missingFrames, 1);
  assert.equal(report.fast.unverified, 2);
  assert.deepEqual(report.fast.verifiedMs, { n: 0, p50: null, p95: null });
  assert.deepEqual(report.normalMinusFastP50Ms, { frame: null, verified: null });
});

test("reject private fields, incomplete pairs, invalid sample sizes and impossible timings", async () => {
  for (const patch of [{ account: "secret" }, { reads: 3 }, { jpegBytes: -1 }, { actionMs: 300 },
    { verifiedMs: 220 }, { frameMs: null }, { frameMs: NaN }, { mode: "unknown" }]) {
    assert.throws(() => compare([normal, { ...fast, ...patch }]), /Invalid timing row/);
  }
  assert.throws(() => compare([fast]), /equal sample/);
  for (const n of [0, Infinity, 1.1, 101]) await assert.rejects(benchmark(n, false), /samples/);
});

test("stdin accepts only anonymous timings, never echoes received data on a parse failure", () => {
  const run = input => spawnSync(process.execPath, ["--import", "tsx",
    fileURLToPath(new URL("./relay-observation.mjs", import.meta.url)), "--stdin"], { input, encoding: "utf8" });
  const result = run(JSON.stringify([normal, fast]));
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { source: "supplied-unverified", ...compare([normal, fast]) });
  const failed = run('{"email":"secret",');
  assert.equal(failed.status, 1);
  assert.equal(failed.stdout, "");
  assert.doesNotMatch(failed.stderr, /secret/);
});

test("native action observation uses real waits, real JPEGs and no provider or OCR by default", async () => {
  const result = await benchmark(1, false);
  assert.equal(result.source, "synthetic");
  assert.deepEqual(result.profiles.map(p => p.changeAfterMs), [0, 300]);
  for (const { normal, fast } of result.profiles) {
    assert.equal(normal.frameMs.n, 1);
    assert.equal(fast.frameMs.n, 1);
    assert.equal(normal.reads, 1);
    assert.ok([1, 2].includes(fast.reads));
    assert.ok(fast.jpegBytes > 0 && normal.jpegBytes > 0);
    assert.equal(fast.verifiedMs.n, 0);
  }
});
