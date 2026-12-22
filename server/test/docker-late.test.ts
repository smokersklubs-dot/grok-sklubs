import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * Docker (or its proxy) does not answer when the server starts: only the bots' computers are missing. The site opens,
 * the health check says what is wrong, and the computers are set up as soon as Docker answers. The real server first,
 * then its start-up step against a fake `docker` on the PATH that is down until a file goes.
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-docker-late-"));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let child: ChildProcess | null = null;
after(() => { child?.kill("SIGKILL"); rmSync(root, { recursive: true, force: true }); });

test("COMPUTER=linux and no Docker at start-up: the site opens all the same, and its health says why", async () => {
  const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });
  const port = await freePort(), nobody = await freePort();
  let said = "";
  child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: path.resolve(import.meta.dirname, ".."), stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: root, DATA_DIR: path.join(root, "server"), PORT: String(port), SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "linux", DATA_VOLUME: "essai_data", DOCKER_HOST: `tcp://127.0.0.1:${nobody}`, PUBLIC_URL: `http://127.0.0.1:${port}` },
  });
  for (const s of [child.stdout!, child.stderr!]) s.setEncoding("utf8").on("data", (d: string) => { said += d; });
  let health: { ok: boolean; status: string; code: string } | null = null;
  for (let i = 0; !health; i++) {
    health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => (r.ok ? r.json() : null), () => null) as typeof health;
    assert.ok(health || (i < 240 && child.exitCode === null), `the server starts:\n${said.slice(-1500)}`);
    if (!health) await pause(250);
  }
  assert.deepEqual([health.ok, health.status, health.code], [true, "degraded", "docker_unreachable"]);
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/me`)).status, 200, "the rest of the site answers");
  for (let i = 0; i < 40 && !/none can start for now/.test(said); i++) await pause(100);
  assert.match(said, /Computers: .*none can start for now: Docker is not installed or not running/);
});

if (process.platform === "win32") test("docker-late: fake docker (needs a POSIX host)", { skip: "Windows host: the fake docker script cannot be run by name" }, () => {});
else {
  const bin = path.join(root, "bin"), state = path.join(root, "state"), volumes = path.join(root, "volumes"), down = path.join(root, "down"), network = path.join(root, "network"), noImage = path.join(root, "no-image");
  for (const d of [bin, state, volumes]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path");
const a = process.argv.slice(2), dir = ${JSON.stringify(state)}, vols = ${JSON.stringify(volumes)}, last = a[a.length - 1];
if (fs.existsSync(${JSON.stringify(down)})) { process.stderr.write("Cannot connect to the Docker daemon at tcp://docker-proxy:2375. Is the docker daemon running?\\n"); process.exit(1); }
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
switch (a[0]) {
  case "version": out("29.9.3");
  case "image": if (fs.existsSync(${JSON.stringify(noImage)})) { process.stderr.write("No such image\\n"); process.exit(1); } out("sha256:0123456789abcdef0123");
  case "network": if (a[1] === "inspect") { if (fs.existsSync(${JSON.stringify(network)})) out('{"com.docker.network.bridge.enable_icc":"false"}'); process.exit(1); } fs.writeFileSync(${JSON.stringify(network)}, ""); out("id");
  case "ps": out(fs.readdirSync(dir).map((n) => n + "\\t" + (a[a.length - 1].includes(".State") ? "running\\t" : "") + "essai_data\\t").join("\\n"));
  case "volume": if (a[1] === "rm") fs.rmSync(path.join(vols, last), { force: true }); out("");
  case "rm": fs.rmSync(path.join(dir, last), { force: true }); out("");
  case "inspect": if (!fs.existsSync(path.join(dir, last))) process.exit(1); out(a[2].includes("Labels") ? "{}" : "true");
  default: out("");
}
`);
  chmodSync(path.join(bin, "docker"), 0o755);

  test("the computers are set up as soon as Docker answers: network made, computers found again, old disposable ones wiped", async () => {
    process.env.DATA_DIR = path.join(root, "data");
    Object.assign(process.env, { PATH: `${bin}:${process.env.PATH}`, DATA_VOLUME: "essai_data", SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "linux", HOSTED_MODE: "1", EMAIL_VERIFICATION: "0" });
    const { bots, users } = await import("../src/store.js");
    const { computerKind, initComputer, screen } = await import("../src/computer.js");
    const { linuxMachines } = await import("../src/linux.js");
    const { checkDocker } = await import("../src/monitor.js");
    const fc = await import("../src/freecomputers.js");
    const user = users.create("tard@example.invalid", "Tard", "x", "fr"), bot = bots.create(user.id, { name: "Tardif" });
    const old = "sklubot-fc-bot_jetable";
    for (const n of [`sklubot-${bot.id}`, old]) { writeFileSync(path.join(state, n), ""); writeFileSync(path.join(volumes, n.replace("sklubot-", "sklubot-home-")), ""); }
    writeFileSync(down, "");

    await assert.rejects(initComputer(new Map([[bot.id, user.id]])), /COMPUTER=linux was requested but Docker is not installed or not running/, "a command line (desk-cli) still stops there");
    const note = await initComputer(new Map([[bot.id, user.id]]), { retryMs: 40 });
    await fc.startFreeComputers(40);
    assert.match(note, /none can start for now: Docker is not installed or not running/);
    assert.equal(computerKind(), "linux", "the same state as when Docker stops while the server runs (the health check says so)");
    await assert.rejects(screen.wake(bot.id, user.id), /Cannot connect to the Docker daemon/, "a bot is told plainly");
    await pause(200);
    assert.deepEqual([linuxMachines(user.id).length, readdirSync(state).length], [0, 2], "nothing found, nothing wiped while Docker is away");

    // Docker is back but the computers still cannot be set up (their image is not there): the health check says that too.
    const ping = createHttp((_req, res) => res.end("OK"));
    await new Promise<void>((resolve) => ping.listen(0, "127.0.0.1", () => resolve()));
    after(() => ping.close());
    process.env.DOCKER_HOST = `tcp://127.0.0.1:${(ping.address() as AddressInfo).port}`;
    writeFileSync(noImage, "");
    rmSync(down);
    for (let i = 0; i < 40 && !/image/.test(String((await checkDocker()).detail?.error)); i++) await pause(50);
    const sick = await checkDocker();
    assert.deepEqual([sick.state, sick.code], ["degraded", "docker_unhealthy"]);
    assert.match(String(sick.detail?.error), /the desktop image .* has not been built yet/);

    rmSync(noImage);
    for (let i = 0; i < 100 && !(linuxMachines(user.id).length && !existsSync(path.join(state, old))); i++) await pause(50);
    assert.deepEqual(linuxMachines(user.id).map((m) => [m.key, m.power]), [[bot.id, "running"]], "the bot's computer is known again");
    assert.ok(existsSync(network), "the bots' network is made");
    for (let i = 0; i < 40 && (await checkDocker()).state !== "ok"; i++) await pause(50);
    assert.equal((await checkDocker()).state, "ok");
    assert.deepEqual([existsSync(path.join(state, old)), existsSync(path.join(volumes, "sklubot-home-fc-bot_jetable"))], [false, false], "the disposable computer left by the previous run is wiped");
    assert.ok(existsSync(path.join(state, `sklubot-${bot.id}`)) && existsSync(path.join(volumes, `sklubot-home-${bot.id}`)), "a personal one stays");
  });
}
