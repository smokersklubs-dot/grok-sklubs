import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Deleting an account wipes its shared computers too (container and home volume), not only each bot's own computer.
 * Deleting a bot leaves none of its own: computer, disposable one of a free plan, socket and socket's folder.
 * Against a fake `docker` on the PATH that keeps containers and volumes as files (like account-computers.test.ts).
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-del-shared-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.EMAIL_VERIFICATION = "0";
process.env.COMPUTER_DISK_MIN_MB = "1";
const bin = path.join(root, "bin"), state = path.join(root, "state"), volumes = path.join(root, "volumes");
/** While this file exists, `docker run` takes its time: it writes « making » first, then waits for the file to go. */
const slow = path.join(root, "slow"), making = path.join(root, "making");
for (const d of [bin, state, volumes]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), dir = ${JSON.stringify(state)}, vols = ${JSON.stringify(volumes)};
const read = (n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); } catch { return null; } };
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
switch (a[0]) {
  case "version": out("27.0.0");
  case "image": out("sha256:0123456789abcdef0123");
  case "network": out('{"com.docker.network.bridge.enable_icc":"false"}');
  case "info": out("overlay2\\t[]");
  case "ps": out(fs.readdirSync(dir).map((n) => n + "\\trunning").join("\\n"));
  case "volume": if (a[1] === "rm") { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150); // like a real home folder: not instant
    fs.rmSync(path.join(vols, a[a.length - 1]), { force: true }); out(""); } process.exit(1);
  case "run": {
    if (fs.existsSync(${JSON.stringify(slow)})) { fs.writeFileSync(${JSON.stringify(making)}, ""); while (fs.existsSync(${JSON.stringify(slow)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }
    const n = a[a.indexOf("--name") + 1], labels = {};
    a.forEach((x, i) => { if (x === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); } });
    for (const x of a) { const m = /(?:^|src=)(sklubot-home-[A-Za-z0-9_-]+)/.exec(x); if (m) fs.writeFileSync(path.join(vols, m[1]), ""); }
    fs.writeFileSync(path.join(dir, n), JSON.stringify({ labels }));
    // The bot was deleted meanwhile: Docker 29.9 has made the container and its volume, then cannot start it, its folder being gone.
    const link = a.find((x) => x.endsWith(":/run/sklubot:ro"))?.split(":")[0];
    if (link && !fs.existsSync(link)) { process.stderr.write("docker: Error response from daemon: cannot access path " + link + ": no such file or directory\\n"); process.exit(127); }
    out("id");
  }
  case "rm": fs.rmSync(path.join(dir, a[a.length - 1]), { force: true }); out("");
  case "inspect": { const c = read(a[a.length - 1]); if (!c) { process.stderr.write("No such object\\n"); process.exit(1); } out(a[2].includes("Labels") ? JSON.stringify(c.labels) : "true"); }
  default: out("");
}
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

if (process.platform === "win32") test("account-delete-shared-computer: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const { api } = await import("../src/routes.js");
  const { bots, users } = await import("../src/store.js");
  const { createSession, hashPasswordAsync, SESSION_COOKIE } = await import("../src/auth.js");
  const { initComputer, screen } = await import("../src/computer.js");
  const { botSocketPath, closeAllBotLinks, initBotLinks } = await import("../src/botlink.js");
  const { leaseTiming, membersOf, resetLeases, sharedComputers } = await import("../src/sharedcomputers.js");
  const { Hono } = await import("hono");
  initBotLinks(() => new Hono(), membersOf);
  await initComputer();
  after(() => closeAllBotLinks());

  const container = (key: string) => existsSync(path.join(state, `sklubot-${key}`));
  const volume = (key: string) => existsSync(path.join(volumes, `sklubot-home-${key}`));
  const folder = (key: string) => existsSync(path.dirname(botSocketPath(key)));
  /** Whether something listens behind this computer's socket. */
  const answers = (key: string) => new Promise<boolean>((resolve) => { const s = net.createConnection(botSocketPath(key), () => { s.destroy(); resolve(true); }).on("error", () => resolve(false)); });
  // The fake Docker run cannot start until the link opens. Report early errors rather than leaving a polling timer behind.
  async function waitForStart(turn: Promise<string>): Promise<void> {
    let ended: string | undefined;
    void turn.then((result) => { ended = result; });
    const deadline = Date.now() + 30_000;
    while (!existsSync(making)) {
      if (ended !== undefined || Date.now() >= deadline) {
        rmSync(slow, { force: true });
        assert.fail("Computer did not reach Docker run: " + (ended ?? "timed out"));
      }
      await new Promise((r) => setTimeout(r, 20));
    }
  }

  const person = async (name: string) => {
    const u = users.create(`${name}@example.invalid`, name, await hashPasswordAsync(`${name}-password`));
    const bot = bots.create(u.id, { name: `Bot of ${name}` });
    bots.patch(bot.id, { computerMode: "shared" });
    return { u, bot, token: createSession(u.id).token, name };
  };
  const remove = (p: { token: string; name: string }) => api.request("/account", {
    method: "DELETE", headers: { cookie: `${SESSION_COOKIE}=${p.token}`, "content-type": "application/json" }, body: JSON.stringify({ password: `${p.name}-password` }),
  });

  test("deleting an account wipes all its shared computers, and nobody else's", async () => {
    await person("owner"); // the oldest account
    const alice = await person("alice"), bruno = await person("bruno");
    for (const p of [alice, bruno]) (await screen.holdTurn(p.bot.id, p.u.id))();
    const second = sharedComputers.add(alice.u.id); // made, never switched on
    const [hers] = sharedComputers.list(alice.u.id), [his] = sharedComputers.list(bruno.u.id);
    for (const c of [hers, his]) assert.deepEqual([container(c.id), volume(c.id), existsSync(botSocketPath(c.id))], [true, true, true], "the computer exists before");
    const r = await remove(alice);
    assert.equal(r.status, 200, await r.text());
    assert.equal(users.byId(alice.u.id), null);
    assert.equal(container(hers.id), false, "her shared computer's container is gone");
    assert.equal(volume(hers.id), false, "and its home volume (files, browser profile, sign-ins)");
    assert.equal(existsSync(botSocketPath(hers.id)), false, "and its socket");
    assert.deepEqual([sharedComputers.byId(hers.id), sharedComputers.byId(second.id)], [null, null]);
    assert.deepEqual([container(his.id), volume(his.id), existsSync(botSocketPath(his.id))], [true, true, true], "the other account's is untouched");
    assert.ok(sharedComputers.byId(his.id));
  });

  test("a shared computer still held by a turn when the account goes is wiped as well", async () => {
    resetLeases();
    const chloe = await person("chloe");
    const release = await screen.holdTurn(chloe.bot.id, chloe.u.id);
    const [hers] = sharedComputers.list(chloe.u.id);
    assert.equal(volume(hers.id), true);
    const r = await remove(chloe);
    assert.equal(r.status, 200, await r.text());
    assert.equal(users.byId(chloe.u.id), null);
    assert.deepEqual([container(hers.id), volume(hers.id)], [false, false]);
    release();
  });

  test("a computer still being made when the account goes is not left behind, shared or not", async () => {
    for (const computerMode of ["shared", "own"] as const) {
      resetLeases();
      const p = await person(`dora-${computerMode}`);
      bots.patch(p.bot.id, { computerMode });
      const key = computerMode === "shared" ? sharedComputers.ensure(p.u.id)[0].id : p.bot.id;
      rmSync(making, { force: true }); writeFileSync(slow, "");
      const turn = screen.holdTurn(p.bot.id, p.u.id).then((release) => { release(); return "on"; }, (err: Error) => err.message);
      await waitForStart(turn);
      const r = await remove(p);
      assert.equal(r.status, 200, await r.text());
      rmSync(slow);
      assert.match(await turn, /wiped while it was starting/, computerMode);
      assert.deepEqual([container(key), volume(key), folder(key)], [false, false, false], computerMode);
    }
  });

  test("a bot still waiting for a shared computer when the account goes does not get a new one", async () => {
    resetLeases();
    leaseTiming.stepMs = 10;
    const fanny = await person("fanny");
    const second = bots.create(fanny.u.id, { name: "Second" });
    bots.patch(second.id, { computerMode: "shared" });
    const release = await screen.holdTurn(fanny.bot.id, fanny.u.id);
    const before = readdirSync(state).filter((n) => n !== `sklubot-${sharedComputers.list(fanny.u.id)[0].id}`);
    const waiting = screen.holdTurn(second.id, fanny.u.id).then((done) => { done(); return "on"; }, (err: Error) => err.message);
    await new Promise((r) => setTimeout(r, 50));
    const r = await remove(fanny);
    assert.equal(r.status, 200, await r.text());
    release();
    const said = await waiting;
    assert.deepEqual(readdirSync(state), before, "no computer made for an account that is gone");
    assert.match(said, /no longer/);
    assert.equal(readdirSync(volumes).length, before.length);
  });

  test("a computer wiped while it was being made is made again on its next use", async () => {
    resetLeases();
    const p = await person("emma");
    bots.patch(p.bot.id, { computerMode: "own" });
    rmSync(making, { force: true }); writeFileSync(slow, "");
    const turn = screen.holdTurn(p.bot.id, p.u.id).then((release) => { release(); return "on"; }, (err: Error) => err.message);
    await waitForStart(turn);
    await screen.reset(p.bot.id);
    rmSync(slow);
    assert.match(await turn, /wiped while it was starting/);
    (await screen.holdTurn(p.bot.id, p.u.id))();
    assert.deepEqual([container(p.bot.id), volume(p.bot.id)], [true, true]);
  });

  const retire = (p: { token: string }, bot: string) => api.request(`/bots/${bot}`, { method: "DELETE", headers: { cookie: `${SESSION_COOKIE}=${p.token}` } });

  test("deleting a bot closes its computer's socket and removes its folder, never the shared computer's nor another bot's", async () => {
    resetLeases();
    const p = await person("gaelle"), other = bots.create(p.u.id, { name: "Reste" });
    for (const id of [p.bot.id, other.id]) bots.patch(id, { computerMode: "own" });
    for (const id of [p.bot.id, other.id]) (await screen.holdTurn(id, p.u.id))();
    bots.patch(p.bot.id, { computerMode: "shared" }); // it has used both: its own one, then the account's shared one
    (await screen.holdTurn(p.bot.id, p.u.id))();
    const [shared] = sharedComputers.list(p.u.id);
    for (const key of [p.bot.id, other.id, shared.id]) assert.equal(await answers(key), true, `${key}: its socket answers before`);
    assert.equal((await retire(p, p.bot.id)).status, 200);
    assert.deepEqual([container(p.bot.id), volume(p.bot.id), folder(p.bot.id)], [false, false, false], "the computer, its home and its socket's folder are gone");
    for (const key of [other.id, shared.id]) assert.deepEqual([await answers(key), container(key), volume(key)], [true, true, true], `${key} goes on`);
    assert.equal((await remove(p)).status, 200);
    assert.deepEqual(readdirSync(path.join(process.env.DATA_DIR!, "botlink")).filter((k) => [p.bot.id, other.id, shared.id].includes(k)), [], "nothing keeps their names once the account is gone");
  });

  test("a free plan's bot takes its disposable computer with it, socket and folder included", async () => {
    process.env.HOSTED_MODE = "1";
    process.env.FREE_COMPUTERS_MAX = "2";
    try {
      const p = await person("hugo"), q = await person("ines");
      const key = (x: { bot: { id: string } }) => `fc-${x.bot.id}`;
      for (const x of [p, q]) (await screen.holdTurn(x.bot.id, x.u.id))();
      for (const x of [p, q]) assert.deepEqual([container(key(x)), volume(key(x)), await answers(key(x))], [true, true, true]);
      assert.equal((await retire(p, p.bot.id)).status, 200);
      assert.deepEqual([container(key(p)), volume(key(p)), folder(key(p)), folder(p.bot.id)], [false, false, false, false]);
      assert.deepEqual([container(key(q)), volume(key(q)), await answers(key(q))], [true, true, true], "another account's goes on");
      const next = await person("jules"); // the slot is free at once
      (await screen.holdTurn(next.bot.id, next.u.id))();
      assert.deepEqual([container(key(next)), container(key(q))], [true, true]);
    } finally { delete process.env.HOSTED_MODE; delete process.env.FREE_COMPUTERS_MAX; }
  });
}
