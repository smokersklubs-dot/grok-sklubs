import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// A thousand archives and Office documents changed at random, always the same ones: each is read or refused with the
// answer meant for it, quickly, and nothing is written outside its folder or left behind. The work is done by
// test/fixtures/mutate-archives-child.ts, stopped at a time limit; it takes a few seconds. To look for more, by hand:
//   DATA_DIR=$(mktemp -d) SESSION_SECRET=test-secret-test-secret-test-secret node --import tsx test/fixtures/mutate-archives-child.ts $(mktemp -d) 5000 1000
const CASES = 200, LIMIT_MS = 60_000;
const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("archives and documents changed at random are read or refused, never anything else", { timeout: LIMIT_MS + 20_000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-mutations-"));
  try {
    const { out, err, signal, code } = await new Promise<{ out: string; err: string; signal: string | null; code: number | null }>((resolve, reject) => {
      const p = spawn(process.execPath, ["--import", "tsx", "test/fixtures/mutate-archives-child.ts", dir, String(CASES)], {
        cwd: server, stdio: ["ignore", "pipe", "pipe"], timeout: LIMIT_MS, killSignal: "SIGKILL",
        env: { ...process.env, DATA_DIR: path.join(dir, "data"), SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", NODE_NO_WARNINGS: "1" },
      });
      let out = "", err = "";
      p.stdout.setEncoding("utf8").on("data", (s) => { out += s; });
      p.stderr.setEncoding("utf8").on("data", (s) => { err += s; });
      p.on("error", reject);
      p.on("close", (code, signal) => resolve({ out, err, signal, code }));
    });
    const last = out.trimEnd().split("\n").at(-1) ?? "";
    assert.equal(signal, null, `still reading after ${LIMIT_MS / 1000} s, at the case « ${last} »`);
    assert.equal(code, 0, `stopped at the case « ${last} »: ${err.slice(-2000)}`);
    const r = JSON.parse(last) as { count: Record<string, Record<string, number>>; wrong: string[]; slowest: { ms: number; name: string }; peakMb: number };
    assert.deepEqual(r.wrong, []);
    for (const kind of ["tar", "tgz", "zip", "restore", "office"]) {
      const { read = 0, refused = 0 } = r.count[kind];
      assert.equal(read + refused, CASES, kind);
      assert.ok(read > 5 && refused > 5, `${kind}: both ends are seen (${read} read, ${refused} refused)`);
    }
    assert.ok(r.slowest.ms < 5_000, `the longest: ${r.slowest.name}, ${r.slowest.ms} ms`);
    assert.ok(r.peakMb < 700, `${r.peakMb} MB of memory`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
