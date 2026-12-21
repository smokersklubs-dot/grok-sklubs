import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Deleting an account wipes its shared computers too (container and home volume), not only each bot's own computer.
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
  case "volume": if (a[1] === "rm") { fs.rmSync(path.join(vols, a[a.length - 1]), { force: true }); out(""); } process.exit(1);
  case "run": {
    const n = a[a.indexOf("--name") + 1], labels = {};
    a.forEach((x, i) => { if (x === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); } });
    for (const x of a) { const m = /(?:^|src=)(sklubot-home-[A-Za-z0-9_-]+)/.exec(x); if (m) fs.writeFileSync(path.join(vols, m[1]), ""); }
    fs.writeFileSync(path.join(dir, n), JSON.stringify({ labels })); out("id");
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
  const { membersOf, resetLeases, sharedComputers } = await import("../src/sharedcomputers.js");
  const { Hono } = await import("hono");
  initBotLinks(() => new Hono(), membersOf);
  await initComputer();
  after(() => closeAllBotLinks());

  const container = (key: string) => existsSync(path.join(state, `sklubot-${key}`));
  const volume = (key: string) => existsSync(path.join(volumes, `sklubot-home-${key}`));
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
}
