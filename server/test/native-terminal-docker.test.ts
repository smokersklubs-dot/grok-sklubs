import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { mustRun } from "./require-env.js";
import { terminalArgs, terminalId, terminalSessions, bufferArgs, terminalInput } from "../src/competitor/terminal-protocol.js";
import { confirmTerminalMutation } from "../src/competitor/terminal-confirmation.js";

const image = "sklubot-desktop";
function docker(args: string[], input?: string) {
  return spawnSync("docker", args, { encoding: "utf8", input, timeout: 15000, maxBuffer: 1024 * 1024 });
}
function checked(args: string[], input?: string): string {
  const result = docker(args, input);
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
const skip = mustRun("docker", (docker(["info", "--format", "{{.ServerVersion}}"]).status !== 0 ||
  docker(["image", "inspect", image]).status !== 0) && "Docker or the prebuilt SKLUBOT desktop image is unavailable");

test("real tmux in disposable isolated desktop: create, input, observe, close without touching another session", {skip, timeout: 90000}, async () => {
  const name = "sklubot-terminal-test-" + randomUUID();
  const a = terminalId(), b = terminalId();
  const run = (args: string[], input?: string) => checked(["exec", ...(input === undefined ? [] : ["-i"]), name, ...args], input);
  const list = async () => {
    const result = docker(["exec", name, ...terminalArgs("list")]);
    assert.ifError(result.error);
    if (result.status === 1 && /no server running|no sessions|error connecting.*No such file or directory/i.test(result.stderr)) return [];
    assert.equal(result.status, 0, result.stderr);
    return terminalSessions(result.stdout);
  };
  try {
    checked(["run", "--rm", "-d", "--name", name, "--network", "none", "--memory", "256m", "--cpus", "0.5",
      "--pids-limit", "64", "--entrypoint", "sleep", image, "120"]);
    run(["mkdir", "-p", "/root/files"]);
    run(terminalArgs("create", a, "", undefined, 60));
    assert.deepEqual(await confirmTerminalMutation(a, true, list), [a]);
    run(terminalArgs("create", b, "", undefined, 60));
    assert.deepEqual((await confirmTerminalMutation(b, true, list)).sort(), [a,b].sort());

    const command = "printf '%s%s\\n' OSA04_ CONFIRMED";
    const text = terminalInput({text:command});
    assert.deepEqual(text, {text:command});
    const buffer = "buf-" + terminalId().slice(4);
    run(bufferArgs("load", a, buffer), command);
    run(bufferArgs("paste", a, buffer));
    run(terminalArgs("key", a, "Enter"));
    let output = "";
    for(let i=0;i<30;i++){
      output = run(terminalArgs("capture", a));
      if(output.split(/\r?\n/).some(line=>line.trim()==="OSA04_CONFIRMED"))break;
      await delay(100);
    }
    assert.ok(output.split(/\r?\n/).some(line=>line.trim()==="OSA04_CONFIRMED"), output);
    assert.doesNotMatch(run(terminalArgs("capture", b)), /OSA04_CONFIRMED/);

    run(terminalArgs("close", a));
    assert.deepEqual(await confirmTerminalMutation(a, false, list), [b]);
    run(terminalArgs("close", b));
    assert.deepEqual(await confirmTerminalMutation(b, false, list), []);
  } finally {
    // Only the random test container; no mounts or production resources.
    docker(["rm", "-f", name]);
  }
});
