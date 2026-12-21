import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * L189: the Docteur tells the operator whether the host's firewall for the bots' computers (deploy/bots-firewall.sh) is in
 * place, seen from an awake computer (botswall.ts). Nothing seen is « not checked », never « OK ». Against a fake `docker`
 * on the PATH; the small shell probe itself is run for real, against this machine's own loopback.
 */
const root = mkdtempSync(path.join(tmpdir(), "sklubot-wall-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "linux";
process.env.BOT_LINK = "socket";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.invalid";
process.env.COMPUTER_DISK_MIN_MB = "1";
delete process.env.OPEN_SIGNUP;
delete process.env.HOSTED_MODE;
const bin = path.join(root, "bin"), log = path.join(root, "docker.log"), says = path.join(root, "wall");
mkdirSync(bin, { recursive: true }); writeFileSync(log, ""); writeFileSync(says, "open");
writeFileSync(path.join(bin, "docker"), `#!/usr/bin/env node
const fs = require("fs"), a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.join(" ").replace(/\\n/g, " ") + "\\n");
const out = (s) => { process.stdout.write(s + "\\n"); process.exit(0); };
switch (a[0]) {
  case "version": out("27.0.0");
  case "image": out("sha256:0123456789abcdef0123");
  case "network": out('{"com.docker.network.bridge.enable_icc":"false"}');
  case "info": out("overlay2\\t[]");
  case "exec": out(a.includes("sklubot-wall") ? fs.readFileSync(${JSON.stringify(says)}, "utf8") : "");
  case "volume": process.exit(1);
  case "inspect": process.stderr.write("No such object\\n"); process.exit(1);
  default: out("");
}
`);
chmodSync(path.join(bin, "docker"), 0o755);

const { doctorFindings } = await import("../src/doctor.js");
type Facts = Parameters<typeof doctorFindings>[0];
const wallLine = (install: Partial<NonNullable<Facts["install"]>>) => {
  const file = { exists: false, isSymlink: false, mode: 0 };
  return doctorFindings({
    now: 0, account: { twoFactor: true, models: null, vaultProblems: 0, bots: 0, pausedAll: false, botsNoModel: 0, botsModelDown: 0 },
    install: { nodeVersion: "v22.13.0", sessionSecretLength: 64, publicUrl: "https://bots.example.invalid", trustProxy: true, openSignup: false, hosted: false, allowedEmails: 0, setupCode: true, users: 1, dataKey: "DATA_KEY", hostShell: false, freeBytes: null, dataDir: file, database: file, envFile: file, backup: { configured: true, enabled: true, lastOkAt: 0, failures: 0 }, botsWall: "open", ...install },
  }).find((f) => f.checkId === "net.bots_wall");
};

test("the Docteur's line: a warning without the wall, critical once strangers can sign up, never OK without a check", () => {
  assert.equal(wallLine({ botsWall: "open" })?.severity, "warn");
  assert.equal(wallLine({ botsWall: "open" })?.remediation, "sudo bash deploy/bots-firewall.sh persist");
  assert.equal(wallLine({ botsWall: "open", openSignup: true })?.severity, "critical");
  assert.equal(wallLine({ botsWall: "open", hosted: true })?.severity, "critical");
  assert.equal(wallLine({ botsWall: "open", publicUrl: "http://localhost:3000" })?.severity, "info", "a personal install on one's own machine");
  assert.equal(wallLine({ botsWall: "closed", openSignup: true })?.severity, "ok");
  assert.equal(wallLine({ botsWall: "unchecked" })?.severity, "info");
  assert.equal(wallLine({ botsWall: "unchecked" })?.title, "doctor.botsWallUnchecked");
  assert.equal(wallLine({ botsWall: "unused" }), undefined, "no Linux computers: no line");
});

const posix = process.platform === "win32" ? "Windows host: the fake docker script and the probe are POSIX scripts" : false;

test("the probe: an answer (even a refusal) means open, silence but for the DNS means closed, no way to tell means unchecked", { skip: posix }, async () => {
  const { WALL_PROBE } = await import("../src/botswall.js");
  const listener = createServer((s) => s.destroy());
  await new Promise<void>((r) => listener.listen(0, "127.0.0.1", () => r()));
  after(() => listener.close());
  const openPort = (listener.address() as { port: number }).port;
  const spare = createServer(); await new Promise<void>((r) => spare.listen(0, "127.0.0.1", () => r()));
  const refusedPort = (spare.address() as { port: number }).port; await new Promise<void>((r) => spare.close(() => r()));
  // /proc/net/route as the kernel writes it (addresses in host byte order): the default gateway is 127.0.0.1 here.
  const routes = path.join(root, "route"), none = path.join(root, "no-route");
  const head = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  writeFileSync(routes, `${head}eth0\t000012AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\neth0\t00000000\t0100007F\t0003\t0\t0\t0\t00000000\t0\t0\t0\n`);
  writeFileSync(none, `${head}eth0\t000012AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n`);
  const stub = (name: string, text: string) => { const d = path.join(root, name); mkdirSync(d, { recursive: true }); writeFileSync(path.join(d, "timeout"), text, { mode: 0o755 }); return `${d}:${process.env.PATH}`; };
  const probe = (args: string[], PATH = process.env.PATH!) => { const r = spawnSync("bash", ["-c", WALL_PROBE, "sklubot-wall", ...args.map(String)], { encoding: "utf8", env: { PATH }, timeout: 20_000 }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  // The second argument is the port the firewall leaves open (the DNS), then come the addresses it closes.
  assert.equal(probe([routes, "53", `gateway:${openPort}`]), "open");
  assert.equal(probe([routes, "53", `gateway:${refusedPort}`]), "open", "a refusal is an answer: the packets got through");
  const only53 = stub("only53", "#!/bin/sh\nfor port; do :; done\n[ \"$port\" = 53 ] && { echo 'Connection refused' >&2; exit 1; }\nexit 124\n");
  assert.equal(probe([routes, "53", "gateway:22", "192.0.2.1:80"], only53), "closed", "our firewall: the DNS port alone answers");
  assert.equal(probe([routes, "53", "gateway:22", "192.0.2.1:80"], stub("silent", "#!/bin/sh\nexit 124\n")), "unknown", "silence everywhere is another firewall's: ours may be missing, other ports may answer");
  assert.equal(probe([routes, "53", "gateway:22"], stub("broken", "#!/bin/sh\necho 'timeout: cannot run' >&2\nexit 126\n")), "unknown", "a tool that does not work proves nothing");
  assert.equal(probe([none, "53", "gateway:22"]), "unknown");
});

test("GET /doctor asks an awake computer, for the server's owner only; none awake: not checked", { skip: posix }, async () => {
  process.env.PATH = `${bin}:${process.env.PATH}`;
  const { api } = await import("../src/routes.js");
  const { bots, users } = await import("../src/store.js");
  const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
  const { initComputer, screen } = await import("../src/computer.js");
  await initComputer();
  const owner = users.create("owner@example.invalid", "Owner", "x$not-a-password", "fr"), other = users.create("other@example.invalid", "Other", "x$not-a-password", "fr");
  const bot = bots.create(owner.id, { name: "Bot" });
  const doctor = async (userId: string) => (await (await api.request("/doctor", { headers: { cookie: `${SESSION_COOKIE}=${createSession(userId).token}` } })).json() as { findings: { checkId: string; severity: string; title: string }[] }).findings.find((f) => f.checkId === "net.bots_wall");
  const asked = () => readFileSync(log, "utf8").split("\n").filter((l) => l.startsWith("exec") && l.includes("sklubot-wall"));

  assert.equal((await doctor(owner.id))?.title, "doctor.botsWallUnchecked", "no computer awake");
  assert.deepEqual(asked(), [], "none is switched on for this");
  (await screen.holdTurn(bot.id, owner.id))();
  assert.equal((await doctor(owner.id))?.severity, "warn");
  assert.equal(asked().length, 1);
  assert.match(asked()[0], new RegExp(`^exec sklubot-${bot.id} `));
  assert.equal(await doctor(other.id), undefined);
  assert.equal(asked().length, 1, "another account's visit asks nothing");
  // The firewall is put in place: the next look says so, and the guide's « Vérifier » too.
  writeFileSync(says, "closed");
  const { runCheck } = await import("../src/guidechecks.js");
  assert.equal((await runCheck(owner, "doctor:net.bots_wall")).ok, true);
  assert.equal((await doctor(owner.id))?.severity, "ok");
  // An answer that says nothing is not a success.
  for (const nothing of ["unknown", "", "x"]) { writeFileSync(says, nothing); assert.equal((await doctor(owner.id))?.title, "doctor.botsWallUnchecked"); }
  const { doctorSteps } = await import("../src/stepguide.js");
  assert.deepEqual(doctorSteps("net.bots_wall", "sudo bash deploy/bots-firewall.sh persist").map((s) => s.check), ["self", "self", "doctor:net.bots_wall"]);
});
