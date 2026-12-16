import assert from "node:assert/strict";

/** Docker drill tests run in parallel. Check the exact project announced by this
 * invocation, never all projects with the shared prefix (another test may be restoring).
 * Do not interpret a failed Docker command as proof of cleanup. */
type Docker = (...args: string[]) => { status: number | null; stdout: string; stderr: string };
export function assertDrillCleaned(report: string, docker: Docker): void {
  const reported = [...report.matchAll(/^Image testée : .* ; projet isolé : (sklubot-drill-\d+-\d+) \(sans réseau\)\r?$/gm)];
  assert.equal(reported.length, 1, "the drill reports exactly one isolated project");
  const project = reported[0][1];
  const volume = project + "_data";
  const volumes = docker("volume", "ls", "-q", "--filter", `name=${volume}`);
  assert.equal(volumes.status, 0, "cannot verify drill volumes: " + volumes.stderr);
  assert.ok(!volumes.stdout.split(/\r?\n/).includes(volume), `the drill's volume ${volume} is gone`);
  const containers = docker("ps", "-aq", "--filter", `label=com.docker.compose.project=${project}`);
  assert.equal(containers.status, 0, "cannot verify drill containers: " + containers.stderr);
  assert.equal(containers.stdout.trim(), "", `the drill's project ${project} has no containers`);
}
