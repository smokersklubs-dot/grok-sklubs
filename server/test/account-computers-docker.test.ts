import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";

// D-23 on real Docker (the bots' computer image): one computer per account. Two bots of the same (non-owner) account take
// turns on it: the idle one is really stopped (`docker stop`) and its home volume kept — a file written in /root is still
// there when it wakes again; the owner's bot is not touched.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-account-docker-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "auto";
process.env.MAX_DESKTOPS = "4";
delete process.env.MAX_DESKTOPS_PER_ACCOUNT;

const { computerKind, initComputer, runShell, screen } = await import("../src/computer.js");
const { containerName, docker } = await import("../src/linux.js");
const { users, bots } = await import("../src/store.js");
await initComputer();
const skip = mustRun("docker", computerKind() !== "linux" && "no container runtime or desktop image here (npm run computer:build)");

const owner = users.create("owner@docker-account.test", "Owner", "x", "fr");
const someone = users.create("someone@docker-account.test", "Someone", "x", "fr");
const first = bots.create(someone.id, { name: "First" }), second = bots.create(someone.id, { name: "Second" });
const own = bots.create(owner.id, { name: "Owner's" });
const state = async (botId: string) => (await docker(["inspect", "--format", "{{.State.Running}}", containerName(botId)], { timeoutMs: 10_000 })).stdout.toString().trim();
after(async () => { if (!skip) for (const b of [first, second, own]) await screen.reset(b.id); });

test("real Docker: an account's second bot takes the idle computer over, the first one's home is kept", { skip, timeout: 300_000 }, async () => {
  assert.equal((await runShell(own.id, owner.id, "echo owner", 60)).code, 0);
  assert.equal((await runShell(first.id, someone.id, "echo kept > /root/d23-mark && cat /root/d23-mark", 60)).output.trim(), "kept");
  assert.equal(await state(first.id), "true");
  assert.equal((await runShell(second.id, someone.id, "echo second", 60)).code, 0);
  assert.equal(await state(first.id), "false", "the account's idle computer was put to sleep for its other bot");
  assert.equal(await state(second.id), "true");
  assert.equal(await state(own.id), "true", "another account (the owner) is not touched");
  const back = await runShell(first.id, someone.id, "cat /root/d23-mark", 60);
  assert.equal(back.output.trim(), "kept", "its home volume was kept while asleep");
  assert.equal(await state(second.id), "false");
});
