import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";

/**
 * The bots' network was removed (a Docker clean-up) while the computers were asleep: Docker refuses to start a container
 * tied to a network that no longer exists, even once a network of the same name is back. The computer is then made again
 * on the new network, and what its bot had in its home folder is still there. Against a fake `docker` on the PATH that
 * answers like Docker 29.9 did: containers keep the id of their network, `run` leaves a container behind when it fails.
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-net-lost-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.BOTS_NETWORK = "essai_bots";
process.env.COMPUTER_DISK_MIN_MB = "1";
process.env.MAX_DESKTOPS = "4";
process.env.MAX_DESKTOPS_PER_ACCOUNT = "4";
const bin = path.join(root, "bin"), state = path.join(root, "state"), volumes = path.join(root, "volumes"), network = path.join(root, "network"), log = path.join(root, "docker.log"), broken = path.join(root, "broken");
for (const d of [bin, state, volumes]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), dir = ${JSON.stringify(state)}, vols = ${JSON.stringify(volumes)}, net = ${JSON.stringify(network)};
fs.appendFileSync(${JSON.stringify(log)}, a.slice(0, 5).join(" ") + "\\n");
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const box = (n) => { const t = read(path.join(dir, n)); return t && JSON.parse(t); };
const save = (n, c) => fs.writeFileSync(path.join(dir, n), JSON.stringify(c));
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
const fail = (s, code = 1) => { process.stderr.write(s + "\\n"); process.exit(code); };
const last = a[a.length - 1];
switch (a[0]) {
  case "version": out("29.9.3");
  case "image": out("sha256:0123456789abcdef0123");
  case "network": {
    if (a[1] === "inspect") read(net) ? out('{"com.docker.network.bridge.enable_icc":"false"}') : fail("Error response from daemon: network " + a[2] + " not found");
    if (read(net)) fail("Error response from daemon: network with name " + last + " already exists");
    fs.writeFileSync(net, "net-" + Math.random().toString(16).slice(2)); out(read(net));
  }
  case "info": out(a.join(" ").includes("LoggingDriver") ? "json-file" : "overlay2\\t[]");
  case "ps": out(fs.readdirSync(dir).map((n) => n + "\\t" + (box(n).running ? "running" : "exited") + "\\t\\t").join("\\n"));
  case "volume": if (a[1] === "rm") { fs.rmSync(path.join(vols, last), { recursive: true, force: true }); out(""); } fs.existsSync(path.join(vols, last)) ? out(last) : fail("no such volume");
  case "run": {
    fs.appendFileSync(${JSON.stringify(log)} + ".run", a.join(" ") + "\\n");
    const n = a[a.indexOf("--name") + 1], labels = {};
    if (box(n)) fail('Conflict. The container name "/' + n + '" is already in use', 125);
    a.forEach((x, i) => { if (x === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); } });
    fs.mkdirSync(path.join(vols, a[a.indexOf("-v") + 1].split(":")[0]), { recursive: true });
    save(n, { labels, net: read(net), running: !!read(net) });
    read(net) ? out("id") : fail("docker: Error response from daemon: failed to set up container networking: network " + a[a.indexOf("--network") + 1] + " not found", 125);
  }
  case "start": {
    const c = box(last);
    if (read(${JSON.stringify(broken)})) fail("Error response from daemon: cannot start: the disk is broken");
    if (!c.net || c.net !== read(net)) fail("Error response from daemon: failed to set up container networking: network " + c.net + " not found\\nfailed to start containers: " + last);
    save(last, { ...c, running: true }); out(last);
  }
  case "stop": save(last, { ...box(last), running: false }); out(last);
  case "rm": if (box(last)?.running && !a.includes("-f")) fail("container is running"); fs.rmSync(path.join(dir, last), { force: true }); out(last);
  case "inspect": { const c = box(last); c ? out(a[2].includes("Labels") ? JSON.stringify(c.labels) : String(c.running)) : fail("No such object"); }
  default: out("");
}
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

if (process.platform === "win32") test("bots-network-lost: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const { bots, users } = await import("../src/store.js");
  const { initComputer, screen } = await import("../src/computer.js");
  const user = users.create("reseau@example.invalid", "Réseau", "x", "fr");
  const [a, b] = ["Un", "Deux"].map((name) => bots.create(user.id, { name }));
  await initComputer();

  const work = (id: string) => path.join(volumes, `sklubot-home-${id}`, "travail.txt");
  const running = (id: string) => JSON.parse(readFileSync(path.join(state, `sklubot-${id}`), "utf8")).running as boolean;
  const commands = () => readFileSync(log, "utf8").trim().split("\n");
  const asleepWithWork = async () => {
    for (const bot of [a, b]) { await screen.wake(bot.id, user.id); writeFileSync(work(bot.id), `le travail de ${bot.name}`); await screen.sleep(bot.id); }
    rmSync(log, { force: true });
  };
  beforeEach(async () => { for (const bot of [a, b]) await screen.reset(bot.id); rmSync(broken, { force: true }); if (!existsSync(network)) writeFileSync(network, "net-0"); });

  for (const [when, back] of [["the server still running", false], ["after a restart of the server, a network of the same name being back", true]] as const)
    test(`the network was removed while the computers slept: both wake, their files kept (${when})`, async () => {
      await asleepWithWork();
      rmSync(network);
      if (back) await initComputer(new Map([a, b].map((x) => [x.id, user.id])));
      await Promise.all([screen.wake(a.id, user.id), screen.wake(b.id, user.id)]);
      for (const bot of [a, b]) {
        assert.equal(running(bot.id), true);
        assert.equal(readFileSync(work(bot.id), "utf8"), `le travail de ${bot.name}`, "the home folder is the same");
      }
      assert.ok(existsSync(network), "the bots' network is there again");
      assert.deepEqual(commands().filter((c) => /^volume rm|^rm .*-v/.test(c)), [], "no volume was ever asked to go");
      assert.equal(commands().filter((c) => c.startsWith("run ")).length, 2, "each made again once");
    });

  test("the network is gone and the computer has no container any more: made on a new network", async () => {
    await asleepWithWork();
    rmSync(network);
    rmSync(path.join(state, `sklubot-${a.id}`)); // as the disk watchdog leaves it: the home volume alone
    rmSync(`${log}.run`, { force: true });
    await screen.wake(a.id, user.id);
    const runs = readFileSync(`${log}.run`, "utf8").trim().split("\n");
    assert.equal(runs.length, 2, "the first try finds no network, the second makes it");
    for (const r of runs) assert.match(r, /--log-opt max-size=10m/, "its log stays bounded, on the new network too");
    assert.equal(running(a.id), true);
    assert.equal(readFileSync(work(a.id), "utf8"), "le travail de Un");
  });

  test("any other failure to start is told as before: the container and its files are left as they are", async () => {
    await asleepWithWork();
    writeFileSync(broken, "1");
    await assert.rejects(screen.wake(a.id, user.id), /could not wake the computer: .*the disk is broken/);
    assert.ok(readdirSync(state).includes(`sklubot-${a.id}`));
    assert.deepEqual(commands().filter((c) => /^(rm|run|volume rm) /.test(c)), []);
    assert.equal(readFileSync(work(a.id), "utf8"), "le travail de Un");
  });
}
