import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, test } from "node:test";

/**
 * Two installations of Sklubot on one Docker (a pre-production next to the production): each only looks after the
 * computers it knows. A computer carries its installation's name (label sklubot.install, the data volume); the ones made
 * before that label stay with the installation whose database knows them. Against a fake `docker` on the PATH that keeps
 * containers and volumes as files and answers `ps` the way the CLI does ({{.Mounts}}: the names of the volumes).
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-two-installs-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.DATA_VOLUME = "essai_data";
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.HOSTED_MODE = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.COMPUTER_DISK_MIN_MB = "1";
const bin = path.join(root, "bin"), state = path.join(root, "state"), volumes = path.join(root, "volumes"), log = path.join(root, "docker.log");
for (const d of [bin, state, volumes]) mkdirSync(d, { recursive: true });
writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), dir = ${JSON.stringify(state)}, vols = ${JSON.stringify(volumes)};
fs.appendFileSync(${JSON.stringify(log)}, a.slice(0, 12).join(" ") + "\\n");
const read = (n) => { try { return JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")); } catch { return null; } };
const save = (n, c) => fs.writeFileSync(path.join(dir, n), JSON.stringify(c));
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
const last = a[a.length - 1];
switch (a[0]) {
  case "version": out("29.0.0");
  case "image": out("sha256:0123456789abcdef0123");
  case "network": out('{"com.docker.network.bridge.enable_icc":"false"}');
  case "info": out("overlay2\\t[]");
  case "ps": {
    const format = a[a.indexOf("--format") + 1], all = a.includes("-a");
    out(fs.readdirSync(dir).map((n) => [n, read(n)]).filter(([, c]) => all || c.running).map(([n, c]) => format
      .replace("{{.Names}}", n).replace("{{.State}}", c.running ? "running" : "exited").replace("{{.Mounts}}", c.mounts.join(","))
      .replace(/\\{\\{\\.Label "([^"]+)"\\}\\}/g, (_, k) => c.labels[k] ?? "")).join("\\n"));
  }
  case "volume": if (a[1] === "rm") { fs.rmSync(path.join(vols, last), { force: true }); out(""); } if (fs.existsSync(path.join(vols, last))) out(last); process.exit(1);
  case "run": {
    const n = a[a.indexOf("--name") + 1], labels = {}, mounts = [];
    a.forEach((x, i) => { if (x === "--label") { const [k, ...v] = a[i + 1].split("="); labels[k] = v.join("="); } });
    for (const x of a) { const m = /^(sklubot-home-[A-Za-z0-9_-]+):|(?:^|,)src=([^,]+)/.exec(x); if (m) mounts.push(m[1] ?? m[2]); }
    fs.writeFileSync(path.join(vols, mounts[0]), "");
    save(n, { labels, mounts, running: true }); out("id");
  }
  case "start": { const c = read(last); save(last, { ...c, running: true }); out(last); }
  case "stop": { const c = read(last); if (c) save(last, { ...c, running: false }); out(last); }
  case "rm": fs.rmSync(path.join(dir, last), { force: true }); out("");
  case "inspect": {
    const c = read(last); if (!c) { process.stderr.write("No such object\\n"); process.exit(1); }
    const f = a[2]; out(f.includes("Labels") ? JSON.stringify(c.labels) : f.includes("StartedAt") ? "2026-01-01T00:00:00Z" : String(c.running));
  }
  default: out("");
}
`);
chmodSync(path.join(bin, "docker"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH}`;

if (process.platform === "win32") test("two-installs-docker: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const { bots, users } = await import("../src/store.js");
  const hosted = await import("../src/hosted.js");
  const { initComputer, screen } = await import("../src/computer.js");
  const { computerRunArgs } = await import("../src/linux.js");
  const fc = await import("../src/freecomputers.js");
  const { stopOrphanComputers } = await import("../src/computerhours.js");

  users.create("owner@example.invalid", "Owner", "x", "fr"); // the oldest account: the operator
  const customer = users.create("libre@example.invalid", "Libre", "x", "fr");
  hosted.subscriptions.start(customer.id, "free");
  const paying = users.create("paye@example.invalid", "Payant", "x", "fr");
  hosted.subscriptions.start(paying.id, "included");
  const bot = bots.create(customer.id, { name: "Libre", primary: true });
  const [copied, copied2] = [bots.create(customer.id, { name: "Copie" }), bots.create(paying.id, { name: "Copie 2" })];
  const mine = bots.create(paying.id, { name: "Payant", primary: true });
  await initComputer(new Map([[bot.id, customer.id], [mine.id, paying.id]]));

  const container = (key: string) => existsSync(path.join(state, `sklubot-${key}`));
  const running = (key: string) => JSON.parse(readFileSync(path.join(state, `sklubot-${key}`), "utf8")).running as boolean;
  const volume = (key: string) => existsSync(path.join(volumes, `sklubot-home-${key}`));
  const put = (key: string, data: string, labels: Record<string, string> = {}, on = true) => {
    writeFileSync(path.join(state, `sklubot-${key}`), JSON.stringify({ labels: { sklubot: "desktop", ...labels }, mounts: [`sklubot-home-${key}`, data], running: on }));
    writeFileSync(path.join(volumes, `sklubot-home-${key}`), "");
  };
  const commands = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
  beforeEach(() => { for (const d of [state, volumes]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d); } rmSync(log, { force: true }); fc._resetFree(); });

  test("at start-up, the leftover free computers of this installation go; another installation's stay, with their files", async () => {
    put(`fc-${bot.id}`, "essai_data"); // made before the label: this database knows its bot
    put("fc-bot_gone", "essai_data", { "sklubot.install": "essai_data" }); // its bot is deleted, its label says it is ours
    put("fc-bot_ailleurs1", "autre_data"); // another installation, made before the label
    put("fc-bot_ailleurs2", "autre_data", { "sklubot.install": "autre_data" });
    // A copy of the database knows the other installation's bots: their computers are still not its own.
    put(`fc-${copied.id}`, "autre_data", { "sklubot.install": "autre_data" });
    put(`fc-${copied2.id}`, "autre_data"); // the same, made before the label: it mounts the other installation's data
    await fc.startFreeComputers();
    assert.deepEqual([container(`fc-${bot.id}`), volume(`fc-${bot.id}`)], [false, false], "known in the database: wiped as before");
    assert.deepEqual([container("fc-bot_gone"), volume("fc-bot_gone")], [false, false], "labelled as this installation's: wiped");
    for (const key of ["fc-bot_ailleurs1", "fc-bot_ailleurs2", `fc-${copied.id}`, `fc-${copied2.id}`]) assert.deepEqual([container(key), volume(key)], [true, true], `${key} is another installation's`);
    // Not even asked for: the other installation's names never appear in a command that acts.
    assert.deepEqual(commands().filter((c) => /ailleurs/.test(c)), []);
  });

  test("computers left on without a bot: only this installation's are stopped", async () => {
    put("bot_orphelin", "essai_data");
    put("bot_orphelin2", "essai_data", { "sklubot.install": "essai_data" });
    put("bot_production", "autre_data");
    put("bot_production2", "autre_data", { "sklubot.install": "autre_data" });
    assert.deepEqual((await stopOrphanComputers()).sort(), ["sklubot-bot_orphelin", "sklubot-bot_orphelin2"]);
    assert.deepEqual([running("bot_production"), running("bot_production2")], [true, true], "the other installation's go on working");
  });

  test("a computer made now carries its installation's name; one made before is woken as it is, not made again", async () => {
    await screen.wake(mine.id, paying.id);
    const made = JSON.parse(readFileSync(path.join(state, `sklubot-${mine.id}`), "utf8"));
    assert.equal(made.labels["sklubot.install"], "essai_data");
    assert.ok(computerRunArgs(`fc-${bot.id}`, { libraries: [], team: null, quota: [] }).includes("sklubot.install=essai_data"));
    // The same computer as an earlier version made it: every label but the new one.
    await screen.sleep(mine.id);
    delete made.labels["sklubot.install"];
    writeFileSync(path.join(state, `sklubot-${mine.id}`), JSON.stringify({ ...made, running: false }));
    rmSync(log, { force: true });
    await screen.wake(mine.id, paying.id);
    assert.equal(running(mine.id), true);
    assert.deepEqual(commands().filter((c) => /^(run|rm|volume rm) /.test(c)), [], "started, neither made again nor wiped");
    await screen.reset(mine.id);
    assert.deepEqual([container(mine.id), volume(mine.id)], [false, false], "and still wiped when its owner asks");
  });
}
