import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * I01 — référentiel de performances initial (docs/intelligence/BENCHMARKS.md). The offline suite of server/eval runs the
 * real deterministic functions of the cognitive engine on 300+ fixed scenarios in 7 languages. The floors below are the
 * scores MEASURED on 07/12/2026 (commit 5fced6f + this harness): a change that lowers one fails CI (non-regression); a
 * change that raises one should raise its floor in the same commit. Many scenarios fail today on purpose: they show the
 * gaps (Spanish, German, Italian, Portuguese, Chinese) that the roadmap closes. No model, no network.
 */
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-eval-baseline-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
const { runOffline, loadScenarios } = await import("../eval/run.js");

/** Passed scenarios per probe, measured on 07/12/2026. */
const FLOORS: Record<string, number> = {
  announces: 6, context: 6, destructive: 16, difficulty: 27, effort: 16, floor: 8, ground: 12, keyword: 2, loopguard: 6,
  named: 4, promise: 19, recall: 41, receipt: 9, secret: 9, sensitive: 12, task: 11, transient: 6, unfinished: 9,
  unsafelink: 8, verdict: 6,
};

test("eval: at least 300 offline scenarios and 100 live scenarios, unique ids", async () => {
  const s = await runOffline();
  assert.ok(s.total >= 300, `only ${s.total} offline scenarios`);
  const live = loadScenarios<{ id: string; prompt: string; check: object }>("live");
  assert.ok(live.length >= 100, `only ${live.length} live scenarios`);
  assert.equal(new Set(live.map((l) => l.id)).size, live.length);
  for (const l of live) assert.ok(l.prompt && l.check, l.id);
});

test("eval: no probe falls under its measured floor (non-regression)", async () => {
  const s = await runOffline();
  console.log(`[eval I01] ${s.passed}/${s.total} (${(100 * s.rate).toFixed(1)} %)`);
  for (const [probe, floor] of Object.entries(FLOORS)) {
    const got = s.byProbe[probe]?.passed ?? 0;
    assert.ok(got >= floor, `${probe}: ${got} < floor ${floor}`);
  }
  for (const probe of Object.keys(s.byProbe)) assert.ok(probe in FLOORS, `new probe ${probe}: add its floor`);
});
