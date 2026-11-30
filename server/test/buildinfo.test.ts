import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readBuildInfo } from "../src/buildinfo.js";

// Which build answers (buildinfo.ts → GET /api/health, the doctor, npm run release:check): the file the production image
// writes wins, then the environment, then git in a checkout, else "unknown" — never a made-up value.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-build-"));
const noGit = () => "";
test.after(() => rmSync(dir, { recursive: true, force: true }));

test("nothing known: the package version and « unknown » for the rest", () => {
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ version: "1.2.3" }));
  assert.deepEqual(readBuildInfo(dir, {}, noGit), { version: "1.2.3", commit: "unknown", builtAt: "unknown" });
});

test("the image's build-info.json wins over the environment and git", () => {
  writeFileSync(path.join(dir, "build-info.json"), JSON.stringify({ commit: "ABCDEF1234567", builtAt: "2026-11-30T10:00:00Z" }));
  const b = readBuildInfo(dir, { SKLUBOT_COMMIT: "1111111", SKLUBOT_BUILT_AT: "2020-01-01" }, () => "2222222");
  assert.deepEqual(b, { version: "1.2.3", commit: "abcdef1234567", builtAt: "2026-11-30T10:00:00.000Z" });
  rmSync(path.join(dir, "build-info.json"));
});

test("an image built without the commit (« unknown » in the file) falls back to the environment, then git", () => {
  writeFileSync(path.join(dir, "build-info.json"), JSON.stringify({ commit: "unknown", builtAt: "2026-11-30T10:00:00Z" }));
  assert.equal(readBuildInfo(dir, { SKLUBOT_COMMIT: "1111111" }, noGit).commit, "1111111");
  assert.equal(readBuildInfo(dir, {}, () => "2222222aaaa").commit, "2222222aaaa");
  rmSync(path.join(dir, "build-info.json"));
});

test("anything that is not a commit or a date is « unknown »; a broken file is ignored", () => {
  writeFileSync(path.join(dir, "build-info.json"), "{ not json");
  assert.deepEqual(readBuildInfo(dir, { SKLUBOT_COMMIT: "main; rm -rf /", SKLUBOT_BUILT_AT: "yesterday" }, () => "<html>"), { version: "1.2.3", commit: "unknown", builtAt: "unknown" });
  rmSync(path.join(dir, "package.json"));
  assert.equal(readBuildInfo(dir, {}, noGit).version, "unknown");
});
