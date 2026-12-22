import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// The freeze guard (freezeguard.ts) on the real server (src/index.ts, its own process and data folder): a server that no
// longer answers stops, so that Docker starts it again; a server that starts, works hard, waits in safe mode or stops
// cleanly is left alone. A small file loaded before the server makes it freeze or work hard on request.
const LIMIT = 5;
const root = mkdtempSync(path.join(tmpdir(), "sklubot-freeze-"));
const children: ChildProcess[] = [];
after(() => { for (const c of children) c.kill("SIGKILL"); rmSync(root, { recursive: true, force: true }); });

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise<number>((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as { port: number }; s.close(() => resolve(port)); }); });
const script = path.join(root, "script.mjs");
writeFileSync(script, `
import { isMainThread } from "node:worker_threads";
import { existsSync, rmSync } from "node:fs";
import net from "node:net";
if (isMainThread) {
  const block = (ms) => { const end = Date.now() + ms; while (Date.now() < end); };
  const listen = net.Server.prototype.listen; let first = true;
  net.Server.prototype.listen = function (...a) { if (first) { first = false; block(Number(process.env.SLOW_START_MS ?? 0)); } return listen.apply(this, a); };
  const turn = () => new Promise((r) => setTimeout(r, 20));
  setInterval(async () => {
    if (existsSync(process.env.DATA_DIR + "/freeze")) for (;;);
    if (existsSync(process.env.DATA_DIR + "/busy")) { rmSync(process.env.DATA_DIR + "/busy"); for (let i = 0; i < 6; i++) { block(1500); await turn(); } }
  }, 100).unref();
}`);

async function launch(name: string, extra: Record<string, string> = {}) {
  const dir = path.join(root, name), port = await freePort();
  const child = spawn(process.execPath, ["--import", "tsx", "--import", script, "src/index.ts"], {
    cwd: path.resolve(import.meta.dirname, ".."), stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: root, DATA_DIR: dir, PORT: String(port), SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser", PUBLIC_URL: `http://127.0.0.1:${port}`, FREEZE_RESTART_SEC: String(LIMIT), ...extra },
  });
  children.push(child);
  const s = { child, dir, log: "", ended: false, status: () => fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(20_000) }).then((r) => r.status, () => 0) };
  child.stdout!.on("data", (d) => { s.log += d; }); child.stderr!.on("data", (d) => { s.log += d; });
  child.once("exit", () => { s.ended = true; });
  for (let i = 0; !(await s.status()); i++) { assert.ok(i < 240 && !s.ended, `the server starts: ${s.log.slice(-2000)}`); await pause(250); }
  return s;
}
const ended = async (s: { ended: boolean }, sec: number) => { for (let i = 0; i < sec * 10 && !s.ended; i++) await pause(100); return s.ended; };

test("slow to start, then hard at work for longer than the limit: never stopped; frozen: stopped, and the log says why", async () => {
  const s = await launch("live", { SLOW_START_MS: String(LIMIT * 1500 + 1000) });
  writeFileSync(path.join(s.dir, "busy"), "");
  for (let i = 0; i < LIMIT * 2 + 3 && !s.ended; i++) { await pause(1000); assert.equal(await s.status(), 200, "it answers, late"); }
  assert.equal(s.ended, false, s.log.slice(-2000));
  writeFileSync(path.join(s.dir, "freeze"), "");
  assert.ok(await ended(s, LIMIT * 5), "a frozen server stops by itself");
  assert.equal(s.child.signalCode, "SIGKILL");
  assert.match(s.log, /\[freeze guard\]/);
});

test("waiting in safe mode for longer than the limit: never stopped", async () => {
  const s = await launch("safe", { DISK_BOOT_MIN_MB: "999999999" });
  assert.equal(await s.status(), 503);
  assert.equal(await ended(s, LIMIT * 2.5), false);
  assert.equal(await s.status(), 503);
  s.child.kill("SIGKILL");
});

test("a clean stop is still a clean stop", async () => {
  const s = await launch("stop");
  s.child.kill("SIGTERM");
  assert.ok(await ended(s, 30), "it stops");
  assert.deepEqual([s.child.exitCode, s.child.signalCode], [0, null], s.log.slice(-2000));
  assert.doesNotMatch(s.log, /\[freeze guard\]/);
});

test("the work a restart cut off is picked up once the guard watches, and a server without a guard says so", async () => {
  const start = readFileSync(path.resolve(import.meta.dirname, "..", "src", "index.ts"), "utf8");
  const at = (call: string) => { const i = start.indexOf(call); assert.ok(i > 0 && start.indexOf(call, i + 1) < 0, `${call} once`); return i; };
  assert.ok(at("serve({ fetch") < at("startFreezeGuard();"));
  // Each part on its own (startapart.ts), all of them after the guard, and nowhere else.
  const list = /for \(const start of \[([^\]]+)\]\)\s+startApart\(start\);/.exec(start);
  assert.ok(list && at("startFreezeGuard();") < list.index);
  for (const work of ["recoverInterruptedTurns", "recoverUnconfirmedAsks", "startResearchWorker"]) {
    assert.ok(list[1].split(/,\s*/).includes(work), work);
    assert.ok(!start.includes(`${work}(`), `${work}: started once`);
  }
  const s = await launch("none", { FREEZE_RESTART_SEC: "" });
  for (let i = 0; i < 40 && !/\[freeze guard\]/.test(s.log); i++) await pause(100);
  assert.match(s.log, /\[freeze guard\] off: FREEZE_RESTART_SEC is not set/);
  s.child.kill("SIGKILL");
});

test("a delay too short to be one (« 1 » for « on ») is the usual delay: a server that only works a second at a time is not stopped", async () => {
  const code = `import { startFreezeGuard } from "./src/freezeguard.ts"; startFreezeGuard();
    let n = 0; const work = () => { const end = Date.now() + 1500; while (Date.now() < end); if (++n < 4) setTimeout(work, 50); }; setTimeout(work, 1000);`;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { cwd: path.resolve(import.meta.dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, HOME: root, FREEZE_RESTART_SEC: "1" } });
  children.push(child);
  assert.deepEqual(await new Promise((r) => child.once("exit", (status, signal) => r([status, signal]))), [0, null]);
});

test("every Compose file that relaunches the server also lets the guard stop it: not the first process, and a limit wide enough for a busy server", () => {
  // From inside a container its first process cannot be stopped (pid_namespaces(7)): « init: true » puts a small one there.
  for (const [file, service] of [["docker-compose.vps.yml", "sklubot"], ["docker-compose.coolify.yml", "sklubot"], ["docker-compose.preprod.yml", "sklubot-preprod"]]) {
    const compose = readFileSync(path.resolve(import.meta.dirname, "..", "..", file), "utf8").replace(/\r\n/g, "\n");
    const text = new RegExp(`^  ${service}:\\n([\\s\\S]*?)(?=^  [\\w-]+:\\n)`, "m").exec(compose)?.[1] ?? "";
    assert.match(text, /^    restart: unless-stopped$/m, file);
    assert.match(text, /^    init: true$/m, file);
    assert.ok(Number(/^      FREEZE_RESTART_SEC: "\$\{SKLUBOT_FREEZE_RESTART_SEC:-(\d+)\}"$/m.exec(text)?.[1]) >= 120, file);
  }
});
