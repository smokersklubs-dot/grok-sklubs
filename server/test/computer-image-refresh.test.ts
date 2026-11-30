import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { mustRun } from "./require-env.js";

// A deploy rebuilds the bots' computer image (docker-compose.coolify.yml desktop-image). A computer made from the older
// image is made again from the new one at its next wake, when nothing runs in it: its home volume (/root) is kept.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-imgrefresh-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.MAX_DESKTOPS = "2";
const BASE = process.env.SKLUBOT_TEST_DESKTOP_IMAGE ?? "sklubot-desktop";
const TAG = "sklubot-desktop:imgrefresh-test";
process.env.DESKTOP_IMAGE = TAG;

const { docker, containerName, linuxScreen, forgetImageId } = await import("../src/linux.js");
const dockerUp = (await docker(["info"], { timeoutMs: 8000 }).catch(() => ({ code: 1 }))).code === 0;
const baseThere = dockerUp && (await docker(["image", "inspect", BASE, "--format", "{{.Id}}"], { timeoutMs: 8000 })).code === 0;

test("a computer made from an older image is made again from the new one, its home folder kept", { skip: mustRun("docker", !baseThere && "Docker or the desktop image is not here"), timeout: 480_000 }, async () => {
  const { initComputer, screen } = await import("../src/computer.js");
  const { bots, users } = await import("../src/store.js");
  assert.equal((await docker(["tag", BASE, TAG])).code, 0);
  await initComputer();
  const user = users.create("imgrefresh@example.com", "Léa", "x", "en");
  const bot = bots.create(user.id, { name: "Fresh", autonomy: "balanced" });
  const n = containerName(bot.id);
  after(async () => {
    await linuxScreen.destroy(bot.id).catch(() => {});
    await docker(["rmi", "-f", TAG]).catch(() => {});
  });
  const imageOf = async () => (await docker(["inspect", n, "--format", "{{.Image}}"])).stdout.toString().trim();
  const idOf = async (ref: string) => (await docker(["image", "inspect", ref, "--format", "{{.Id}}"])).stdout.toString().trim();

  await screen.wake(bot.id, user.id);
  const first = await imageOf();
  assert.equal(first, await idOf(TAG));
  await docker(["exec", n, "sh", "-c", "echo gardé > /root/keep.txt"]);
  await linuxScreen.sleep(bot.id);

  // Same image: waking again keeps the same container.
  forgetImageId();
  await screen.wake(bot.id, user.id);
  assert.equal(await imageOf(), first, "no new image: the computer is not made again");
  await linuxScreen.sleep(bot.id);

  // A rebuilt image (a new id under the same name), as a deploy makes.
  const build = await docker(["build", "-q", "-t", TAG, "-"], { input: `FROM ${BASE}\nLABEL sklubot.test-rebuild="${Date.now()}"\n`, timeoutMs: 120_000 });
  assert.equal(build.code, 0, build.stderr?.toString());
  const rebuilt = await idOf(TAG);
  assert.notEqual(rebuilt, first);
  forgetImageId();
  await screen.wake(bot.id, user.id);
  assert.equal(await imageOf(), rebuilt, "made again from the new image");
  const kept = (await docker(["exec", n, "cat", "/root/keep.txt"])).stdout.toString().trim();
  assert.equal(kept, "gardé", "the home folder is kept");
});
