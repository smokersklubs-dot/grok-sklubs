import assert from "node:assert/strict";
import { test } from "node:test";
import { assertDrillCleaned } from "./drill-cleanup.js";

const project = "sklubot-drill-1797404571-38727";
const report = `Image testée : sklubot-server ; projet isolé : ${project} (sans réseau)\n`;
const ok = (stdout = "") => ({status: 0, stdout, stderr: ""});

test("drill cleanup targets only the invocation's own project and volume", () => {
  const calls: string[][] = [];
  assertDrillCleaned(report, (...args) => {
    calls.push(args);
    // Another drill's concurrent volume (or a name with our volume as a prefix) is not ours.
    return args[0] === "volume" ? ok("sklubot-drill-1797404571-99999_data\n" + project + "_data-other\n") : ok();
  });
  assert.deepEqual(calls, [
    ["volume", "ls", "-q", "--filter", `name=${project}_data`],
    ["ps", "-aq", "--filter", `label=com.docker.compose.project=${project}`],
  ]);
});

test("drill cleanup fails when its own volume or container remains", () => {
  assert.throws(() => assertDrillCleaned(report, (...a) => a[0] === "volume" ? ok(project + "_data\n") : ok()), /volume .* is gone/);
  assert.throws(() => assertDrillCleaned(report, (...a) => a[0] === "ps" ? ok("container-id\n") : ok()), /has no containers/);
});

test("drill cleanup cannot pass with failed Docker queries or absent/ambiguous project identity", () => {
  const failed = {status: 1, stdout: "", stderr: "daemon unavailable"};
  assert.throws(() => assertDrillCleaned(report, () => failed), /cannot verify drill volumes/);
  assert.throws(() => assertDrillCleaned(report, (...a) => a[0] === "ps" ? failed : ok()), /cannot verify drill containers/);
  assert.throws(() => assertDrillCleaned("", () => ok()), /exactly one isolated project/);
  assert.throws(() => assertDrillCleaned(report + report, () => ok()), /exactly one isolated project/);
});
