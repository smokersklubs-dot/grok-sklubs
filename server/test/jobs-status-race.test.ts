import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-jobrace-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
const { STATUS_SCRIPT, JOBS_DIR } = await import("../src/jobs.js");

// The status check runs inside the bot's computer. Run the same script here on a temporary folder, with `kill` replaced
// so that the job ends exactly between the two looks (its exit file appears while its process is being checked).
// Forward slashes: the script runs in sh, which on a Windows host would read C:\Users\… as escapes.
const posixPath = (p: string) => p.replace(/\\/g, "/");
const run = (dir: string, prelude: string, ...ids: string[]) =>
  execFileSync("sh", ["-c", `${prelude}\n${STATUS_SCRIPT.replaceAll(JOBS_DIR, dir)}`, "sh", ...ids], { encoding: "utf8" }).trim();

test("a job that ends between the two looks is read as finished with its exit code, never as lost", () => {
  const d = posixPath(mkdtempSync(path.join(tmpdir(), "sklubot-jobs-")));
  writeFileSync(path.join(d, "j1.pid"), "999999\n");
  // The job finishes during the process check: it writes its exit code, and its process is gone.
  const racing = `kill() { echo 0 > "${d}/j1.exit"; return 1; }`;
  assert.equal(run(d, racing, "j1"), "j1 exit 0");
});

test("the other states are unchanged: running, finished, gone", { skip: process.platform === "win32" ? "Windows host: sh's kill -0 does not see Windows process ids" : false }, () => {
  const d = posixPath(mkdtempSync(path.join(tmpdir(), "sklubot-jobs-")));
  writeFileSync(path.join(d, "run.pid"), `${process.pid}\n`);
  writeFileSync(path.join(d, "fin.pid"), "999999\n"); writeFileSync(path.join(d, "fin.exit"), "3\n");
  writeFileSync(path.join(d, "dead.pid"), "999999\n");
  assert.equal(run(d, "", "run", "fin", "dead"), "run run\nfin exit 3\ndead gone");
});
